// A tela de terminais com a opção "Mostrar dois projetos lado a lado" ligada: um ou dois projetos, cada um com a sua
// montarTerminais, viva enquanto o projeto está à vista. Trocar, abrir ou fechar um lado nunca remonta o outro nem o tira do
// lugar no DOM: os terminais dele continuam com a rolagem, a seleção e o foco. As regras estão em lados-logica.ts.
import type { Projeto } from '../../main/db.ts';
import type { ControleTerminais } from '../atalhos-acoes.ts';
import { el } from '../componentes/dom.ts';
import { montarDivisoria } from '../componentes/divisoria.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { projetoEmUso, type Vista } from './lados-logica.ts';
import { montarTerminais, type ContextoTerminais } from './terminais.ts';

export interface GanchosLados {
  vista(): Vista;
  /** Os que cabem na área, da esquerda para a direita. */
  naTela(): readonly number[];
  /** Da área, em px. */
  largura(): number;
  projeto(id: number): Projeto;
  contexto(p: Projeto): ContextoTerminais;
  /** Clique ou foco num lado que não era o em uso. `levarFoco`: o clique pode cair onde nada recebe o foco. */
  aoUsar(id: number, levarFoco: boolean): void;
  aoTirar(id: number): void;
  aoMoverDivisoria(proporcao: number): void;
  aoSoltarDivisoria(): void;
  /** A tela do lado em uso, para os atalhos. */
  aoTrocarControle(c: ControleTerminais): void;
}

export interface TelaLados {
  /** Aplica a vista. O foco só muda se for pedido ou se estava no que saiu: vai para o lado em uso. */
  pintar(levarFoco?: boolean): void;
  destruir(): void;
}

interface Lado {
  prefixo: string; nome: string; secao: HTMLElement; cabeca: HTMLElement; controle: ControleTerminais; limpar: () => void;
  /** Avisa a tela do lado que ele pode ter aparecido, sumido, ficado em uso ou deixado de estar. */
  mudou: () => void;
}

/** O X da linha do nome: ele tira o lado da vista, e o teclado não deve ir antes para o lado que vai sair. */
const noX = (e: Event): boolean => e.target instanceof Element && e.target.closest('.ld-cab > .btn-icone') !== null;

