// terminal:criar (novo, retomar, substituir) e terminal:listar, sem electron: banco de verdade em memória e um gerenciador que anota.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Banco, type TerminalReg } from '../src/main/db.ts';
import { criarServicoContas } from '../src/main/contas/servico.ts';
import type { OpcoesCriar } from '../src/main/pty-manager.ts';
import { configRecusada, criarTerminal, lerOpcao, listarTerminais, tratarCriarTerminal } from '../src/main/terminais-ipc.ts';
import type { TipoCli } from '../src/shared/eventos.ts';

const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';
const pagina = {};
const janela = { isDestroyed: () => false, webContents: pagina };
/** Na conta Principal, sem modelo (as contas: contas-terminais.test.ts). */
const PRINCIPAL = { pastaConta: null, modelo: null, esforco: null };

function montar(pasta = 'C:\\dev\\x') {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto(pasta, 1);
  const q = b.adicionarProjeto('C:\\dev\\y', 2);
  const novo = (id: string, tipo: TipoCli, n: number, conversa: string | null = null, projetoId = p.id): void => {
    b.criarTerminal({ id, projetoId, tipo, titulo: `${n} · x` }, n);
    if (conversa) b.gravarConversa(id, conversa);
  };
  const criados: OpcoesCriar[] = [];
  const fechados: string[] = [];
  const existem = new Set<string>();
  const vivos = new Set<string>();
  const g = {
    criar: (o: OpcoesCriar) => { criados.push(o); existem.add(o.id); vivos.add(o.id); },
    fechar: (id: string) => { fechados.push(id); existem.delete(id); vivos.delete(id); },
    existe: (id: string) => existem.has(id),
    estaVivo: (id: string) => vivos.has(id),
    prepararCodex: async () => {},
  };
  const contas = criarServicoContas(b, 'C:\\sem-conta-extra');
  const criar = (...args: unknown[]) => tratarCriarTerminal(b, g as never, contas, janela, pagina, args);
  return { b, contas, p, q, novo, criados, fechados, existem, vivos, g, criar };
}

