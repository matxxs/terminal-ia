import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codificar, invalidoPara, mensagemDoInvalido, quebraDoTexto } from '../src/shared/codificar.ts';

const bytes = (...b: number[]): Uint8Array => Uint8Array.from(b);

test('Windows-1252: os 256 bytes voltam iguais depois de lidos (TextDecoder) e gravados (o codificador do app)', () => {
  const todos = Uint8Array.from({ length: 256 }, (_v, i) => i);
  const texto = new TextDecoder('windows-1252').decode(todos);
  const r = codificar(texto, 'windows-1252');
  assert.ok(r.ok);
  assert.deepEqual([...r.bytes], [...todos]);
});

test('Windows-1252: € e aspas curvas cabem; emoji, ideograma e os códigos C1 que viram outro caractere não cabem', () => {
  const ok = codificar('€ “ok” – ação', 'windows-1252');
  assert.ok(ok.ok);
  assert.deepEqual([...ok.bytes], [0x80, 0x20, 0x93, 0x6f, 0x6b, 0x94, 0x20, 0x96, 0x20, 0x61, 0xe7, 0xe3, 0x6f]);
  for (const [texto, indice] of [['ab😀', 2], ['x中', 1], ['\u0080', 0], ['a\u0092', 1], ['Ā', 0]] as const) {
    assert.deepEqual(codificar(texto, 'windows-1252'), { ok: false, indice }, texto);
  }
  // os 5 bytes que o Windows-1252 não usa voltam como o próprio código: gravar o que foi lido dá o mesmo byte
  for (const c of [0x81, 0x8d, 0x8f, 0x90, 0x9d]) assert.deepEqual(codificar(String.fromCharCode(c), 'windows-1252'), { ok: true, bytes: bytes(c) });
});

test('UTF-8 com e sem BOM e UTF-16 com BOM nas duas ordens; metade de um par substituto não grava', () => {
  assert.deepEqual(codificar('aç', 'utf-8'), { ok: true, bytes: bytes(0x61, 0xc3, 0xa7) });
  assert.deepEqual(codificar('aç', 'utf-8-bom'), { ok: true, bytes: bytes(0xef, 0xbb, 0xbf, 0x61, 0xc3, 0xa7) });
  assert.deepEqual(codificar('a😀', 'utf-16le'), { ok: true, bytes: bytes(0xff, 0xfe, 0x61, 0, 0x3d, 0xd8, 0x00, 0xde) });
  assert.deepEqual(codificar('a😀', 'utf-16be'), { ok: true, bytes: bytes(0xfe, 0xff, 0, 0x61, 0xd8, 0x3d, 0xde, 0x00) });
  for (const f of ['utf-8', 'utf-8-bom', 'utf-16le', 'utf-16be'] as const) {
    assert.deepEqual(codificar('ok\ud800!', f), { ok: false, indice: 2 }, f);
    assert.deepEqual(codificar('\udc00', f), { ok: false, indice: 0 }, f);
  }
});

test('o primeiro caractere que não grava, com linha e coluna, e a mensagem que a tela mostra', () => {
  assert.equal(invalidoPara('tudo certo\nação', 'Windows-1252'), null);
  assert.deepEqual(invalidoPara('linha 1\nvalor 😀 aqui', 'Windows-1252'), { caractere: '😀', linha: 2, coluna: 7 });
  assert.equal(invalidoPara('😀', 'UTF-8'), null);
  assert.deepEqual(invalidoPara('a\n\nb\ud800', 'UTF-16'), { caractere: '\ud800', linha: 3, coluna: 2 });
  assert.equal(mensagemDoInvalido({ caractere: '😀', linha: 2, coluna: 7 }, 'Windows-1252'),
    'O caractere “😀” (linha 2) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.');
  assert.equal(mensagemDoInvalido({ caractere: '\ud800', linha: 3, coluna: 2 }, 'UTF-8'), 'Há um caractere inválido na linha 3. Troque-o para salvar.');
});

test('a quebra de linha que o arquivo usa: a que aparece mais; sem quebra, nenhuma', () => {
  assert.equal(quebraDoTexto('a\r\nb\r\nc\n'), 'CRLF');
  assert.equal(quebraDoTexto('a\nb\n'), 'LF');
  assert.equal(quebraDoTexto('a\rb\r'), 'CR');
  assert.equal(quebraDoTexto('uma linha só'), null);
});
