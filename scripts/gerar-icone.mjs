// Gera assets/tray.png (32x32, quadrado arredondado #5865f2) sem dependências.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const T = 32, RAIO = 8;
const COR = [0x58, 0x65, 0xf2];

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
function dentro(x, y) {
  const cx = Math.min(Math.max(x, RAIO), T - 1 - RAIO), cy = Math.min(Math.max(y, RAIO), T - 1 - RAIO);
  return (x - cx) ** 2 + (y - cy) ** 2 <= RAIO * RAIO;
}
const linhas = [];
for (let y = 0; y < T; y++) {
  const l = Buffer.alloc(1 + T * 4);
  for (let x = 0; x < T; x++) {
    const o = 1 + x * 4;
    if (dentro(x, y)) { l[o] = COR[0]; l[o + 1] = COR[1]; l[o + 2] = COR[2]; l[o + 3] = 255; }
  }
  linhas.push(l);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(T, 0); ihdr.writeUInt32BE(T, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  bloco('IHDR', ihdr), bloco('IDAT', deflateSync(Buffer.concat(linhas))), bloco('IEND', Buffer.alloc(0)),
]);
const raiz = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(raiz + 'assets', { recursive: true });
writeFileSync(raiz + 'assets/tray.png', png);
console.log('assets/tray.png gerado (' + png.length + ' bytes)');
