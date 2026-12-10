/**
 * Média das últimas `n` leituras de cada chave (terminal ou total do computador), para o número na tela acompanhar o consumo sem
 * pular a cada 3 s. Puro: não sabe de tempo nem de processos. Uma chave que não vem numa leitura sai, e volta sem passado.
 */
export class MediaMovel {
  private readonly n: number;
  private historico = new Map<string, number[]>();

  constructor(n: number) {
    this.n = Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
  }

  /** Junta a leitura nova e devolve a média de cada chave dela. Valor que não é número finito e positivo (ou 0) fica de fora. */
  proxima(valores: Readonly<Record<string, number>>): Record<string, number> {
    const novo = new Map<string, number[]>();
    const media: Record<string, number> = {};
    for (const [chave, v] of Object.entries(valores)) {
      if (!Number.isFinite(v) || v < 0) continue;
      const lista = [...(this.historico.get(chave) ?? []), v].slice(-this.n);
      novo.set(chave, lista);
      media[chave] = lista.reduce((a, b) => a + b, 0) / lista.length;
    }
    this.historico = novo;
    return media;
  }

  /** Esquece tudo: a próxima leitura começa do zero (a medição foi pausada). */
  limpar(): void {
    this.historico.clear();
  }
}
