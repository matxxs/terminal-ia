// Saída do app. O Chat vem antes de tudo: ele ainda grava no banco e espera os processos do Claude, e nenhum pedido de saída
// passa enquanto isso não acaba. Quem garante que acaba é o limite de tempo do encerrar() do Chat.

/**
 * O que espera os processos das IAs acabarem, cada parte até o seu limite de tempo. O "Reiniciar agora" pede antes do instalador, e a saída do
 * app pede de novo: a segunda vez aproveita a primeira, em andamento ou já feita. Esperar outra vez daria tempo de o instalador fechar o app
 * à força antes dos outros passos da saída.
 */
export function criarEncerramento(partes: () => (Promise<void> | undefined)[]): { encerrar(): Promise<void>; retomar(): void } {
  let feito: Promise<void> | null = null;
  return {
    encerrar() {
      feito ??= Promise.allSettled(partes()).then(() => {});
      return feito;
    },
    /** O app não saiu: da próxima vez, encerra de novo. */
    retomar() { feito = null; },
  };
}

export interface PartesDaSaida {
  /** null: o app não chegou a abrir o Chat. */
  chat: () => { encerrar(): Promise<void> } | null;
  /** Depois do Chat, nesta ordem e uma vez só. */
  depois: (() => void)[];
  sair: () => void;
  /** Abre o app de novo quando este terminar. */
  reabrir: () => void;
}

export interface Saida {
  /** No will-quit. */
  aoSair(ev: { preventDefault(): void }): void;
  /** Pediram a janela. Verdadeiro: o app está saindo, não mostre nada, ele abre de novo no fim. */
  reabrir(): boolean;
}

export function criarSaida(o: PartesDaSaida): Saida {
  let fase: 'aberto' | 'esperando' | 'pronto' | 'encerrado' = 'aberto';
  /** A pessoa quer o app aberto de novo. */
  let pedido = false;

  const esperar = async (chat: { encerrar(): Promise<void> }): Promise<void> => {
    // allSettled: se falhar, sai mesmo assim.
    await Promise.allSettled([(async () => chat.encerrar())()]);
    // Nunca antes de este pedido de saída ter sido segurado: sem nada do Chat a esperar, isto roda quando o will-quit ainda não
    // voltou ao Electron, que até lá ignora o app.quit(). A janela fechava, e o app ficava rodando sem ela.
    await new Promise((r) => { setImmediate(r); });
    fase = 'pronto';
    if (pedido) o.reabrir();
    o.sair();
  };

  return {
    aoSair(ev) {
      const chat = fase === 'aberto' ? o.chat() : null;
      if (chat) {
        fase = 'esperando';
        void esperar(chat);
      }
      if (fase === 'esperando') {
        pedido = false; // vale o último pedido da pessoa. O will-quit do nosso sair() vem em 'pronto' e não passa aqui
        ev.preventDefault();
        return;
      }
      if (fase === 'encerrado') return;
      fase = 'encerrado';
      for (const passo of o.depois) {
        try { passo(); } catch { /* os outros passos ainda valem */ }
      }
    },
    reabrir() {
      if (fase === 'aberto') return false;
      if (!pedido && fase !== 'esperando') o.reabrir();
      pedido = true;
      return true;
    },
  };
}
