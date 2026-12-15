// O xterm 6.0.0 para de desenhar o terminal que não aparece na janela (app.css, .ct-corpo[inert]), menos por um caminho: cada linha
// que rola refaz a seleção, e refazer a seleção desenha a tela inteira sem olhar essa pausa. Com saída contínua, é quase todo o desenho.
import type { Terminal } from '@xterm/xterm';

type Ponto = [number, number] | undefined;
/** As peças internas usadas aqui: browser/services/RenderService.ts do xterm, cuja versão é fixa no package.json. */
interface Desenho {
  _isPaused: boolean;
  _needsFullRefresh: boolean;
  _needsSelectionRefresh: boolean;
  _selectionState: { start: Ponto; end: Ponto; columnSelectMode: boolean };
  handleSelectionChanged(start: Ponto, end: Ponto, columnSelectMode: boolean): void;
}

/**
 * Chame depois de open(). Com o terminal fora da vista, a seleção também espera: ao voltar, o xterm desenha a tela toda e ela.
 * Numa versão sem essas peças, nada muda (e o teste de tela "terminais escondidos" acusa).
 */
export function pausarSelecao(term: Terminal): void {
  const d = (term as unknown as { _core?: { _renderService?: Desenho } })._core?._renderService;
  if (typeof d?.handleSelectionChanged !== 'function') return;
  const desenhar = d.handleSelectionChanged.bind(d);
  d.handleSelectionChanged = (start, end, columnSelectMode) => {
    if (!d._isPaused) { desenhar(start, end, columnSelectMode); return; }
    d._selectionState = { start, end, columnSelectMode };
    d._needsSelectionRefresh = true;
    d._needsFullRefresh = true;
  };
}
