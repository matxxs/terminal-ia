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

import { TEMAS } from '../src/shared/temas.ts';

test('escala --fs-* em px, todas >= 12px, --fs-xs = 12px', () => {
  const t = ler('tokens.css');
  assert.match(t, /--fs-xs:\s*12px/);
  const valores = [...t.matchAll(/--fs-[a-z]+:\s*([^;]+);/g)].map((m) => m[1]!.trim());
  assert.ok(valores.length >= 6);
  for (const v of valores) {
    const m = /^(\d+(\.\d+)?)px$/.exec(v);
    assert.ok(m && Number(m[1]) >= 12, v);
  }
});

const kebab = (s: string): string => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const CHAVES_COR = Object.keys(TEMAS[0]!).filter((k) => !['id', 'nome', 'escuro', 'autor'].includes(k));

test('cores de tokens.css iguais ao tema grafite', () => {
  const t = ler('tokens.css');
  assert.equal(CHAVES_COR.length, 13);
  for (const k of CHAVES_COR) {
    const m = new RegExp(`--${kebab(k)}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(t);
    assert.ok(m, k);
    assert.equal(m[1]!.toLowerCase(), (TEMAS[0] as unknown as Record<string, string>)[k], k);
  }
});

test('tema.ts cobre toda chave de cor de Tema', () => {
  const fonte = readFileSync(new URL('tema.ts', dir), 'utf8');
  for (const k of CHAVES_COR) assert.ok(fonte.includes(`['${k}', '--${kebab(k)}']`), k);
});