export function montarLados(raiz: HTMLElement, g: GanchosLados): TelaLados {
  const lados = new Map<number, Lado>();
  const emUso = (id: number): boolean => projetoEmUso(g.vista()) === id;
  const divisoria = montarDivisoria({
    proporcao: () => g.vista().proporcao, largura: g.largura, aoMover: g.aoMoverDivisoria, aoSoltar: g.aoSoltarDivisoria,
  });
  raiz.replaceChildren();

  /** O nome do projeto e o X, que só aparecem com dois à vista. */
  function montarCabeca(p: Projeto): HTMLElement {
    const cabeca = el('div', 'ld-cab');
    const nome = el('p', 'ld-nome', p.nome);
    nome.title = p.caminho;
    const x = botao('btn-icone', '', ICONES.fechar);
    rotular(x, `Tirar ${p.nome} da vista (os terminais continuam rodando)`);
    x.addEventListener('click', (e) => {
      if (e.detail > 1) return;
      g.aoTirar(p.id);
      // O segundo clique de um clique duplo cairia no que tomou o lugar do X: o "⋯" ou uma aba do lado que ficou, que o
      // dblclick renomearia.
      const tipos = ['mousedown', 'click', 'dblclick'] as const;
      const engolir = (ev: MouseEvent): void => { if (ev.detail > 1) { ev.preventDefault(); ev.stopPropagation(); } };
      for (const t of tipos) window.addEventListener(t, engolir, true);
      setTimeout(() => { for (const t of tipos) window.removeEventListener(t, engolir, true); }, 600);
    });
    cabeca.append(nome, x);
    // O clique não deixa o teclado no X nem em nada: ele fica no terminal deste lado.
    cabeca.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (noX(e)) return;
      const l = lados.get(p.id);
      if (l && !l.secao.contains(document.activeElement)) l.controle.focar();
    });
    return cabeca;
  }

  function montar(id: number, posicao: number): void {
    const p = g.projeto(id);
    const prefixo = [...lados.values()].some((l) => l.prefixo === 'tt') ? 'tt2' : 'tt';
    const cabeca = montarCabeca(p);
    let secao!: HTMLElement;
    let controle!: ControleTerminais;
    let mudou = (): void => {};
    const limpar = montarTerminais(raiz, p, {
      ...g.contexto(p),
      aoAbrir: (c) => { controle = c; },
      lugar: {
        prefixo,
        colocar: (s) => {
          secao = s;
          s.firstElementChild!.after(cabeca); // o título da tela, só para leitor, continua o primeiro
          if (posicao === 0) raiz.prepend(s); else raiz.append(s);
        },
        emUso: () => emUso(id),
        naTela: () => g.naTela().includes(id),
        aoMudar: (cb) => { mudou = cb; },
      },
    });
    // Na captura: o lado já é o em uso, com o foco nele, quando o que foi clicado decide o que fazer com o foco.
    secao.addEventListener('mousedown', (e) => { if (!emUso(id) && !noX(e)) g.aoUsar(id, true); }, true);
    secao.addEventListener('focusin', () => { if (!emUso(id)) g.aoUsar(id, false); });
    lados.set(id, { prefixo, nome: p.nome, secao, cabeca, controle, limpar, mudou: () => { mudou(); } });
  }

  const focoPerdido = (): boolean => {
    const a = document.activeElement;
    return a === null || a === document.body || a.closest('[inert]') !== null || !a.checkVisibility({ visibilityProperty: true });
  };

  function pintarDivisoria(): void {
    const [esquerda, direita] = g.naTela().map((id) => lados.get(id)!);
    if (!esquerda || !direita) {
      if (divisoria.el.isConnected) { divisoria.largar(); divisoria.el.remove(); }
      return;
    }
    if (divisoria.el.nextElementSibling !== direita.secao) direita.secao.before(divisoria.el);
    const { proporcao } = g.vista();
    raiz.style.setProperty('--ld-esquerda', `${proporcao * 1000}fr`);
    raiz.style.setProperty('--ld-direita', `${(1 - proporcao) * 1000}fr`);
    divisoria.pintar(esquerda.nome);
  }

  function pintar(levarFoco = false): void {
    const { ids } = g.vista();
    const naTela = g.naTela();
    const tinhaFoco = document.activeElement !== null && document.activeElement !== document.body;
    for (const [id, l] of lados) {
      if (ids.includes(id)) continue;
      l.limpar();
      l.secao.remove();
      lados.delete(id);
    }
    ids.forEach((id, i) => { if (!lados.has(id)) montar(id, i); });
    raiz.classList.toggle('ld', naTela.length === 2);
    raiz.classList.toggle('ld-pilha', ids.length > naTela.length);
    for (const [id, l] of lados) {
      l.secao.inert = !naTela.includes(id);
      l.secao.classList.toggle('ld-em-uso', emUso(id));
      l.cabeca.hidden = naTela.length < 2;
    }
    pintarDivisoria();
    for (const l of lados.values()) l.mudou(); // o lado que aparece retoma a aba à vista dele (terminais.ts, cuidarDaVista)
    const atual = lados.get(projetoEmUso(g.vista()) ?? -1);
    if (!atual) return; // o último saiu: o app vai para outra tela
    g.aoTrocarControle(atual.controle);
    if (levarFoco || (tinhaFoco && focoPerdido())) atual.controle.focar();
  }
  pintar();

  return {
    pintar,
    destruir() {
      divisoria.largar();
      for (const l of lados.values()) l.limpar();
      lados.clear();
      raiz.classList.remove('ld', 'ld-pilha');
      raiz.style.removeProperty('--ld-esquerda');
      raiz.style.removeProperty('--ld-direita');
    },
  };
}
