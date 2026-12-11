// Ler um arquivo do projeto como texto: binário, formato (UTF-16 com BOM; só ASCII; UTF-8 com ou sem BOM; senão
// Windows-1252) e o corte do arquivo grande. Só abre para leitura (quem grava é gravar.ts).
import { open, stat } from 'node:fs/promises';
import type { Codificacao } from '../../shared/arquivos.ts';
import { LIMITE_BYTES, LIMITE_LINHAS } from '../../shared/arquivos.ts';

/** O começo em que um byte 0 diz que o arquivo não é texto. */
export const BLOCO_BINARIO = 8192;

/** UTF-16 com BOM (o Bloco de Notas e o PowerShell gravam assim): FF FE é little-endian, FE FF big-endian. */
function bomUtf16(b: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (b.length < 2) return null;
  if (b[0] === 0xff && b[1] === 0xfe) return b[2] === 0 && b[3] === 0 ? null : 'utf-16le'; // FF FE 00 00 é UTF-32
  return b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : null;
}

/** Um byte 0 no começo: não é texto. O UTF-16 com BOM tem bytes 0 e é texto. */
export function ehBinario(bytes: Uint8Array): boolean {
  return bomUtf16(bytes) === null && bytes.subarray(0, BLOCO_BINARIO).includes(0);
}

/** O UTF-16, até o último caractere inteiro (o corte do arquivo grande pode cair no meio de um). */
function decodificarUtf16(bytes: Uint8Array, ordem: 'utf-16le' | 'utf-16be'): string {
  return new TextDecoder(ordem).decode(bytes.subarray(0, bytes.length - (bytes.length % 2))); // o BOM sai sozinho
}

/** Só bytes abaixo de 0x80: o mesmo texto em Windows-1252 e em UTF-8. */
export const soAscii = (bytes: Uint8Array): boolean => bytes.every((b) => b < 0x80);

/**
 * UTF-16 com BOM vira UTF-16; só ASCII (sem BOM), ASCII; UTF-8 válido (com ou sem BOM), UTF-8; qualquer outra sequência,
 * Windows-1252, que aceita todo byte. `partido`: o corte do arquivo grande pode ter partido o último caractere, que não faz
 * o resto parecer Windows-1252. `como1252`: o UTF-8 sem BOM que o commit diz ser Windows-1252 ("Ã©" gravado pelo Delphi).
 */
export function decodificar(bytes: Uint8Array, partido = false, como1252 = false): { texto: string; codificacao: Codificacao } {
  const u16 = bomUtf16(bytes);
  if (u16) return { texto: decodificarUtf16(bytes, u16), codificacao: 'UTF-16' };
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (!bom && soAscii(bytes)) return { texto: new TextDecoder('utf-8').decode(bytes), codificacao: 'ASCII' };
  if (!como1252 || bom) {
    try {
      const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: partido });
      return { texto, codificacao: bom ? 'UTF-8 com BOM' : 'UTF-8' };
    } catch { /* não é UTF-8: Windows-1252 */ }
  }
  return { texto: new TextDecoder('windows-1252').decode(bytes), codificacao: 'Windows-1252' };
}

/** Linhas do texto (CRLF, LF ou CR); a quebra no fim do arquivo não conta como uma linha vazia a mais. */
export function separarLinhas(texto: string): string[] {
  if (texto === '') return [];
  const l = texto.split(/\r\n|\r|\n/);
  if (l.at(-1) === '') l.pop();
  return l;
}

/** Até a última quebra de linha que cabe: assim o corte não parte uma linha (nem um caractere) ao meio. */
export function cortarNaLinha(bytes: Uint8Array): Uint8Array {
  const i = bytes.lastIndexOf(0x0a);
  return i > 0 ? bytes.subarray(0, i + 1) : bytes;
}

export type Bruto =
  | { tipo: 'texto'; texto: string; linhas: string[]; codificacao: Codificacao; cortado: { bytesLidos: number; bytesTotal: number } | null }
  | { tipo: 'binario'; bytesTotal: number };

