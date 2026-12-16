// Conversas que voltam ao reabrir o app, de ponta a ponta: main, ipc e preload construídos; banco, PTY e ganchos de verdade; o
// Claude falso das conversas (test/fixtures/subagente/claude-sessao.cjs) no PATH. Nenhuma CLI de verdade roda.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco } from '../src/main/db.ts';
import type { Api } from '../src/shared/api.ts';
import type { TipoCli } from '../src/shared/eventos.ts';
import { CONVERSA_VALIDA } from '../src/shared/retomada.ts';
import { abrirApp, construirApp, type AppFalso, type Construido, type Pastas } from './ligacao/app-falso.ts';

const NO_WINDOWS = { skip: process.platform !== 'win32', timeout: 90_000 };
const PRAZO_MS = 30_000;
const SESSAO = { FAKE_MODO: 'sessao' };
const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';
const K3 = '33333333-3333-4333-8333-333333333333';

let construido: Construido;
before(async () => { if (!NO_WINDOWS.skip) construido = await construirApp(); });
after(() => construido?.apagar());

async function ate(oQue: string, cond: () => boolean, contexto: () => string): Promise<void> {
  const fim = Date.now() + PRAZO_MS;
  while (!cond()) {
    assert.ok(Date.now() < fim, `não aconteceu: ${oQue}. ${contexto()}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
const linhas = (arquivo: string): string[] => { try { return readFileSync(arquivo, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
/** Como o Claude falso foi aberto, do mais antigo ao mais novo: os argumentos e a variável do terminal. */
const aberturas = (p: Pastas): string[] => linhas(p.passos).filter((l) => l.includes(' argumentos ')).map((l) => l.replace(/^\d+ /, ''));
const contexto = (app: AppFalso) => (): string => `passos=${JSON.stringify(linhas(app.pastas.passos))} log=${JSON.stringify(app.avisos)}`;

/** A coluna conversa da aba, por outra conexão (só leitura de fato: só SELECT). undefined: a aba não está no banco. */
function conversaNoBanco(app: AppFalso, id: string): string | null | undefined {
  const db = new DatabaseSync(app.caminhoBanco);
  try {
    const r = db.prepare('SELECT conversa FROM terminais WHERE id = ?').get(id) as { conversa: string | null } | undefined;
    return r === undefined ? undefined : r.conversa;
  } finally { db.close(); }
}

/** Quantas abas guardam esta conversa (só SELECT). */
function abasComConversa(app: AppFalso, conversa: string): number {
  const db = new DatabaseSync(app.caminhoBanco);
  try {
    return Number((db.prepare('SELECT COUNT(*) AS n FROM terminais WHERE conversa = ?').get(conversa) as { n: number | bigint }).n);
  } finally { db.close(); }
}

/**
 * O gancho SessionStart de verdade (o do --settings), rodado como o Claude o roda, para a aba `id`: a linha vai para a fila do
 * app como viria de um Claude atrasado. Síncrono: enquanto ele roda, o main (neste mesmo processo) não lê a fila.
 */
function sessionStart(app: AppFalso, id: string, conversa: string): void {
  const settings = JSON.parse(readFileSync(path.join(app.pastas.dados, 'hooks', 'claude-settings.json'), 'utf8')) as
    { hooks: Record<string, { hooks: { command: string }[] }[]> };
  const comando = settings.hooks.SessionStart?.[0]?.hooks[0]?.command;
  assert.ok(comando, 'sem o gancho SessionStart no claude-settings.json');
  const r = spawnSync(comando, {
    shell: true, encoding: 'utf8', timeout: 10_000, env: { ...process.env, TERMINAL_IA_TERMINAL_ID: id },
    input: JSON.stringify({ session_id: conversa, cwd: app.pastas.projeto, hook_event_name: 'SessionStart', source: 'clear' }),
  });
  assert.equal(r.status, 0, JSON.stringify({ status: r.status, erro: r.error?.message, stderr: r.stderr }));
}

function ouvir(api: Api) {
  const p = { estados: [] as string[], prontos: [] as string[], falhas: [] as [string, string | null][] };
  api.aoEvento((e) => { if (e.tipo === 'terminal.estado') p.estados.push(`${e.terminalId} ${e.estado}`); });
  api.terminais.aoPronto((id) => { p.prontos.push(id); });
  api.terminais.aoRetomadaFalhou((id, linha) => { p.falhas.push([id, linha]); });
  return p;
}
type Pagina = ReturnType<typeof ouvir>;

/** Abre um Claude novo no projeto e espera a conversa dele chegar ao banco pelo SessionStart. */
async function abrirClaude(app: AppFalso, projetoId: number): Promise<string> {
  const n = linhas(app.pastas.conversas).length;
  const r = await app.api.terminais.criar(projetoId, 'claude');
  assert.ok(r.ok, JSON.stringify(r));
  await ate('a conversa no banco', () => linhas(app.pastas.conversas).length > n
    && conversaNoBanco(app, r.dados.id) === linhas(app.pastas.conversas).at(-1), contexto(app));
  return r.dados.id;
}

/** Digita o comando no Claude falso e espera a aba encerrar. */
async function digitarAteOFim(app: AppFalso, p: Pagina, id: string, comando: '/exit' | '/cair'): Promise<void> {
  app.api.terminais.escrever(id, `${comando}\r`);
  await ate(`o fim do Claude pelo ${comando}`, () => p.estados.includes(`${id} encerrado`), contexto(app));
}

/** O banco e as conversas que uma execução anterior do app deixou, gravados antes de o main carregar. */
function semear(p: Pastas): void {
  mkdirSync(p.dados, { recursive: true });
  const b = new Banco(path.join(p.dados, 'terminal-ia.db'));
  try {
    const projeto = b.adicionarProjeto(p.projeto);
    const aba = (id: string, tipo: TipoCli, n: number, titulo: string, conversa: string | null): void => {
      b.criarTerminal({ id, projetoId: projeto.id, tipo, titulo: `${n} · ${titulo}` }, n);
      if (conversa) b.gravarConversa(id, conversa);
    };
    aba('t-claude', 'claude', 1, 'Claude Code', K1);
    aba('t-sumida', 'claude', 2, 'Claude Code', K2); // a conversa não existe mais no Claude
    aba('t-sem', 'claude', 3, 'Claude Code', null);
    aba('t-codex', 'codex', 4, 'Codex', K3); // gravada por fora do app: o Codex nunca guarda conversa
    aba('t-comum', 'comum', 5, 'Terminal', null);
  } finally { b.fechar(); }
  writeFileSync(p.conversas, `${K1}\n`);
}

test('a conversa do Claude vai para o banco pelo SessionStart; o /clear troca o código; sair do app guarda o último', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO });
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const r = await app.api.terminais.criar(projeto.dados.id, 'claude');
  assert.ok(r.ok, JSON.stringify(r));
  const id = r.dados.id;
  const ultima = (): string | undefined => linhas(app.pastas.conversas).at(-1);
  await ate('a primeira conversa no banco', () => ultima() !== undefined && conversaNoBanco(app, id) === ultima(), contexto(app));
  const primeira = ultima()!;
  assert.match(primeira, CONVERSA_VALIDA);
  app.api.terminais.escrever(id, '/clear\r');
  await ate('a conversa do /clear no banco', () => linhas(app.pastas.conversas).length === 2 && conversaNoBanco(app, id) === ultima(), contexto(app));
  assert.notEqual(ultima(), primeira);
  const segunda = ultima();
  await app.sair();
  assert.equal(conversaNoBanco(app, id), segunda, 'sair do app não apaga a conversa');
});

test('a IA que termina sozinha (/exit, código 0) apaga a conversa; a que cai depois de a pessoa digitar a guarda; fechar a aba tira a aba do banco; a linha atrasada da fila não traz nada de volta', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO });
  const p = ouvir(app.api);
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const abrir = (): Promise<string> => abrirClaude(app, projeto.dados.id);
  // Fica aberto até o fim: a linha dele na fila mostra que a fila já foi lida depois das outras.
  const vivo = await abrir();
  const filaLida = async (): Promise<void> => {
    const marca = randomUUID();
    sessionStart(app, vivo, marca);
    await ate('a fila lida', () => conversaNoBanco(app, vivo) === marca, contexto(app));
  };

  const sai = await abrir();
  await digitarAteOFim(app, p, sai, '/exit');
  assert.equal(conversaNoBanco(app, sai), null);
  sessionStart(app, sai, K1); // o SessionStart atrasado do processo que já terminou
  await filaLida();
  assert.equal(conversaNoBanco(app, sai), null, 'a linha atrasada não traz de volta a conversa da IA que terminou');

  const cai = await abrir();
  const guardada = conversaNoBanco(app, cai);
  await digitarAteOFim(app, p, cai, '/cair');
  assert.equal(conversaNoBanco(app, cai), guardada, 'código diferente de 0 depois de a pessoa digitar: a conversa fica');
  assert.deepEqual([p.prontos, p.falhas], [[], []], 'terminal novo não tem sinal de retomada');

  const fica = await abrir();
  assert.deepEqual(await app.api.terminais.fechar(fica), { ok: true, dados: null });
  assert.equal(conversaNoBanco(app, fica), undefined, 'aba fechada nunca volta');
  sessionStart(app, fica, K2); // o SessionStart atrasado da aba fechada
  await filaLida();
  assert.equal(conversaNoBanco(app, fica), undefined, 'a linha da aba fechada não cria a aba de novo');
  assert.equal(abasComConversa(app, K2), 0);

  for (const id of [sai, cai]) {
    assert.deepEqual(await app.api.terminais.fechar(id), { ok: true, dados: null });
    assert.equal(conversaNoBanco(app, id), undefined);
  }
});

test('ao reabrir: só as abas do Claude com conversa voltam, pausadas (o Codex e o terminal comum saem); retomar usa --resume e dá o sinal de pronto', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO, antes: semear });
  const p = ouvir(app.api);
  const [projeto] = await app.api.projetos.listar();
  assert.ok(projeto);
  const lista = await app.api.terminais.listar(projeto.id);
  assert.deepEqual(lista.map((x) => [x.id, x.pausada]), [['t-claude', true], ['t-sumida', true]]);
  assert.equal(JSON.stringify(lista).includes(K1), false, 'o código da conversa não vai para a página');
  for (const id of ['t-sem', 't-codex', 't-comum']) assert.equal(conversaNoBanco(app, id), undefined, id);
  const r = await app.api.terminais.criar(projeto.id, 'claude', { retomar: 't-claude' });
  assert.deepEqual(r, { ok: true, dados: { id: 't-claude', projetoId: projeto.id, tipo: 'claude', titulo: '1 · Claude Code', criadoEm: 1, nome: null, conta: null } });
  await ate('o sinal de pronto', () => p.prontos.includes('t-claude'), contexto(app));
  assert.match(aberturas(app.pastas).at(-1) ?? '', /^argumentos \["--resume","11111111-1111-4111-8111-111111111111","--settings",".+claude-settings\.json"\] variável "t-claude"$/);
  assert.deepEqual((await app.api.terminais.listar(projeto.id)).map((x) => [x.id, x.pausada]), [['t-claude', false], ['t-sumida', true]]);
  assert.deepEqual(await app.api.terminais.criar(projeto.id, 'claude', { retomar: 't-claude' }), { ok: false, erro: 'Este terminal já está aberto.' });
  assert.deepEqual(await app.api.terminais.criar(projeto.id, 'codex', { retomar: 't-codex' }), { ok: false, erro: 'Terminal não encontrado.' });
  await ate('o SessionStart da conversa retomada', () => linhas(app.pastas.passos).some((l) => l.includes(`SessionStart resume ${K1}`)), contexto(app));
  assert.equal(conversaNoBanco(app, 't-claude'), K1);
  assert.deepEqual(p.falhas, []);
  // Depois do pronto, a pessoa digitou e a CLI caiu (código diferente de 0): nem falha da retomada, nem conversa apagada.
  await digitarAteOFim(app, p, 't-claude', '/cair');
  assert.equal(conversaNoBanco(app, 't-claude'), K1);
  assert.deepEqual([p.prontos, p.falhas], [['t-claude'], []]);
});

test('conversa que não existe mais: a falha traz a última linha e guarda a conversa; "Começar uma nova" abre sem --resume no mesmo lugar', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO, antes: semear });
  const p = ouvir(app.api);
  const [projeto] = await app.api.projetos.listar();
  assert.ok(projeto);
  const r = await app.api.terminais.criar(projeto.id, 'claude', { retomar: 't-sumida' });
  assert.ok(r.ok, JSON.stringify(r));
  await ate('a falha', () => p.falhas.length > 0, contexto(app));
  // A última linha chega, mas sem o código da conversa: ele nunca vai para a tela.
  assert.deepEqual(p.falhas, [['t-sumida', 'No conversation found with session ID: …']]);
  await ate('o estado depois da falha', () => p.estados.includes('t-sumida encerrado'), contexto(app));
  assert.deepEqual(p.prontos, []);
  assert.equal(conversaNoBanco(app, 't-sumida'), K2, 'a retomada que falhou não apaga a conversa: a pessoa decide pelo aviso');
  const n = await app.api.terminais.criar(projeto.id, 'claude', { substituir: 't-sumida' });
  assert.ok(n.ok, JSON.stringify(n));
  assert.notEqual(n.dados.id, 't-sumida');
  assert.deepEqual({ ...n.dados, id: 'novo' }, { id: 'novo', projetoId: projeto.id, tipo: 'claude', titulo: '2 · Claude Code', criadoEm: 2, nome: null, conta: null });
  assert.deepEqual((await app.api.terminais.listar(projeto.id)).map((x) => x.id), ['t-claude', n.dados.id]);
  assert.equal(conversaNoBanco(app, 't-sumida'), undefined);
  await ate('a conversa nova no banco', () => CONVERSA_VALIDA.test(conversaNoBanco(app, n.dados.id) ?? ''), contexto(app));
  assert.match(aberturas(app.pastas).at(-1) ?? '', new RegExp(`^argumentos \\["--settings",".+claude-settings\\.json"\\] variável "${n.dados.id}"$`));
});

test('sair do app: segurada pelos arquivos não salvos, a IA que termina ainda apaga a conversa; a saída que segue guarda', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO });
  const p = ouvir(app.api);
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const segurada = await abrirClaude(app, projeto.dados.id);
  const segue = await abrirClaude(app, projeto.dados.id);
  const guardada = conversaNoBanco(app, segue);
  let perguntas = 0;
  const parar = app.api.arquivos.aoPedirParaSair(() => { perguntas++; });
  try {
    assert.deepEqual(await app.api.arquivos.naoSalvos(1), { ok: true, dados: null });
    assert.equal(app.emitirNoApp('before-quit'), true, 'a guarda segurou a saída');
    assert.equal(perguntas, 1);
    await digitarAteOFim(app, p, segurada, '/exit');
    assert.equal(conversaNoBanco(app, segurada), null, 'a saída segurada não é saída');
  } finally {
    parar();
    await app.api.arquivos.naoSalvos(0); // a pessoa descartou: o fim do teste sai sem perguntar
  }
  assert.equal(app.emitirNoApp('before-quit'), false, 'nada a segurar: a saída segue');
  await digitarAteOFim(app, p, segue, '/exit');
  assert.equal(conversaNoBanco(app, segue), guardada, 'depois do before-quit o fim dos terminais é do app');
});

test('sair do app com arquivo não salvo que o main não soube: a página segura, o main pergunta, o app não está saindo; liberado, sai', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO });
  const p = ouvir(app.api);
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const id = await abrirClaude(app, projeto.dados.id);
  let perguntas = 0;
  const parar = app.api.arquivos.aoPedirParaSair(() => { perguntas++; });
  assert.equal(app.emitirNoApp('before-quit'), false, 'para o main, nada a segurar');
  app.paginaImpediu();
  assert.deepEqual([perguntas, app.saiu], [1, false]);
  await digitarAteOFim(app, p, id, '/exit');
  assert.equal(conversaNoBanco(app, id), null, 'a saída que a página segurou não é saída');
  // o aviso continua falhando: a página libera, o main pergunta mais uma vez e, liberado de novo, o app sai
  assert.deepEqual(await app.api.arquivos.podeSair(), { ok: true, dados: null });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual([perguntas, app.saiu], [2, false]);
  assert.deepEqual(await app.api.arquivos.podeSair(), { ok: true, dados: null });
  await ate('o app sair', () => app.saiu, contexto(app));
  assert.equal(perguntas, 2);
  parar();
});

test('Windows desligando ou saindo da conta (session-end): a IA que termina guarda a conversa', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: SESSAO });
  const p = ouvir(app.api);
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const id = await abrirClaude(app, projeto.dados.id);
  const guardada = conversaNoBanco(app, id);
  app.emitirNaJanela('session-end');
  await digitarAteOFim(app, p, id, '/exit');
  assert.equal(conversaNoBanco(app, id), guardada);
});

/** Um electron-updater que já baixou a 0.2.1 na 2ª procura; quitAndInstall lança enquanto `falhas` > 0 e não fecha nada. */
class UpdaterFalso extends EventEmitter {
  autoDownload = false;
  autoInstallOnAppQuit = true;
  logger: unknown = null;
  procuras = 0;
  falhas = 0;
  tentativas = 0;
  instalacoes = 0;
  async checkForUpdates(): Promise<unknown> {
    this.procuras++;
    this.emit('checking-for-update');
    if (this.procuras === 1) { this.emit('update-not-available', { version: '0.2.0' }); return {}; }
    this.emit('update-available', { version: '0.2.1' });
    this.emit('update-downloaded', { version: '0.2.1' });
    return {};
  }
  quitAndInstall(): void {
    this.tentativas++;
    if (this.falhas > 0) { this.falhas--; throw new Error('instalador falso falhou'); }
    this.instalacoes++;
  }
}

test('"Reiniciar agora": a conversa só fica guardada depois que a guarda libera e enquanto a instalação segue; a que falha volta atrás', NO_WINDOWS, async (t) => {
  const u = new UpdaterFalso();
  const app = await abrirApp(t, construido, { env: SESSAO, empacotado: true, autoUpdater: u });
  assert.deepEqual(await app.api.atualizacao.procurar(), { ok: true, dados: { fase: 'pronta', versao: '0.2.1' } });
  const p = ouvir(app.api);
  const projeto = await app.api.projetos.adicionar(app.pastas.projeto);
  assert.ok(projeto.ok, JSON.stringify(projeto));
  const [segurada, falhou, instalou] = [await abrirClaude(app, projeto.dados.id), await abrirClaude(app, projeto.dados.id), await abrirClaude(app, projeto.dados.id)];
  const guardada = conversaNoBanco(app, instalou);
  const parar = app.api.arquivos.aoPedirParaSair(() => {});
  try {
    // Arquivo não salvo: a instalação espera a página. Até lá o app não está saindo.
    assert.deepEqual(await app.api.arquivos.naoSalvos(1), { ok: true, dados: null });
    assert.deepEqual(await app.api.atualizacao.instalar(true, 1), { ok: true, dados: { segurado: true } });
    await digitarAteOFim(app, p, segurada, '/exit');
    assert.equal(conversaNoBanco(app, segurada), null, 'a instalação segurada não é saída');
    // A página libera e o instalador falha: o app continua aberto, e a IA que termina apaga a conversa de novo.
    u.falhas = 1;
    assert.deepEqual(await app.api.arquivos.naoSalvos(0), { ok: true, dados: null });
    assert.deepEqual(await app.api.arquivos.podeSair(), { ok: true, dados: null });
    await ate('a instalação tentar', () => u.tentativas === 1, contexto(app));
    assert.equal(u.instalacoes, 0);
  } finally {
    parar();
    await app.api.arquivos.naoSalvos(0);
  }
  await digitarAteOFim(app, p, falhou, '/exit');
  assert.equal(conversaNoBanco(app, falhou), null, 'a instalação que falhou volta atrás');
  // A instalação segue: daqui em diante o fim dos terminais é do instalador, e a conversa fica.
  assert.deepEqual(await app.api.atualizacao.instalar(true, 0), { ok: true, dados: { instalando: true } });
  assert.equal(u.instalacoes, 1);
  await digitarAteOFim(app, p, instalou, '/exit');
  assert.equal(conversaNoBanco(app, instalou), guardada, 'instalando, o fim dos terminais é do app');
});
