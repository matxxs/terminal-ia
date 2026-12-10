import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('renderer e preload nunca montam HTML a partir de texto', () => {
  for (const pasta of ['renderer', 'preload']) {
    const raiz = fileURLToPath(new URL(`../src/${pasta}/`, import.meta.url));
    const arquivos = readdirSync(raiz, { recursive: true, encoding: 'utf8' }).filter((f) => /\.c?ts$/.test(f));
    assert.ok(arquivos.length > 0, pasta);
    for (const f of arquivos) assert.doesNotMatch(readFileSync(raiz + f, 'utf8'), /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, f);
  }
});
