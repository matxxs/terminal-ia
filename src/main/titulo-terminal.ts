// Título de um terminal novo: "<n> · <CLI>", com n = maior número já usado no projeto + 1.
// (Contagem + 1 repetiria um número depois de fechar um terminal do meio.)
export function tituloNovoTerminal(existentes: string[], nome: string): string {
  let maior = 0;
  for (const t of existentes) {
    const m = /^(\d+) · /.exec(t);
    if (m) maior = Math.max(maior, Number(m[1]));
  }
  return `${maior + 1} · ${nome}`;
}
