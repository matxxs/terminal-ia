// Coluna dos subagentes de um Claude, na linha do terminal dele (embaixo, se a área é estreita: quem decide é o CSS). O
// tamanho dela não depende de quantos painéis tem nem do texto: o PTY só é redimensionado quando ela abre e quando fecha.
import { dividirSubagentes, MAX_SUBAGENTES_VISIVEIS, rotuloFaixaSubagentes, textoFaixaSubagentes } from '../telas/subagentes-logica.ts';
import { el } from './dom.ts';
import type { PainelSubagente } from './painel-subagente.ts';
import { botao } from './pecas.ts';

export interface ColunaSubagentes {
  /** Todos os painéis do terminal, na ordem de início; os que saíram já foram destruídos. */
  pintar(paineis: PainelSubagente[]): void;
  aVista(): PainelSubagente[];
  /** O foco está no botão "+N subagentes". */
  focoNoMais(): boolean;
  destruir(): void;
}

/** `linha`: a do terminal, em corpo-terminal.ts. `aoPerderFoco`: o painel ou o botão com o foco saiu da vista. */
export function montarColuna(linha: HTMLElement, aoPerderFoco: () => void): ColunaSubagentes {
  let paineis: PainelSubagente[] = [];
  let visiveis: PainelSubagente[] = [];
  let pagina = 0;
  let max = 0;

  const coluna = el('div', 'sa');
  const lista = el('div', 'sa-lista');
  const mais = botao('sa-mais');
  mais.hidden = true;
  mais.addEventListener('click', () => {
    const noPainel = comFoco() >= 0;
    desenhar(pagina + 1);
    if (noPainel) aoPerderFoco();
  });
  coluna.append(lista, mais);
  // Clicar num título, num X ou no "+N subagentes" não tira o teclado de onde se digita; no texto, o xterm pega o foco.
  coluna.addEventListener('mousedown', (e) => {
    if (e.target instanceof Element && !e.target.closest('.xterm')) e.preventDefault();
  });

  const maximo = (): number =>
    (getComputedStyle(linha).flexDirection === 'column' ? MAX_SUBAGENTES_VISIVEIS.embaixo : MAX_SUBAGENTES_VISIVEIS.aoLado);

  const comFoco = (): number => paineis.findIndex((p) => p.el.contains(document.activeElement));
  /** As páginas andam quando um painel termina ou cabem menos: o que está com o foco nunca sai da vista por isso. */
  const redesenhar = (): void => {
    const i = comFoco();
    desenhar(i < 0 ? pagina : Math.floor(i / maximo()));
  };

  function desenhar(pedida: number): void {
    max = maximo();
    const d = dividirSubagentes(paineis, pedida, max);
    pagina = d.pagina;
    visiveis = d.visiveis;
    // Quem já está na lista não é movido: perderia o foco e a rolagem.
    let proximo = lista.firstElementChild;
    for (const p of paineis) {
      if (p.el === proximo) proximo = proximo.nextElementSibling; else lista.insertBefore(p.el, proximo);
      p.definirAVista(visiveis.includes(p));
    }
    const perdeFoco = d.ocultos === 0 && document.activeElement === mais;
    mais.hidden = d.ocultos === 0;
    mais.textContent = textoFaixaSubagentes(d.ocultos);
    mais.title = rotuloFaixaSubagentes(d.ocultos, d.pagina, d.paginas);
    mais.setAttribute('aria-label', `${mais.textContent}. ${mais.title}`); // começa pelo que se vê, para quem comanda por voz
    if (perdeFoco) aoPerderFoco();
  }

  linha.append(coluna);
  const observador = new ResizeObserver(() => { if (maximo() !== max) redesenhar(); });
  observador.observe(linha);

  return {
    pintar(novos) { paineis = novos; redesenhar(); },
    aVista: () => visiveis,
    focoNoMais: () => document.activeElement === mais,
    destruir() { observador.disconnect(); coluna.remove(); },
  };
}
