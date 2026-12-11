// Ler um arquivo do projeto como texto: binário, formato (UTF-8 com ou sem BOM, senão Windows-1252) e o corte do arquivo
// grande. Só abre para leitura.
import { open, stat } from 'node:fs/promises';
import type { Codificacao } from '../../shared/arquivos.ts';
import { LIMITE_BYTES, LIMITE_LINHAS } from '../../shared/arquivos.ts';

/** O começo em que um byte 0 diz que o arquivo não é texto. */
export const BLOCO_BINARIO = 8192;

export function ehBinario(bytes: Uint8Array): boolean {
  return bytes.subarray(0, BLOCO_BINARIO).includes(0);
}

/**
 * UTF-8 válido (com ou sem BOM) vira UTF-8; qualquer outra sequência, Windows-1252, que aceita todo byte. `partido`: o corte
 * do arquivo grande pode ter partido o último caractere, que não faz o resto parecer Windows-1252.
 */
export function decodificar(bytes: Uint8Array, partido = false): { texto: string; codificacao: Codificacao } {
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  try {
    const texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: partido });
    return { texto, codificacao: bom ? 'UTF-8 com BOM' : 'UTF-8' };
  } catch {
    return { texto: new TextDecoder('windows-1252').decode(bytes), codificacao: 'Windows-1252' };
  }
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

/** Texto já decodificado, com o corte de linhas aplicado. `total`: tamanho do arquivo inteiro. */
export function textoDeBytes(lidos: Uint8Array, total: number): Bruto {
  if (ehBinario(lidos)) return { tipo: 'binario', bytesTotal: total };
  const grande = total > lidos.length;
  const bytes = grande ? cortarNaLinha(lidos) : lidos;
  const { texto, codificacao } = decodificar(bytes, grande && bytes.at(-1) !== 0x0a);
  const linhas = separarLinhas(texto);
  if (linhas.length > LIMITE_LINHAS) {
    // os bytes que as linhas mostradas ocupam, para o aviso dizer até onde foi
    const mostradas = linhas.slice(0, LIMITE_LINHAS);
    const cortado = { bytesLidos: bytesAteLinha(bytes, LIMITE_LINHAS), bytesTotal: total };
    return { tipo: 'texto', texto: mostradas.join('\n'), linhas: mostradas, codificacao, cortado };
  }
  return { tipo: 'texto', texto, linhas, codificacao, cortado: grande ? { bytesLidos: bytes.length, bytesTotal: total } : null };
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

/** Lê até LIMITE_BYTES do começo de um arquivo comum (só leitura). Não é arquivo comum: null. */
export async function lerComeco(caminho: string, limite = LIMITE_BYTES): Promise<{ bytes: Uint8Array; total: number } | null> {
  if (!(await stat(caminho)).isFile()) return null; // pasta, dispositivo: nem abre
  const f = await open(caminho, 'r');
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
    return { bytes: buf.subarray(0, lidos), total: Math.max(st.size, lidos) };
  } finally {
    await f.close();
  }
}
