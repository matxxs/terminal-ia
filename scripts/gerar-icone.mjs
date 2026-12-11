// npm run icone: gera o ícone do app sem dependências. O desenho é o do Terminal IA 0.1: o sinal ">_" em #6ea8fe sobre
// um quadrado escuro de cantos arredondados, com borda discreta. Arquivos:
//   build/icon.ico    16, 24, 32, 48, 64, 128 e 256 px (exe, instalador, desinstalador, atalhos e portátil);
//   build/icon.png    512 px;
//   assets/icone.png  256 px, o da janela e da barra de tarefas;
//   assets/tray.png   32 px, o da bandeja (que o Windows mostra com 16 px).
// Nos tamanhos pequenos o traço engrossa em vez de só diminuir, para o ">_" se ler em 16 px.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TAMANHOS_ICO = [16, 24, 32, 48, 64, 128, 256];

const FUNDO = [0x12, 0x14, 0x1a];
const BORDA = [0x24, 0x29, 0x35];
const SINAL = [0x6e, 0xa8, 0xfe];

// Medidas em fração do lado, tiradas do ícone do Terminal IA 0.1 (256 px).
const MARGEM = 0.0215;
const RAIO = 0.1875;
const GRANDE = { chevron: [[0.3027, 0.3262], [0.5137, 0.5], [0.3027, 0.6738]], sublinhado: [[0.584, 0.67], [0.74, 0.67]] };
// Em 16 px, com o traço mais grosso: o ">" um pouco mais estreito e o "_" mais para a direita, para não se encostarem.
const PEQUENO = { chevron: [[0.27, 0.3], [0.5, 0.5], [0.27, 0.7]], sublinhado: [[0.64, 0.7], [0.78, 0.7]] };

/** Espessura do traço em px: 8,2% do lado no desenho grande; nos pequenos, mais grosso que isso (2,2 px em 16). */
export function traco(tamanho) {
  return Math.max(0.082 * tamanho, 1.4 + 0.05 * tamanho);
}

/** Distância (px) do ponto à borda de um quadrado de cantos arredondados centrado em `c`; negativa por dentro. */
function distCaixa(x, y, c, meio, raio) {
  const qx = Math.abs(x - c) - (meio - raio);
  const qy = Math.abs(y - c) - (meio - raio);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - raio;
}

/** Distância (px) do ponto ao segmento a–b. */
function distSegmento(x, y, [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** Quanto do pixel a forma cobre, pela distância à borda dela (antisserrilhado). */
const cobertura = (d) => Math.min(1, Math.max(0, 0.5 - d));
const misturar = (a, b, p) => a.map((v, i) => v + (b[i] - v) * p);

/** Quanto o desenho é o de 16 px (1) ou o grande (0): de 16 a 48 px vai de um ao outro. */
export function pequeno(tamanho) {
  return Math.min(1, Math.max(0, (48 - tamanho) / 32));
}

/**
 * Pixels RGBA (de cima para baixo) do ícone com `tamanho` px de lado. `espessura` (px) e `p` (ver pequeno) mudam só
 * para a bandeja, que tem 32 px mas aparece com 16.
 */
export function desenhar(tamanho, espessura = traco(tamanho), p = pequeno(tamanho)) {
  const s = tamanho;
  const meio = s / 2 - MARGEM * s;
  const borda = Math.max(0.0175 * s, 1);
  const pt = (g, i) => [0, 1].map((k) => (GRANDE[g][i][k] + (PEQUENO[g][i][k] - GRANDE[g][i][k]) * p) * s);
  const chevron = [0, 1, 2].map((i) => pt('chevron', i));
  const sublinhado = [0, 1].map((i) => pt('sublinhado', i));
  const rgba = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const fora = distCaixa(px, py, s / 2, meio, RAIO * s);
      const alfa = cobertura(fora);
      if (alfa === 0) continue;
      const dentro = cobertura(distCaixa(px, py, s / 2, meio - borda, RAIO * s - borda));
      const sinal = cobertura(Math.min(
        distSegmento(px, py, chevron[0], chevron[1]), distSegmento(px, py, chevron[1], chevron[2]),
        distSegmento(px, py, sublinhado[0], sublinhado[1]),
      ) - espessura / 2);
      const cor = misturar(misturar(BORDA, FUNDO, dentro), SINAL, sinal);
      const o = (y * s + x) * 4;
      rgba[o] = Math.round(cor[0]); rgba[o + 1] = Math.round(cor[1]); rgba[o + 2] = Math.round(cor[2]);
      rgba[o + 3] = Math.round(alfa * 255);
    }
  }
  return rgba;
}

