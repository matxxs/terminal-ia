// Os canais de terminal, projeto:listar e config:salvar de verdade, de ipc.ts, com um 'electron' de mentira: remetente, a aba
// pausada que retoma, a falha do banco e o que vai para a página.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { criarServicoContas } from '../src/main/contas/servico.ts';
import type { OpcoesCriar } from '../src/main/pty-manager.ts';
import type { CliInfo } from '../src/shared/api.ts';

type Tratador = (e: { sender: unknown }, ...a: unknown[]) => unknown;
const canais = new Map<string, Tratador>();
(globalThis as unknown as Record<string, unknown>).canaisFalsos = canais;
const ELECTRON = 'export const ipcMain = { handle: (c, f) => { globalThis.canaisFalsos.set(c, f); }, on: (c, f) => { globalThis.canaisFalsos.set(c, f); } }; export const dialog = {};';
registerHooks({
  resolve: (nome, contexto, seguir) =>
    (nome === 'electron' ? { url: `data:text/javascript,${encodeURIComponent(ELECTRON)}`, shortCircuit: true } : seguir(nome, contexto)),
});
const { criarCallbacks, registrarIpc } = await import('../src/main/ipc.ts');

const K1 = '11111111-1111-4111-8111-111111111111';
const banco = new Banco(':memory:');
const projeto = banco.adicionarProjeto('C:\\dev\\x', 1);
banco.criarTerminal({ id: 't1', projetoId: projeto.id, tipo: 'claude', titulo: '1 · Claude Code' }, 1);
banco.gravarConversa('t1', K1);
const criados: OpcoesCriar[] = [];
const estados: Record<string, string | null> = { t1: 'ocupado', t2: null };
const tocados: unknown[][] = []; // o que fechar, escrever e redimensionar fizeram
/** O que a pergunta ao Codex sobre a tela cheia faz, antes de ele abrir. */
let antesDoCodex = async (): Promise<void> => {};
const g = {
  criar: (o: OpcoesCriar) => { criados.push(o); }, existe: (id: string) => criados.some((o) => o.id === id), estaVivo: () => false,
  prepararCodex: () => antesDoCodex(),
  fechar: (id: string) => { tocados.push(['fechar', id]); },
  escrever: (id: string, dados: string) => { tocados.push(['escrever', id, dados]); },
  redimensionar: (id: string, cols: number, rows: number) => { tocados.push(['redimensionar', id, cols, rows]); },
  estado: (id: string) => (id in estados ? estados[id] : 'encerrado'),
  reproduzir: () => { throw new Error('remover a pasta não pede a saída guardada'); },
};
const pagina = {};
let janela: unknown = { isDestroyed: () => false, webContents: pagina };
registrarIpc(banco, g as never, criarServicoContas(banco, 'C:\\sem-conta-extra'), { atualizado: (t: unknown) => t } as never, () => janela as never, null);
const pedir = (canal: string, sender: unknown, ...a: unknown[]): unknown => canais.get(canal)!({ sender }, ...a);

