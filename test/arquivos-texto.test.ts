import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constants, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LIMITE_BYTES, LIMITE_LINHAS } from '../src/shared/arquivos.ts';
import { decodificar, ehBinario, lerComeco, separarLinhas, textoDeBytes } from '../src/main/arquivos/texto.ts';

const bytes = (...b: number[]): Uint8Array => Uint8Array.from(b);
const utf8 = (t: string): Uint8Array => new TextEncoder().encode(t);
/** "Ação válida" em Windows-1252: ç = E7, ã = E3, á = E1. */
const CP1252 = bytes(0x41, 0xe7, 0xe3, 0x6f, 0x20, 0x76, 0xe1, 0x6c, 0x69, 0x64, 0x61);

test('formato: UTF-8, UTF-8 com BOM (sem o BOM no texto) e Windows-1252', () => {
  assert.deepEqual(decodificar(utf8('Ação válida')), { texto: 'Ação válida', codificacao: 'UTF-8' });
  assert.deepEqual(decodificar(bytes(0xef, 0xbb, 0xbf, ...utf8('Ação'))), { texto: 'Ação', codificacao: 'UTF-8 com BOM' });
  assert.deepEqual(decodificar(CP1252), { texto: 'Ação válida', codificacao: 'Windows-1252' });
  // os caracteres que o Windows-1252 tem e o Latin-1 não: aspas curvas, travessão, euro
  assert.deepEqual(decodificar(bytes(0x93, 0x6f, 0x6b, 0x94, 0x20, 0x96, 0x20, 0x80)), { texto: '“ok” – €', codificacao: 'Windows-1252' });
  assert.deepEqual(decodificar(utf8('só ASCII')), { texto: 'só ASCII', codificacao: 'UTF-8' });
});

test('formato: só bytes abaixo de 0x80 (e sem BOM) é ASCII, que ainda não diz se o arquivo é Windows-1252 ou UTF-8', () => {
  assert.deepEqual(decodificar(utf8('unit uPedido;\r\nend.\r\n')), { texto: 'unit uPedido;\r\nend.\r\n', codificacao: 'ASCII' });
  assert.deepEqual(decodificar(bytes()), { texto: '', codificacao: 'ASCII' });
  assert.deepEqual(decodificar(bytes(0xef, 0xbb, 0xbf, 0x61)), { texto: 'a', codificacao: 'UTF-8 com BOM' }, 'com BOM não é ASCII');
  assert.deepEqual(decodificar(bytes(0x61, 0x7f)), { texto: 'a\x7f', codificacao: 'ASCII' });
  assert.deepEqual(decodificar(bytes(0x61, 0x80)), { texto: 'a€', codificacao: 'Windows-1252' });
});

test('o último byte de um arquivo Windows-1252 não some (nada de UTF-8 incompleto)', () => {
  assert.deepEqual(decodificar(bytes(0x63, 0x61, 0x66, 0xe9)), { texto: 'café', codificacao: 'Windows-1252' });
});

test('binário: um byte 0 no primeiro bloco; UTF-8 com acentos não é binário', () => {
  assert.equal(ehBinario(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00)), true);
  assert.equal(ehBinario(utf8('unit uPedido; // ação')), false);
  const longe = new Uint8Array(9000).fill(0x41);
  longe[8500] = 0;
  assert.equal(ehBinario(longe), false, 'o 0 depois do primeiro bloco não conta');
  assert.deepEqual(textoDeBytes(bytes(0x4d, 0x5a, 0x90, 0x00, 0x03), 5), { tipo: 'binario', bytesTotal: 5 });
});

/** UTF-16 com BOM, como o Bloco de Notas e o PowerShell gravam: little-endian (FF FE) ou big-endian (FE FF). */
function utf16(t: string, ordem: 'le' | 'be'): Uint8Array {
  const r = new Uint8Array(2 + t.length * 2);
  r.set(ordem === 'le' ? [0xff, 0xfe] : [0xfe, 0xff]);
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    r.set(ordem === 'le' ? [c & 0xff, c >> 8] : [c >> 8, c & 0xff], 2 + i * 2);
  }
  return r;
}

test('UTF-16 com BOM (LE e BE) é texto, não binário: acentos certos, sem o BOM, e o rodapé diz "UTF-16"', () => {
  for (const ordem of ['le', 'be'] as const) {
    const b = utf16('unit Ação;\r\n// é €\r\n', ordem);
    assert.equal(ehBinario(b), false, ordem);
    assert.deepEqual(decodificar(b), { texto: 'unit Ação;\r\n// é €\r\n', codificacao: 'UTF-16' }, ordem);
    assert.deepEqual(textoDeBytes(b, b.length), { tipo: 'texto', texto: 'unit Ação;\r\n// é €\r\n', linhas: ['unit Ação;', '// é €'], codificacao: 'UTF-16', cortado: null }, ordem);
  }
  // sem BOM, os bytes 0 continuam dizendo que não é texto
  assert.equal(ehBinario(utf16('abc', 'le').subarray(2)), true);
});

