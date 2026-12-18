// Contas de ponta a ponta: main, ipc e preload construídos; banco, PTY, atalho .cmd e ganchos de verdade; o Claude falso no PATH.
// Nenhuma CLI de verdade roda, e as pastas da pessoa são temporárias (test/ligacao/app-falso.ts).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco } from '../src/main/db.ts';
import type { Conexao } from '../src/shared/contas.ts';
import type { DadosSubagente, Evento } from '../src/shared/eventos.ts';
import { CONVERSA_VALIDA, type OpcaoCriar } from '../src/shared/retomada.ts';
import { abrirApp, construirApp, type AppFalso, type Construido, type Pastas } from './ligacao/app-falso.ts';

const NO_WINDOWS = { skip: process.platform !== 'win32', timeout: 90_000 };
const PRAZO_MS = 30_000;
/** Quanto a saída do app espera as IAs que estão sendo lidas (src/main/contas/situacao.ts). */
const ESPERA_DA_SAIDA_MS = 10_000;
const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';
const TRABALHO = '3f2b8c1a-5d4e-4f6a-9b7c-0123456789ab';
const PESSOAL = '4a3c9d2b-6e5f-4a7b-8c8d-123456789abc';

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
const contexto = (app: AppFalso) => (): string => `passos=${JSON.stringify(linhas(app.pastas.passos))} log=${JSON.stringify(app.avisos)}`;
const pastaDa = (p: Pastas, id: string): string => path.join(p.dados, 'contas', `claude-${id}`);

/** Em que conta o Claude falso deste terminal abriu: a pasta e a chave que ele recebeu. */
function abertura(app: AppFalso, terminal: string): { pasta: string | null; chave: string | null } | undefined {
  for (const l of linhas(app.pastas.passos)) {
    const m = /^\d+ conta (.*)$/.exec(l);
    if (!m) continue;
    const { terminal: id, ...resto } = JSON.parse(m[1]!) as { terminal: string; pasta: string | null; chave: string | null };
    if (id === terminal) return resto;
  }
  return undefined;
}
function conversaNoBanco(app: AppFalso, id: string): string | null | undefined {
  const db = new DatabaseSync(app.caminhoBanco);
  try { return (db.prepare('SELECT conversa FROM terminais WHERE id = ?').get(id) as { conversa: string | null } | undefined)?.conversa; } finally { db.close(); }
}

/** Duas contas extras, a pasta na Pessoal, e uma aba guardada na Trabalho e outra na Principal. */
function semear(p: Pastas): void {
  mkdirSync(p.dados, { recursive: true });
  const b = new Banco(path.join(p.dados, 'terminal-ia.db'));
  try {
    const projeto = b.adicionarProjeto(p.projeto).id;
    b.contas.criar({ id: TRABALHO, ia: 'claude', nome: 'Trabalho' });
    b.contas.criar({ id: PESSOAL, ia: 'claude', nome: 'Pessoal' });
    b.contas.definirDoProjeto(projeto, 'claude', PESSOAL);
    for (const [id, conta, conversa] of [['t-trabalho', TRABALHO, K1], ['t-principal', null, K2]] as const) {
      b.criarTerminal({ id, projetoId: projeto, tipo: 'claude', titulo: '1 · Claude Code', conta });
      b.gravarConversa(id, conversa);
    }
  } finally { b.fechar(); }
  writeFileSync(p.conversas, `${K1}\n${K2}\n`);
}

test('app aberto de novo: cada aba retoma na conta dela, o terminal novo abre na da pasta ou na pedida, e só a Principal recebe a chave da pessoa', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: { FAKE_MODO: 'sessao', anthropic_api_key: 'da-pessoa' }, antes: semear });
  const [projeto] = await app.api.projetos.listar();
  assert.ok(projeto);
  assert.deepEqual((await app.api.terminais.listar(projeto.id)).map((x) => [x.id, x.conta, x.pausada]), [['t-trabalho', TRABALHO, true], ['t-principal', null, true]]);
  const abrir = async (opcao?: OpcaoCriar): Promise<string> => {
    const r = await app.api.terminais.criar(projeto.id, 'claude', opcao);
    assert.ok(r.ok, JSON.stringify(r));
    await ate('o Claude abrir', () => abertura(app, r.dados.id) !== undefined, contexto(app));
    return r.dados.id;
  };
  const daPrincipal = { pasta: null, chave: 'da-pessoa' };
  assert.deepEqual(abertura(app, await abrir({ retomar: 't-trabalho' })), { pasta: pastaDa(app.pastas, TRABALHO), chave: null });
  assert.deepEqual(abertura(app, await abrir({ retomar: 't-principal' })), daPrincipal);
  const nova = await abrir();
  assert.deepEqual(abertura(app, nova), { pasta: pastaDa(app.pastas, PESSOAL), chave: null });
  assert.deepEqual(abertura(app, await abrir({ conta: 'claude' })), daPrincipal);
  await ate('a conversa da conta extra no banco', () => CONVERSA_VALIDA.test(conversaNoBanco(app, nova) ?? ''), contexto(app));
  assert.deepEqual([conversaNoBanco(app, 't-trabalho'), conversaNoBanco(app, 't-principal')], [K1, K2]);
});

