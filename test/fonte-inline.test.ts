import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = new URL('../src/renderer/', import.meta.url);

export function listarTs(dir: string): string[] {
  const r: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) r.push(...listarTs(p));
    else if (e.name.endsWith('.ts')) r.push(p);
  }
  return r;
}

// Devolve as violações encontradas em um texto-fonte do renderer.
export function escanear(fonte: string): string[] {
  const r: string[] = [];
  for (const m of fonte.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/g)) {
    if (Number(m[1]) < 12) r.push(`font-size abaixo de 12px: ${m[0]}`);
  }
  for (const m of fonte.matchAll(/fontSize\s*[=:]\s*['"`](\d+(?:\.\d+)?)px/g)) {
    if (Number(m[1]) < 12) r.push(`fontSize abaixo de 12px: ${m[0]}`);
  }
  for (const linha of fonte.split('\n')) {
    const estilo = /\bstyle\s*=|\.cssText\b|setAttribute\(\s*['"]style['"]/.test(linha);
    if (estilo && /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b/.test(linha)) r.push(`cor hex em estilo inline: ${linha.trim()}`);
  }
  return r;
}

test('o escaneador acusa amostras ruins', () => {
  assert.equal(escanear('el.style.cssText = "font-size: 11px"').length, 1);
  assert.equal(escanear(`x.style.fontSize = '10px'`).length, 1);
  assert.equal(escanear('h`<b style="font-size:9.5px">`').length, 1);
  assert.equal(escanear('h`<b style="color:#fff">`').length, 1);
  assert.equal(escanear(`e.style.cssText = 'background:#1e1f23'`).length, 1);
  assert.equal(escanear(`e.setAttribute('style', 'color: #abc')`).length, 1);
});

test('o escaneador aceita amostras boas', () => {
  assert.deepEqual(escanear('el.style.cssText = "font-size: 12px"'), []);
  assert.deepEqual(escanear(`x.style.fontSize = '14px'`), []);
  assert.deepEqual(escanear('h`<b style="color:var(--texto)">`'), []);
  assert.deepEqual(escanear(`const cor = '#fff'; fontSize: 13`), []);
});

test('nenhum arquivo do renderer tem fonte pequena ou cor hex inline', () => {
  const achados: string[] = [];
  for (const arq of listarTs(fileURLToPath(raiz))) {
    if (arq.endsWith('tema.ts')) continue;
    for (const a of escanear(readFileSync(arq, 'utf8'))) achados.push(`${relative(process.cwd(), arq)}: ${a}`);
  }
  assert.deepEqual(achados, []);
});
