// Peças de DOM comuns à tela de terminais, à barra de abas e aos menus.
const NS = 'http://www.w3.org/2000/svg';

export const ICONES = {
  pasta: 'M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  mais: 'M12 5v14M5 12h14',
  opcoes: 'M5 12h.01M12 12h.01M19 12h.01',
  fechar: 'M6 6l12 12M18 6L6 18',
};

export function icone(d: string): SVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'icone');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe = '', texto = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  e.textContent = texto;
  return e;
}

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
