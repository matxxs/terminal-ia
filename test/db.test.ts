import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Banco, VERSAO_SCHEMA } from '../src/main/db.ts';

test('config usa padrão e persiste JSON', () => {
  const b = new Banco(':memory:');
  assert.equal(b.obterConfig('usuario.nome', ''), '');
  b.salvarConfig('usuario.nome', 'Ana Souza');
  assert.equal(b.obterConfig('usuario.nome', ''), 'Ana Souza');
  b.salvarConfig('tema', { id: 'grafite' });
  assert.deepEqual(b.obterConfig('tema', null), { id: 'grafite' });
});
test('projetos: upsert por caminho, nome da pasta, ordem por uso', () => {
  const b = new Banco(':memory:');
  const a = b.adicionarProjeto('C:\\dev\\api-pedidos', 100);
  b.adicionarProjeto('/home/x/app-mobile', 200);
  assert.equal(a.nome, 'api-pedidos');
  b.adicionarProjeto('C:\\dev\\api-pedidos', 300);
  const l = b.listarProjetos();
  assert.equal(l.length, 2);
  assert.equal(l[0]!.nome, 'api-pedidos');
  assert.equal(l[1]!.nome, 'app-mobile');
});
test('terminais e remoção em cascata', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' });
  assert.equal(b.listarTerminais(p.id).length, 1);
  b.gravarEvento({ tipo: 'terminal.estado', terminalId: 't1', estado: 'ocupado', ts: 5 });
  assert.equal(b.listarEventos('t1').length, 1);
  b.removerProjeto(p.id);
  assert.equal(b.listarTerminais(p.id).length, 0);
});
test('eventos voltam validados e na ordem', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'comum', titulo: 't' });
  b.gravarEvento({ tipo: 'agente.tokens', terminalId: 't1', entrada: 1, saida: 2, ts: 1 });
  b.gravarEvento({ tipo: 'agente.tokens', terminalId: 't1', entrada: 3, saida: 4, ts: 2 });
  const ev = b.listarEventos('t1');
  assert.deepEqual(ev.map((e) => e.ts), [1, 2]);
});
test('schema versionado', () => {
  const b = new Banco(':memory:');
  assert.equal(VERSAO_SCHEMA, 1);
  b.fechar();
});
