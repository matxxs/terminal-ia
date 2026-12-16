// Histórico do Chat: "Nova conversa", busca e a lista por dia. Os itens que continuam nunca são recriados: uma conversa que
// sobe ao topo ou muda de nome não tira o foco, não fecha o menu dela nem perde um clique.
import { indiceDaTecla } from '../a11y.ts';
import type { ConversaChat } from '../../shared/chat.ts';
import { el } from '../componentes/dom.ts';
import { montarMenu } from '../componentes/menu.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { criarBusca } from './chat-busca.ts';
import type { Historico } from './chat-estado.ts';
import { agruparPorDia, type GrupoHistorico } from './chat-logica.ts';

export interface GanchosHistorico {
  aoNova: () => void;
  aoAbrir: (id: string) => void;
  aoBuscar: (texto: string) => void;
  aoCarregar: () => void;
  aoRenomear: (c: ConversaChat) => void;
  aoApagar: (c: ConversaChat) => void;
}

export interface PainelHistorico {
  el: HTMLElement;
  nova: HTMLButtonElement;
  pintar(h: Historico, aberta: string | null): void;
  /** Na conversa aberta; se ela não está na lista, em "Nova conversa". */
  focar(): void;
  destruir(): void;
}

interface Grupo { el: HTMLElement; lista: HTMLUListElement }
interface Item { el: HTMLLIElement; conversa: ConversaChat; abrir: HTMLButtonElement; titulo: HTMLElement; mais: HTMLButtonElement; menu: HTMLElement | null }

