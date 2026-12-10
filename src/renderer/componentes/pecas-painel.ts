// Peças comuns ao cabeçalho do painel e à fila de terminais: ícone, "#N · nome" e status (ponto e texto).
import type { EstadoTerminal } from '../../shared/eventos.ts';
import { TEXTO_SEM_ESTADO, textoDoEstado } from './estado-texto.ts';

const NS = 'http://www.w3.org/2000/svg';

export function icone(d: string, classe = 'icone'): SVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', classe);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}

export function span(classe: string, texto = ''): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = classe;
  s.textContent = texto;
  return s;
}

/** "#2 · revisor" ou só "#2". O número fica num elemento próprio: quando falta espaço, só o nome encolhe. */
export function pintarNome(alvo: HTMLElement, numero: string | null, nome: string | null): void {
  const partes: HTMLElement[] = [];
  if (numero !== null) {
    const num = span('ct-num');
    const cerquilha = span('', '#');
    cerquilha.setAttribute('aria-hidden', 'true'); // só para os olhos: o leitor de tela lê "2 · revisor"
    num.append(cerquilha, document.createTextNode(numero));
    partes.push(num);
  }
  if (nome !== null) partes.push(span('ct-nome', numero === null ? nome : ` · ${nome}`));
  alvo.replaceChildren(...partes);
}

export function montarEstado(alvo: HTMLElement): void {
  const ponto = span('ct-ponto');
  ponto.setAttribute('aria-hidden', 'true');
  alvo.replaceChildren(ponto, span('ct-estado-texto'));
}

/** O status nunca é só cor: o texto vai sempre ao lado do ponto. */
export function pintarEstado(alvo: HTMLElement, e: EstadoTerminal | null): void {
  const classe = `ct-estado ct-estado-${e ?? 'nenhum'}`;
  if (alvo.className === classe) return;
  alvo.className = classe;
  alvo.querySelector('.ct-estado-texto')!.textContent = e ? textoDoEstado(e) : TEXTO_SEM_ESTADO;
}
