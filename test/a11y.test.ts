import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indiceDaTecla, destinoDoTab } from '../src/renderer/a11y.ts';

test('indiceDaTecla', () => {
  assert.equal(indiceDaTecla('ArrowRight', 2, 3), 0);
  assert.equal(indiceDaTecla('ArrowDown', 0, 3), 1);
  assert.equal(indiceDaTecla('ArrowLeft', 0, 3), 2);
  assert.equal(indiceDaTecla('ArrowUp', 1, 3), 0);
  assert.equal(indiceDaTecla('Home', 2, 3), 0);
  assert.equal(indiceDaTecla('End', 0, 3), 2);
  assert.equal(indiceDaTecla('a', 0, 3), null);
  assert.equal(indiceDaTecla('Home', 0, 0), null);
});
test('destinoDoTab', () => {
  const l = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(destinoDoTab(l, l[2], false), 0);
  assert.equal(destinoDoTab(l, l[0], true), 2);
  assert.equal(destinoDoTab(l, l[0], false), 1);
  assert.equal(destinoDoTab(l, l[1], true), 0);
  assert.equal(destinoDoTab(l, { id: 'x' }, false), 0);
  assert.equal(destinoDoTab(l, null, true), 2);
});

test('destinoDoTab com lista vazia devolve -1', () => {
  assert.equal(destinoDoTab([], null, false), -1);
  assert.equal(destinoDoTab([], null, true), -1);
});
