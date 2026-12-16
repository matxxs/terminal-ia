// O xterm 6.0.0 para de desenhar o terminal que não aparece na janela (app.css, .ct-pausa), mas isso falha em três pontos:
// - cada linha que rola refaz a seleção, e refazer a seleção desenha a tela inteira sem olhar a pausa. Com saída contínua, é quase
//   todo o desenho. Aqui a seleção também espera.
// - quem o avisa é um IntersectionObserver, que só fala depois de o quadro ser pintado: o terminal que aparece mostraria antes a
//   tela antiga, ou nada. Aqui quem mostra ou esconde avisa o xterm na mesma tarefa, e o primeiro quadro já sai atual.
// - pausado, ele deixa a altura nova para uma tarefa ociosa, mas acerta a rolagem antes, no quadro seguinte, com a altura antiga.
//   Com menos linhas, a posição é cortada, ele entende que a pessoa rolou para cima e o terminal não acompanha mais a saída. Aqui
//   a altura nova vale na hora, como no terminal à vista: um desenho por mudança de tamanho, o mesmo que a tarefa faria.
// À vista, esse desenho da seleção vinha além do desenho da saída: a cada linha que rolava, a tela toda duas vezes, ou à toa para quem
// lia o histórico. Sem nada marcado, a tela agora é desenhada uma vez por quadro, e só se algo nela pode ter mudado.
import type { Terminal } from '@xterm/xterm';

type Ponto = [number, number] | undefined;
/** As peças internas usadas aqui: browser/services/RenderService.ts do xterm, cuja versão é fixa no package.json. */
interface Desenho {
  _isPaused: boolean;
  _needsFullRefresh: boolean;
  _needsSelectionRefresh: boolean;
  _selectionState: { start: Ponto; end: Ponto; columnSelectMode: boolean };
  /** O tamanho novo à espera da tarefa ociosa; `flush` o aplica já (sem nada à espera, não faz nada). */
  _pausedResizeTask: { flush(): void };
  /** O desenho das linhas, uma vez por quadro: com um pedido à espera do próximo quadro, tem o número dele; sem, nada. */
  _renderDebouncer: { _animationFrame?: number };
  handleResize(cols: number, rows: number): void;
  handleSelectionChanged(start: Ponto, end: Ponto, columnSelectMode: boolean): void;
  /** O que o IntersectionObserver dele chama: pausa, ou volta a desenhar com o tamanho e o conteúdo de agora. */
  _handleIntersectionChange(entrada: Pick<IntersectionObserverEntry, 'isIntersecting'>): void;
}
/** O tipo de cada uma. test/xterm-pausa.test.ts confere que o xterm instalado tem todas. */
export const PECAS = {
  _isPaused: 'boolean', _needsFullRefresh: 'boolean', _needsSelectionRefresh: 'boolean', _selectionState: 'object',
  _pausedResizeTask: 'object', _renderDebouncer: 'object', handleResize: 'function', handleSelectionChanged: 'function', _handleIntersectionChange: 'function',
} as const satisfies Record<keyof Desenho, string>;

/** Os xterms abertos, pelo elemento de cada um. */
const abertos = new WeakMap<Element, Desenho>();

/**
 * Chame depois de open(). O terminal ganha a classe com que o app.css o tira da vista do xterm. Numa versão do xterm sem alguma das
 * peças, nada muda e não há classe: fora da vista, ele continua desenhando, como sem este módulo.
 */
export function prepararPausa(term: Terminal): void {
  const d = (term as unknown as { _core?: { _renderService?: Desenho } })._core?._renderService;
  if (!d || !term.element || !Object.entries(PECAS).every(([peca, tipo]) => typeof d[peca as keyof Desenho] === tipo)
    || typeof d._pausedResizeTask?.flush !== 'function' || !d._renderDebouncer) return;
  abertos.set(term.element, d);
  term.element.classList.add('ct-pausa');
  const redimensionar = d.handleResize.bind(d);
  d.handleResize = (cols, rows) => {
    redimensionar(cols, rows);
    if (d._isPaused) d._pausedResizeTask.flush();
  };
  const desenhar = d.handleSelectionChanged.bind(d);
  let marcado = false; // havia texto marcado na última chamada
  let acima = 0; // quantas linhas a vista estava acima do fim da saída, na última chamada
  d.handleSelectionChanged = (start, end, columnSelectMode) => {
    const antes = { marcado, acima };
    const { baseY, viewportY } = term.buffer.active;
    marcado = !!start && !!end && (start[0] !== end[0] || start[1] !== end[1]);
    acima = baseY - viewportY;
    // Um clique deixa um ponto sem texto, que o xterm depois muda no lugar: guardado no desenho, ele viraria uma marca quando o
    // histórico cheio perdesse linhas. E, sem ponto nenhum, o desenho guarda a marca antiga e a põe de volta se a largura muda.
    if (!marcado) { start = [0, 0]; end = [0, 0]; }
    if (d._isPaused) {
      d._selectionState = { start, end, columnSelectMode };
      d._needsSelectionRefresh = true;
      d._needsFullRefresh = true;
      return;
    }
    if (marcado || antes.marcado) { desenhar(start, end, columnSelectMode); return; }
    // O xterm desenha sozinho as linhas que a saída mudou, e a conta dele está certa no fim da saída; numa vista só de histórico, nada
    // muda. Fora disso, a conta falha e só a tela toda a corrige: a vista um pouco acima do fim (uma linha refeita que sobe, a região
    // que o Codex rola), o histórico apagado, ou o começo dele, que perde linhas quando está cheio.
    const noFim = antes.acima === 0 && acima === 0;
    const noHistorico = antes.acima >= term.rows && acima >= term.rows && viewportY > 0;
    if (noFim || noHistorico) return;
    // Com um desenho já pedido para este quadro, ele passa a ser o da tela toda, em vez de vir depois de outro.
    if (d._renderDebouncer._animationFrame) term.refresh(0, term.rows - 1); else desenhar(start, end, columnSelectMode);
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
