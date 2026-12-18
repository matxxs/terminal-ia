// Abas dos terminais do projeto, como num navegador (padrão tabs do APG, com ativação automática). Todas têm a mesma
// largura, que só depende de quantas são e do tamanho da janela: status e nome nunca tiram uma aba do lugar.
// As abas que continuam nunca são recriadas: status, nome, criar e fechar não tiram o foco nem perdem um clique.
import { indiceDaTecla } from '../a11y.ts';
import { restoDasAbas, type Aba } from '../telas/abas-logica.ts';
import type { BotoesDaAba } from '../telas/grade-logica.ts';
import { criarAbaArquivo, criarAbaTerminal, idDaAba, pintarAbaArquivo, pintarAbaTerminal, type AbaArquivo, type AbaMontada } from './aba.ts';
import { el } from './dom.ts';

export { idDaAba, idDoCorpo, type AbaArquivo } from './aba.ts';

export interface GanchosBarra {
  /** Clique, Enter ou Espaço levam o foco ao terminal; as setas o mostram com o foco na aba. */
  aoMostrar: (id: string, levarFoco: boolean) => void;
  aoFechar: (id: string) => void;
  /** Clique duplo na aba: renomeia o terminal; na aba de arquivo em pré-visualização, a fixa (como no VS Code). */
  aoRenomear: (id: string) => void;
  /** Na grade, os botões da aba: Recolher e Expandir (ou Restaurar). Quem decide o que fica à vista e para onde vai o foco é a tela. */
  aoRecolher: (id: string) => void;
  aoExpandir: (id: string) => void;
}

export interface BarraAbas {
  el: HTMLElement;
  /** `botoes`: o que cada aba de terminal tem antes do X, na grade (telas/grade-logica.ts, botoesDaAba); sem ele, nenhum. */
  pintar(abas: Aba[], vista: string | null, arquivos?: readonly AbaArquivo[], botoes?: (id: string) => BotoesDaAba): void;
  /** Foco na aba do terminal à vista. */
  focar(): void;
  /** O elemento é a aba desse terminal ou um botão dela (o X, Recolher, Expandir). */
  contem(id: string, e: Element | null): boolean;
  /** O elemento é um botão da aba desse terminal. */
  noBotao(id: string, e: Element | null): boolean;
  destruir(): void;
}

const TECLAS_ANDAR = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];

const idEm = (alvo: EventTarget | null): string | null =>
  (alvo instanceof Element ? alvo.closest<HTMLElement>('.ab-item')?.dataset.id ?? null : null);
/** O botão da aba em que está o alvo (o X, Recolher, Expandir), ou null: o alvo é a própria aba. */
const botaoEm = (alvo: EventTarget | null): Element | null => (alvo instanceof Element ? alvo.closest('.ab-botao') : null);

/** A barra vazia: a caixa, o trilho que rola e a lista que o leitor de tela lê. */
function criarCaixa(rotuladaPor: string): { caixa: HTMLElement; trilho: HTMLElement; lista: HTMLElement } {
  const caixa = el('div', 'ab');
  const trilho = el('div', 'ab-trilho');
  // Um tablist só pode ter abas, e cada X (com Recolher e Expandir, na grade) fica ao lado da sua: a lista adota as abas com
  // aria-owns e deixa os botões de fora.
  const lista = el('div');
  lista.setAttribute('role', 'tablist');
  lista.setAttribute('aria-labelledby', rotuladaPor);
  trilho.append(lista);
  caixa.append(trilho);
  return { caixa, trilho, lista };
}

