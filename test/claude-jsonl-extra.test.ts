import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretarLinha } from '../src/main/leitores/claude-jsonl.ts';

const asst = (content: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: 'assistant', message: { content }, ...extra });

test('JSON que não é objeto', () => {
  for (const l of ['null', '[]', '5', '"x"']) assert.deepEqual(interpretarLinha(l, 't'), []);
});
test('content que não é array', () => {
  assert.deepEqual(interpretarLinha(asst('texto'), 't'), []);
  assert.deepEqual(interpretarLinha(asst({ a: 1 }), 't'), []);
});
test('Task sem id não emite agente.iniciou', () => {
  assert.deepEqual(interpretarLinha(asst([{ type: 'tool_use', name: 'Task', input: { description: 'x' } }]), 't'), []);
});
test('nome Agent e fallback de descrição', () => {
  const e = interpretarLinha(asst([{ type: 'tool_use', id: 'a1', name: 'Agent', input: { subagent_type: 'explorador' } }]), 't');
  assert.equal(e.length, 1);
  assert.ok(e[0]!.tipo === 'agente.iniciou' && e[0]!.descricao === 'explorador');
  const v = interpretarLinha(asst([{ type: 'tool_use', id: 'a2', name: 'Task', input: {} }]), 't');
  assert.ok(v[0]!.tipo === 'agente.iniciou' && v[0]!.descricao === '');
});
test('Write, MultiEdit e NotebookEdit alteram arquivo', () => {
  for (const name of ['Write', 'MultiEdit', 'NotebookEdit']) {
    const e = interpretarLinha(asst([{ type: 'tool_use', id: 'x', name, input: { file_path: 'a/b.txt' } }]), 't');
    assert.ok(e.length === 1 && e[0]!.tipo === 'arquivo.alterado' && e[0]!.caminho === 'a/b.txt', name);
  }
});
test('fallbacks de ts', () => {
  const l = asst([{ type: 'tool_use', id: 'x', name: 'Edit', input: { file_path: 'f' } }]);
  assert.equal(interpretarLinha(l, 't', 777)[0]!.ts, 777);
  const antes = Date.now();
  const ts = interpretarLinha(l, 't')[0]!.ts;
  assert.ok(ts >= antes && ts <= Date.now());
  const ruim = asst([{ type: 'tool_use', id: 'x', name: 'Edit', input: { file_path: 'f' } }], { timestamp: 'lixo' });
  assert.equal(interpretarLinha(ruim, 't', 5)[0]!.ts, 5);
});
