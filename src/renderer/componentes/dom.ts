export function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

/**
 * Põe na área principal a tela que abre, no lugar da anterior. As telas de projeto (section.tt) ficam: elas vivem até o projeto
 * sair do app, escondidas enquanto outra tela está aberta (telas/lados.ts).
 */
export function trocarConteudo(raiz: HTMLElement, ...novos: Node[]): void {
  for (const n of [...raiz.childNodes]) if (!(n instanceof HTMLElement && n.matches('section.tt'))) n.remove();
  raiz.prepend(...novos);
}

const NS = 'http://www.w3.org/2000/svg';
/** Ícone de traço, decorativo (o texto ao lado dá o nome). `lado`: a caixa do desenho, 24x24 ou, nos de traço de 1px, 16x16. */
export function icone(d: string, lado = 24): SVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', `0 0 ${lado} ${lado}`);
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'icone');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}

export const ICONE_BAIXAR = 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14';

export function botao(classe: string, texto: string, aoClicar: () => void): HTMLButtonElement {
  const b = el('button', classe, texto);
  b.type = 'button';
  b.addEventListener('click', aoClicar);
  return b;
}

/** Opções em pílulas: botões de rádio de verdade (setas do teclado e leitor de tela), com a marca no CSS. */
export function pilulas<T extends string>(
  legenda: string, nome: string, opcoes: readonly (readonly [T, string])[], marcada: T, aoMudar: (v: T) => void,
): { raiz: HTMLFieldSetElement; marcar: (v: T) => void } {
  const raiz = el('fieldset', 'pilulas');
  raiz.append(el('legend', 'so-leitor', legenda));
  const radios = opcoes.map(([valor, rotulo]) => {
    const r = el('input', 'pilula-radio');
    r.type = 'radio';
    r.name = nome;
    r.value = valor;
    r.checked = valor === marcada;
    r.addEventListener('change', () => aoMudar(valor));
    const l = el('label', 'pilula');
    l.append(r, el('span', undefined, rotulo));
    raiz.append(l);
    return r;
  });
  return { raiz, marcar: (v) => { for (const r of radios) r.checked = r.value === v; } };
}
