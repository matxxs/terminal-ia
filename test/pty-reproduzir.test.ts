import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GerenciadorPty } from '../src/main/pty-manager.ts';

// Sem spawn real: pasta inexistente faz criar() cair em falhar() (entrada fica no mapa, sem PTY).
const PASTA_INEXISTENTE = 'Z:/nao/existe/terminal-ia-v2-teste';

test('reproduzir de id desconhecido (app reaberto, PTY não existe mais) devolve estado encerrado', () => {
  const g = new GerenciadorPty(() => {}, () => {});
  assert.deepEqual(g.reproduzir('sumiu'), { dados: '', estado: 'encerrado' });
});

test('reproduzir de id conhecido devolve o último estado emitido, no mesmo instante que os dados', async () => {
  const eventos: string[] = [];
  const g = new GerenciadorPty((e) => { if (e.tipo === 'terminal.estado') eventos.push(e.estado); }, () => {});
  g.criar({ id: 'a', tipo: 'comum', cwd: PASTA_INEXISTENTE, cols: 80, rows: 24 });
  // Antes do primeiro evento o estado ainda não é conhecido: null, não 'encerrado'.
  assert.deepEqual(g.reproduzir('a'), { dados: '', estado: null });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(eventos, ['indisponivel']);
  assert.deepEqual(g.reproduzir('a'), { dados: '', estado: 'indisponivel' });
  g.fechar('a');
  assert.deepEqual(g.reproduzir('a'), { dados: '', estado: 'encerrado' });
  g.encerrarTodos();
});

test('estado: o mesmo de reproduzir, sem trazer a saída guardada (remover a pasta pergunta só quantos estão trabalhando)', async () => {
  const g = new GerenciadorPty(() => {}, () => {});
  assert.equal(g.estado('sumiu'), 'encerrado');
  g.criar({ id: 'a', tipo: 'comum', cwd: PASTA_INEXISTENTE, cols: 80, rows: 24 });
  assert.equal(g.estado('a'), null);
  await new Promise((r) => setImmediate(r));
  assert.equal(g.estado('a'), 'indisponivel');
  assert.equal(g.estado('a'), g.reproduzir('a').estado);
  g.fechar('a');
  assert.equal(g.estado('a'), 'encerrado');
  g.encerrarTodos();
});
