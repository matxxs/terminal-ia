import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { Banco } from '../src/main/db.ts';
import { formatarLinhaTranscript } from '../src/main/subagentes/transcript.ts';
import type { Api, MedidaCpu } from '../src/shared/api.ts';
import type { DadosSubagente, Evento } from '../src/shared/eventos.ts';
import { CHAVE_PAINEIS } from '../src/shared/opcao-paineis.ts';
import { parteNova } from '../src/shared/texto-subagente.ts';
import { GIT, montarRepos } from './apoio/git-real.ts';
import { abrirApp, construirApp, type AppFalso, type Construido, type Pastas } from './ligacao/app-falso.ts';

// A ligação entre main.ts, ipc.ts e preload.ts, que os outros testes não carregam por importarem o electron: canais,
// serviços passados ao gerenciador e ordem do will-quit. Como abrir o app e cobrir um serviço novo: test/ligacao/app-falso.ts.
const NO_WINDOWS = { skip: process.platform !== 'win32', timeout: 90_000 };
const PRAZO_MS = 30_000; // menor que o do teste, para a falha dizer o que não aconteceu
const TEXTO_TODO = readFileSync(new URL('./fixtures/subagente/transcript-agente.jsonl', import.meta.url), 'utf8')
  .split('\n').map(formatarLinhaTranscript).join('');

let construido: Construido;
before(async () => { if (!NO_WINDOWS.skip) construido = await construirApp(); });
after(() => construido?.apagar()); // sem build não há o que apagar

