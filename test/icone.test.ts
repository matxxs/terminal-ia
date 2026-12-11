// Ícone ">_" do app: o que scripts/gerar-icone.mjs (npm run icone) gera e onde o app o usa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { gerarArquivos, traco } from '../scripts/gerar-icone.mjs';

const raiz = new URL('../', import.meta.url);
const arquivos = gerarArquivos();
const ASSINATURA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Largura e altura de um PNG, do bloco IHDR. */
function medidas(png: Buffer): [number, number] {
  assert.deepEqual([...png.subarray(0, 8)], ASSINATURA_PNG);
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

/** As imagens de um .ico, na ordem do diretório dele. */
function lerIco(ico: Buffer): { tamanho: number; dados: Buffer }[] {
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2)], [0, 1]);
  return Array.from({ length: ico.readUInt16LE(4) }, (_v, i) => {
    const o = 6 + i * 16;
    const tamanho = ico[o]! || 256;
    assert.equal(ico[o + 1]! || 256, tamanho);
    const [bytes, inicio] = [ico.readUInt32LE(o + 8), ico.readUInt32LE(o + 12)];
    assert.ok(inicio >= 6 + 16 * ico.readUInt16LE(4) && inicio + bytes <= ico.length, `${tamanho}: fora do arquivo`);
    return { tamanho, dados: ico.subarray(inicio, inicio + bytes) };
  });
}

/** Cabeçalho e pixels de um PNG deste gerador: compara o desenho, não os bytes do zlib (que mudam com a versão do Node). */
function conteudoPng(png: Buffer): Buffer {
  medidas(png);
  const partes: Buffer[] = [];
  for (let o = 8; o < png.length; o += 12 + png.readUInt32BE(o)) {
    if (png.toString('ascii', o + 4, o + 8) === 'IDAT') partes.push(png.subarray(o + 8, o + 8 + png.readUInt32BE(o)));
  }
  return Buffer.concat([png.subarray(8, 33), inflateSync(Buffer.concat(partes))]);
}
const conteudo = (nome: string, dados: Buffer): Buffer => (nome.endsWith('.png') ? conteudoPng(dados)
  : Buffer.concat([dados.subarray(0, 6), ...lerIco(dados).map((e) => (e.tamanho === 256 ? conteudoPng(e.dados) : e.dados))]));

test('npm run icone gera os três arquivos, e os do repositório são os que ele gera hoje', () => {
  assert.deepEqual(Object.keys(arquivos).sort(), ['assets/tray.png', 'build/icon.ico', 'build/icon.png']);
  // A janela usa o .ico (com o desenho de 16 px), não um PNG reduzido.
  assert.equal(existsSync(new URL('assets/icone.png', raiz)), false);
  for (const [nome, dados] of Object.entries(arquivos)) {
    assert.ok(conteudo(nome, readFileSync(new URL(nome, raiz))).equals(conteudo(nome, dados)), `${nome} está diferente do gerado: rode npm run icone`);
  }
});

test('PNGs: o grande em 512 px e o da bandeja em 32', () => {
  assert.deepEqual(medidas(arquivos['build/icon.png']), [512, 512]);
  assert.deepEqual(medidas(arquivos['assets/tray.png']), [32, 32]);
});

test('icon.ico: 16, 24, 32, 48, 64, 128 e 256 px; o de 256 em PNG e os outros em bitmap de 32 bits', () => {
  const entradas = lerIco(arquivos['build/icon.ico']);
  assert.deepEqual(entradas.map((e) => e.tamanho), [16, 24, 32, 48, 64, 128, 256]);
  for (const { tamanho, dados } of entradas) {
    if (tamanho === 256) { assert.deepEqual(medidas(dados), [256, 256]); continue; }
    // BITMAPINFOHEADER: altura em dobro (cores e máscara), 32 bits; depois as cores e a máscara de 1 bit.
    assert.deepEqual([dados.readUInt32LE(0), dados.readInt32LE(4), dados.readInt32LE(8), dados.readUInt16LE(14)], [40, tamanho, tamanho * 2, 32], String(tamanho));
    assert.equal(dados.length, 40 + tamanho * tamanho * 4 + Math.ceil(tamanho / 32) * 4 * tamanho, String(tamanho));
  }
});

