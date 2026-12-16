// "Desfazer este trecho" e "Desfazer as N linhas marcadas" na aba de arquivo, lendo: o botão aparece ao lado do trecho
// mudado sob o mouse (ou o visitado pelo teclado, com F7), e a barrinha aparece perto da seleção que pega linhas mudadas.
// Quem desfaz de fato é a vista (vista-arquivo.ts), pelo main, que confere o disco antes de gravar.
import type { PedacoDesfazer, Trecho } from '../../shared/arquivos.ts';
import { el } from '../componentes/dom.ts';
import { botao } from '../componentes/pecas.ts';
import { pedacosDasUnidades, unidadeDaLinha } from './edicao-logica.ts';
import type { Vista } from './linhas-logica.ts';

export const ICONE_DESFAZER = 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3';
const ALTURA = 21;
const MARGEM = 10;

/** O que está à vista, para desfazer. */
interface Dados { vista: Vista; trechos: readonly Trecho[] }

export interface OpcoesDesfazer {
  /** A área que rola (.aq-texto) e onde as linhas estão (.aq-linhas). */
  rolagem: HTMLElement;
  folha: HTMLElement;
  /** Onde pôr os botões (por cima da área, fora da rolagem); recebe o foco do botão que some ao reler. */
  sobre: HTMLElement;
  /** O que está à vista; null: não dá para desfazer (sem git, sem mudanças, arquivo que não edita, editando). */
  dados(): Dados | null;
  /** A linha (em vista.linhas) do elemento da linha. */
  linhaDoElemento(linha: Element): number | null;
  desfazer(pedacos: PedacoDesfazer[], quantas: number): void;
}

export interface DesfazerNaVista {
  /** O texto foi redesenhado: some o que não vale mais. */
  atualizar(): void;
  /** O trecho visitado pelo teclado (F7): o botão fica nele. */
  marcarTrecho(k: number | null): void;
  destruir(): void;
}

/** As linhas mudadas que a seleção pega e a última linha dela, mudada ou não. null: a seleção está vazia ou fora do texto. */
function linhasMarcadas(o: OpcoesDesfazer, d: Dados): { pedacos: PedacoDesfazer[]; ultima: number } | null {
  const s = document.getSelection();
  if (!s || s.isCollapsed || s.rangeCount === 0) return null;
  const r = s.getRangeAt(0);
  if (!o.folha.contains(r.commonAncestorContainer)) return null;
  const linhaDe = (n: Node | null): number | null => {
    const e = n instanceof Element ? n : n?.parentElement ?? null;
    const l = e?.closest('.aq-l');
    return l ? o.linhaDoElemento(l) : null;
  };
  // a ponta que caiu fora de uma linha (no espaço entre blocos): a seleção vai até a ponta da folha
  const a = linhaDe(r.startContainer) ?? 0;
  let b = linhaDe(r.endContainer) ?? d.vista.linhas.length - 1;
  // terminar no começo de uma linha (seleção de linhas inteiras) não leva essa linha
  if (b > a && r.endOffset === 0 && r.endContainer.nodeType === Node.ELEMENT_NODE) b--;
  const marcadas: { trecho: number; unidade: number }[] = [];
  for (let i = a; i <= b; i++) {
    const u = unidadeDaLinha(d.vista.inicios, d.trechos, i);
    if (u) marcadas.push(u);
  }
  return { pedacos: pedacosDasUnidades(d.trechos, marcadas), ultima: b };
}

