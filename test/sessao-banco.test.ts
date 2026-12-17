import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco, VERSAO_SCHEMA } from '../src/main/db.ts';
import type { TipoCli } from '../src/shared/eventos.ts';

const K1 = '11111111-1111-4111-8111-111111111111';
const K2 = '22222222-2222-4222-8222-222222222222';

function arquivoTemp(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'sessao banco '));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); });
  return join(dir, 'b.db');
}
const versaoDe = (db: DatabaseSync): number => Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);

test('banco da versão 4 vai para a atual: coluna conversa, nula, sem perder as abas', (t) => {
  const arq = arquivoTemp(t);
  const b = new Banco(arq);
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' }, 5);
  b.fechar();
  const cru = new DatabaseSync(arq);
  cru.exec('ALTER TABLE terminais DROP COLUMN conta; ALTER TABLE terminais DROP COLUMN conversa; PRAGMA user_version = 4;'); // o arquivo como a versão 4 o deixa
  cru.close();
  const c = new Banco(arq);
  assert.deepEqual(c.listarTerminais(p.id), [{ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code', criadoEm: 5, nome: null, conta: null }]);
  assert.equal(c.obterConversa('t1'), null);
  c.fechar();
  const v = new DatabaseSync(arq);
  assert.equal(versaoDe(v), VERSAO_SCHEMA);
  assert.deepEqual((v.prepare('PRAGMA table_info(terminais)').all() as { name: string }[]).map((x) => x.name).slice(-2), ['conversa', 'conta']);
  v.close();
});

test('gravarConversa e obterConversa: só UUID; o /clear troca; null apaga; id que não existe não grava', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' });
  assert.equal(b.obterConversa('t1'), null);
  assert.equal(b.gravarConversa('t1', K1), true);
  assert.equal(b.obterConversa('t1'), K1);
  assert.equal(b.gravarConversa('t1', K2), true, 'o /clear troca');
  assert.equal(b.obterConversa('t1'), K2);
  for (const ruim of ['', 'abc', `${K1} `, '--resume', '11111111-1111-4111-8111-11111111111g']) assert.equal(b.gravarConversa('t1', ruim), false, ruim);
  assert.equal(b.obterConversa('t1'), K2, 'código fora do formato é ignorado');
  assert.equal(b.gravarConversa('t1', null), true);
  assert.equal(b.obterConversa('t1'), null);
  assert.equal(b.gravarConversa('nao-existe', K1), false);
  assert.equal(b.obterConversa('nao-existe'), null);
  b.fechar();
});

test('limparAoAbrir: saem os comuns, o Codex e as outras CLIs, e as abas do Claude sem conversa (ou com uma fora do formato)', (t) => {
  const arq = arquivoTemp(t);
  const b = new Banco(arq);
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  const q = b.adicionarProjeto('C:\\dev\\y', 2);
  const novo = (id: string, tipo: TipoCli, n: number, conversa: string | null, projetoId = p.id): void => {
    b.criarTerminal({ id, projetoId, tipo, titulo: `${n} · x` }, n);
    if (conversa) b.gravarConversa(id, conversa);
  };
  novo('c1', 'claude', 1, K1);
  novo('c2', 'claude', 2, null);
  novo('x1', 'codex', 3, K2);
  novo('g1', 'gemini', 4, null);
  novo('m1', 'comum', 5, null);
  novo('ruim', 'claude', 6, null);
  novo('c3', 'claude', 7, K2, q.id);
  b.gravarEvento({ tipo: 'terminal.estado', terminalId: 'm1', estado: 'ocioso', ts: 1 });
  b.fechar();
  const cru = new DatabaseSync(arq);
  cru.prepare('UPDATE terminais SET conversa = ? WHERE id = ?').run('x; del', 'ruim'); // gravado por fora do app
  cru.close();
  const c = new Banco(arq);
  assert.equal(c.obterConversa('ruim'), null, 'fora do formato, nunca chega a quem pergunta');
  assert.equal(c.limparAoAbrir(), 5);
  assert.deepEqual(c.listarTerminais(p.id).map((x) => x.id), ['c1']);
  assert.deepEqual(c.listarTerminais(q.id).map((x) => x.id), ['c3']);
  assert.deepEqual(c.listarEventos('m1'), [], 'os eventos saem junto');
  assert.equal(c.limparAoAbrir(), 0);
  c.fechar();
});

test('substituirTerminal: a linha nova toma o lugar da antiga (projeto, tipo, título e posição), sem conversa e sem nome', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  // mesmo criado_em nas três: a posição vem do rowid e a linha nova precisa ficar onde a antiga estava
  b.criarTerminal({ id: 'a', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' }, 7);
  b.criarTerminal({ id: 'b', projetoId: p.id, tipo: 'claude', titulo: '2 · Claude Code', conta: K2 }, 7);
  b.criarTerminal({ id: 'c', projetoId: p.id, tipo: 'claude', titulo: '3 · Claude Code' }, 7);
  b.gravarConversa('b', K1);
  b.renomearTerminal('b', 'Conversa velha');
  b.gravarEvento({ tipo: 'terminal.estado', terminalId: 'b', estado: 'encerrado', ts: 1 });
  assert.deepEqual(b.substituirTerminal('b', 'b2'), { id: 'b2', projetoId: p.id, tipo: 'claude', titulo: '2 · Claude Code', criadoEm: 7, nome: null, conta: K2 });
  assert.deepEqual(b.listarTerminais(p.id).map((x) => x.id), ['a', 'b2', 'c']);
  assert.equal(b.obterTerminal('b'), null);
  assert.equal(b.obterTerminal('b2')?.nome, null);
  assert.equal(b.obterConversa('b2'), null);
  assert.deepEqual(b.listarEventos('b'), []);
  assert.equal(b.substituirTerminal('nao-existe', 'z'), null);
  assert.equal(b.obterTerminal('z'), null);
  b.fechar();
});

test('substituirTerminal leva toda coluna da linha, menos id, nome e conversa', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('C:\\dev\\x', 1);
  b.criarTerminal({ id: 'a', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code', conta: K2 }, 3);
  b.gravarConversa('a', K1);
  const cru = (b as unknown as { db: DatabaseSync }).db;
  const antes = cru.prepare('SELECT * FROM terminais WHERE id = ?').get('a') as Record<string, unknown>;
  assert.ok(b.substituirTerminal('a', 'a2'));
  const depois = cru.prepare('SELECT * FROM terminais WHERE id = ?').get('a2') as Record<string, unknown>;
  for (const col of Object.keys(antes)) {
    if (col === 'id' || col === 'nome' || col === 'conversa') continue;
    assert.deepEqual(depois[col], antes[col], `coluna ${col}`);
  }
  assert.equal(depois['conversa'], null);
  b.fechar();
});
