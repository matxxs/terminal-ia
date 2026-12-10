import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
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

const NUM = String.raw`(\d*\.?\d+)`; // 12, 9.5 e .5
const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/;
// Linha que escreve estilo inline: atributo style, cssText, setAttribute('style'), style.<prop> = e setProperty.
const ESTILO = /\bstyle\s*=(?!=)|\.cssText\b|setAttribute\(\s*['"]style['"]|\.style\.[a-zA-Z]+\s*=(?!=)|\.style\.setProperty\(/;

// Devolve as violações encontradas em um texto-fonte do renderer.
export function escanear(fonte: string): string[] {
  const r: string[] = [];
  const abaixo = (rotulo: string, re: RegExp): void => {
    for (const m of fonte.matchAll(re)) if (Number(m[1]) < 12) r.push(`${rotulo} abaixo de 12px: ${m[0]}`);
  };
  abaixo('font-size', new RegExp(String.raw`font-size\s*:\s*${NUM}px`, 'g'));
  abaixo('fontSize', new RegExp(String.raw`fontSize\s*[=:]\s*['"\x60]${NUM}px`, 'g'));
  // fontSize numérico (opção do xterm, em px): 13 é permitido, abaixo de 12 não
  abaixo('fontSize numérico', new RegExp(String.raw`fontSize\s*[=:]\s*${NUM}(?![\d.]|px)`, 'g'));
  // shorthand: font: 600 11px Inter / style.font = '11px ...'
  abaixo('font', new RegExp(String.raw`\bfont\s*[=:]\s*['"\x60]?[^;'"\x60\n]*?${NUM}px`, 'g'));
  for (const linha of fonte.split('\n')) {
    if (ESTILO.test(linha) && HEX.test(linha)) r.push(`cor hex em estilo inline: ${linha.trim()}`);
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
  // tamanho sem zero à esquerda, shorthand font e fontSize numérico (opção do xterm)
  assert.equal(escanear('el.style.cssText = "font-size: .5px"').length, 1);
  assert.equal(escanear(`x.style.font = '600 11px Inter'`).length, 1);
  assert.equal(escanear('h`<b style="font: 10px/1.2 Inter">`').length, 1);
  assert.equal(escanear('new Terminal({ fontSize: 10 })').length, 1);
  assert.equal(escanear('opcoes.fontSize = 11.5;').length, 1);
  // hex de 4 e 8 dígitos e atribuição direta a style.<prop>
  assert.equal(escanear(`e.style.cssText = 'color:#abcd'`).length, 1);
  assert.equal(escanear(`e.style.cssText = 'color:#aabbccdd'`).length, 1);
  assert.equal(escanear(`el.style.color = '#ff0000'`).length, 1);
  assert.equal(escanear(`el.style.backgroundColor = "#123"`).length, 1);
  assert.equal(escanear(`el.style.setProperty('color', '#fff')`).length, 1);
});

test('o escaneador aceita amostras boas', () => {
  assert.deepEqual(escanear('el.style.cssText = "font-size: 12px"'), []);
  assert.deepEqual(escanear(`x.style.fontSize = '14px'`), []);
  assert.deepEqual(escanear('h`<b style="color:var(--texto)">`'), []);
  assert.deepEqual(escanear(`const cor = '#fff'; fontSize: 13`), []);
  assert.deepEqual(escanear('new Terminal({ fontSize: 13, fontFamily: x })'), []);
  assert.deepEqual(escanear(`x.style.font = '600 12px Inter'`), []);
  assert.deepEqual(escanear('el.style.font = "inherit"'), []);
  assert.deepEqual(escanear(`el.style.color = 'var(--texto)'`), []);
  assert.deepEqual(escanear('li.style.setProperty(`--t-${k}`, t[k] as string)'), []);
  assert.deepEqual(escanear(`if (a.style.display === 'none') x = '#ancora'`), []);
});

test('nenhum arquivo do renderer tem fonte pequena ou cor hex inline', () => {
  const arquivos = listarTs(fileURLToPath(raiz));
  assert.ok(arquivos.length >= 10, `só ${arquivos.length} arquivos .ts achados em src/renderer: o scan não está olhando a pasta certa`);
  const achados: string[] = [];
  for (const arq of arquivos) {
    if (basename(arq) === 'tema.ts') continue; // aplica as cores do tema nos tokens: hex vem dos dados, não do código
    for (const a of escanear(readFileSync(arq, 'utf8'))) achados.push(`${relative(process.cwd(), arq)}: ${a}`);
  }
  assert.deepEqual(achados, []);
});
