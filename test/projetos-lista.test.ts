import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mesclarProjeto } from '../src/renderer/projetos-lista.ts';

const p = (id: number, nome: string, ultimoUso = 0) => ({ id, caminho: 'C:/' + nome, nome, ultimoUso });

test('id existente é substituído e vai para o início', () => {
  const r = mesclarProjeto([p(1, 'a'), p(2, 'b'), p(3, 'c')], p(2, 'b', 9));
  assert.deepEqual(r.map((x) => x.id), [2, 1, 3]);
  assert.equal(r[0]!.ultimoUso, 9);
});
test('id novo é inserido no início', () => {
  const r = mesclarProjeto([p(1, 'a')], p(5, 'e'));
  assert.deepEqual(r.map((x) => x.id), [5, 1]);
});
