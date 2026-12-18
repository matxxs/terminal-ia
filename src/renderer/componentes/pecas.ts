// Botões e ícones comuns à tela de terminais, à barra de abas e aos menus.
import { el, icone } from './dom.ts';

export const ICONES = {
  pasta: 'M3 5.5h5.6l2.2 2H21v11.3H3z',
  mais: 'M12 5v14M5 12h14',
  opcoes: 'M5 12h.01M12 12h.01M19 12h.01',
  fechar: 'M6 6l12 12M18 6L6 18',
  recolher: 'M5 12h14',
};

export function botao(classe: string, texto = '', d?: string): HTMLButtonElement {
  const b = el('button', classe);
  b.type = 'button';
  if (d) b.append(icone(d));
  b.append(texto);
  return b;
}

/** Nome do que não mostra o texto inteiro: no aria-label e, igual, na dica do mouse (title). */
export function rotular(e: HTMLElement, rotulo: string): void {
  e.setAttribute('aria-label', rotulo);
  e.title = rotulo;
}
