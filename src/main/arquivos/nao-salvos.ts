// Arquivos editados e ainda não salvos na página: fechar a janela de verdade (não a ida para a bandeja), sair do app ou o
// Windows desligar ou sair da conta espera a pessoa decidir, arquivo por arquivo, entre "Salvar", "Descartar alterações" e
// "Voltar". Quem pergunta é a página; aqui só se segura o pedido e, quando a página libera, ele é feito de novo.
//
// Atualizar o app: o instalador (NSIS) fecha o app à força, e o before-quit não protege nada. "Reiniciar agora" passa por
// segurar antes do quitAndInstall (main.ts: o 5º argumento de registrarIpcAtualizacao); quem mais instalar chama
// instalarQuandoPuder(guarda, () => autoUpdater.quitAndInstall()), nunca quitAndInstall direto.

/** Main → página: pergunte sobre os arquivos não salvos e, resolvidos todos, chame arquivos.podeSair(). */
export const CANAL_ANTES_DE_SAIR = 'arquivos:antesDeSair';
/** Mais que isto não é uma contagem que a página mandaria. */
export const MAX_NAO_SALVOS = 10_000;

export interface GuardaNaoSalvos {
  /** A página disse quantos arquivos tem sem salvar. */
  definir(quantos: number): void;
  /** Vai fechar a janela ou sair. true: segurou, e a página vai perguntar; `refazer` roda quando ela liberar. */
  segurar(refazer: () => void): boolean;
  /** A página resolveu todos (salvou ou descartou): faz de novo o que foi segurado. Se a contagem ainda não é 0 (algo foi
   * digitado no meio), pergunta de novo; sem página viva para perguntar, faz. Se ela libera outra vez e nenhuma contagem
   * chegou depois dessa pergunta, a daqui é que está velha (o aviso da página falhou): faz, senão o app nunca sairia. */
  liberar(): void;
  /** A página sumiu (recarregou ou caiu): o que ela tinha sem salvar sumiu junto. */
  esquecer(): void;
  quantos(): number;
}

/** `perguntar`: mostra a janela e manda CANAL_ANTES_DE_SAIR; false se não há página viva para perguntar. */
export function criarGuardaNaoSalvos(perguntar: () => boolean): GuardaNaoSalvos {
  let quantos = 0;
  let refazer: (() => void) | null = null;
  /** Já perguntou de novo, e nenhuma contagem chegou desde então. */
  let repetida = false;
  const pergunta = (): boolean => { try { return perguntar(); } catch { return false; } };
  return {
    definir(n) { quantos = n; repetida = false; },
    segurar(f) {
      if (quantos === 0 || !pergunta()) return false; // sem página: não segura (senão o app nunca fecharia)
      refazer = f;
      repetida = false;
      return true;
    },
    liberar() {
      if (refazer && quantos > 0 && !repetida) {
        repetida = true;
        if (pergunta()) return; // ainda há o que salvar: a página pergunta de novo
      }
      quantos = 0;
      const f = refazer;
      refazer = null;
      f?.();
    },
    esquecer() { quantos = 0; refazer = null; },
    quantos: () => quantos,
  };
}

/** Instalar uma atualização (o instalador fecha o app à força): com arquivo não salvo, a página pergunta antes. */
export function instalarQuandoPuder(guarda: GuardaNaoSalvos, instalar: () => void): void {
  if (!guarda.segurar(instalar)) instalar();
}

/** A página não deixou a janela fechar ('will-prevent-unload'): ela tem arquivo não salvo, e o aviso dela não chegou aqui.
 * Pergunta, como se tivesse chegado, e liberado, `refazer`. */
export function aoPaginaImpedir(guarda: GuardaNaoSalvos, refazer: () => void): void {
  if (guarda.quantos() === 0) guarda.definir(1);
  guarda.segurar(refazer);
}

/** O Windows vai desligar ou sair da conta ('query-session-end' da janela): com arquivo não salvo, segura o fim da sessão
 * (o Windows mostra que o app está impedindo) e pergunta; liberado, `sair`. */
export function aoFimDaSessao(guarda: GuardaNaoSalvos, ev: { preventDefault(): void }, sair: () => void): void {
  if (guarda.segurar(sair)) ev.preventDefault();
}