async function ate(oQue: string, cond: () => boolean, contexto: () => string): Promise<void> {
  const fim = Date.now() + PRAZO_MS;
  while (!cond()) {
    assert.ok(Date.now() < fim, `não aconteceu: ${oQue}. ${contexto()}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

const pausas = monitorEventLoopDelay({ resolution: 20 });
pausas.enable();

/** Tudo o que a página recebe, na ordem. */
function ouvir(api: Api) {
  const p = { eventos: [] as Evento[], dados: [] as DadosSubagente[], ordem: [] as string[], horas: [] as string[], saida: '', parar: () => {} };
  const anotar = (oQue: string): void => { p.horas.push(`${Date.now()} ${oQue}`); };
  const guardar = (oQue: string): void => { p.ordem.push(oQue); anotar(oQue); };
  const paradas = [
    api.aoEvento((e) => { p.eventos.push(e); guardar(e.tipo === 'terminal.estado' ? `${e.tipo}:${e.estado}` : e.tipo); }),
    api.aoDadosSubagente((d) => { p.dados.push(d); guardar('dados'); }),
    api.aoDados((_id, texto) => { p.saida += texto; anotar('saída'); }),
  ];
  p.parar = () => { for (const f of paradas) f(); };
  return p;
}
type Pagina = ReturnType<typeof ouvir>;

/**
 * Para a falha dizer quem parou, em ms desde a abertura do Claude: o que a página recebeu, os passos do Claude falso, o que
 * os hooks gravaram na fila e a maior pausa deste processo, que também é o main do app.
 */
function cronologia(app: AppFalso, p: Pagina, desde: number): string {
  const ler = (arquivo: string): string[] => { try { return readFileSync(arquivo, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
  const relativas = (linhas: string[]): string => linhas.map((l) => l.replace(/^\d+/, (ts) => `+${Number(ts) - desde}`)).join(', ');
  let filas: string[] = [];
  try { filas = readdirSync(app.pastas.fila).flatMap((f) => ler(path.join(app.pastas.fila, f))); } catch { /* sem fila */ }
  const gravados = filas.map((l) => { try { const o = JSON.parse(l) as { ts: number; evento: string }; return `${o.ts} ${o.evento}`; } catch { return 'linha incompleta'; } });
  return `agora=+${Date.now() - desde} página=[${relativas(p.horas)}] Claude falso=[${relativas(ler(app.pastas.passos))}] fila=[${relativas(gravados)}] maior pausa=${Math.round(pausas.max / 1e6)} ms`;
}

async function abrirClaude(app: AppFalso, p: Pagina): Promise<{ terminalId: string; projetoId: number; contexto: (daPagina?: Pagina) => string }> {
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const desde = Date.now();
  pausas.reset();
  const t = await app.api.terminais.criar(projeto.dados.id, 'claude');
  assert.ok(t.ok, JSON.stringify(t));
  const contexto = (daPagina = p): string => `${cronologia(app, daPagina, desde)} saída=${JSON.stringify(daPagina.saida)} log=${JSON.stringify(app.avisos)}`;
  await ate('o subagente abrir', () => p.ordem.some((x) => x === 'subagente.iniciado' || /:(encerrado|indisponivel)$/.test(x)), contexto);
  assert.ok(p.ordem.includes('subagente.iniciado'), `o Claude terminou sem abrir o subagente (faltou --settings?). ${contexto()}`);
  return { terminalId: t.dados.id, projetoId: projeto.dados.id, contexto };
}

const filaVelha = (p: Pastas): string => path.join(p.fila, 'velha.jsonl');
const deixarFilaVelha = (p: Pastas): void => { mkdirSync(p.fila, { recursive: true }); writeFileSync(filaVelha(p), 'x\n'); };
const lerEstado = async (api: Api) => {
  const r = await api.subagentes.estado();
  assert.ok(r.ok, JSON.stringify(r));
  return r.dados;
};

test('do Claude ao painel: o texto chega à página, sobrevive a recarregar sem repetir e termina antes do "encerrado"', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { antes: deixarFilaVelha });
  assert.equal(existsSync(filaVelha(app.pastas)), false, 'a instância única limpa as filas antigas');
  assert.deepEqual(await lerEstado(app.api), { disponivel: true, motivo: null, ativos: [] });
  assert.deepEqual(await app.pedir('subagentes:estado', 'C:\\x'), { ok: false, erro: 'Pedido inválido.' });

  const antes = ouvir(app.api);
  const { terminalId, contexto } = await abrirClaude(app, antes);
  await ate('o primeiro texto do subagente', () => antes.dados.length > 0, contexto);
  await ate('a saída do terminal', () => antes.saida.includes('claude falso'), contexto);
  antes.parar();
  // O ouvinte do canal fica (um só, no preload); quem parou de ouvir não recebe mais nada.
  const recebidos = antes.horas.length;
  app.enviarAPagina('evento', { tipo: 'terminal.estado', terminalId, estado: 'ocioso', ts: 1 });
  app.enviarAPagina('terminal:dados', terminalId, 'x');
  app.enviarAPagina('subagente:dados', antes.dados[0]);
  assert.equal(antes.horas.length, recebidos);

  const depois = ouvir(app.recarregar());
  const [ativo, ...outros] = (await lerEstado(app.api)).ativos;
  assert.ok(ativo && outros.length === 0);
  assert.equal(ativo.terminalId, terminalId);
  assert.equal(ativo.entregues, ativo.texto.length);
  const repetido = antes.dados[0]!;
  app.enviarAPagina('subagente:dados', repetido); // no Electron um trecho já contido na resposta pode chegar depois dela
  app.enviarAPagina('subagente:dados', { ...repetido, inicio: -1 }); // o preload não deixa passar
  assert.deepEqual(depois.dados.filter((d) => d.inicio <= 0), [repetido]);
  writeFileSync(app.pastas.painelAberto, ''); // o Claude falso termina o subagente
  await ate('o fim do terminal', () => depois.ordem.includes('terminal.estado:encerrado'), () => contexto(depois));

  let [tela, jaTem] = [ativo.texto, ativo.entregues];
  for (const d of depois.dados) {
    const p = parteNova(jaTem, d);
    assert.equal(p.falta, 0);
    tela += p.texto;
    jaTem = p.jaTem;
  }
  assert.equal(tela, TEXTO_TODO);
  const fim = depois.eventos.find((e) => e.tipo === 'subagente.encerrado');
  assert.equal(fim?.tipo === 'subagente.encerrado' && fim.motivo, 'fim');
  assert.ok(depois.ordem.lastIndexOf('dados') < depois.ordem.indexOf('subagente.encerrado'), depois.ordem.join(' '));
  assert.deepEqual((await lerEstado(app.api)).ativos, []);
});

test('12 telas assinando tudo: cada canal do main tem um ouvinte só na página (o Node avisa a partir do 11º)', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido);
  const { api } = app;
  const nada = (): void => {};
  for (let i = 0; i < 12; i++) {
    for (const assinar of [api.aoEvento, api.aoDados, api.aoDadosSubagente, api.terminais.aoPronto, api.terminais.aoRetomadaFalhou, api.cpu.aoMedir,
      api.chat.aoEvento, api.arquivos.aoMudar, api.arquivos.aoPedirParaSair, api.atualizacao.aoEvento]) assinar(nada);
  }
  const canais = ['evento', 'terminal:dados', 'subagente:dados', 'terminal:pronto', 'terminal:retomada-falhou', 'cpu:medida', 'chat:evento',
    'arquivos:mudou', 'arquivos:antesDeSair', 'atualizacao:evento'];
  assert.deepEqual(canais.map((c) => [c, app.ouvintesDaPagina(c)]), canais.map((c) => [c, 1]));
});

test('sair com um subagente em andamento: "encerrado" e o nome da conversa vão para o banco, e nenhuma fila sobra', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido);
  const p = ouvir(app.api);
  const { terminalId, projetoId, contexto } = await abrirClaude(app, p);
  await ate('o nome da conversa', () => p.eventos.some((e) => e.tipo === 'terminal.nome' && e.nome === 'Conversa falsa'), contexto);
  assert.equal((await lerEstado(app.api)).ativos.length, 1);
  assert.equal(readdirSync(app.pastas.fila).length, 1);
  await app.sair();
  assert.deepEqual(readdirSync(app.pastas.fila), []);
  const banco = new Banco(app.caminhoBanco);
  try {
    const subs = banco.listarEventos(terminalId).filter((e) => e.tipo === 'subagente.iniciado' || e.tipo === 'subagente.encerrado');
    assert.deepEqual(subs.map((e) => (e.tipo === 'subagente.encerrado' ? `${e.tipo}:${e.motivo}` : e.tipo)), ['subagente.iniciado', 'subagente.encerrado:terminal']);
    assert.deepEqual(banco.listarTerminais(projetoId).map((x) => x.nome), ['Conversa falsa']);
  } finally { banco.fechar(); }
});

test('CPU: mede o Claude que tem um subagente em andamento; ao sair, o auxiliar para antes de os terminais fecharem', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido);
  const p = ouvir(app.api);
  const { terminalId, contexto } = await abrirClaude(app, p);
  assert.equal(app.processos.length, 0, 'desligada, não abre nada');
  const medidas: MedidaCpu[] = [];
  app.api.cpu.aoMedir((m) => { medidas.push(m); });
  assert.deepEqual(await app.api.cpu.ligar(true), { ok: true, dados: null });
  const doClaude = (): number | undefined => { const m = medidas.at(-1); return m?.disponivel ? m.porTerminal[terminalId] : undefined; };
  await ate('a medida do Claude', () => doClaude() !== undefined, () => `${JSON.stringify(medidas)} ${contexto()}`);
  assert.ok(doClaude()! >= 0 && doClaude()! <= 100, String(doClaude()));
  const [auxiliar, ...outros] = app.processos;
  assert.ok(auxiliar && outros.length === 0);
  const paradoAoFechar: (boolean | undefined)[] = [];
  app.api.aoEvento((e) => { if (e.tipo === 'subagente.encerrado') paradoAoFechar.push(auxiliar.stdin?.writableEnded); });
  await app.sair();
  assert.deepEqual(paradoAoFechar, [true], 'CPU, terminais, subagentes e banco, nesta ordem');
  await ate('o auxiliar terminar', () => auxiliar.exitCode !== null || auxiliar.signalCode !== null, contexto);
});

test('sair fechando a janela, com mais pedidos enquanto o Chat encerra: só depois dele os passos, e cada um uma vez', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido);
  const p = ouvir(app.api);
  await abrirClaude(app, p);
  const encerrados: string[] = [];
  app.api.aoEvento((e) => { if (e.tipo === 'subagente.encerrado') encerrados.push(e.motivo); });
  app.fecharJanela();
  app.fecharJanela();
  assert.deepEqual([app.saiu, encerrados, readdirSync(app.pastas.fila).length, app.encerrou], [false, [], 1, []], 'nada fecha antes do Chat');
  await app.sair(); // mais um pedido, segurado como os outros
  assert.deepEqual([encerrados, readdirSync(app.pastas.fila), app.reaberto], [['terminal'], [], 0]);
  // O processo não passa pela desmontagem do Node, que com terminais pode não acabar. Era ela que soltava a trava de instância única:
  // sem soltar antes, o app aberto logo em seguida desiste calado enquanto o Windows não termina de encerrar este.
  assert.deepEqual(app.encerrou, ['trava solta', 'SIGKILL']);
  app.fecharJanela();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(encerrados, ['terminal'], 'depois de sair, nada roda de novo');
});

test('opção dos painéis desligada: o próximo Claude abre só com o gancho da conversa; um valor estranho vale ligada', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido);
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const abertos = (): string[] => { try { return readFileSync(app.pastas.passos, 'utf8').split('\n').filter((l) => l.includes(' argumentos ')); } catch { return []; } };
  const abrir = async (valor: unknown): Promise<string> => {
    assert.ok((await app.api.config.salvar(CHAVE_PAINEIS, valor)).ok);
    const n = abertos().length;
    const r = await app.api.terminais.criar(projeto.dados.id, 'claude');
    assert.ok(r.ok, JSON.stringify(r));
    await ate('o Claude começar', () => abertos().length > n, () => JSON.stringify(app.avisos));
    return abertos()[n]!.replace(/^\d+ /, '').replace(r.dados.id, 'ID');
  };
  assert.match(await abrir(false), /^argumentos \["--settings",".+claude-sessao\.json"\] variável "ID"$/);
  assert.deepEqual(await lerEstado(app.api), { disponivel: true, motivo: null, ativos: [] }, 'sem aviso: foi a pessoa que desligou');
  assert.match(await abrir('talvez'), /^argumentos \["--settings",".+"\] variável "ID"$/);
});

test('segunda instância: não apaga as filas da primeira, não abre o banco e não registra canais', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { segundaInstancia: true, antes: deixarFilaVelha });
  assert.equal(existsSync(filaVelha(app.pastas)), true);
  assert.equal(existsSync(app.caminhoBanco), false);
  assert.deepEqual([...app.canais.keys()], []);
});

test('sem node no PATH: o app abre, diz por que não há painéis nem conversas guardadas, e o log não traz caminhos da pessoa', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: { PATH: '' } });
  assert.deepEqual(await lerEstado(app.api), { disponivel: false, motivo: 'Node.js não encontrado no PATH.', ativos: [] });
  assert.deepEqual(app.avisos, [
    '[subagentes] painéis de subagente indisponíveis - Node.js não encontrado no PATH.',
    '[retomada] as conversas do Claude não ficam guardadas - Node.js não encontrado no PATH.',
  ]);
});

test('pasta da pessoa desconhecida (USERPROFILE vazio): o app abre, e só os painéis de subagente ficam indisponíveis', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: { USERPROFILE: '' } });
  assert.throws(() => homedir(), 'sem isto o teste não prova nada');
  const e = await lerEstado(app.api);
  assert.equal(e.disponivel, false);
  assert.match(e.motivo ?? '', /pasta de projetos do Claude/);
  const p = ouvir(app.api);
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  assert.ok((await app.api.terminais.criar(projeto.dados.id, 'claude')).ok);
  // Sem --settings o Claude falso termina com erro, mas o terminal abriu e mostrou a saída dele.
  await ate('o fim do terminal', () => p.ordem.some((x) => /:(encerrado|indisponivel)$/.test(x)), () => p.ordem.join(' '));
  assert.equal(p.ordem.at(-1), 'terminal.estado:encerrado');
});

test('Arquivos: a página lista, lê e vigia a pasta do projeto pelo main de verdade; sem git no PATH, sem marcas; fora dela, nada', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, {
    antes: (p) => {
      mkdirSync(path.join(p.projeto, 'src'));
      writeFileSync(path.join(p.projeto, 'src', 'uPedido.pas'), Buffer.from('unit uPedido; // a\xe7\xe3o\r\n', 'latin1'));
      writeFileSync(path.join(p.raiz, 'fora.txt'), 'segredo');
    },
  });
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const id = projeto.dados.id;
  assert.deepEqual(await app.api.arquivos.listar(id, ''), { ok: true, dados: { entradas: [{ nome: 'src', pasta: true, marca: null, mudados: null }], total: 1, escondidas: [], git: 'nao' } });
  const lido = await app.api.arquivos.ler(id, 'src/uPedido.pas');
  const versao = lido.ok && lido.dados.tipo === 'texto' ? lido.dados.versao : null;
  assert.match(versao ?? '', /^[0-9a-f]{64}$/);
  assert.deepEqual(lido, { ok: true, dados: { tipo: 'texto', texto: 'unit uPedido; // ação\r\n', codificacao: 'Windows-1252', cortado: null, marca: null,
    trechos: null, git: 'nao', demais: false, versao, quebra: 'CRLF', bloqueio: null } });
  assert.equal((await app.api.arquivos.ler(id, 'src/uPedido.pas', true)).ok, true);
  // salvar pelo main de verdade: o mesmo arquivo, em Windows-1252 com CRLF; fora do projeto, nada
  const formato = { lida: 'Windows-1252', escolha: null } as const;
  const salvo = await app.api.arquivos.gravar(id, 'src/uPedido.pas', 'unit uPedido; // ação\nend.\n', versao!, formato);
  assert.ok(salvo.ok, JSON.stringify(salvo));
  assert.deepEqual(readFileSync(path.join(app.pastas.projeto, 'src', 'uPedido.pas')), Buffer.from('unit uPedido; // a\xe7\xe3o\r\nend.\r\n', 'latin1'));
  // a cópia de segurança da gravação passou pela pasta de dados do app, e saiu; no projeto, nenhum arquivo novo
  assert.deepEqual([readdirSync(path.join(app.pastas.dados, 'copias-ao-salvar')), readdirSync(path.join(app.pastas.projeto, 'src'))], [[], ['uPedido.pas']]);
  assert.deepEqual(await app.api.arquivos.gravar(id, 'src/uPedido.pas', 'x', versao!, formato), { ok: false, erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' });
  assert.deepEqual(await app.pedir('arquivos:gravar', id, '../fora.txt', 'x', versao, formato), { ok: false, erro: 'Caminho inválido.' });
  assert.deepEqual(await app.api.arquivos.esquecer(id, 'src/uPedido.pas'), { ok: true, dados: null });
  assert.equal(readFileSync(path.join(app.pastas.raiz, 'fora.txt'), 'utf8'), 'segredo');
  assert.deepEqual(await app.api.arquivos.ler(id, '../fora.txt'), { ok: false, erro: 'Caminho inválido.' });
  assert.deepEqual(await app.pedir('arquivos:ler', id, path.join(app.pastas.raiz, 'fora.txt')), { ok: false, erro: 'Caminho inválido.' });
  const mudancas: unknown[] = [];
  const parar = app.api.arquivos.aoMudar((m) => { mudancas.push(m); });
  assert.deepEqual(await app.api.arquivos.vigiar(id, true), { ok: true, dados: true });
  await new Promise((r) => setTimeout(r, 150));
  writeFileSync(path.join(app.pastas.projeto, 'src', 'novo.sql'), 'select 1 from dual;');
  const chegou = (): boolean => mudancas.some((m) => (m as { caminhos: string[] | null }).caminhos?.includes('src/novo.sql') === true);
  await ate('a mudança chegar à página', chegou, () => JSON.stringify(mudancas));
  assert.ok(mudancas.every((m) => (m as { projetoId: number }).projetoId === id), JSON.stringify(mudancas)); // o Windows avisa também da pasta
  parar();
  assert.deepEqual(await app.api.arquivos.vigiar(id, false), { ok: true, dados: false });
});

test('Arquivos: com arquivo não salvo, sair espera a página perguntar e, liberado, o app sai', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido);
  let perguntas = 0;
  const parar = app.api.arquivos.aoPedirParaSair(() => { perguntas++; });
  assert.deepEqual(await app.api.arquivos.naoSalvos(1), { ok: true, dados: null });
  const saindo = app.sair();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual([perguntas, app.saiu], [1, false], 'segurou e perguntou');
  app.sair(); // pediu de novo enquanto a pergunta está aberta: pergunta de novo, e nada sai
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual([perguntas, app.saiu], [2, false]);
  // liberou, mas a página ainda diz que há um não salvo (digitou no meio): pergunta de novo, e nada sai
  assert.deepEqual(await app.api.arquivos.podeSair(), { ok: true, dados: null });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual([perguntas, app.saiu, app.encerrou], [3, false, []]);
  assert.deepEqual(await app.api.arquivos.naoSalvos(0), { ok: true, dados: null }); // a pessoa salvou ou descartou tudo
  assert.deepEqual(await app.api.arquivos.podeSair(), { ok: true, dados: null });
  await saindo;
  assert.deepEqual([app.saiu, app.encerrou], [true, ['trava solta', 'SIGKILL']]);
  parar();
});

test('Git: a página chega ao git pelo main de verdade; sem git no PATH, nada de painel Commit e as ações dizem por quê', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido);
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const id = projeto.dados.id;
  assert.deepEqual(await app.api.git.estado(id), { ok: true, dados: { repositorio: false } });
  const commit = await app.api.git.commit(id, 'x', ['a.txt']);
  assert.equal(commit.ok, false);
  assert.match(!commit.ok ? commit.erro : '', /git não foi encontrado/);
  assert.equal((await app.api.git.resolverComIa(id)).ok, false);
  assert.deepEqual(await app.pedir('git:commit', id, 'x', ['../fora.txt']), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await app.pedir('git:trocar', id, '--force'), { ok: false, erro: 'Pedido inválido.' });
});

test('Git: sair no meio de um commit não encerra o processo à força, que cortaria o git', { ...NO_WINDOWS, skip: NO_WINDOWS.skip || !GIT }, async (t) => {
  const r = montarRepos(t);
  for (const campo of ['user.name', 'user.email']) r.git(r.pasta, 'config', campo, 'teste');
  r.escrever(r.pasta, 'leia-me.txt', 'mudou\n');
  r.escrever(r.pasta, '.git/hooks/pre-commit', '#!/bin/sh\n: > .git/rodou\nfor i in $(seq 300); do [ -f .git/solta ] && exit 0; sleep 0.1; done\nexit 1\n');
  const app = await abrirApp(t, construido, { env: { PATH: [path.dirname(GIT!), path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')].join(';') } });
  const projeto = await app.api.projetos.adicionar(r.pasta);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const commit = app.api.git.commit(projeto.dados.id, 'um', ['leia-me.txt']);
  try {
    await ate('o commit chegar ao gancho', () => existsSync(path.join(r.pasta, '.git', 'rodou')), () => JSON.stringify(app.avisos));
    await app.sair();
    assert.deepEqual([app.saiu, app.encerrou], [true, []]);
  } finally {
    r.escrever(r.pasta, '.git/solta', '');
  }
  const feito = await commit;
  assert.ok(feito.ok, JSON.stringify(feito));
});
