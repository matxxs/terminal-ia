// O que um terminal novo pode ser, um botão por opção: os mesmos no menu "+" e na tela sem terminais.
import { chaveDaOpcao, type OpcaoTerminal } from '../telas/terminais-logica.ts';
import { el } from './dom.ts';
import { logoCli } from './logo-cli.ts';
import { botao } from './pecas.ts';

export interface OpcoesTerminal {
  botoes: HTMLButtonElement[];
  /**
   * Refaz o nome e a situação de cada opção no lugar: a procura pelas CLIs pode terminar com o menu já aberto, e uma conta, mudar de
   * nome. Devolve false, sem mudar nada, se as opções não são as mesmas, na mesma ordem (uma conta entrou ou saiu, ou a da pasta, que
   * vem primeiro, mudou): quem chama monta outras.
   */
  pintar(opcoes: OpcaoTerminal[]): boolean;
}

/** `aoEscolher`: a opção como estava ao ser escolhida. Cada botão leva a chave dela em data-chave. */
export function montarOpcoes(opcoes: OpcaoTerminal[], aoEscolher: (o: OpcaoTerminal) => void): OpcoesTerminal {
  const botoes = new Map<string, { el: HTMLButtonElement; nome: HTMLElement; nota: HTMLElement; situacao: HTMLElement; opcao: OpcaoTerminal }>();
  for (const o of opcoes) {
    const b = botao('op');
    b.dataset.chave = chaveDaOpcao(o);
    const nome = el('span', 'op-nome');
    const nota = el('span', 'op-nota');
    const situacao = el('span', 'op-situacao');
    b.append(logoCli(o.tipo, 'op-logo'), nome, nota, situacao);
    const item = { el: b, nome, nota, situacao, opcao: o };
    b.addEventListener('click', (e) => {
      if (e.detail < 2 && b.getAttribute('aria-disabled') !== 'true') aoEscolher(item.opcao);
    });
    // Enter segurado ao abrir o menu, ou ao fechar o último terminal: não escolhe sozinho.
    b.addEventListener('keydown', (e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
    botoes.set(chaveDaOpcao(o), item);
  }
  const pintar = (novas: OpcaoTerminal[]): boolean => {
    const ordem = [...botoes.keys()];
    if (novas.length !== ordem.length || novas.some((o, i) => chaveDaOpcao(o) !== ordem[i])) return false;
    for (const o of novas) {
      const b = botoes.get(chaveDaOpcao(o))!;
      b.opcao = o;
      // aria-disabled (e não disabled): continua recebendo o foco, e o leitor de tela lê o motivo.
      if (o.disponivel) b.el.removeAttribute('aria-disabled'); else b.el.setAttribute('aria-disabled', 'true');
      b.nome.textContent = o.nome;
      b.nota.textContent = o.daPasta ? 'desta pasta' : '';
      b.situacao.textContent = o.situacao;
    }
    return true;
  };
  pintar(opcoes);
  return { botoes: [...botoes.values()].map((b) => b.el), pintar };
}