/** Uma pasta de projeto que existe. */
function pastaReal(t: TestContext): string {
  const d = mkdtempSync(path.join(tmpdir(), 'tia-terminais-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

test('lerOpcao: nada, retomar ou substituir, com um id de terminal; o resto é pedido inválido', () => {
  assert.equal(lerOpcao(undefined), undefined);
  assert.deepEqual(lerOpcao({ retomar: 't1' }), { retomar: 't1' });
  assert.deepEqual(lerOpcao({ substituir: 't-2' }), { substituir: 't-2' });
  for (const ruim of [null, 'x', 7, [], {}, { retomar: 't1', substituir: 't2' }, { retomar: '' }, { retomar: 'a b' }, { retomar: 7 },
    { conversa: K1 }, { retomar: 'x'.repeat(65) }, { retomar: '../t1' }]) {
    assert.equal(lerOpcao(ruim), null, JSON.stringify(ruim));
  }
});

test('terminal:criar sem opção: terminal novo, como antes', async (t) => {
  const pasta = pastaReal(t);
  const m = montar(pasta);
  const r = await m.criar(m.p.id, 'claude');
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(m.criados, [{ id: r.dados.id, tipo: 'claude', cwd: pasta, cols: 80, rows: 24, ...PRINCIPAL }]);
  assert.equal(m.b.obterTerminal(r.dados.id)?.titulo, '1 · Claude Code');
});

test('terminal novo com a pasta do projeto sumida: avisa e não cria a aba, em todo tipo e também no "Corrigir com agente"; com a pasta de volta, abre', async (t) => {
  const pasta = pastaReal(t);
  const m = montar(pasta);
  m.novo('a', 'claude', 1, K1);
  const antes = m.b.listarTerminais(m.p.id);
  const recusa = { ok: false, erro: 'Pasta não encontrada.', codigo: 'inexistente' };
  const agente = () => criarTerminal(m.b, m.g as never, m.contas, m.p.id, 'claude', { pedido: 'corrija o conflito' });
  rmSync(pasta, { recursive: true });
  for (const tipo of ['claude', 'codex', 'comum'] as const) assert.deepEqual(await m.criar(m.p.id, tipo), recusa, tipo);
  assert.deepEqual(await agente(), recusa);
  fs.writeFileSync(pasta, ''); // um arquivo com o nome da pasta
  assert.deepEqual(await m.criar(m.p.id, 'claude'), recusa);
  assert.deepEqual([m.criados, m.b.listarTerminais(m.p.id)], [[], antes]);
  // a aba guardada continua a abrir como antes: ela fica na lista, e o gerenciador diz que está indisponível
  assert.equal((await m.criar(m.p.id, 'claude', { retomar: 'a' })).ok, true);
  rmSync(pasta);
  mkdirSync(pasta);
  const r = await agente();
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual([m.criados.at(-1), m.b.listarTerminais(m.p.id).map((x) => x.titulo)],
    [{ id: r.dados.id, tipo: 'claude', cwd: pasta, cols: 80, rows: 24, pedido: 'corrija o conflito', ...PRINCIPAL }, ['1 · x', '2 · Claude Code']]);
});

test('terminal novo numa pasta de rede que demora: a conferência não prende o app, e nada abre se o projeto saiu do app nesse meio', async (t) => {
  const m = montar('Z:\\projeto');
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  t.mock.method(fs, 'statSync', () => { throw new Error('o app ficaria parado até a rede responder'); });
  const responder: (() => void)[] = [];
  t.mock.method(fs.promises, 'stat', () => new Promise((r) => { responder.push(() => r({ isDirectory: () => true })); }));
  syncBuiltinESMExports();
  const [um, dois] = [m.criar(m.p.id, 'claude'), m.criar(m.p.id, 'claude')];
  await new Promise((r) => setTimeout(r, 30)); // o app segue atendendo
  assert.deepEqual([responder.length, m.criados, m.b.listarTerminais(m.p.id)], [2, [], []]);
  for (const f of responder.splice(0)) f();
  assert.deepEqual([(await um).ok, (await dois).ok, m.criados.map((c) => c.cwd)], [true, true, ['Z:\\projeto', 'Z:\\projeto']]);
  assert.deepEqual(m.b.listarTerminais(m.p.id).map((x) => x.titulo), ['1 · Claude Code', '2 · Claude Code']);
  const tres = m.criar(m.p.id, 'claude');
  await new Promise((r) => setTimeout(r, 5));
  m.b.removerProjeto(m.p.id);
  for (const f of responder.splice(0)) f();
  assert.deepEqual([await tres, m.criados.length], [{ ok: false, erro: 'Projeto não encontrado.' }, 2]);
});

test('retomar: abre com o código guardado no banco; recusa sem conversa, já aberto, de outro projeto ou tipo, e quem não retoma', async () => {
  const m = montar();
  m.novo('c1', 'claude', 1, K1);
  m.novo('c2', 'claude', 2);
  m.novo('x1', 'codex', 3);
  m.novo('o1', 'claude', 4, K2, m.q.id);
  assert.deepEqual(await m.criar(m.p.id, 'claude', { retomar: 'c1' }), { ok: true, dados: m.b.obterTerminal('c1') });
  assert.deepEqual(m.criados, [{ id: 'c1', tipo: 'claude', cwd: 'C:\\dev\\x', cols: 80, rows: 24, retomar: K1, pastaConta: null }]);
  assert.deepEqual(await m.criar(m.p.id, 'claude', { retomar: 'c1' }), { ok: false, erro: 'Este terminal já está aberto.' });
  assert.deepEqual(await m.criar(m.p.id, 'claude', { retomar: 'c2' }), { ok: false, erro: 'Esta aba não tem conversa para retomar.' });
  assert.deepEqual(await m.criar(m.p.id, 'codex', { retomar: 'x1' }), { ok: false, erro: 'Este terminal não retoma conversas.' });
  assert.deepEqual(await m.criar(m.p.id, 'claude', { retomar: 'o1' }), { ok: false, erro: 'Terminal não encontrado.' }, 'de outro projeto');
  assert.deepEqual(await m.criar(m.p.id, 'codex', { retomar: 'c2' }), { ok: false, erro: 'Terminal não encontrado.' }, 'outro tipo');
  assert.deepEqual(await m.criar(m.p.id, 'claude', { retomar: 'nao-existe' }), { ok: false, erro: 'Terminal não encontrado.' });
  assert.deepEqual(await m.criar(999, 'claude', { retomar: 'c1' }), { ok: false, erro: 'Projeto não encontrado.' });
  assert.equal(m.criados.length, 1, 'nenhum segundo processo para o mesmo id');
});

test('substituir ("Começar uma nova"): só com o processo parado; fecha o antigo e abre a CLI sem --resume, no mesmo lugar e com o mesmo título', async (t) => {
  const pasta = pastaReal(t);
  const m = montar(pasta);
  m.novo('a', 'claude', 1, K1);
  m.novo('b', 'claude', 2, K2);
  m.novo('c', 'claude', 3);
  m.g.criar({ id: 'b', tipo: 'claude', cwd: pasta, cols: 80, rows: 24, retomar: K2 });
  assert.deepEqual(await m.criar(m.p.id, 'claude', { substituir: 'b' }), { ok: false, erro: 'Este terminal ainda está rodando.' });
  m.vivos.delete('b'); // a conversa não voltou: o processo terminou
  const r = await m.criar(m.p.id, 'claude', { substituir: 'b' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.notEqual(r.dados.id, 'b');
  assert.deepEqual({ ...r.dados, id: 'novo' }, { id: 'novo', projetoId: m.p.id, tipo: 'claude', titulo: '2 · x', criadoEm: 2, nome: null, conta: null });
  assert.deepEqual(m.fechados, ['b']);
  assert.deepEqual(m.criados.at(-1), { id: r.dados.id, tipo: 'claude', cwd: pasta, cols: 80, rows: 24, ...PRINCIPAL });
  assert.deepEqual(m.b.listarTerminais(m.p.id).map((t) => t.id), ['a', r.dados.id, 'c']);
  assert.equal(m.b.obterTerminal('b'), null);
  assert.deepEqual(await m.criar(m.p.id, 'claude', { substituir: 'b' }), { ok: false, erro: 'Terminal não encontrado.' });
});

test('substituir com a pasta do projeto fora do ar (pendrive, unidade de rede): recusa com o motivo, e o terminal e a conversa continuam guardados', async (t) => {
  const pasta = pastaReal(t);
  const m = montar(pasta);
  m.novo('a', 'claude', 1, K1);
  m.novo('b', 'claude', 2, K2);
  m.existem.add('b'); // a conversa não voltou: o processo terminou
  const antes = m.b.listarTerminais(m.p.id);
  rmSync(pasta, { recursive: true });
  assert.deepEqual(await m.criar(m.p.id, 'claude', { substituir: 'b' }),
    { ok: false, erro: 'A pasta escolhida não existe ou não é uma pasta.', codigo: 'inexistente' });
  assert.deepEqual([m.fechados, m.criados, m.b.listarTerminais(m.p.id), m.b.obterConversa('b')], [[], [], antes, K2]);
  mkdirSync(pasta); // a pasta voltou: começa a nova
  const r = await m.criar(m.p.id, 'claude', { substituir: 'b' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual([m.fechados, m.criados.map((c) => [c.id, c.cwd]), m.b.obterTerminal('b')], [['b'], [[r.dados.id, pasta]], null]);
});

test('pedido inválido: outra página, janela fechada, argumentos a mais ou de tipo errado; nada abre', async () => {
  const m = montar();
  const criar = (j: unknown, s: unknown, ...a: unknown[]) => tratarCriarTerminal(m.b, m.g as never, m.contas, j as never, s, a);
  assert.deepEqual(await criar(janela, {}, m.p.id, 'claude'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(await criar({ isDestroyed: () => true, webContents: pagina }, pagina, m.p.id, 'claude'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(await criar(null, pagina, m.p.id, 'claude'), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(await m.criar(m.p.id), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await m.criar(m.p.id, 'claude', { retomar: 't1' }, 'x'), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await m.criar('1', 'claude'), { ok: false, erro: 'Projeto inválido.' });
  assert.deepEqual(await m.criar(1.5, 'claude'), { ok: false, erro: 'Projeto inválido.' });
  assert.deepEqual(await m.criar(m.p.id, 'bash'), { ok: false, erro: 'Tipo de terminal inválido.' });
  assert.deepEqual(await m.criar(m.p.id, 'claude', { retomar: '../t1' }), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await m.criar(m.p.id, 'claude', null), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(m.criados, []);
});

test('terminal:listar: pausada é a aba do Claude com conversa e sem processo nesta execução; temConversa, com ou sem processo; o código nunca vai junto', () => {
  const m = montar();
  m.novo('a', 'claude', 1, K1);
  m.novo('b', 'claude', 2);
  m.novo('c', 'comum', 3);
  m.novo('d', 'claude', 4, K2);
  m.existem.add('d');
  const nomes = { atualizado: (t: TerminalReg) => (t.id === 'a' ? { ...t, nome: 'Conversa' } : t) };
  const lista = listarTerminais(m.b, m.g as never, nomes as never, janela, pagina, m.p.id);
  assert.deepEqual(lista.map((t) => [t.id, t.nome, t.pausada]), [['a', 'Conversa', true], ['b', null, false], ['c', null, false], ['d', null, false]]);
  assert.deepEqual(lista.map((t) => t.temConversa), [true, false, false, true], 'remover a pasta perde também a conversa do que está rodando');
  assert.equal(JSON.stringify(lista).includes(K1), false);
  assert.deepEqual(listarTerminais(m.b, m.g as never, nomes as never, janela, {}, m.p.id), []);
  assert.deepEqual(listarTerminais(m.b, m.g as never, nomes as never, janela, pagina, '1'), []);
});

test('configRecusada: terminais.ativo só aceita um id de terminal ou null; as outras chaves passam', () => {
  assert.equal(configRecusada('terminais.ativo', 't1'), null);
  assert.equal(configRecusada('terminais.ativo', null), null);
  for (const ruim of [7, '', 'a b', '../x', { id: 't1' }, 'x'.repeat(65), undefined]) {
    assert.equal(configRecusada('terminais.ativo', ruim), 'Terminal inválido.', JSON.stringify(ruim));
  }
  assert.equal(configRecusada('tema', { qualquer: 1 }), null);
});

test('configRecusada: conflito.comandoAgente só aceita uma linha de até 80, sem aspas, % nem !', () => {
  for (const bom of ['', '/altis-git-merge', '/altis-git-merge resolver conflito', 'x'.repeat(80)]) {
    assert.equal(configRecusada('conflito.comandoAgente', bom), null, JSON.stringify(bom));
  }
  assert.equal(configRecusada('conflito.comandoAgente', 'x'.repeat(81)), 'Use até 80 caracteres.');
  assert.equal(configRecusada('conflito.comandoAgente', '/a\n/b'), 'Use uma linha só.');
  assert.equal(configRecusada('conflito.comandoAgente', '/a "b"'), 'Sem aspas, % nem !.');
  assert.equal(configRecusada('conflito.comandoAgente', '--allowedTools=Bash'), 'Comece pelo comando (ex.: /altis-git-merge).');
  assert.equal(configRecusada('conflito.comandoAgente', 7), 'Comando inválido.');
  assert.equal(configRecusada('conflito.comandoAgente', null), 'Comando inválido.');
});

test('configRecusada: terminais.grade só aceita true ou false', () => {
  for (const bom of [true, false]) assert.equal(configRecusada('terminais.grade', bom), null, String(bom));
  for (const ruim of [null, 'true', 1, {}, undefined]) assert.equal(configRecusada('terminais.grade', ruim), 'Valor inválido.', JSON.stringify(ruim));
});