test('UTF-16 grande: corta na última linha inteira (nunca no meio de um caractere) e conta os bytes de 2 em 2', () => {
  for (const ordem of ['le', 'be'] as const) {
    const inteiro = utf16('ação\ncafé\nmeio', ordem);
    const lidos = inteiro.subarray(0, inteiro.length - 3); // ímpar: termina no meio de um caractere
    const r = textoDeBytes(lidos, inteiro.length);
    assert.deepEqual(r, { tipo: 'texto', texto: 'ação\ncafé\n', linhas: ['ação', 'café'], codificacao: 'UTF-16', cortado: { bytesLidos: 2 + 10 * 2, bytesTotal: inteiro.length } }, ordem);
  }
  const muitas = utf16(Array.from({ length: LIMITE_LINHAS + 5 }, (_v, i) => `l${i}`).join('\n'), 'le');
  const r = textoDeBytes(muitas, muitas.length);
  assert.ok(r.tipo === 'texto' && r.linhas.length === LIMITE_LINHAS);
  const esperado = Array.from({ length: LIMITE_LINHAS }, (_v, i) => `l${i}\n`).join('').length;
  assert.deepEqual(r.cortado, { bytesLidos: 2 + esperado * 2, bytesTotal: muitas.length });
});

test('linhas: CRLF, LF e CR; a quebra do fim não conta', () => {
  assert.deepEqual(separarLinhas('a\r\nb\nc\rd\r\n'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(separarLinhas(''), []);
  assert.deepEqual(separarLinhas('\n'), ['']);
  assert.deepEqual(separarLinhas('a\n\n'), ['a', '']);
});

test('arquivo grande: corta na última linha inteira, sem partir um acento, e diz até onde foi', () => {
  const linha = 'ação ' + 'x'.repeat(95) + '\n';
  const tam = utf8(linha).length; // 103 bytes: ç e ã têm 2
  const inteiro = utf8(linha.repeat(12_000)); // 1,2 MB
  const lidos = inteiro.subarray(0, LIMITE_BYTES); // o que lerComeco devolve
  const r = textoDeBytes(lidos, inteiro.length);
  assert.equal(r.tipo, 'texto');
  if (r.tipo !== 'texto') return;
  assert.equal(r.codificacao, 'UTF-8');
  assert.equal(r.linhas.length, Math.floor(LIMITE_BYTES / tam));
  assert.ok(r.linhas.every((l) => l === linha.slice(0, -1)));
  assert.deepEqual(r.cortado, { bytesLidos: r.linhas.length * tam, bytesTotal: inteiro.length });
});

test('arquivo grande sem quebra de linha: o caractere partido no corte não muda o formato', () => {
  const inteiro = utf8('é'.repeat(LIMITE_BYTES)); // 2 bytes cada
  const lidos = inteiro.subarray(0, LIMITE_BYTES - 1); // termina no meio de um "é"
  const r = textoDeBytes(lidos, inteiro.length);
  assert.ok(r.tipo === 'texto' && r.codificacao === 'UTF-8' && r.cortado !== null);
});

test('arquivo com linhas demais: mostra as primeiras LIMITE_LINHAS', () => {
  const texto = Array.from({ length: LIMITE_LINHAS + 50 }, (_v, i) => `l${i}`).join('\r\n');
  const b = utf8(texto);
  const r = textoDeBytes(b, b.length);
  assert.ok(r.tipo === 'texto');
  if (r.tipo !== 'texto') return;
  assert.equal(r.linhas.length, LIMITE_LINHAS);
  assert.equal(r.linhas.at(-1), `l${LIMITE_LINHAS - 1}`);
  const esperado = utf8(Array.from({ length: LIMITE_LINHAS }, (_v, i) => `l${i}`).join('\r\n') + '\r\n').length;
  assert.deepEqual(r.cortado, { bytesLidos: esperado, bytesTotal: b.length });
});

test('lerComeco: o arquivo preso por um instante (o app gravando, com a alça exclusiva) é lido logo depois', { skip: process.platform !== 'win32' }, async () => {
  const pasta = mkdtempSync(path.join(tmpdir(), 'arquivos-texto '));
  try {
    const c = path.join(pasta, 'preso.txt');
    writeFileSync(c, 'abc');
    const preso = await open(c, constants.O_RDWR | 0x10000000); // UV_FS_O_EXLOCK: ninguém mais abre
    const solto = new Promise((r) => setTimeout(r, 80)).then(() => preso.close());
    try {
      const r = await lerComeco(c);
      assert.equal(Buffer.from(r!.bytes).toString(), 'abc');
    } finally { await solto; }
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});

test('lerComeco: só o começo de um arquivo grande, e uma pasta não é lida', async () => {
  const pasta = mkdtempSync(path.join(tmpdir(), 'arquivos-texto '));
  try {
    const grande = path.join(pasta, 'grande.txt');
    writeFileSync(grande, Buffer.alloc(LIMITE_BYTES + 5000, 0x61));
    const r = await lerComeco(grande);
    assert.deepEqual([r?.bytes.length, r?.total], [LIMITE_BYTES, LIMITE_BYTES + 5000]);
    assert.equal(await lerComeco(pasta), null);
    writeFileSync(path.join(pasta, 'vazio.txt'), '');
    const v = await lerComeco(path.join(pasta, 'vazio.txt'));
    assert.deepEqual([v?.bytes.length, v?.total], [0, 0]);
    assert.deepEqual(textoDeBytes(v!.bytes, 0), { tipo: 'texto', texto: '', linhas: [], codificacao: 'ASCII', cortado: null });
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});
