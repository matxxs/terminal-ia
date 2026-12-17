// As saídas do Chat quando a IA escolhida não pode ser usada (ausente ou antiga): "Verificar de novo", para quem acabou de instalar,
// e "Usar o Codex" (ou o Claude Code), se a outra está pronta. Cada uma aparece em dois lugares: no convite da conversa vazia e, nas
// outras conversas, ao lado do campo. Aqui ficam os botões e o que eles fazem; o motivo em texto é de chat-conversa.ts.
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import { botao } from '../componentes/pecas.ts';
import { NOME_IA, PROGRAMA_IA } from '../../shared/chat.ts';
import type { EstadoChat } from './chat-estado.ts';

export interface Saidas {
  doConvite: HTMLElement;
  doRodape: readonly HTMLButtonElement[];
  /** `vazia`: a conversa aberta não tem mensagens, e o convite está à vista. `campo`: sem ele, é aqui que a tela começa. */
  pintar(campo: HTMLElement, vazia: boolean): void;
  /** Em "Verificar de novo"; false: ele não está à vista. */
  focar(): boolean;
}

/** `aoTrocar`: a outra IA passou a responder, e a tela já foi repintada. */
export function criarSaidas(estado: EstadoChat, falar: (texto: string) => void, aoTrocar: () => void): Saidas {
  const verificar: HTMLButtonElement[] = [];
  let verificando = false;
  /** Depois de instalar ou atualizar o Claude Code, sem reabrir o app. */
  function criarVerificar(): HTMLButtonElement {
    const b = botao('btn ch-verificar', 'Verificar de novo');
    b.addEventListener('click', async () => {
      if (verificando) return;
      const pintarBotoes = (sim: boolean): void => {
        verificando = sim;
        for (const x of verificar) { x.textContent = sim ? 'Verificando…' : 'Verificar de novo'; x.setAttribute('aria-disabled', String(sim)); }
      };
      pintarBotoes(true);
      await estado.conferir();
      pintarBotoes(false);
      falar(estado.indisponivel() ?? 'O Chat já pode ser usado.');
    });
    verificar.push(b);
    return b;
  }
  // A IA escolhida sumiu e a outra está pronta: troca sem passar por Configurações.
  const trocar: HTMLButtonElement[] = [];
  let trocando = false;
  function criarTrocar(): HTMLButtonElement {
    const b = botao('btn ch-trocar', '');
    b.addEventListener('click', async () => {
      const outra = estado.alternativa();
      if (trocando || outra === null) return;
      trocando = true;
      const erro = await estado.escolher(outra);
      trocando = false;
      if (erro !== null) avisar(erro, 'erro');
      else { falar(`Agora responde: ${NOME_IA[outra]}.`); aoTrocar(); }
    });
    trocar.push(b);
    return b;
  }

  const doConvite = el('div', 'ch-convite-acoes');
  doConvite.append(criarVerificar(), criarTrocar());
  const verificarNoRodape = criarVerificar();
  const trocarNoRodape = criarTrocar();
  return {
    doConvite, doRodape: [verificarNoRodape, trocarNoRodape],
    pintar(campo, vazia) {
      const parada = estado.indisponivel() !== null;
      for (const b of verificar) b.hidden = !parada;
      const outra = estado.alternativa();
      for (const b of trocar) { b.hidden = outra === null; b.textContent = outra === null ? '' : `Usar o ${PROGRAMA_IA[outra]}`; }
      if (vazia) { verificarNoRodape.hidden = true; trocarNoRodape.hidden = true; }
      doConvite.hidden = !parada;
      campo.toggleAttribute('data-foco-inicial', !parada);
      for (const b of verificar) b.toggleAttribute('data-foco-inicial', parada && (b === verificarNoRodape) !== vazia);
    },
    focar() {
      const b = verificar.find((x) => x.checkVisibility());
      b?.focus();
      return b !== undefined;
    },
  };
}
