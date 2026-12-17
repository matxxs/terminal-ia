// Menu que abre logo abaixo de um botão ("+" e "⋯"), no padrão menu button do APG. O popover do navegador abre, fecha
// (botão, clique fora, Esc) e devolve o foco ao botão; o CSS o prende ao botão e o mantém dentro da janela. Ele fica por
// cima da tela: abrir e fechar não muda o tamanho de nada.
import { indiceDaTecla } from '../a11y.ts';
import { el } from './dom.ts';

export interface OpcoesMenu {
  id: string;
  /** Texto acima dos itens, que o leitor de tela lê ao abrir. */
  texto?: string;
  /** Outro parágrafo, abaixo do texto, que quem chama preenche; vazio, não aparece. */
  nota?: HTMLElement;
  /** Antes de aparecer: a hora de mostrar ou esconder itens (hidden). */
  aoAbrir?: () => void;
}

function colocarItens(lista: HTMLElement, itens: readonly HTMLButtonElement[]): void {
  for (const i of itens) { i.setAttribute('role', 'menuitem'); i.tabIndex = -1; }
  lista.replaceChildren(...itens);
}

/** Por menu: troca os itens de um menu já montado (as opções do "+" mudam quando uma conta entra ou sai). */
const trocas = new WeakMap<HTMLElement, (itens: HTMLButtonElement[]) => void>();
export function trocarItens(menu: HTMLElement, itens: HTMLButtonElement[]): void {
  trocas.get(menu)?.(itens);
}

/** O popover com os textos e a lista de itens, já ligado ao botão que o abre; ainda sem ouvir nada. */
function criarMenu(botao: HTMLButtonElement, itens: HTMLButtonElement[], opcoes: OpcoesMenu): { menu: HTMLElement; lista: HTMLElement } {
  const menu = el('div', 'menu');
  menu.id = opcoes.id;
  menu.popover = 'auto';
  const lista = el('div', 'menu-itens');
  lista.setAttribute('role', 'menu');
  lista.setAttribute('aria-label', botao.getAttribute('aria-label') ?? '');
  // Fora do role="menu", que só pode ter itens.
  const textos = [...(opcoes.texto ? [el('p', 'menu-texto', opcoes.texto)] : []), ...(opcoes.nota ? [opcoes.nota] : [])];
  textos.forEach((p, i) => { p.id = `${opcoes.id}-texto-${i}`; });
  if (textos.length > 0) lista.setAttribute('aria-describedby', textos.map((p) => p.id).join(' '));
  menu.append(...textos);
  colocarItens(lista, itens);
  menu.append(lista);

  botao.setAttribute('aria-haspopup', 'menu');
  botao.setAttribute('aria-expanded', 'false');
  botao.popoverTargetElement = menu;
  return { menu, lista };
}

const desativado = (i: HTMLElement): boolean => i.getAttribute('aria-disabled') === 'true';

/** Devolve o menu, que vai no DOM logo depois do botão. Item com aria-disabled recebe o foco, mas não fecha o menu. */
export function montarMenu(botao: HTMLButtonElement, iniciais: HTMLButtonElement[], opcoes: OpcoesMenu): HTMLElement {
  const { menu, lista } = criarMenu(botao, iniciais, opcoes);
  let itens = iniciais;
  trocas.set(menu, (novos) => { itens = novos; colocarItens(lista, novos); });
  const visiveis = (): HTMLButtonElement[] => itens.filter((i) => !i.hidden);
  let peloFim = false;
  const aoAbrirOuFechar = (e: ToggleEvent): void => {
    const abrir = e.newState === 'open';
    botao.setAttribute('aria-expanded', String(abrir));
    if (!abrir) return;
    opcoes.aoAbrir?.();
    const livres = visiveis().filter((i) => !desativado(i));
    const primeiro = peloFim ? livres.at(-1) : livres[0];
    peloFim = false;
    for (const i of itens) i.autofocus = i === primeiro; // o popover leva o foco a ele ao aparecer
  };

  // Com o menu aberto, apertar o mouse no botão levaria o foco a ele: o menu fecharia ali (focusout), e o clique o reabriria.
  botao.addEventListener('mousedown', (e) => { if (menu.matches(':popover-open')) e.preventDefault(); });
  // O segundo clique de um clique duplo fecharia o menu que o primeiro abriu.
  botao.addEventListener('click', (e) => { if (e.detail > 1) e.preventDefault(); });
  botao.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    peloFim = e.key === 'ArrowUp';
    menu.showPopover({ source: botao });
  });
  menu.addEventListener('beforetoggle', aoAbrirOuFechar);
  lista.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { menu.hidePopover(); return; } // o foco volta ao botão, e o Tab segue dali
    const alvos = visiveis();
    const i = indiceDaTecla(e.key, alvos.findIndex((x) => x === document.activeElement), alvos.length);
    if (i === null) return;
    e.preventDefault();
    alvos[i]!.focus();
  });
  // Na captura: quando a ação do item roda, o menu já fechou e o foco já está no botão.
  lista.addEventListener('click', (e) => {
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('[role="menuitem"]') : null;
    if (item && !desativado(item)) menu.hidePopover();
  }, true);
  // O foco foi para outro lugar (F6, terminal novo): o menu não fica aberto para trás.
  menu.addEventListener('focusout', (e) => {
    if (e.relatedTarget instanceof Node && !menu.contains(e.relatedTarget) && menu.matches(':popover-open')) menu.hidePopover();
  });
  return menu;
}
