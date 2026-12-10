import { cpu } from '../cpu-estado.ts';
import type { Aba } from '../telas/abas-logica.ts';
import { LUGAR, textoCpu } from '../telas/cpu-logica.ts';
import { el } from './dom.ts';

/** No lugar de um algarismo vai um 0 que não aparece: a fonte do app não tem o espaço dessa largura. */
function escrever(e: HTMLElement, texto = ''): void {
  e.replaceChildren(...texto.split(LUGAR).flatMap((parte, i) => (i === 0 ? [parte] : [el('span', 'tt-cpu-lugar', '0'), parte])));
}

/**
 * O consumo de CPU, à direita no rodapé. Os dois textos ficam sempre na página e o CSS escolhe o que cabe, sem medir nada. O
 * leitor de tela tem um texto próprio, lido só por quem chega até ele.
 */
export function montarCpuRodape(abas: () => Aba[]): { el: HTMLElement; pintar(): void; destruir(): void } {
  const raiz = el('div', 'tt-cpu');
  const soma = el('span', 'tt-cpu-soma');
  const completa = el('span', 'tt-cpu-completa');
  const leitor = el('span', 'so-leitor');
  soma.ariaHidden = completa.ariaHidden = 'true';
  raiz.append(soma, completa, leitor);
  const pintar = (): void => {
    const t = textoCpu(abas(), cpu.estado());
    raiz.hidden = t === null;
    escrever(soma, t?.soma);
    escrever(completa, t?.completa);
    leitor.textContent = t?.leitor ?? '';
    raiz.title = t?.dica ?? '';
  };
  pintar();
  return { el: raiz, pintar, destruir: cpu.aoMudar(pintar) };
}
