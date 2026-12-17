// A tela de terminais: a de cada projeto aberto nesta execução do app, cada uma com a sua montarTerminais. A do projeto à vista
// aparece; com a opção "Mostrar dois projetos lado a lado", as duas. As outras ficam guardadas: montadas, invisíveis e inertes,
// recebendo a saída dos terminais. Trocar de projeto, ir a outra tela do app e voltar só guarda e mostra: nada é refeito nem
// reproduzido de novo. A tela só é desmontada quando o projeto é fechado ou sai do app. Trocar, abrir ou fechar um lado nunca
// remonta o outro nem o tira do lugar no DOM: os terminais dele continuam com a rolagem, a seleção e o foco. As regras estão em
// lados-logica.ts.
import type { Projeto, TerminalReg } from '../../main/db.ts';
import type { ControleTerminais } from '../atalhos-acoes.ts';
import { el, trocarConteudo } from '../componentes/dom.ts';
import { montarDivisoria } from '../componentes/divisoria.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { definirInerte } from '../componentes/xterm-pausa.ts';
import { prefixoLivre, projetoEmUso, situacaoDaTela, type SituacaoTela, type Vista } from './lados-logica.ts';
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
  /**
   * Aplica a vista, com a tela de terminais aberta (senão, nada). O foco só muda se for pedido ou se estava no que saiu: vai
   * para o lado em uso.
   */
  pintar(levarFoco?: boolean): void;
  /** A tela de terminais abriu: tira da área a tela anterior e mostra os projetos da vista, montando o que falta. */
  mostrar(): void;
  /** Outra tela do app abriu: as de projeto ficam guardadas até mostrar(). */
  guardar(): void;
  /** O projeto foi fechado ou saiu do app: a tela dele é desmontada (à vista, no próximo pintar, para o foco ir ao lado que fica). */
  fechar(id: number): void;
  /** Aba que o main já criou por outro caminho: vai para a tela do projeto dela, à vista ou guardada. false: ela não está montada. */
  receber(reg: TerminalReg): boolean;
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
  /** A tela de terminais está aberta: sem ela, todas ficam guardadas. */
  let mostrando = false;
  /** Fechados com a tela à vista: saem no próximo pintar, depois de saber se o foco estava neles. */
  const fechando = new Set<number>();
  /** Os da vista no último pintar: o que acabou de aparecer é o que muda de lugar no DOM, se for preciso. */
  let antes: readonly number[] = [];
  const emUso = (id: number): boolean => mostrando && projetoEmUso(g.vista()) === id;
  const situacao = (id: number): SituacaoTela => situacaoDaTela(id, g.vista(), g.naTela(), mostrando);
  const divisoria = montarDivisoria({
    proporcao: () => g.vista().proporcao, largura: g.largura, aoMover: g.aoMoverDivisoria, aoSoltar: g.aoSoltarDivisoria,
  });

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
    const prefixo = prefixoLivre([...lados.values()].map((l) => l.prefixo));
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
          if (posicao === 0) raiz.prepend(s); else raiz.append(s);
        },
        emUso: () => emUso(id),
        naTela: () => situacao(id) === 'aVista',
        guardada: () => situacao(id) === 'guardada',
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

  /** Desmonta a tela do projeto: os xterms, as assinaturas, a vigia da pasta e o elemento. */
  function desmontar(id: number): void {
    fechando.delete(id);
    const l = lados.get(id);
    if (!l) return;
    l.limpar();
    l.secao.remove();
    lados.delete(id);
  }

  /** Com dois na vista, o da esquerda vem antes no DOM (a ordem da leitura e do Tab): muda de lugar só o que acabou de aparecer. */
  function ordenar(ids: readonly number[]): void {
    const [esquerda, direita] = ids.map((id) => lados.get(id)!);
    if (!esquerda || !direita || esquerda.secao.compareDocumentPosition(direita.secao) & Node.DOCUMENT_POSITION_FOLLOWING) return;
    if (antes.includes(ids[0]!)) esquerda.secao.after(direita.secao); else direita.secao.before(esquerda.secao);
  }

  function pintar(levarFoco = false): void {
    if (!mostrando) return;
    const { ids, ligada } = g.vista();
    const naTela = g.naTela();
    const tinhaFoco = document.activeElement !== null && document.activeElement !== document.body;
    for (const id of [...fechando]) desmontar(id);
    ids.forEach((id, i) => { if (!lados.has(id)) montar(id, i); });
    ordenar(ids);
    antes = ids;
    raiz.classList.toggle('ld', naTela.length === 2);
    raiz.classList.toggle('ld-pilha', ids.length > naTela.length);
    for (const [id, l] of lados) {
      const s = situacao(id);
      definirInerte(l.secao, s !== 'aVista');
      l.secao.classList.toggle('tt-guardada', s === 'guardada');
      l.secao.classList.toggle('ld-em-uso', ligada && emUso(id));
      // O nome e o X, só com a opção ligada; o título da tela, só para leitor, continua o primeiro.
      if (!ligada) l.cabeca.remove(); else if (!l.cabeca.isConnected) l.secao.firstElementChild!.after(l.cabeca);
      l.cabeca.hidden = naTela.length < 2;
    }
    pintarDivisoria();
    for (const l of lados.values()) l.mudou(); // o lado que aparece retoma a aba à vista dele (terminais.ts, cuidarDaVista)
    const atual = lados.get(projetoEmUso(g.vista()) ?? -1);
    if (!atual) return; // o último saiu: o app vai para outra tela
    g.aoTrocarControle(atual.controle);
    if (levarFoco || (tinhaFoco && focoPerdido())) atual.controle.focar();
  }

  return {
    pintar,
    mostrar() {
      if (mostrando) return;
      mostrando = true;
      trocarConteudo(raiz); // a tela de antes sai; as de projeto ficam
      pintar();
    },
    guardar() {
      if (!mostrando) return;
      mostrando = false;
      antes = [];
      for (const id of [...fechando]) desmontar(id);
      if (divisoria.el.isConnected) { divisoria.largar(); divisoria.el.remove(); }
      raiz.classList.remove('ld', 'ld-pilha');
      raiz.style.removeProperty('--ld-esquerda');
      raiz.style.removeProperty('--ld-direita');
      for (const l of lados.values()) {
        definirInerte(l.secao, true);
        l.secao.classList.add('tt-guardada');
        l.secao.classList.remove('ld-em-uso');
      }
      for (const l of lados.values()) l.mudou();
    },
    fechar(id) {
      if (!lados.has(id)) return;
      if (mostrando && g.vista().ids.includes(id)) fechando.add(id); else desmontar(id);
    },
    receber(reg) {
      lados.get(reg.projetoId)?.controle.receber(reg);
      return lados.has(reg.projetoId);
    },
  };
}
