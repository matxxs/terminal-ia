// As contas no banco: limite, nome repetido, a Principal que não sai e a escolhida em cada projeto.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { Banco } from '../src/main/db.ts';
import { ContaRecusada } from '../src/main/contas/banco-contas.ts';

function montar(t: TestContext) {
  const b = new Banco(':memory:');
  t.after(() => b.fechar());
  const nova = (ia: 'claude' | 'codex', nome: string): string => b.contas.criar({ id: randomUUID(), ia, nome }).id;
  return { b, c: b.contas, nova, cru: (b as unknown as { db: DatabaseSync }).db };
}
const recusada = (mensagem: string) => (e: unknown): boolean => { assert.ok(e instanceof ContaRecusada, String(e)); assert.equal(e.message, mensagem); return true; };
const REPETIDO = 'Já existe uma conta com esse nome.';

test('banco novo: as 4 Principais, na ordem da tela, sem modelo', (t) => {
  const { c } = montar(t);
  assert.deepEqual(c.listar(), ['claude', 'codex', 'gemini', 'opencode'].map((ia) => ({ id: ia, ia, nome: 'Principal', modelo: null })));
  assert.equal(c.obter('nao-existe'), null);
});

test('criar e listar: a Principal primeiro, depois na ordem em que entraram; no Codex vale à parte', (t) => {
  const { c, nova } = montar(t);
  const [x, t1, p] = [nova('codex', 'Trabalho'), nova('claude', 'Trabalho'), nova('claude', 'Pessoal')];
  assert.deepEqual(c.listar().map((k) => [k.ia, k.id]), [['claude', 'claude'], ['claude', t1], ['claude', p], ['codex', 'codex'], ['codex', x], ['gemini', 'gemini'], ['opencode', 'opencode']]);
  assert.deepEqual(c.obter(t1), { id: t1, ia: 'claude', nome: 'Trabalho', modelo: null });
});

test('até 4 contas por IA, contando a Principal; a recusada não fica', (t) => {
  const { c, nova } = montar(t);
  const [um] = [nova('claude', 'Um'), nova('claude', 'Dois'), nova('claude', 'Três')];
  assert.throws(() => nova('claude', 'Quatro'), recusada('Cada IA pode ter até 4 contas.'));
  assert.equal(c.listar().filter((k) => k.ia === 'claude').length, 4);
  nova('codex', 'Um'); // a outra IA tem o limite dela
  assert.equal(c.remover(um), true);
  nova('claude', 'Quatro');
});

test('nome repetido na mesma IA é recusado, com maiúscula, acento e espaços; ao renomear também, e o próprio nome pode mudar de caixa', (t) => {
  const { c, nova } = montar(t);
  const id = nova('claude', 'Área Técnica');
  for (const n of ['área técnica', 'ÁREA TÉCNICA', '  Área   técnica ', 'A\u0301rea Te\u0301cnica']) assert.throws(() => nova('claude', n), recusada(REPETIDO), n);
  assert.throws(() => nova('claude', 'PRINCIPAL'), recusada(REPETIDO));
  nova('claude', 'Area Tecnica'); // sem acento é outro nome
  nova('codex', 'Área Técnica');
  assert.throws(() => c.renomear(id, 'principal'), recusada(REPETIDO));
  assert.equal(c.renomear(id, 'ÁREA técnica')?.nome, 'ÁREA técnica');
  assert.equal(c.renomear('claude', ' Pessoal ')?.nome, 'Pessoal', 'a Principal pode ser renomeada');
  assert.equal(c.renomear(randomUUID(), 'x'), null);
  for (const n of ['', '  ', 'x'.repeat(31), 'a\nb']) {
    assert.throws(() => c.renomear(id, n), recusada('Use um nome de 1 a 30 caracteres.'), JSON.stringify(n));
    assert.throws(() => nova('claude', n), recusada('Use um nome de 1 a 30 caracteres.'), JSON.stringify(n));
  }
});

test('id que não é de conta extra, e IA sem contas extras, não entram no banco', (t) => {
  const { c } = montar(t);
  const antes = c.listar();
  for (const id of ['', '..', '../x', 'a/b', 'a\\b', 'codex', randomUUID().toUpperCase()]) {
    assert.throws(() => c.criar({ id, ia: 'claude', nome: 'X' }), recusada('Conta inválida.'), id);
  }
  assert.throws(() => c.criar({ id: randomUUID(), ia: 'gemini' as never, nome: 'X' }), recusada('Conta inválida.'));
  assert.deepEqual(c.listar(), antes);
});

