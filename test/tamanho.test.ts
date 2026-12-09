import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limitarTamanho } from '../src/shared/tamanho.ts';

test('limitarTamanho limita e rejeita valores inválidos', () => {
  assert.deepEqual(limitarTamanho(80, 24), { cols: 80, rows: 24 });
  assert.deepEqual(limitarTamanho(99999, 1e9), { cols: 1000, rows: 500 });
  assert.deepEqual(limitarTamanho(0, -5), { cols: 1, rows: 1 });
  assert.deepEqual(limitarTamanho(80.6, 24.2), { cols: 81, rows: 24 });
  assert.equal(limitarTamanho(NaN, 24), null);
  assert.equal(limitarTamanho(80, Infinity), null);
  assert.equal(limitarTamanho('80', 24), null);
});
