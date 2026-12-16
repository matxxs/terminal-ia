// O xterm 6.0.0 para de desenhar o terminal que não aparece na janela (app.css, .ct-pausa), mas isso falha em três pontos:
// - cada linha que rola refaz a seleção, e refazer a seleção desenha a tela inteira sem olhar a pausa. Com saída contínua, é quase
//   todo o desenho. Aqui a seleção também espera.
// - quem o avisa é um IntersectionObserver, que só fala depois de o quadro ser pintado: o terminal que aparece mostraria antes a
//   tela antiga, ou nada. Aqui quem mostra ou esconde avisa o xterm na mesma tarefa, e o primeiro quadro já sai atual.
// - pausado, ele deixa a altura nova para uma tarefa ociosa, mas acerta a rolagem antes, no quadro seguinte, com a altura antiga.
//   Com menos linhas, a posição é cortada, ele entende que a pessoa rolou para cima e o terminal não acompanha mais a saída. Aqui
//   a altura nova vale na hora, como no terminal à vista: um desenho por mudança de tamanho, o mesmo que a tarefa faria.
// À vista, esse desenho da seleção vinha além do desenho da saída: a cada linha que rolava, a tela toda duas vezes, ou à toa para quem
// lia o histórico. Sem nada marcado, ele não sai mais. Só que ele também escondia um erro do xterm ao contar as linhas que a saída
// mudou: aqui, quando essa conta não vale, a tela toda entra no desenho do quadro.
// Fora do desenho, há mais uma peça interna: corrigirAlternativa, a altura da tela dos programas em tela cheia.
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
  handleResize(cols: number, rows: number): void;
  handleSelectionChanged(start: Ponto, end: Ponto, columnSelectMode: boolean): void;
  /** O que o IntersectionObserver dele chama: pausa, ou volta a desenhar com o tamanho e o conteúdo de agora. */
  _handleIntersectionChange(entrada: Pick<IntersectionObserverEntry, 'isIntersecting'>): void;
}
/** O tipo de cada uma. test/xterm-pausa.test.ts confere que o xterm instalado tem todas. */
export const PECAS = {
  _isPaused: 'boolean', _needsFullRefresh: 'boolean', _needsSelectionRefresh: 'boolean', _selectionState: 'object',
  _pausedResizeTask: 'object', handleResize: 'function', handleSelectionChanged: 'function', _handleIntersectionChange: 'function',
} as const satisfies Record<keyof Desenho, string>;
/** Quem lê a saída: common/InputHandler.ts. Cada remessa passa inteira por `parse`, que no fim pede o desenho das linhas que mudaram. */
interface Leitor { parse(dados: string | Uint8Array, resposta?: boolean): void | Promise<boolean> }

/** As duas telas do terminal: common/buffer/BufferSet.ts. Reiniciado o terminal, `alt` é outro objeto. */
interface Telas { alt: { lines: { length: number; maxLength: number } }; resize(cols: number, rows: number): void }

/**
 * Chame logo depois de criar o terminal. A tela alternativa, a dos programas em tela cheia, só tem as linhas à vista, sem histórico.
 * Fora de uso ela fica vazia, e aí o xterm 6.0.0 não baixa o limite de linhas dela quando o terminal perde altura
 * (common/buffer/Buffer.ts, resize): o programa seguinte ganhava um histórico. Se o terminal crescia com ele aberto, a região que
 * rolasse perto do fim saía da lista de linhas, o xterm falhava no meio da leitura ("start argument out of range") e aquele terminal
 * não lia mais nada. Aqui o limite segue a altura também com ela vazia. O xterm sem tela do processo principal (status-terminal.ts)
 * tem o mesmo defeito. Numa versão do xterm sem alguma das peças, nada muda.
 */