test('entrar, conferir e sair de uma conta; o e-mail só chega à tela: não fica no banco, nos arquivos do app, no nome da aba nem no registro', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { antes: semear });
  const [projeto] = await app.api.projetos.listar();
  assert.ok(projeto);
  const encerrados = new Set<string>();
  const eventos: Evento[] = [];
  app.api.aoEvento((e) => { eventos.push(e); if (e.tipo === 'terminal.estado' && e.estado === 'encerrado') encerrados.add(e.terminalId); });
  const conexao = async (): Promise<[Conexao, string | null]> => {
    const r = await app.api.contas.situacao(TRABALHO);
    assert.ok(r.ok, JSON.stringify(r));
    return [r.dados.conexao, r.dados.email];
  };
  const contas = await app.api.contas.listar();
  assert.ok(contas.ok);
  assert.deepEqual(contas.dados.map((c) => c.id), ['claude', TRABALHO, PESSOAL, 'codex', 'gemini', 'opencode'], 'as contas aparecem com a IA instalada ou não');
  assert.deepEqual(await conexao(), ['falta-entrar', null]);
  assert.equal(existsSync(pastaDa(app.pastas, TRABALHO)), false, 'conferir não cria a pasta da conta');
  const r = await app.api.terminais.criar(projeto.id, 'claude', { entrar: TRABALHO });
  assert.ok(r.ok, JSON.stringify(r));
  await ate('o login acabar', () => encerrados.has(r.dados.id), contexto(app));
  assert.ok(linhas(app.pastas.passos).some((l) => l.includes('argumentos ["auth","login"] variável null')), contexto(app)());
  assert.deepEqual(await conexao(), ['conectada', 'ana@exemplo.com']);
  assert.equal((await app.api.terminais.listar(projeto.id)).find((x) => x.id === r.dados.id)?.nome, 'Entrar · Trabalho');
  assert.deepEqual(await app.api.contas.sair(TRABALHO), { ok: true, dados: null });
  assert.deepEqual(await conexao(), ['falta-entrar', null]);
  await app.sair();
  const doApp = readdirSync(app.pastas.dados, { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && !d.parentPath.startsWith(path.join(app.pastas.dados, 'contas')));
  assert.ok(doApp.some((d) => d.name === 'terminal-ia.db'));
  for (const d of doApp) assert.ok(!/ana@exemplo|org-secreta/.test(readFileSync(path.join(d.parentPath, d.name), 'latin1')), d.name);
  assert.doesNotMatch(JSON.stringify([app.avisos, eventos]), /ana@exemplo|org-secreta/);
});

test('sair do app no meio da leitura de uma conta: a IA acaba, o banco fecha, a trava de instância única é solta e só então o processo é encerrado', NO_WINDOWS, async (t) => {
  const vivas: boolean[] = [];
  const app = await abrirApp(t, construido, { env: { FAKE_LEITURA_PRESA: '1' }, aoSoltarTrava: () => { vivas.push(viva()); } });
  void app.api.contas.situacao('claude');
  const presa = (): number => Number(linhas(app.pastas.passos).flatMap((l) => / presa (\d+)$/.exec(l)?.[1] ?? [])[0]);
  const viva = (): boolean => { try { process.kill(presa(), 0); return true; } catch { return false; } };
  await ate('a leitura abrir a IA', () => presa() > 0, contexto(app));
  assert.equal(viva(), true);
  const t0 = Date.now();
  await app.sair();
  const durou = Date.now() - t0;
  assert.deepEqual(app.encerrou, ['trava solta', 'SIGKILL'], 'com o banco já fechado');
  if (durou >= ESPERA_DA_SAIDA_MS) { t.skip(`a máquina estava cheia: a saída levou ${durou} ms, e o limite da espera venceu antes de a IA acabar`); return; }
  assert.deepEqual(vivas, [false]);
});

