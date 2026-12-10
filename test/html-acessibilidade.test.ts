import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NOME_VISIVEL } from '../src/shared/marca.ts';

const html = readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');

test('título da janela é o nome visível do app (Terminal IA v2)', () => {
  assert.equal(NOME_VISIVEL, 'Terminal IA v2');
  assert.match(html, new RegExp(`<title>${NOME_VISIVEL}</title>`));
});

test('idioma e skip link', () => {
  assert.match(html, /<html[^>]*lang="pt-BR"/);
  assert.match(html, /<a[^>]*class="pular"[^>]*href="#principal"|<a[^>]*href="#principal"[^>]*class="pular"/);
});
test('marcos e regiões', () => {
  assert.match(html, /<main[^>]*id="principal"/);
  assert.match(html, /<aside[^>]*aria-label="[^"]+"/);
  assert.match(html, /role="status"/);
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /aria-labelledby="modal-titulo"/);
});
test('CSP sem script inline', () => {
  assert.match(html, /script-src 'self'(;|")/);
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/.test(html), false);
});
test('imagens com alt e botões com nome', () => {
  for (const m of html.matchAll(/<img\b[^>]*>/g)) assert.match(m[0], /\balt=/);
  for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const texto = m[2]!.replace(/<[^>]*>/g, '').trim();
    assert.ok(texto.length > 0 || /aria-label=/.test(m[1]!), m[0]);
  }
});

test('detalhes de marcos e modal', () => {
  assert.match(html, /<main[^>]*tabindex="-1"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /<div id="modal-fundo" hidden>/);
  assert.match(html, /id="modal-titulo"/);
});