export function corrigirAlternativa(term: { readonly rows: number }): void {
  const telas = (term as { _core?: { _bufferService?: { buffers?: Telas | null } } })._core?._bufferService?.buffers;
  if (typeof telas?.resize !== 'function' || typeof telas.alt?.lines?.length !== 'number' || typeof telas.alt.lines.maxLength !== 'number') return;
  const acertar = (linhas: number): void => { if (telas.alt.lines.length === 0) telas.alt.lines.maxLength = linhas; };
  const redimensionar = telas.resize.bind(telas);
  telas.resize = (cols, rows) => { redimensionar(cols, rows); acertar(rows); };
  acertar(term.rows);
}

/** Os xterms abertos, pelo elemento de cada um. */
const abertos = new WeakMap<Element, Desenho>();

/**
 * Chame depois de open(). O terminal ganha a classe com que o app.css o tira da vista do xterm. Numa versão do xterm sem alguma das
 * peças, nada muda e não há classe: fora da vista, ele continua desenhando, como sem este módulo.
 */
export function prepararPausa(term: Terminal): void {
  corrigirAlternativa(term);
  const { _renderService: d, _inputHandler: leitor } = (term as unknown as { _core?: { _renderService?: Desenho; _inputHandler?: Leitor } })._core ?? {};
  if (!d || !term.element || !Object.entries(PECAS).every(([peca, tipo]) => typeof d[peca as keyof Desenho] === tipo)
    || typeof d._pausedResizeTask?.flush !== 'function' || typeof leitor?.parse !== 'function') return;
  abertos.set(term.element, d);
  term.element.classList.add('ct-pausa');
  const redimensionar = d.handleResize.bind(d);
  d.handleResize = (cols, rows) => {
    redimensionar(cols, rows);
    if (d._isPaused) d._pausedResizeTask.flush();
  };
  const desenhar = d.handleSelectionChanged.bind(d);
  let marcado = false; // havia texto marcado na última chamada
  d.handleSelectionChanged = (start, end, columnSelectMode) => {
    const antes = marcado;
    marcado = !!start && !!end && (start[0] !== end[0] || start[1] !== end[1]);
    // Um clique deixa um ponto sem texto, que o xterm depois muda no lugar: guardado no desenho, ele viraria uma marca quando o
    // histórico cheio perdesse linhas. E, sem ponto nenhum, o desenho guarda a marca antiga e a põe de volta se a largura muda.
    if (!marcado) { start = [0, 0]; end = [0, 0]; }
    if (d._isPaused) {
      d._selectionState = { start, end, columnSelectMode };
      d._needsSelectionRefresh = true;
      d._needsFullRefresh = true;
      return;
    }
    // Com a saída sincronizada (modo 2026) aberta, o xterm segura os outros desenhos, e é este que mostra a roda: sai como antes.
    if (marcado || antes || term.modes.synchronizedOutputMode) desenhar(start, end, columnSelectMode);
  };

  // A conta do xterm só vale se a vista estava, e continua, no fim da saída ou numa parte do histórico que a saída não alcança. Se a
  // remessa rolou com a vista entre as duas, ou a levou de um lugar para outro, a tela toda é desenhada. Também se rolou com o mouse
  // num link: o xterm perde a linha dele, e o sublinhado ficaria.
  const tela = term.element.querySelector('.xterm-screen');
  const lugar = (): 'fim' | 'histórico' | 'entre' => {
    const { baseY, viewportY } = term.buffer.active;
    if (viewportY === baseY) return 'fim';
    return baseY - viewportY >= term.rows && viewportY > 0 ? 'histórico' : 'entre'; // no começo dele, cheio, as linhas à vista se apagam
  };
  let rolou = false;
  term.onScroll(() => { rolou = true; });
  const ler = leitor.parse.bind(leitor);
  leitor.parse = (dados, resposta) => {
    const antes = lugar();
    rolou = false;
    const r = ler(dados, resposta);
    const depois = lugar();
    if (antes !== depois || (rolou && (depois === 'entre' || tela?.classList.contains('xterm-cursor-pointer')))) term.refresh(0, term.rows - 1);
    return r;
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
