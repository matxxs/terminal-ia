import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../src/renderer/', import.meta.url);
const ler = (n: string): string => readFileSync(new URL(n, dir), 'utf8');
const arquivos = readdirSync(dir).filter((f) => f.endsWith('.css'));

test('app.css não usa cores literais', () => {
  const css = ler('app.css');
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(css), false);
  assert.equal(/rgba?\(/i.test(css), false);
});

test('todo var(--x) de app.css está definido', () => {
  const app = ler('app.css');
  const definidos = new Set([...(ler('tokens.css') + app).matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
  const usados = [...app.matchAll(/var\((--[a-z0-9-]+)/gi)].map((m) => m[1]!);
  const faltando = usados.filter((u) => !definidos.has(u));
  assert.deepEqual(faltando, []);
});

test('nenhum font-size literal abaixo de 12px', () => {
  for (const f of arquivos) {
    for (const m of ler(f).matchAll(/font-size:\s*(\d+(\.\d+)?)px/g)) {
      assert.ok(Number(m[1]) >= 12, `${f}: ${m[0]}`);
    }
  }
});

test('tokens.css define as 13 cores de tema', () => {
  const t = ler('tokens.css');
  for (const c of ['fundo', 'painel', 'principal', 'borda', 'borda-campo', 'texto', 'suave', 'acento', 'acento-texto', 'sobre-acento', 'verde', 'amarelo', 'vermelho']) {
    assert.match(t, new RegExp(`--${c}\\s*:`), c);
  }
});