const tabela = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = tabela[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function bloco(tipo, dados) {
  const t = Buffer.from(tipo, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(dados.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, dados])));
  return Buffer.concat([len, t, dados, crc]);
}

/** PNG RGBA de 8 bits, cada linha sem filtro. */
export function png(tamanho, rgba) {
  const linhas = [];
  for (let y = 0; y < tamanho; y++) linhas.push(Buffer.from([0]), rgba.subarray(y * tamanho * 4, (y + 1) * tamanho * 4));
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tamanho, 0); ihdr.writeUInt32BE(tamanho, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', ihdr), bloco('IDAT', deflateSync(Buffer.concat(linhas), { level: 9 })), bloco('IEND', Buffer.alloc(0)),
  ]);
}

/** Imagem de .ico em bitmap de 32 bits: cabeçalho, cores BGRA de baixo para cima e a máscara de 1 bit (1 = transparente). */
function bitmap(tamanho, rgba) {
  const cab = Buffer.alloc(40);
  const larguraMascara = Math.ceil(tamanho / 32) * 4;
  cab.writeUInt32LE(40, 0); cab.writeInt32LE(tamanho, 4); cab.writeInt32LE(tamanho * 2, 8);
  cab.writeUInt16LE(1, 12); cab.writeUInt16LE(32, 14);
  cab.writeUInt32LE(tamanho * tamanho * 4 + larguraMascara * tamanho, 20);
  const cores = Buffer.alloc(tamanho * tamanho * 4);
  const mascara = Buffer.alloc(larguraMascara * tamanho);
  for (let y = 0; y < tamanho; y++) {
    const linha = tamanho - 1 - y;
    for (let x = 0; x < tamanho; x++) {
      const o = (y * tamanho + x) * 4;
      const d = (linha * tamanho + x) * 4;
      [cores[d], cores[d + 1], cores[d + 2], cores[d + 3]] = [rgba[o + 2], rgba[o + 1], rgba[o], rgba[o + 3]];
      if (rgba[o + 3] === 0) mascara[linha * larguraMascara + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return Buffer.concat([cab, cores, mascara]);
}

/** .ico com uma imagem por tamanho: o de 256 em PNG, os outros em bitmap (lidos por qualquer versão do Windows e do NSIS). */
export function ico(tamanhos) {
  const imagens = tamanhos.map((t) => (t >= 256 ? png(t, desenhar(t)) : bitmap(t, desenhar(t))));
  const cab = Buffer.alloc(6 + 16 * tamanhos.length);
  cab.writeUInt16LE(0, 0); cab.writeUInt16LE(1, 2); cab.writeUInt16LE(tamanhos.length, 4);
  let pos = cab.length;
  tamanhos.forEach((t, i) => {
    const o = 6 + 16 * i;
    cab[o] = t >= 256 ? 0 : t; cab[o + 1] = t >= 256 ? 0 : t;
    cab.writeUInt16LE(1, o + 4); cab.writeUInt16LE(32, o + 6);
    cab.writeUInt32LE(imagens[i].length, o + 8); cab.writeUInt32LE(pos, o + 12);
    pos += imagens[i].length;
  });
  return Buffer.concat([cab, ...imagens]);
}

/** Os arquivos, por caminho a partir da raiz do projeto. */
export function gerarArquivos() {
  return {
    'build/icon.ico': ico(TAMANHOS_ICO),
    'build/icon.png': png(512, desenhar(512)),
    'assets/icone.png': png(256, desenhar(256)),
    // A bandeja mostra este com 16 px: o traço é o do ícone de 16, em dobro.
    'assets/tray.png': png(32, desenhar(32, 2 * traco(16), 1)),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const raiz = fileURLToPath(new URL('..', import.meta.url));
  for (const [nome, dados] of Object.entries(gerarArquivos())) {
    mkdirSync(raiz + nome.split('/')[0], { recursive: true });
    writeFileSync(raiz + nome, dados);
    console.log(`${nome} gerado (${dados.length} bytes)`);
  }
}
