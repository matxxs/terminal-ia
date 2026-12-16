// O topo da aba de arquivo: o caminho e, com mudanças (ou conflitos), quantas são e as setas que vão de uma à outra.
import type { IdAcao } from '../../shared/atalhos.ts';
import { atalhos } from '../atalhos-registro.ts';
import { el } from '../componentes/dom.ts';
import { botao, rotular } from '../componentes/pecas.ts';
import { partesDoTitulo, teclaAria, teclaCurta } from './linhas-logica.ts';

const ICONE_CIMA = 'M6 15l6-6 6 6';
const ICONE_BAIXO = 'M6 9l6 6 6-6';
const BOTOES: readonly [string, IdAcao, string][] = [
  ['Mudança anterior', 'arquivo.mudancaAnterior', 'Shift+F7'], ['Próxima mudança', 'arquivo.proximaMudanca', 'F7'],
];

export interface TopoDaVista {
  el: HTMLElement;
  /** `contagem` null: nada a contar; `acoes` e `setas`: a contagem com as setas, e só as setas, aparecem. */
  pintar(contagem: string | null, acoes: boolean, setas: boolean): void;
  /** As setas estão à vista: o F7 vale. */
  comSetas(): boolean;
  destruir(): void;
}

/** `ir`: um clique na seta da mudança anterior (-1) ou da próxima (1). */
export function montarTopo(caminho: string, ir: (passo: 1 | -1) => void): TopoDaVista {
  const { pastas, nome } = partesDoTitulo(caminho);
  const cab = el('div', 'aq-cab');
  const titulo = el('p', 'aq-caminho');
  titulo.title = caminho;
  for (const p of pastas) {
    const sep = el('span', 'aq-sep', ' › ');
    sep.setAttribute('aria-hidden', 'true');
    titulo.append(p, sep, el('span', 'so-leitor', '/'));
  }
  titulo.append(el('strong', '', nome));
  const acoes = el('div', 'aq-acoes');
  const conta = el('p', 'aq-conta');
  const btnAnterior = botao('btn-icone aq-anterior', '', ICONE_CIMA);
  const btnProxima = botao('btn-icone aq-proxima', '', ICONE_BAIXO);
  /** Nome e dica com a tecla em vigor (configurável em Configurações › Atalhos); o F7 vale sempre. */
  function pintarDicas(): void {
    const mapa = atalhos.mapa();
    [btnAnterior, btnProxima].forEach((b, k) => {
      const [texto, id, f7] = BOTOES[k]!;
      const c = mapa[id];
      rotular(b, `${texto} (${c === null ? f7 : teclaCurta(c)})`);
      b.setAttribute('aria-keyshortcuts', c === null ? f7 : `${teclaAria(c)} ${f7}`);
    });
  }
  pintarDicas();
  const pararDicas = atalhos.aoMudar(pintarDicas);
  btnAnterior.addEventListener('click', () => { ir(-1); });
  btnProxima.addEventListener('click', () => { ir(1); });
  acoes.append(conta, btnAnterior, btnProxima);
  cab.append(titulo, acoes);

  return {
    el: cab,
    pintar(contagem, comAcoes, setas) {
      acoes.hidden = !comAcoes;
      conta.hidden = contagem === null;
      conta.textContent = contagem ?? '';
      btnAnterior.hidden = btnProxima.hidden = !setas;
    },
    comSetas: () => !btnProxima.hidden,
    destruir: pararDicas,
  };
}
