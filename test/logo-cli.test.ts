import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('../src/renderer/', import.meta.url));
const css = readFileSync(join(raiz, 'app.css'), 'utf8');

function fontes(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? fontes(join(dir, e.name)) : e.name.endsWith('.ts') ? [readFileSync(join(dir, e.name), 'utf8')] : []);
}

// O SVG do Gemini declara 296x298 e a máscara (Codex, OpenCode) é um span vazio: sem largura, altura e
// display na classe passada a logoCli, o logo estoura o cartão ou some.
test('toda classe passada a logoCli tem largura, altura e display no app.css', () => {
  const classes = new Set<string>();
  for (const f of fontes(raiz)) for (const m of f.matchAll(/logoCli\([^,()]+,\s*'([a-z0-9-]+)'\)/g)) classes.add(m[1]!);
  assert.ok(classes.size >= 2, `só ${classes.size} uso(s) de logoCli encontrados`);
  for (const c of classes) {
    const regra = new RegExp(`(?:^|\\})\\s*\\.${c}\\s*\\{([^}]*)\\}`, 'm').exec(css);
    assert.ok(regra, `.${c} sem regra própria em app.css`);
    for (const p of ['display', 'width', 'height']) assert.match(regra[1]!, new RegExp(`(?:^|;)\\s*${p}:`), `.${c} sem ${p}`);
  }
});