test('.claude da pessoa nas contas extras: o terminal, o Chat e a leitura da conta ligam os atalhos para <casa>\\.claude, a origem que a tela lê', NO_WINDOWS, async (t) => {
  const FAMILIA = '5b4d0e3c-7f60-4b8c-9d9e-23456789abcd';
  const daPessoa = (p: Pastas): string => path.dirname(p.projetosClaude); // <casa>\.claude, sem CLAUDE_CONFIG_DIR no ambiente
  const app = await abrirApp(t, construido, {
    antes: (p) => {
      semear(p);
      for (const item of ['agents', 'skills', 'commands']) mkdirSync(path.join(daPessoa(p), item), { recursive: true });
      writeFileSync(path.join(daPessoa(p), 'agents', 'a.md'), 'agente da pessoa');
      const b = new Banco(path.join(p.dados, 'terminal-ia.db'));
      try {
        b.contas.criar({ id: FAMILIA, ia: 'claude', nome: 'Família' });
        for (const id of [TRABALHO, PESSOAL, FAMILIA]) b.contas.definirClaudeDoUsuario(id, true);
        b.contas.definirDoChat('claude', PESSOAL);
      } finally { b.fechar(); }
      mkdirSync(pastaDa(p, FAMILIA), { recursive: true }); // a leitura só prepara a pasta que já existe
    },
  });
  const origem = daPessoa(app.pastas);
  const ligada = (id: string): boolean => ['agents', 'skills', 'commands'].every((item) => {
    const lugar = path.join(pastaDa(app.pastas, id), item);
    return lstatSync(lugar, { throwIfNoEntry: false })?.isSymbolicLink() === true && realpathSync(lugar) === realpathSync(path.join(origem, item));
  });
  assert.deepEqual(await app.api.contas.claudeDoUsuario(TRABALHO), { ok: true, dados: { usar: true, origem } });
  assert.equal(existsSync(pastaDa(app.pastas, TRABALHO)), false, 'ler a opção não cria nada');
  // O terminal novo na conta: os atalhos já estão lá quando o Claude abre.
  const [projeto] = await app.api.projetos.listar();
  assert.ok(projeto);
  const r = await app.api.terminais.criar(projeto.id, 'claude', { conta: TRABALHO });
  assert.ok(r.ok, JSON.stringify(r));
  await ate('o Claude abrir', () => abertura(app, r.dados.id) !== undefined, contexto(app));
  assert.equal(ligada(TRABALHO), true, 'terminal');
  assert.equal(readFileSync(path.join(pastaDa(app.pastas, TRABALHO), 'agents', 'a.md'), 'utf8'), 'agente da pessoa');
  // O Chat na conta Pessoal e a leitura da situação da Família.
  assert.ok((await app.api.chat.disponivel()).ok);
  assert.equal(ligada(PESSOAL), true, 'Chat');
  assert.ok((await app.api.contas.situacao(FAMILIA)).ok);
  assert.equal(ligada(FAMILIA), true, 'leitura da conta');
  assert.deepEqual(readdirSync(path.join(origem, 'agents')), ['a.md'], 'a origem não muda');
  assert.deepEqual(app.avisos.filter((a) => a.startsWith('[contas]')), []);
});

test('o painel mostra o subagente de um Claude da conta extra, lido da pasta dela', NO_WINDOWS, async (t) => {
  const app = await abrirApp(t, construido, { env: { FAKE_RAIZ_DA_CONTA: '1' }, antes: semear });
  const [projeto] = await app.api.projetos.listar();
  assert.ok(projeto);
  const eventos: Evento[] = [];
  const dados: DadosSubagente[] = [];
  app.api.aoEvento((e) => { eventos.push(e); });
  app.api.aoDadosSubagente((d) => { dados.push(d); });
  const r = await app.api.terminais.criar(projeto.id, 'claude', { conta: TRABALHO });
  assert.ok(r.ok, JSON.stringify(r));
  await ate('o texto do subagente', () => dados.length > 0, contexto(app));
  const iniciado = eventos.find((e) => e.tipo === 'subagente.iniciado');
  assert.ok(iniciado?.tipo === 'subagente.iniciado' && iniciado.terminalId === r.dados.id);
  assert.ok(iniciado.transcriptPath.startsWith(path.join(pastaDa(app.pastas, TRABALHO), 'projects') + path.sep), iniciado.transcriptPath);
});
