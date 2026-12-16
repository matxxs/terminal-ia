// Peças da tela de Atalhos: o botão, as teclas desenhadas, a linha de uma ação e o campo que escuta. Sem regra nenhuma.
import { MOTIVO_OBRIGATORIA, falaCombinacao, partesCombinacao } from '../../shared/atalhos.ts';
import type { Acao, Combinacao } from '../../shared/atalhos.ts';
import { el } from '../componentes/dom.ts';

export function botao(rotulo: string, aoClicar: () => void, classe = 'btn'): HTMLButtonElement {
  const b = el('button', classe, rotulo);
  b.type = 'button';
  // Do clique duplo só vale o primeiro: ele pode mudar a tela, e o segundo cairia em outro botão. Pelo teclado, detail é 0.
  b.addEventListener('click', (e) => { if (e.detail < 2) aoClicar(); });
  return b;
}

/** Teclas desenhadas para os olhos e por extenso para o leitor de tela. */
export function teclas(c: Combinacao | null): Node[] {
  if (c === null) return [el('span', 'at-sem', 'Sem atalho')];
  const visual = el('span', 'at-combinacao');
  visual.setAttribute('aria-hidden', 'true');
  partesCombinacao(c).forEach((p, i) => {
    if (i > 0) visual.append(el('span', 'at-mais', '+'));
    visual.append(el('kbd', 'at-tecla', p));
  });
  return [visual, el('span', 'so-leitor', falaCombinacao(c))];
}

export interface PecasDaLinha {
  li: HTMLLIElement;
  /** "Personalizado". */
  selo: HTMLElement;
  celula: HTMLElement;
  acoes: HTMLElement;
  /** Abaixo da linha, só com ela aberta. */
  detalhe: HTMLElement;
  alterar: HTMLButtonElement;
  tirar: HTMLButtonElement;
  restaurar: HTMLButtonElement;
}

/** Os três botões ainda não estão em `acoes`: quem pinta a linha os põe. */
export function montarLinha(a: Acao, ao: { alterar(): void; remover(): void; restaurar(): void }): PecasDaLinha {
  const li = el('li', 'at-linha');
  li.dataset.acao = a.id;
  const nome = el('div', 'at-nome');
  const selo = el('span', 'ap-selo', 'Personalizado');
  nome.append(el('span', undefined, a.rotulo), selo);
  if (a.obrigatoria) nome.append(el('span', 'at-nota', MOTIVO_OBRIGATORIA));
  const celula = el('div', 'at-teclas');
  const acoes = el('div', 'at-acoes');
  const detalhe = el('div', 'at-detalhe');
  detalhe.hidden = true;
  li.append(nome, celula, acoes, detalhe);

  const alterar = botao('Alterar', ao.alterar);
  const tirar = botao('Remover', ao.remover);
  const restaurar = botao('Restaurar', ao.restaurar);
  alterar.setAttribute('aria-label', `Alterar o atalho de ${a.rotulo}`);
  tirar.setAttribute('aria-label', `Remover o atalho de ${a.rotulo}`);
  restaurar.setAttribute('aria-label', `Restaurar o atalho de ${a.rotulo}`);
  return { li, selo, celula, acoes, detalhe, alterar, tirar, restaurar };
}

/** O campo que recebe a nova combinação e a mensagem dele. */
export function criarEscuta(a: Acao, idMsg: string): { campo: HTMLInputElement; msg: HTMLElement } {
  const campo = el('input', 'at-campo');
  campo.type = 'text';
  campo.readOnly = true; // recebe as teclas sem escrever; para o leitor de tela é um campo, e ele entrega as teclas
  campo.placeholder = 'Pressione as teclas…';
  campo.setAttribute('aria-label', `Nova combinação para ${a.rotulo}`);
  campo.setAttribute('aria-describedby', idMsg);
  const msg = el('p', 'at-msg');
  msg.id = idMsg;
  msg.setAttribute('aria-live', 'assertive');
  msg.textContent = 'Escutando: pressione a nova combinação. Esc cancela.';
  return { campo, msg };
}
