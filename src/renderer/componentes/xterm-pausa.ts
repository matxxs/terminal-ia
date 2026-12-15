// O xterm 6.0.0 para de desenhar o terminal que não aparece na janela (app.css, .ct-corpo[inert]), mas isso falha em dois pontos:
// - cada linha que rola refaz a seleção, e refazer a seleção desenha a tela inteira sem olhar a pausa. Com saída contínua, é quase
//   todo o desenho. Aqui a seleção também espera.
// - quem o avisa é um IntersectionObserver, que só fala depois de o quadro ser pintado: o terminal que aparece mostraria antes a
//   tela antiga, ou nada. Aqui quem mostra ou esconde avisa o xterm na mesma tarefa, e o primeiro quadro já sai atual.
import type { Terminal } from '@xterm/xterm';

type Ponto = [number, number] | undefined;
/** As peças internas usadas aqui: browser/services/RenderService.ts do xterm, cuja versão é fixa no package.json. */
interface Desenho {
  _isPaused: boolean;
  _needsFullRefresh: boolean;
  _needsSelectionRefresh: boolean;
  _selectionState: { start: Ponto; end: Ponto; columnSelectMode: boolean };
  handleSelectionChanged(start: Ponto, end: Ponto, columnSelectMode: boolean): void;
  /** O que o IntersectionObserver dele chama: pausa, ou volta a desenhar com o tamanho e o conteúdo de agora. */
  _handleIntersectionChange(entrada: Pick<IntersectionObserverEntry, 'isIntersecting'>): void;
}
/** O tipo de cada uma. test/xterm-pausa.test.ts confere que o xterm instalado tem todas. */
export const PECAS = {
  _isPaused: 'boolean', _needsFullRefresh: 'boolean', _needsSelectionRefresh: 'boolean', _selectionState: 'object',
  handleSelectionChanged: 'function', _handleIntersectionChange: 'function',
} as const satisfies Record<keyof Desenho, string>;

/** Os xterms abertos, pelo elemento de cada um. */
const abertos = new WeakMap<Element, Desenho>();

/** Chame depois de open(). Numa versão do xterm sem alguma das peças, nada muda: fica só a pausa que ele mesmo faz. */
export function prepararPausa(term: Terminal): void {
  const d = (term as unknown as { _core?: { _renderService?: Desenho } })._core?._renderService;
  if (!d || !term.element || !Object.entries(PECAS).every(([peca, tipo]) => typeof d[peca as keyof Desenho] === tipo)) return;
  abertos.set(term.element, d);
  const desenhar = d.handleSelectionChanged.bind(d);
  d.handleSelectionChanged = (start, end, columnSelectMode) => {
    if (!d._isPaused) { desenhar(start, end, columnSelectMode); return; }
    d._selectionState = { start, end, columnSelectMode };
    d._needsSelectionRefresh = true;
    d._needsFullRefresh = true;
  };
}

/**
 * Chame na mesma tarefa que mostrou ou escondeu `raiz`: os xterms de dentro voltam a desenhar, já para o próximo quadro, ou param.
 * Esconder também avisa: mostrado e escondido no mesmo quadro, o observador não veria mudança e o terminal seguiria desenhando.
 */
export function avisarDesenho(raiz: Element): void {
  for (const x of raiz.querySelectorAll('.xterm')) {
    abertos.get(x)?._handleIntersectionChange({ isIntersecting: x.closest('[inert], [hidden]') === null });
  }
}

/** Põe ou tira o `inert` de `el`, avisando os xterms de dentro. */
export function definirInerte(el: HTMLElement, inerte: boolean): void {
  if (el.inert === inerte) return;
  el.inert = inerte;
  avisarDesenho(el);
}
