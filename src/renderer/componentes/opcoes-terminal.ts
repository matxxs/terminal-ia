// O que um terminal novo pode ser, um botão por opção: os mesmos no menu "+" e na tela sem terminais.
import type { TipoCli } from '../../shared/eventos.ts';
import type { OpcaoTerminal } from '../telas/terminais-logica.ts';
import { el } from './dom.ts';
import { logoCli } from './logo-cli.ts';
import { botao } from './pecas.ts';

export interface OpcoesTerminal {
  botoes: HTMLButtonElement[];
  /** Refaz a situação de cada opção no lugar: a procura pelas CLIs pode terminar com o menu já aberto. */
  pintar(opcoes: OpcaoTerminal[]): void;
}

export function montarOpcoes(opcoes: OpcaoTerminal[], aoEscolher: (tipo: TipoCli) => void): OpcoesTerminal {
  const botoes = new Map<TipoCli, { el: HTMLButtonElement; situacao: HTMLElement }>();
  for (const o of opcoes) {
    const b = botao('op');
    const situacao = el('span', 'op-situacao');
    b.append(logoCli(o.tipo, 'op-logo'), el('span', 'op-nome', o.nome), situacao);
    b.addEventListener('click', (e) => {
      if (e.detail < 2 && b.getAttribute('aria-disabled') !== 'true') aoEscolher(o.tipo);
    });
    // Enter segurado ao abrir o menu, ou ao fechar o último terminal: não escolhe sozinho.
    b.addEventListener('keydown', (e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
    botoes.set(o.tipo, { el: b, situacao });
  }
  const pintar = (novas: OpcaoTerminal[]): void => {
    for (const o of novas) {
      const b = botoes.get(o.tipo);
      if (!b) continue;
      // aria-disabled (e não disabled): continua recebendo o foco, e o leitor de tela lê o motivo.
      if (o.disponivel) b.el.removeAttribute('aria-disabled'); else b.el.setAttribute('aria-disabled', 'true');
      b.situacao.textContent = o.situacao;
    }
  };
  pintar(opcoes);
  return { botoes: [...botoes.values()].map((b) => b.el), pintar };
}