/** Texto já decodificado, com o corte de linhas aplicado. `total`: tamanho do arquivo inteiro. `como1252`: decodificar(). */
export function textoDeBytes(lidos: Uint8Array, total: number, como1252 = false): Bruto {
  if (ehBinario(lidos)) return { tipo: 'binario', bytesTotal: total };
  const grande = total > lidos.length;
  const u16 = bomUtf16(lidos);
  if (u16) return textoUtf16(lidos, u16, grande, total);
  const bytes = grande ? cortarNaLinha(lidos) : lidos;
  const { texto, codificacao } = decodificar(bytes, grande && bytes.at(-1) !== 0x0a, como1252);
  const linhas = separarLinhas(texto);
  if (linhas.length > LIMITE_LINHAS) {
    // os bytes que as linhas mostradas ocupam, para o aviso dizer até onde foi
    const mostradas = linhas.slice(0, LIMITE_LINHAS);
    const cortado = { bytesLidos: bytesAteLinha(bytes, LIMITE_LINHAS), bytesTotal: total };
    return { tipo: 'texto', texto: mostradas.join('\n'), linhas: mostradas, codificacao, cortado };
  }
  return { tipo: 'texto', texto, linhas, codificacao, cortado: grande ? { bytesLidos: bytes.length, bytesTotal: total } : null };
}

/** O UTF-16 se corta no texto (um "\n" nele são 2 bytes, e o byte 0A aparece dentro de outros caracteres). */
function textoUtf16(lidos: Uint8Array, ordem: 'utf-16le' | 'utf-16be', grande: boolean, total: number): Bruto {
  let texto = decodificarUtf16(lidos, ordem);
  if (grande) {
    const i = texto.lastIndexOf('\n');
    if (i >= 0) texto = texto.slice(0, i + 1);
  }
  const bytesDe = (unidades: number): number => 2 + unidades * 2; // o BOM e 2 bytes por unidade
  let linhas = separarLinhas(texto);
  if (linhas.length > LIMITE_LINHAS) {
    linhas = linhas.slice(0, LIMITE_LINHAS);
    return { tipo: 'texto', texto: linhas.join('\n'), linhas, codificacao: 'UTF-16', cortado: { bytesLidos: bytesDe(unidadesAteLinha(texto, LIMITE_LINHAS)), bytesTotal: total } };
  }
  return { tipo: 'texto', texto, linhas, codificacao: 'UTF-16', cortado: grande ? { bytesLidos: bytesDe(texto.length), bytesTotal: total } : null };
}

/** Bytes até o fim da linha `n` (contando CRLF, LF ou CR como uma quebra). */
function bytesAteLinha(bytes: Uint8Array, n: number): number {
  let linha = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x0d && bytes[i + 1] === 0x0a) i++;
    if (b === 0x0a || b === 0x0d) { linha++; if (linha === n) return i + 1; }
  }
  return bytes.length;
}

/** O mesmo, em unidades do texto. */
function unidadesAteLinha(texto: string, n: number): number {
  let linha = 0;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (c === '\r' && texto[i + 1] === '\n') i++;
    if (c === '\n' || c === '\r') { linha++; if (linha === n) return i + 1; }
  }
  return texto.length;
}

/** Preso (EBUSY): o app gravando, com a alça exclusiva (gravar.ts), ou outro programa por um instante. Tenta por ~0,5 s. */
const TENTATIVAS_PRESO = 20;
const ESPERA_PRESO_MS = 25;
async function abrirTentando(caminho: string): Promise<Awaited<ReturnType<typeof open>>> {
  for (let i = 1; ; i++) {
    try { return await open(caminho, 'r'); } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== 'EBUSY' || i >= TENTATIVAS_PRESO) throw e;
      await new Promise((r) => setTimeout(r, ESPERA_PRESO_MS));
    }
  }
}

/** Lê até LIMITE_BYTES do começo de um arquivo comum (abre só para leitura). Não é arquivo comum: null. `somenteLeitura`: o
 * atributo do Windows (o Node tira a permissão de escrita do modo). */
export async function lerComeco(caminho: string, limite = LIMITE_BYTES): Promise<{ bytes: Uint8Array; total: number; somenteLeitura: boolean } | null> {
  if (!(await stat(caminho)).isFile()) return null; // pasta, dispositivo: nem abre
  const f = await abrirTentando(caminho);
  try {
    const st = await f.stat();
    if (!st.isFile()) return null;
    const buf = new Uint8Array(Math.min(st.size, limite));
    let lidos = 0;
    while (lidos < buf.length) {
      const { bytesRead } = await f.read(buf, lidos, buf.length - lidos, lidos);
      if (bytesRead === 0) break;
      lidos += bytesRead;
    }
    return { bytes: buf.subarray(0, lidos), total: Math.max(st.size, lidos), somenteLeitura: (st.mode & 0o200) === 0 };
  } finally {
    await f.close();
  }
}