/** Pixels do bitmap de `tamanho` px com a cor do sinal (#6ea8fe) quase pura e opaca. */
function pixelsDoSinal(tamanho: number): number {
  const bmp = lerIco(arquivos['build/icon.ico']).find((e) => e.tamanho === tamanho)!.dados;
  let n = 0;
  for (let i = 0; i < tamanho * tamanho; i++) {
    const [b, g, r, a] = bmp.subarray(40 + i * 4, 44 + i * 4);
    if (a === 255 && Math.abs(r! - 0x6e) + Math.abs(g! - 0xa8) + Math.abs(b! - 0xfe) < 60) n++;
  }
  return n;
}

test('legível em 16 px: o traço é mais grosso que o do desenho grande só reduzido', () => {
  assert.ok(traco(16) >= 2, `traço em 16 px: ${traco(16)}`);
  assert.ok(traco(16) / 16 >= 1.5 * (traco(256) / 256), `${traco(16)} em 16 px, ${traco(256)} em 256 px`);
  assert.ok(pixelsDoSinal(16) >= 14, `pixels do sinal em 16 px: ${pixelsDoSinal(16)}`);
});

/** Onde está o sinal no bitmap de `tamanho` px, de cima para baixo (o BMP guarda as linhas de baixo para cima). */
function sinalPorPosicao(tamanho: number): { x: number; y: number }[] {
  const bmp = lerIco(arquivos['build/icon.ico']).find((e) => e.tamanho === tamanho)!.dados;
  const achados: { x: number; y: number }[] = [];
  for (let linha = 0; linha < tamanho; linha++) {
    for (let x = 0; x < tamanho; x++) {
      const [b, g, r, a] = bmp.subarray(40 + (linha * tamanho + x) * 4, 44 + (linha * tamanho + x) * 4);
      if (a === 255 && Math.abs(r! - 0x6e) + Math.abs(g! - 0xa8) + Math.abs(b! - 0xfe) < 60) achados.push({ x, y: tamanho - 1 - linha });
    }
  }
  return achados;
}

test('16 px de pé: o ">" à esquerda, com o braço de cima no alto, e o "_" embaixo, à direita', () => {
  const sinal = sinalPorPosicao(16);
  const metade = 8;
  const em = (f: (p: { x: number; y: number }) => boolean): number => sinal.filter(f).length;
  // ">": braço de cima no quadrante de cima à esquerda e o de baixo no de baixo à esquerda.
  assert.ok(em((p) => p.x < metade && p.y < metade) >= 4, JSON.stringify(sinal));
  assert.ok(em((p) => p.x < metade && p.y >= metade) >= 4, JSON.stringify(sinal));
  // "_": só na metade de baixo, do lado direito; nada no alto à direita (de cabeça para baixo, ele iria para lá).
  assert.ok(em((p) => p.x >= metade + 1 && p.y >= metade) >= 2, JSON.stringify(sinal));
  assert.equal(em((p) => p.x >= metade + 1 && p.y < metade), 0, JSON.stringify(sinal));
  // O "_" fica abaixo do vértice do ">" (no meio da altura).
  const yDoTraco = sinal.filter((p) => p.x >= metade + 1).map((p) => p.y);
  assert.ok(Math.min(...yDoTraco) > metade, JSON.stringify(yDoTraco));
});

test('a janela usa o .ico de vários tamanhos (o do exe no app instalado, o de build/ no npm start) e a bandeja o tray.png', () => {
  assert.match(readFileSync(new URL('src/main/identidade.ts', raiz), 'utf8'), /path\.join\(pastaMain, '\.\.', '\.\.', 'build', 'icon\.ico'\)/);
  assert.doesNotMatch(readFileSync(new URL('src/main/main.ts', raiz), 'utf8'), /icone\.png/);
  assert.match(readFileSync(new URL('src/main/bandeja.ts', raiz), 'utf8'), /'\.\.\/renderer\/assets\/tray\.png'/);
});