test('modelo: grava, volta ao padrão com null e recusa o que não pode ir para a CLI; gravado por fora, vale como nenhum', (t) => {
  const { c, nova, cru } = montar(t);
  const id = nova('claude', 'Trabalho');
  assert.equal(c.definirModelo(id, 'claude-opus-4-1[1m]')?.modelo, 'claude-opus-4-1[1m]');
  assert.equal(c.definirModelo('gemini', 'gemini-3-pro')?.modelo, 'gemini-3-pro');
  assert.throws(() => c.definirModelo(id, '--yolo'), recusada('Modelo inválido.'));
  assert.equal(c.obter(id)?.modelo, 'claude-opus-4-1[1m]');
  assert.equal(c.definirModelo(id, null)?.modelo, null);
  assert.equal(c.definirModelo(randomUUID(), 'opus'), null);
  cru.prepare('UPDATE contas SET modelo = ? WHERE id = ?').run('--yolo', id);
  assert.equal(c.obter(id)?.modelo, null);
});

test('a Principal nunca é removida; a extra sai uma vez', (t) => {
  const { c, nova } = montar(t);
  const id = nova('claude', 'Trabalho');
  for (const ia of ['claude', 'codex', 'gemini', 'opencode']) assert.equal(c.remover(ia), false, ia);
  assert.deepEqual([c.remover(id), c.remover(id), c.listar().length], [true, false, 4]);
});

test('conta do projeto: sem escolha é a Principal; cada IA tem a sua; escolher a Principal apaga a escolha', (t) => {
  const { b, c, nova, cru } = montar(t);
  const p = b.adicionarProjeto('C:\\dev\\x', 1).id;
  const q = b.adicionarProjeto('C:\\dev\\y', 2).id;
  const [a, x] = [nova('claude', 'Trabalho'), nova('codex', 'Trabalho')];
  assert.equal(c.definirDoProjeto(p, 'claude', a), true);
  assert.equal(c.definirDoProjeto(p, 'codex', x), true);
  assert.deepEqual([c.doProjeto(p, 'claude'), c.doProjeto(p, 'codex'), c.doProjeto(p, 'gemini'), c.doProjeto(q, 'claude')], [a, x, 'gemini', 'claude']);
  assert.equal(c.definirDoProjeto(p, 'claude', x), false, 'conta de outra IA');
  assert.equal(c.definirDoProjeto(p, 'claude', 'codex'), false, 'a Principal de outra IA');
  assert.equal(c.definirDoProjeto(p, 'claude', randomUUID()), false, 'conta que não existe');
  assert.equal(c.definirDoProjeto(999, 'claude', a), false, 'projeto que não existe');
  assert.equal(c.doProjeto(p, 'claude'), a, 'a escolha recusada não troca a que valia');
  assert.equal(c.definirDoProjeto(p, 'claude', 'claude'), true);
  assert.equal(c.doProjeto(p, 'claude'), 'claude');
  assert.equal((cru.prepare('SELECT COUNT(*) AS n FROM projeto_contas').get() as { n: number }).n, 1);
});

test('a conta que sai devolve o projeto à Principal; o projeto que sai leva a escolha', (t) => {
  const { b, c, nova, cru } = montar(t);
  const [p, q] = [b.adicionarProjeto('C:\\dev\\x', 1).id, b.adicionarProjeto('C:\\dev\\y', 2).id];
  const [a, d] = [nova('claude', 'Trabalho'), nova('claude', 'Pessoal')];
  c.definirDoProjeto(p, 'claude', a);
  c.definirDoProjeto(q, 'claude', d);
  c.remover(a);
  assert.deepEqual([c.doProjeto(p, 'claude'), c.doProjeto(q, 'claude')], ['claude', d]);
  b.removerProjeto(q);
  assert.equal((cru.prepare('SELECT COUNT(*) AS n FROM projeto_contas').get() as { n: number }).n, 0);
  assert.ok(c.obter(d), 'a conta continua');
});

test('terminal guarda a conta; apagar a conta não passa a aba para a Principal; "Começar uma nova" mantém a conta', (t) => {
  const { b, c, nova } = montar(t);
  const p = b.adicionarProjeto('C:\\dev\\x', 1).id;
  const a = nova('claude', 'Trabalho');
  assert.equal(b.criarTerminal({ id: 't1', projetoId: p, tipo: 'claude', titulo: '1 · Claude Code', conta: a }, 5).conta, a);
  assert.equal(b.criarTerminal({ id: 't2', projetoId: p, tipo: 'claude', titulo: '2 · Claude Code' }, 6).conta, null);
  c.remover(a);
  assert.deepEqual(b.listarTerminais(p).map((x) => x.conta), [a, null]);
  assert.equal(b.substituirTerminal('t1', 't3')?.conta, a);
  assert.equal(b.obterTerminal('t3')?.conta, a);
  assert.equal(b.renomearTerminal('t3', 'x')?.conta, a);
});