export function montarDesfazer(o: OpcoesDesfazer): DesfazerNaVista {
  let trechoSob: number | null = null; // sob o mouse
  let trechoMarcado: number | null = null; // pelo teclado
  let timerSair: ReturnType<typeof setTimeout> | undefined;
  let timerSelecao: ReturnType<typeof setTimeout> | undefined;
  let pedacosDaSelecao: PedacoDesfazer[] = [];
  let quantasNaSelecao = 0;
  let linhaDaSelecao = 0;

  const btnTrecho = botao('aq-desfazer', 'Desfazer este trecho', ICONE_DESFAZER);
  btnTrecho.title = 'Volta estas linhas ao último commit';
  btnTrecho.hidden = true;
  const barra = el('div', 'aq-selecao');
  barra.hidden = true;
  const btnLinhas = botao('aq-desfazer', '', ICONE_DESFAZER);
  barra.append(btnLinhas);
  o.sobre.append(btnTrecho, barra);

  const trechoAtual = (): number | null => trechoSob ?? trechoMarcado;
  /** Põe `e` à direita da área de texto, na altura da linha `i` da vista (escondido se ela saiu da vista). */
  function posicionar(e: HTMLElement, i: number): void {
    const y = o.rolagem.offsetTop + MARGEM + i * ALTURA - o.rolagem.scrollTop;
    const fora = y < o.rolagem.offsetTop - ALTURA || y > o.rolagem.offsetTop + o.rolagem.clientHeight - 8;
    e.style.top = `${Math.max(o.rolagem.offsetTop, y - 6)}px`;
    e.style.right = `${o.sobre.clientWidth - (o.rolagem.offsetLeft + o.rolagem.clientWidth) + 16}px`;
    e.classList.toggle('aq-fora', fora && document.activeElement !== e && !e.contains(document.activeElement));
  }
  function pintarTrecho(): void {
    const d = o.dados();
    const k = trechoAtual();
    const inicio = d && k !== null ? d.vista.inicios[k] : undefined;
    if (!d || k === null || inicio === undefined) {
      if (!btnTrecho.contains(document.activeElement)) btnTrecho.hidden = true;
      return;
    }
    btnTrecho.hidden = false;
    btnTrecho.setAttribute('aria-label', `Desfazer este trecho: volta as linhas ao último commit (trecho ${k + 1} de ${d.trechos.length})`);
    btnTrecho.dataset.trecho = String(k);
    posicionar(btnTrecho, inicio);
  }
  function pintarSelecao(): void {
    if (quantasNaSelecao === 0 || !o.dados()) { barra.hidden = true; return; }
    btnLinhas.lastChild!.textContent = quantasNaSelecao === 1 ? 'Desfazer a linha marcada' : `Desfazer as ${quantasNaSelecao} linhas marcadas`;
    barra.hidden = false;
    posicionar(barra, linhaDaSelecao + 1);
  }

  // ---------- o trecho sob o mouse ----------
  function aoMoverMouse(e: MouseEvent): void {
    const d = o.dados();
    const linha = e.target instanceof Element ? e.target.closest('.aq-l') : null;
    const i = linha ? o.linhaDoElemento(linha) : null;
    const u = d && i !== null ? unidadeDaLinha(d.vista.inicios, d.trechos, i) : null;
    clearTimeout(timerSair);
    if (u === null) { timerSair = setTimeout(() => { trechoSob = null; pintarTrecho(); }, 400); return; }
    if (trechoSob !== u.trecho) { trechoSob = u.trecho; pintarTrecho(); }
  }
  o.folha.addEventListener('mousemove', aoMoverMouse);
  o.folha.addEventListener('mouseleave', () => {
    clearTimeout(timerSair);
    timerSair = setTimeout(() => { if (!btnTrecho.matches(':hover')) { trechoSob = null; pintarTrecho(); } }, 400);
  });
  btnTrecho.addEventListener('mouseleave', () => { trechoSob = null; pintarTrecho(); });
  btnTrecho.addEventListener('blur', () => { setTimeout(pintarTrecho, 0); });
  function desfazerTrecho(): void {
    const d = o.dados();
    const k = Number(btnTrecho.dataset.trecho);
    const t = d?.trechos[k];
    if (!t) return;
    o.desfazer([{ trecho: t, unidades: null }], Math.max(t.novas, t.antigas.length));
  }
  btnTrecho.addEventListener('click', desfazerTrecho);

  // ---------- as linhas marcadas ----------
  function lerSelecao(): void {
    const d = o.dados();
    const m = d && linhasMarcadas(o, d);
    pedacosDaSelecao = m?.pedacos ?? [];
    quantasNaSelecao = pedacosDaSelecao.reduce((n, p) => n + (p.unidades?.length ?? 0), 0);
    if (m) linhaDaSelecao = m.ultima;
    pintarSelecao();
  }
  const aoSelecionar = (): void => {
    if (btnLinhas.contains(document.activeElement)) return;
    clearTimeout(timerSelecao);
    timerSelecao = setTimeout(lerSelecao, 120);
  };
  document.addEventListener('selectionchange', aoSelecionar);
  btnLinhas.addEventListener('mousedown', (e) => { e.preventDefault(); }); // a seleção continua de pé
  function desfazerLinhas(): void {
    if (pedacosDaSelecao.length === 0) return;
    const p = pedacosDaSelecao;
    const n = quantasNaSelecao;
    document.getSelection()?.removeAllRanges();
    barra.hidden = true;
    o.desfazer(p, n);
  }
  btnLinhas.addEventListener('click', desfazerLinhas);

  const aoRolar = (): void => { if (!btnTrecho.hidden) pintarTrecho(); if (!barra.hidden) pintarSelecao(); };
  o.rolagem.addEventListener('scroll', aoRolar, { passive: true });

  /** O arquivo foi relido: o trecho do botão era da leitura de antes, e agora pode ser outro. Some, mesmo com o foco. */
  function soltarTrecho(): void {
    const tinhaFoco = btnTrecho.contains(document.activeElement);
    btnTrecho.hidden = true;
    delete btnTrecho.dataset.trecho;
    if (tinhaFoco) o.sobre.focus({ preventScroll: true }); // não no texto: ali outro Enter fixaria a pré-visualização
  }

  return {
    atualizar() {
      soltarTrecho();
      const d = o.dados();
      if (trechoSob !== null && !d?.trechos[trechoSob]) trechoSob = null;
      if (trechoMarcado !== null && !d?.trechos[trechoMarcado]) trechoMarcado = null;
      pintarTrecho();
      lerSelecao();
    },
    marcarTrecho(k) { trechoMarcado = k; trechoSob = null; pintarTrecho(); },
    destruir() {
      clearTimeout(timerSair);
      clearTimeout(timerSelecao);
      document.removeEventListener('selectionchange', aoSelecionar);
      o.rolagem.removeEventListener('scroll', aoRolar);
    },
  };
}
