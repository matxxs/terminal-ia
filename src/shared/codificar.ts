// Texto → bytes, no formato em que o arquivo foi lido. Usado pelo main ao gravar e pela tela, que avisa antes de tentar
// gravar um caractere que o formato não tem. Sem dependência: o Windows-1252 é uma tabela pequena (0x80–0x9F) e, no resto
// até 0xFF, o próprio código.
import type { Codificacao } from './arquivos.ts';

export type Formato = 'utf-8' | 'utf-8-bom' | 'utf-16le' | 'utf-16be' | 'windows-1252';
export type Codificado = { ok: true; bytes: Uint8Array } | { ok: false; indice: number };
export type Quebra = 'CRLF' | 'LF' | 'CR';

/** Os caracteres de 0x80 a 0x9F do Windows-1252. 0 = byte que o Windows-1252 não usa: lido, vira o próprio código (U+0081…). */
const C1 = [
  0x20ac, 0, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0, 0x017d, 0,
  0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0, 0x017e, 0x0178,
];
const DO_CP1252 = new Map<number, number>();
for (let i = 0; i < C1.length; i++) DO_CP1252.set(C1[i] || 0x80 + i, 0x80 + i);

/** O byte do caractere em Windows-1252, ou -1 se não existe. */
function byte1252(c: number): number {
  if (c < 0x80 || (c > 0x9f && c <= 0xff)) return c;
  return DO_CP1252.get(c) ?? -1;
}

/** Onde há metade de um par substituto (não grava em UTF-8 nem em UTF-16); -1 se não há. */
function substitutoSolto(t: string): number {
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c < 0xd800 || c > 0xdfff) continue;
    const d = t.charCodeAt(i + 1);
    if (c <= 0xdbff && d >= 0xdc00 && d <= 0xdfff) { i++; continue; }
    return i;
  }
  return -1;
}

export function codificar(texto: string, formato: Formato): Codificado {
  if (formato === 'windows-1252') {
    const r = new Uint8Array(texto.length);
    for (let i = 0; i < texto.length; i++) {
      const b = byte1252(texto.charCodeAt(i));
      if (b < 0) return { ok: false, indice: i };
      r[i] = b;
    }
    return { ok: true, bytes: r };
  }
  const solto = substitutoSolto(texto);
  if (solto >= 0) return { ok: false, indice: solto };
  if (formato === 'utf-8' || formato === 'utf-8-bom') {
    const corpo = new TextEncoder().encode(texto);
    if (formato === 'utf-8') return { ok: true, bytes: corpo };
    const r = new Uint8Array(corpo.length + 3);
    r.set([0xef, 0xbb, 0xbf]);
    r.set(corpo, 3);
    return { ok: true, bytes: r };
  }
  const le = formato === 'utf-16le';
  const r = new Uint8Array(2 + texto.length * 2);
  r.set(le ? [0xff, 0xfe] : [0xfe, 0xff]);
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    r[2 + i * 2] = le ? c & 0xff : c >> 8;
    r[3 + i * 2] = le ? c >> 8 : c & 0xff;
  }
  return { ok: true, bytes: r };
}

export interface Invalido { caractere: string; linha: number; coluna: number }

/** O primeiro caractere do texto que não grava no formato do arquivo (linha e coluna contadas de 1), ou null. */
export function invalidoPara(texto: string, codificacao: Codificacao): Invalido | null {
  const r = codificar(texto, codificacao === 'Windows-1252' ? 'windows-1252' : 'utf-8');
  if (r.ok) return null;
  const antes = texto.slice(0, r.indice);
  const quebras = antes.match(/\r\n|\r|\n/g)?.length ?? 0;
  const inicio = Math.max(antes.lastIndexOf('\n'), antes.lastIndexOf('\r')) + 1;
  const c = texto.codePointAt(r.indice) ?? 0;
  const inteiro = c > 0xffff ? String.fromCodePoint(c) : texto.charAt(r.indice);
  return { caractere: inteiro, linha: quebras + 1, coluna: r.indice - inicio + 1 };
}

export function mensagemDoInvalido(i: Invalido, codificacao: Codificacao): string {
  if (codificacao !== 'Windows-1252') return `Há um caractere inválido na linha ${i.linha}. Troque-o para salvar.`;
  return `O caractere “${i.caractere}” (linha ${i.linha}) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.`;
}

/** A quebra de linha que o texto mais usa; null se o texto não tem quebra. Empate: CRLF, depois LF. */
export function quebraDoTexto(texto: string): Quebra | null {
  let crlf = 0, lf = 0, cr = 0;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    if (c === 13) { if (texto.charCodeAt(i + 1) === 10) { crlf++; i++; } else cr++; } else if (c === 10) lf++;
  }
  if (crlf + lf + cr === 0) return null;
  if (crlf >= lf && crlf >= cr) return 'CRLF';
  return lf >= cr ? 'LF' : 'CR';
}

export const FIM_DA_QUEBRA: Record<Quebra, string> = { CRLF: '\r\n', LF: '\n', CR: '\r' };
