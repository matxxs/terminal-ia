import assert from 'node:assert/strict';

/**
 * O tempo não pode crescer com o quadrado do texto. Só um limite fixo falharia num computador ocupado: quando `medir(1)`, o
 * texto inteiro, passa dele, é comparado com `medir(8)`, um oitavo do texto, cada um pela menor de três medidas. Proporcional
 * ao tamanho dá perto de 8 vezes; quadrático, 64.
 */
export function conferirTempo(nome: string, limiteMs: number, medir: (parte: 1 | 8) => number): void {
  let [inteiro, oitavo] = [Infinity, Infinity];
  for (let i = 0; i < 3 && inteiro >= limiteMs; i++) {
    inteiro = Math.min(inteiro, medir(1));
    if (inteiro >= limiteMs) oitavo = Math.min(oitavo, medir(8));
  }
  assert.ok(inteiro < limiteMs || inteiro < 24 * oitavo, `${nome}: ${inteiro.toFixed(0)} ms, e ${oitavo.toFixed(0)} ms com um oitavo do texto`);
}

export function cronometrar(fazer: () => void): number {
  const inicio = performance.now();
  fazer();
  return performance.now() - inicio;
}