test('terminal:criar, terminal:listar e config:salvar recusam outra página', async () => {
  assert.deepEqual(await pedir('terminal:criar', {}, projeto.id, 'claude'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(pedir('terminal:listar', {}, projeto.id), []);
  assert.deepEqual(pedir('config:salvar', {}, 'tema', 'x'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(criados, []);
});

test('cli:detectar com o disco sem responder: as quatro voltam em dúvida, e as telas não dizem "não encontrada"', async (t) => {
  t.mock.method(fsp, 'stat', () => new Promise(() => {}));
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  const clis = await pedir('cli:detectar', pagina) as CliInfo[];
  assert.deepEqual(clis.map((c) => [c.tipo, c.caminho, c.emDuvida]), ['claude', 'codex', 'gemini', 'opencode'].map((ia) => [ia, null, true]));
});

test('terminal:fechar, renomear, escrever e redimensionar recusam outra página e a janela que não existe, sem tocar em nada', () => {
  const x = banco.criarTerminal({ id: 'x1', projetoId: projeto.id, tipo: 'codex', titulo: '2 · Codex' }, 2);
  const pedidos: [string, unknown[]][] = [
    ['terminal:fechar', ['x1']], ['terminal:renomear', ['x1', 'outro']], ['terminal:escrever', ['x1', 'ls\r']], ['terminal:redimensionar', ['x1', 100, 30]],
  ];
  const aberta = janela;
  const recusados = (sender: unknown): unknown[] => pedidos.map(([canal, a]) => pedir(canal, sender, ...a));
  const recusa = { ok: false, erro: 'Janela inválida.' };
  assert.deepEqual(recusados({}), [recusa, recusa, undefined, undefined]);
  for (const j of [null, { isDestroyed: () => true, webContents: pagina }]) {
    janela = j;
    assert.deepEqual(recusados(pagina), [recusa, recusa, undefined, undefined]);
  }
  janela = aberta;
  assert.deepEqual([tocados, banco.obterTerminal('x1')], [[], x]);
  // a página do app continua atendida
  assert.equal((pedir('terminal:renomear', pagina, 'x1', 'revisor') as { ok: boolean }).ok, true);
  assert.equal(banco.obterTerminal('x1')?.nome, 'revisor');
  pedir('terminal:escrever', pagina, 'x1', 'ls\r');
  pedir('terminal:redimensionar', pagina, 'x1', 100, 30);
  assert.deepEqual(pedir('terminal:fechar', pagina, 'x1'), { ok: true, dados: null });
  assert.deepEqual([tocados, banco.obterTerminal('x1')], [[['escrever', 'x1', 'ls\r'], ['redimensionar', 'x1', 100, 30], ['fechar', 'x1']], null]);
});

test('projeto:listar e terminal:listar: a falha do banco chega à tela (a promessa rejeita), nunca como lista vazia', async (t) => {
  assert.deepEqual((await pedir('projeto:listar', pagina) as { id: number }[]).map((p) => p.id), [projeto.id]);
  t.mock.method(banco, 'listarProjetos', () => { throw new Error('database is locked'); });
  t.mock.method(banco, 'listarTerminais', () => { throw new Error('database is locked'); });
  await assert.rejects(async () => pedir('projeto:listar', pagina), { message: 'Não foi possível ler os projetos.' });
  await assert.rejects(async () => pedir('terminal:listar', pagina, projeto.id), { message: 'Não foi possível listar os terminais.' });
});

test('terminal:listar diz quais abas estão pausadas; terminal:criar retoma pelo id da aba', async () => {
  assert.deepEqual((pedir('terminal:listar', pagina, projeto.id) as { id: string; pausada: boolean }[]).map((x) => [x.id, x.pausada]), [['t1', true]]);
  assert.deepEqual(await pedir('terminal:criar', pagina, projeto.id, 'claude', { retomar: 't1' }), { ok: true, dados: banco.obterTerminal('t1') });
  assert.equal(criados.at(-1)?.retomar, K1);
  assert.deepEqual((pedir('terminal:listar', pagina, projeto.id) as { pausada: boolean }[]).map((x) => x.pausada), [false]);
});

test('config:salvar: terminais.ativo só aceita um id de terminal ou null', () => {
  assert.deepEqual(pedir('config:salvar', pagina, 'terminais.ativo', 't1'), { ok: true, dados: null });
  assert.equal(banco.obterConfig('terminais.ativo', null), 't1');
  for (const ruim of [7, '', 'a b', '../x', { id: 't1' }]) {
    assert.deepEqual(pedir('config:salvar', pagina, 'terminais.ativo', ruim), { ok: false, erro: 'Terminal inválido.' }, JSON.stringify(ruim));
  }
  assert.equal(banco.obterConfig('terminais.ativo', null), 't1');
  assert.deepEqual(pedir('config:salvar', pagina, 'terminais.ativo', null), { ok: true, dados: null });
  assert.equal(banco.obterConfig('terminais.ativo', 'x'), null);
});

test('config:salvar: conflito.comandoAgente recusa o que não serve e não grava; grava o bom', () => {
  const msgs: [string, string][] = [['--allowedTools=Bash', 'Comece pelo comando (ex.: /altis-git-merge).'], ['/a "b"', 'Sem aspas, % nem !.']];
  for (const [ruim, msg] of msgs) {
    assert.deepEqual(pedir('config:salvar', pagina, 'conflito.comandoAgente', ruim), { ok: false, erro: msg }, ruim);
    assert.equal(banco.obterConfig('conflito.comandoAgente', null), null);
  }
  assert.deepEqual(pedir('config:salvar', pagina, 'conflito.comandoAgente', '/altis-git-merge'), { ok: true, dados: null });
  assert.equal(banco.obterConfig('conflito.comandoAgente', null), '/altis-git-merge');
});

test('config:salvar: terminais.historico só aceita 5.000, 10.000, 20.000 ou 50.000', () => {
  for (const ruim of ['10000', 'abc', 0, 7000, -5000, 10000.5, null]) {
    assert.deepEqual(pedir('config:salvar', pagina, 'terminais.historico', ruim), { ok: false, erro: 'Escolha 5.000, 10.000, 20.000 ou 50.000 linhas.' }, String(ruim));
    assert.equal(banco.obterConfig('terminais.historico', null), null);
  }
  assert.deepEqual(pedir('config:salvar', pagina, 'terminais.historico', 20000), { ok: true, dados: null });
  assert.equal(banco.obterConfig('terminais.historico', null), 20000);
});

test('config:salvar: terminais.grade só aceita true ou false; o que não serve não é gravado', () => {
  for (const ruim of ['true', 1, 0, null, {}]) {
    assert.deepEqual(pedir('config:salvar', pagina, 'terminais.grade', ruim), { ok: false, erro: 'Valor inválido.' }, JSON.stringify(ruim));
    assert.equal(banco.obterConfig('terminais.grade', null), null);
  }
  for (const bom of [true, false]) {
    assert.deepEqual(pedir('config:salvar', pagina, 'terminais.grade', bom), { ok: true, dados: null });
    assert.equal(banco.obterConfig('terminais.grade', null), bom);
  }
});

test('criarCallbacks: terminal:pronto e terminal:retomada-falhou vão para a página', () => {
  const enviados: unknown[][] = [];
  const cb = criarCallbacks(banco, () => ({ isDestroyed: () => false, webContents: { send: (...a: unknown[]) => { enviados.push(a); } } }) as never);
  cb.aoPronto('t1');
  cb.aoRetomadaFalhou('t1', 'No conversation found');
  cb.aoRetomadaFalhou('t1', null);
  assert.deepEqual(enviados, [['terminal:pronto', 't1'], ['terminal:retomada-falhou', 't1', 'No conversation found'], ['terminal:retomada-falhou', 't1', null]]);
});

test('terminal:estado devolve só o estado (sem a saída guardada): null antes do primeiro, encerrado sem PTY ou com id inválido', async () => {
  assert.equal(await pedir('terminal:estado', pagina, 't1'), 'ocupado');
  assert.equal(await pedir('terminal:estado', pagina, 't2'), null);
  assert.equal(await pedir('terminal:estado', pagina, 'sumiu'), 'encerrado');
  for (const ruim of [7, null, { id: 't1' }]) assert.equal(await pedir('terminal:estado', pagina, ruim), 'encerrado', JSON.stringify(ruim));
});

test('terminal:criar: o Codex novo só abre depois de perguntar a ele sobre a tela cheia; o Claude e o login do Codex não perguntam', async (t) => {
  const pasta = await fsp.mkdtemp(path.join(tmpdir(), 'codex tela '));
  t.after(() => fsp.rm(pasta, { recursive: true, force: true }));
  const outro = banco.adicionarProjeto(pasta, 2);
  let vezes = 0;
  let soltar = (): void => {};
  antesDoCodex = () => { vezes++; return new Promise<void>((r) => { soltar = r; }); };
  t.after(() => { antesDoCodex = async () => {}; });
  const antes = criados.length;
  const pedido = pedir('terminal:criar', pagina, outro.id, 'codex') as Promise<{ ok: boolean }>;
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([vezes, criados.length], [1, antes], 'espera a resposta');
  soltar();
  const r = await pedido;
  assert.equal(r.ok, true, JSON.stringify(r));
  for (const [tipo, ...opcao] of [['claude'], ['codex', { entrar: 'codex' }]] as const) {
    assert.equal((await pedir('terminal:criar', pagina, outro.id, tipo, ...opcao) as { ok: boolean }).ok, true, tipo);
  }
  assert.deepEqual([vezes, criados.slice(antes).map((o) => [o.tipo, o.entrar ?? false])], [1, [['codex', false], ['claude', false], ['codex', true]]]);
});
