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

export interface PartesDoFim {
  app: { once(evento: 'quit', f: () => void): unknown };
  plataforma: NodeJS.Platform;
  /** Um arquivo ou o repositório git da pessoa ainda está sendo gravado. */
  gravando: () => boolean;
  /** O processo encerrado à força deixaria o ícone na bandeja. */
  tirarIcone: () => void;
  matar: () => void;
}

/**
 * No Windows, o processo acaba aqui, no quit, sem desmontar o Node: na desmontagem ele espera o node-pty, que espera alguém ler o que o
 * terminal ainda escrevia, e o app podia ficar vivo para sempre, sem janela, ou cair (0xC0000409). É o último passo da saída que segue,
 * com tudo gravado; por ouvir só agora, quem já ouvia o quit (o electron-updater, se instalar ao sair) vem antes. Com algo ainda
 * sendo gravado ("Fechar assim mesmo" num disco lento, um commit), desmonta como antes: encerrado à força, o processo cortaria a escrita
 * no meio e levaria o git com ele, que deixaria a trava no repositório; a desmontagem dá mais tempo aos dois.
 */
export function acabarNoQuit(o: PartesDoFim): void {
  if (o.plataforma !== 'win32') return;
  o.app.once('quit', () => {
    if (o.gravando()) return;
    try { o.tirarIcone(); } catch { /* acaba do mesmo jeito */ }
    o.matar();
  });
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
