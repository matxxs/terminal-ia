// O menu de botão direito (também Shift+F10 e a tecla de menu): um popover no body, aberto logo abaixo do elemento em que
// se clicou, com itens navegáveis pelas setas. Usado pelas pastas do menu lateral e pela árvore do painel Arquivos.
import { indiceDaTecla } from '../a11y.ts';
import { el } from './dom.ts';

export interface ItemMenuContexto {
  texto: string;
  /** Chamada depois de o menu fechar (o foco já voltou ao elemento de onde ele abriu). */
  aoEscolher: () => void;
}

export interface MenuContexto {
  /** `rotulo`: o nome do menu para quem usa leitor de tela; `descricao`: a linha de texto no alto (o caminho). */
  abrir(ancora: HTMLElement, rotulo: string, descricao: string, itens: ItemMenuContexto[]): void;
  fechar(): void;
  remover(): void;
}

/** O menu foi pedido pelo teclado: a tecla de menu ou Shift+F10. */
export function pedidoDeMenuPeloTeclado(e: KeyboardEvent): boolean {
  return e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey && !e.ctrlKey && !e.altKey);
}

export function montarMenuContexto(id: string): MenuContexto {
  const menu = el('div', 'menu menu-contexto');
  menu.id = id;
  menu.popover = 'auto';
  const descricao = el('p', 'menu-texto');
  descricao.id = `${id}-caminho`;
  const lista = el('div', 'menu-itens');
  lista.setAttribute('role', 'menu');
  lista.setAttribute('aria-describedby', descricao.id);
  menu.append(descricao, lista);
  document.body.append(menu);
  let botoes: HTMLButtonElement[] = [];

  const aberto = (): boolean => menu.matches(':popover-open');
  lista.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { menu.hidePopover(); return; } // o foco volta ao elemento de origem, e o Tab segue dali
    const i = indiceDaTecla(e.key, botoes.findIndex((x) => x === document.activeElement), botoes.length);
    if (i === null) return;
    e.preventDefault();
    botoes[i]!.focus();
  });
  // O foco foi para outro lugar (F6, um clique que não fecha o popover): o menu não fica aberto para trás.
  menu.addEventListener('focusout', (e) => {
    if (e.relatedTarget instanceof Node && !menu.contains(e.relatedTarget) && aberto()) menu.hidePopover();
  });

  return {
    abrir(ancora, rotulo, texto, itens) {
      if (aberto()) menu.hidePopover();
      botoes = itens.map((item, i) => {
        const b = el('button', 'menu-item', item.texto);
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.tabIndex = -1;
        b.autofocus = i === 0; // o popover leva o foco ao primeiro item ao aparecer
        // Fechar devolve o foco ao elemento de origem: o que o item abre (uma pergunta) volta para ele no Cancelar.
        b.addEventListener('click', () => { menu.hidePopover(); item.aoEscolher(); });
        return b;
      });
      lista.replaceChildren(...botoes);
      lista.setAttribute('aria-label', rotulo);
      descricao.textContent = texto;
      descricao.hidden = texto === '';
      ancora.focus();
      menu.showPopover({ source: ancora });
    },
    fechar() { if (aberto()) menu.hidePopover(); },
    remover() { menu.remove(); },
  };
}
