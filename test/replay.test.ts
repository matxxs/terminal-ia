import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aparar } from '../src/main/replay.ts';

test('aparar não corta abaixo de 2x o limite', () => {
  const b = 'x'.repeat(150);
  assert.equal(aparar(b, 100), b);
});
test('aparar corta em fronteira de linha', () => {
  const b = ('linha\n').repeat(100);
  const r = aparar(b, 100);
  assert.ok(r.length <= 110 && r.length >= 90);
  assert.ok(r.startsWith('linha\n'));
});
test('aparar sem quebra de linha começa em ESC ou não parte surrogate', () => {
  const b = 'a'.repeat(200) + '\x1b[31mvermelho' + 'b'.repeat(50);
  assert.ok(aparar(b, 100).startsWith('\x1b[31m'));
  const s = '😀'.repeat(150);
  const r = aparar(s, 100);
  assert.ok(!/^[\udc00-\udfff]/.test(r));
});
