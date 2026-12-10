// Peças comuns ao cabeçalho do painel e à fila de terminais: ícone, nome do terminal e status (ponto e texto).
import type { EstadoTerminal } from '../../shared/eventos.ts';
import { SEPARADOR_NOME } from '../../shared/nome-terminal.ts';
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

/** "#2"; vazio em título gravado sem número. */
export function pintarNumero(alvo: HTMLElement, numero: string | null): void {
  if (numero === null) { alvo.replaceChildren(); return; }
  const cerquilha = span('', '#');
  cerquilha.setAttribute('aria-hidden', 'true'); // só para os olhos: o leitor de tela lê "2 - Corrigir login"
  alvo.replaceChildren(cerquilha, document.createTextNode(numero));
}

export interface NomeNoPainel { el: HTMLElement; pintar(nome: string | null): void }

/**
 * "Claude Code - Corrigir login" ou "#2 - Corrigir login"; sem nome próprio, só o `inicio` (a CLI ou o número),
 * que nunca encolhe. O nome da conversa muda sozinho: só o texto é trocado, nunca os elementos, para não perder
 * um clique nem o foco. `dir`: um nome em árabe ou hebraico não embaralha o resto e é cortado no fim dele.
 */
export function montarNome(classe: string, inicio: HTMLElement): NomeNoPainel {
  const el = span(classe);
  const separador = span('ct-sep');
  const proprio = span('ct-nome');
  proprio.dir = 'auto';
  el.append(inicio, separador, proprio);
  return {
    el,
    pintar(nome) {
      separador.textContent = nome === null || inicio.textContent === '' ? '' : SEPARADOR_NOME;
      proprio.textContent = nome;
    },
  };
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