export function montarBarra(rotuladaPor: string, ganchos: GanchosBarra): BarraAbas {
  const itens = new Map<string, AbaMontada>();
  let vista: string | null = null;
  let clicada: string | null = null; // aba do primeiro clique de um clique duplo; null: ele foi num botão (o X, Recolher, Expandir)

  const { caixa, trilho, lista } = criarCaixa(rotuladaPor);

  const focar = (): void => { if (vista !== null) itens.get(vista)?.aba.focus(); };

  const marcarResto = (): void => {
    const r = restoDasAbas({ rolagem: trilho.scrollLeft, largura: trilho.clientWidth, total: trilho.scrollWidth });
    caixa.classList.toggle('ab-antes', r.antes);
    caixa.classList.toggle('ab-depois', r.depois);
  };
  const trazer = (): void => {
    if (vista !== null) itens.get(vista)?.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    marcarResto();
  };
  const observador = new ResizeObserver(trazer);
  observador.observe(trilho);

  // A roda do mouse anda de lado: a barra só tem essa direção (o touchpad já manda deltaX).
  const aoRodar = (e: WheelEvent): void => {
    if (e.ctrlKey || e.deltaX !== 0 || trilho.scrollWidth <= trilho.clientWidth) return;
    e.preventDefault();
    trilho.scrollLeft += e.deltaY;
  };
  // Ao fechar, o X da aba vizinha cai debaixo do mouse, e ao mostrar uma aba a barra pode rolar: o segundo clique de um
  // clique duplo nunca vale para outro terminal; num botão (Expandir vira Restaurar no mesmo lugar), não desfaz o primeiro. Os
  // botões não mostram a aba: só fazem o deles. Pelo teclado, detail é 0.
  const aoClicar = (e: MouseEvent): void => {
    const id = idEm(e.target);
    if (id === null) return;
    const b = botaoEm(e.target);
    if (e.detail > 1) {
      if (!b && vista !== null) ganchos.aoMostrar(vista, true); // o clique pôs o foco na aba: volta ao terminal
      return;
    }
    clicada = b ? null : id;
    if (!b) ganchos.aoMostrar(id, true);
    else if (b.classList.contains('ab-recolher')) ganchos.aoRecolher(id);
    else if (b.classList.contains('ab-expandir')) ganchos.aoExpandir(id);
    else ganchos.aoFechar(id);
  };
  const aoTeclar = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (e.repeat && e.key === 'Enter') { e.preventDefault(); return; } // segurado: iria para o terminal que recebe o foco
    const id = idEm(e.target);
    if (id === null || botaoEm(e.target)) return;
    if (e.key === 'Delete') {
      if (!e.repeat) ganchos.aoFechar(id);
    } else if (TECLAS_ANDAR.includes(e.key)) {
      const ids = [...trilho.querySelectorAll<HTMLElement>('.ab-item')].map((x) => x.dataset.id!); // a ordem à vista
      const i = indiceDaTecla(e.key, ids.indexOf(id), ids.length);
      if (i !== null) { ganchos.aoMostrar(ids[i]!, false); focar(); }
    } else return;
    e.preventDefault();
  };

  trilho.addEventListener('scroll', marcarResto, { passive: true });
  trilho.addEventListener('wheel', aoRodar, { passive: false });
  // Os botões da aba (fechar, recolher, expandir) não tiram o foco do terminal em que se digita (nem o do meio começa a rolagem).
  trilho.addEventListener('mousedown', (e) => { if (e.button === 1 || botaoEm(e.target)) e.preventDefault(); });
  trilho.addEventListener('click', aoClicar);
  trilho.addEventListener('dblclick', () => { if (clicada !== null) ganchos.aoRenomear(clicada); });
  trilho.addEventListener('auxclick', (e) => {
    const id = idEm(e.target);
    if (id !== null && e.button === 1 && e.detail < 2) ganchos.aoFechar(id);
  });
  trilho.addEventListener('keydown', aoTeclar);

  return {
    el: caixa,
    pintar(abas, novaVista, arquivos = [], botoes = () => null) {
      let mudou = novaVista !== vista;
      vista = novaVista;
      const ids = [...abas.map((a) => a.id), ...arquivos.map((a) => a.id)];
      for (const [id, i] of itens) if (!ids.includes(id)) { i.el.remove(); itens.delete(id); mudou = true; }
      // Ordem de criação: uma aba que já existe não muda de posição, então só as novas entram no DOM. As dos arquivos
      // ficam depois das dos terminais.
      let proximo = lista.nextElementSibling;
      const colocar = (i: AbaMontada, id: string): void => {
        if (i.el === proximo) proximo = proximo.nextElementSibling; else trilho.insertBefore(i.el, proximo);
        i.aba.setAttribute('aria-selected', String(id === vista));
        // Como o X, os botões só são parada do Tab na aba selecionada, depois dela.
        for (const b of [i.aba, i.recolher, i.expandir, i.x]) if (b) b.tabIndex = id === vista ? 0 : -1;
      };
      for (const a of abas) {
        let i = itens.get(a.id);
        if (!i) { i = criarAbaTerminal(a); itens.set(a.id, i); mudou = true; }
        pintarAbaTerminal(i, a, botoes(a.id));
        colocar(i, a.id);
      }
      for (const a of arquivos) {
        let i = itens.get(a.id);
        if (!i) { i = criarAbaArquivo(a); itens.set(a.id, i); mudou = true; }
        pintarAbaArquivo(i, a);
        colocar(i, a.id);
      }
      caixa.hidden = ids.length === 0;
      if (!mudou) return;
      lista.setAttribute('aria-owns', ids.map((id) => idDaAba(id)).join(' '));
      trazer();
    },
    focar,
    contem: (id, e) => itens.get(id)?.el.contains(e) ?? false,
    noBotao: (id, e) => (itens.get(id)?.el.contains(e) ?? false) && botaoEm(e) !== null,
    destruir() { observador.disconnect(); },
  };
}
