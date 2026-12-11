// Arquivos editados e ainda não salvos na página: fechar a janela de verdade (não a ida para a bandeja) ou sair do app espera
// a pessoa decidir, arquivo por arquivo, entre "Salvar", "Descartar alterações" e "Voltar". Quem pergunta é a página; aqui só
// se segura o pedido e, quando a página libera, ele é feito de novo.

/** Main → página: pergunte sobre os arquivos não salvos e, resolvidos todos, chame arquivos.podeSair(). */
export const CANAL_ANTES_DE_SAIR = 'arquivos:antesDeSair';
/** Mais que isto não é uma contagem que a página mandaria. */
export const MAX_NAO_SALVOS = 10_000;

export interface GuardaNaoSalvos {
  /** A página disse quantos arquivos tem sem salvar. */
  definir(quantos: number): void;
  /** Vai fechar a janela ou sair. true: segurou, e a página vai perguntar; `refazer` roda quando ela liberar. */
  segurar(refazer: () => void): boolean;
  /** A página resolveu todos (salvou ou descartou): faz de novo o que foi segurado. */
  liberar(): void;
  /** A página sumiu (recarregou ou caiu): o que ela tinha sem salvar sumiu junto. */
  esquecer(): void;
  quantos(): number;
}

/** `perguntar`: mostra a janela e manda CANAL_ANTES_DE_SAIR; false se não há página viva para perguntar. */
export function criarGuardaNaoSalvos(perguntar: () => boolean): GuardaNaoSalvos {
  let quantos = 0;
  let refazer: (() => void) | null = null;
  return {
    definir(n) { quantos = n; },
    segurar(f) {
      if (quantos === 0) return false;
      let perguntou = false;
      try { perguntou = perguntar(); } catch { /* sem página: não segura */ }
      if (!perguntou) return false;
      refazer = f;
      return true;
    },
    liberar() {
      quantos = 0;
      const f = refazer;
      refazer = null;
      f?.();
    },
    esquecer() { quantos = 0; refazer = null; },
    quantos: () => quantos,
  };
}
