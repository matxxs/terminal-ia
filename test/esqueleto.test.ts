import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('build gera main, preload e renderer', async () => {
  const { construir } = await import('../scripts/build.mjs');
  await construir();
  for (const f of ['dist/main/main.cjs', 'dist/preload/preload.cjs', 'dist/renderer/app.js', 'dist/renderer/index.html']) {
    assert.ok(existsSync(f), f);
  }
  assert.equal(readFileSync('dist/main/hook.cjs', 'utf8'), readFileSync('src/main/subagentes/hook.cjs', 'utf8'));
});