export function montarHistorico(ganchos: GanchosHistorico): PainelHistorico {
  const itens = new Map<string, Item>();
  const grupos = new Map<string, Grupo>();
  let aberta: string | null = null;
  let naVez: string | null = null; // o item em que o Tab entra: a lista inteira é uma parada só, e as setas andam nela
  let pintado = '';

  const raiz = el('section', 'ch-historico');
  raiz.id = 'ch-historico';
  raiz.setAttribute('aria-label', 'Conversas');
  const nova = botao('btn ch-nova', 'Nova conversa', ICONES.mais);
  nova.addEventListener('click', ganchos.aoNova);
  const busca = criarBusca(ganchos.aoBuscar, () => raiz.querySelector<HTMLElement>('.ch-abrir'));
  const topo = el('div', 'ch-historico-topo');
  topo.append(nova, busca.rotulo, busca.busca);

  const contagem = el('p', 'so-leitor');
  contagem.setAttribute('role', 'status');
  const rolagem = el('div', 'ch-lista');
  const recado = el('p', 'ch-recado');
  const recarregar = botao('btn ch-recarregar', 'Tentar de novo');
  recarregar.addEventListener('click', () => { nova.focus(); ganchos.aoCarregar(); });
  raiz.append(topo, contagem, rolagem, recado, recarregar);

  const itemEm = (alvo: EventTarget | null): Item | undefined =>
    (alvo instanceof Element ? itens.get(alvo.closest<HTMLElement>('.ch-item')?.dataset.id ?? '') : undefined);
  const ids = (): string[] => [...rolagem.querySelectorAll<HTMLElement>('.ch-item')].map((x) => x.dataset.id!);

  function darAVez(id: string | null): void {
    naVez = id;
    for (const [i, x] of itens) x.abrir.tabIndex = x.mais.tabIndex = i === id ? 0 : -1;
  }

  /** O menu só é montado quando alguém chega ao item: uma lista longa não cria centenas deles. */
  function garantirMenu(i: Item): void {
    if (i.menu) return;
    const renomear = botao('menu-item', 'Renomear');
    renomear.addEventListener('click', () => ganchos.aoRenomear(i.conversa));
    const apagar = botao('menu-item', 'Apagar');
    apagar.addEventListener('click', () => ganchos.aoApagar(i.conversa));
    i.menu = montarMenu(i.mais, [renomear, apagar], { id: `ch-menu-${i.conversa.id}` });
    i.el.append(i.menu);
  }

  function criar(c: ConversaChat): Item {
    const li = el('li', 'ch-item');
    li.dataset.id = c.id;
    const abrir = botao('ch-abrir');
    const titulo = el('span', 'ch-titulo');
    titulo.dir = 'auto';
    const ponto = el('span', 'ch-ponto');
    ponto.title = 'Respondendo';
    ponto.append(el('span', 'so-leitor', ', respondendo'));
    abrir.append(titulo, ponto);
    const mais = botao('btn-icone ch-mais', '', ICONES.opcoes);
    mais.setAttribute('aria-haspopup', 'menu');
    mais.setAttribute('aria-expanded', 'false');
    li.append(abrir, mais);
    const i: Item = { el: li, conversa: c, abrir, titulo, mais, menu: null };
    for (const tipo of ['pointerenter', 'focusin'] as const) li.addEventListener(tipo, () => garantirMenu(i), { once: true });
    mais.addEventListener('click', () => garantirMenu(i), { once: true, capture: true });
    return i;
  }

  function pintarItem(i: Item, c: ConversaChat): void {
    i.conversa = c;
    if (i.titulo.textContent !== c.titulo) {
      i.titulo.textContent = c.titulo;
      i.abrir.title = c.titulo;
      rotular(i.mais, `Opções de ${c.titulo}`);
      i.menu?.querySelector('[role="menu"]')?.setAttribute('aria-label', `Opções de ${c.titulo}`);
    }
    i.abrir.classList.toggle('ch-respondendo', c.respondendo);
    if (c.id === aberta) i.abrir.setAttribute('aria-current', 'true'); else i.abrir.removeAttribute('aria-current');
  }

  function aoTeclar(e: KeyboardEvent): void {
    const i = itemEm(e.target);
    if (!i || e.target !== i.abrir || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'F2' || e.key === 'Delete') {
      e.preventDefault();
      if (!e.repeat) (e.key === 'F2' ? ganchos.aoRenomear : ganchos.aoApagar)(i.conversa);
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const ordem = ids();
    itens.get(ordem[indiceDaTecla(e.key, ordem.indexOf(i.conversa.id), ordem.length)!]!)?.abrir.focus();
  }

  rolagem.addEventListener('focusin', (e) => { const i = itemEm(e.target); if (i && i.conversa.id !== naVez) darAVez(i.conversa.id); });
  rolagem.addEventListener('click', (e) => {
    const i = itemEm(e.target);
    if (i && e.target instanceof Element && e.target.closest('.ch-abrir')) ganchos.aoAbrir(i.conversa.id);
  });
  rolagem.addEventListener('keydown', aoTeclar);

  /** Troca de lugar sem tirar o foco nem fechar o menu aberto dentro do item. */
  const mover = (pai: Element, filho: Element, antesDe: Element | null): void => {
    if (filho.isConnected && pai.isConnected) pai.moveBefore(filho, antesDe); else pai.insertBefore(filho, antesDe);
  };

  /** O grupo do dia ("Hoje", "Ontem"…), criado na primeira conversa dele. */
  function grupoDe(nome: string): Grupo {
    let grupo = grupos.get(nome);
    if (!grupo) {
      const caixa = el('section', 'ch-grupo');
      const lista = el('ul');
      lista.setAttribute('aria-label', nome);
      caixa.append(el('h2', 'ch-grupo-nome', nome), lista);
      grupo = { el: caixa, lista };
      grupos.set(nome, grupo);
    }
    return grupo;
  }
  function pintarGrupo({ nome, conversas }: GrupoHistorico<ConversaChat>, g: number): void {
    const { el: caixa, lista } = grupoDe(nome);
    if (rolagem.children[g] !== caixa) mover(rolagem, caixa, rolagem.children[g] ?? null);
    conversas.forEach((c, k) => {
      let i = itens.get(c.id);
      if (!i) { i = criar(c); itens.set(c.id, i); }
      pintarItem(i, c);
      if (lista.children[k] !== i.el) mover(lista, i.el, lista.children[k] ?? null);
    });
  }

  /** Abaixo da lista, por que ela está vazia ou não veio; e quantas a busca achou, para o leitor de tela. */
  function pintarRecado(h: Historico): void {
    const n = h.conversas.length;
    const falhou = h.situacao === 'falhou';
    recado.textContent = falhou ? (h.busca ? 'Não foi possível buscar nas conversas.' : 'Não foi possível carregar as conversas.')
      : n > 0 || h.situacao === 'carregando' ? '' : h.busca ? `Nenhuma conversa com “${h.busca}”.` : 'As conversas que você começar aparecem aqui.';
    recado.hidden = recado.textContent === '';
    recarregar.hidden = !falhou;
    const texto = h.busca === '' || falhou ? '' : n === 1 ? '1 conversa encontrada' : `${n} conversas encontradas`;
    if (contagem.textContent !== texto) contagem.textContent = texto;
  }

  return {
    el: raiz, nova,
    pintar(h, novaAberta) {
      const agora = Date.now();
      const chave = `${h.versao} ${novaAberta} ${h.busca} ${new Date(agora).toDateString()}`;
      if (chave === pintado) return;
      pintado = chave;
      const trocou = novaAberta !== aberta;
      aberta = novaAberta;
      const antes = ids();
      const comFoco = itemEm(document.activeElement)?.conversa.id;
      const porDia = agruparPorDia(h.conversas, agora);
      porDia.forEach(pintarGrupo);
      const ficam = new Set(h.conversas.map((c) => c.id));
      for (const [id, i] of itens) if (!ficam.has(id)) { i.el.remove(); itens.delete(id); }
      const nomes = new Set<string>(porDia.map((x) => x.nome));
      for (const [nome, grupo] of grupos) if (!nomes.has(nome)) { grupo.el.remove(); grupos.delete(nome); }

      if (trocou && aberta !== null && itens.has(aberta)) {
        naVez = aberta;
        itens.get(aberta)!.el.scrollIntoView({ block: 'nearest' });
      }
      darAVez(naVez !== null && itens.has(naVez) ? naVez : aberta !== null && itens.has(aberta) ? aberta : ids()[0] ?? null);
      // O item com o foco sumiu (apagado, ou fora da busca): vai para o vizinho.
      if (comFoco !== undefined && !itens.has(comFoco)) {
        const onde = antes.indexOf(comFoco);
        const vizinho = [...antes.slice(onde + 1), ...antes.slice(0, onde).reverse()].find((id) => itens.has(id));
        (vizinho === undefined ? nova : itens.get(vizinho)!.abrir).focus();
      }
      pintarRecado(h);
    },
    focar() { (itens.get(aberta ?? '')?.abrir ?? nova).focus(); },
    destruir: busca.destruir,
  };
}
