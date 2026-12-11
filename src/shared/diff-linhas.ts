// Diferença linha a linha entre a versão do último commit e a de agora (Myers, sem dependência). Pura: testada em
// test/diff-linhas.test.ts. O começo e o fim iguais saem antes; com mudanças demais no meio, null: a tela avisa em vez de
// marcar como alteradas linhas que não mudaram.
import type { Trecho } from './arquivos.ts';

type Passo = '=' | 'd' | 'i';

/** Até quantas mudanças o Myers procura (memória ~ quadrado disto): passou, "mudanças demais". */
export const MAX_EDICOES = 1000;

function myers(a: readonly string[], b: readonly string[], max: number): Passo[] | null {
  const n = a.length;
  const m = b.length;
  const limite = Math.min(max, n + m);
  const off = limite + 1;
  const v = new Int32Array(2 * limite + 3);
  const trilha: Int32Array[] = [];
  for (let d = 0; d <= limite; d++) {
    trilha.push(v.slice(off - d, off + d + 1)); // como ficou a rodada anterior, de k = -d a d
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!) ? v[off + k + 1]! : v[off + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) return voltar(trilha, n, m);
    }
  }
  return null;
}

function voltar(trilha: Int32Array[], n: number, m: number): Passo[] {
  const passos: Passo[] = [];
  let x = n;
  let y = m;
  for (let d = trilha.length - 1; d > 0; d--) {
    const v = trilha[d]!;
    const em = (k: number): number => v[k + d]!;
    const k = x - y;
    const anterior = k === -d || (k !== d && em(k - 1) < em(k + 1)) ? k + 1 : k - 1;
    const xa = em(anterior);
    const ya = xa - anterior;
    while (x > xa && y > ya) { passos.push('='); x--; y--; }
    passos.push(anterior === k + 1 ? 'i' : 'd');
    x = xa;
    y = ya;
  }
  while (x > 0 && y > 0) { passos.push('='); x--; y--; }
  return passos.reverse();
}

/** Os trechos que levam de `antigas` (o commit) a `novas` (agora), na ordem do arquivo; null: mudanças demais. */
export function trechosDaDiferenca(antigas: readonly string[], novas: readonly string[], max = MAX_EDICOES): Trecho[] | null {
  let ini = 0;
  while (ini < antigas.length && ini < novas.length && antigas[ini] === novas[ini]) ini++;
  let fimA = antigas.length;
  let fimN = novas.length;
  while (fimA > ini && fimN > ini && antigas[fimA - 1] === novas[fimN - 1]) { fimA--; fimN--; }
  const a = antigas.slice(ini, fimA);
  const b = novas.slice(ini, fimN);
  if (a.length === 0 && b.length === 0) return [];
  if (a.length === 0 || b.length === 0) return [{ linha: ini, novas: b.length, antigas: a }]; // só entrou ou só saiu
  const passos = myers(a, b, max);
  if (passos === null) return null;
  const trechos: Trecho[] = [];
  let atual: Trecho | null = null;
  let i = 0;
  let j = 0;
  for (const p of passos) {
    if (p === '=') { atual = null; i++; j++; continue; }
    if (!atual) { atual = { linha: ini + j, novas: 0, antigas: [] }; trechos.push(atual); }
    if (p === 'd') { atual.antigas.push(a[i]!); i++; } else { atual.novas++; j++; }
  }
  return trechos;
}

/** Arquivo novo: todas as linhas num trecho só. */
export function trechosDeArquivoNovo(linhas: number): Trecho[] {
  return linhas === 0 ? [] : [{ linha: 0, novas: linhas, antigas: [] }];
}
