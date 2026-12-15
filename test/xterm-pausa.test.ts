// A seleção do xterm espera o terminal voltar à vista (src/renderer/componentes/xterm-pausa.ts), com um RenderService de mentira.
// Com o xterm de verdade: "terminais escondidos", em test/tela/guardadas.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Terminal } from '@xterm/xterm';
import { pausarSelecao } from '../src/renderer/componentes/xterm-pausa.ts';

type Ponto = [number, number] | undefined;
class RenderFalso {
  _isPaused = false;
  _needsFullRefresh = false;
  _needsSelectionRefresh = false;
  _selectionState: { start: Ponto; end: Ponto; columnSelectMode: boolean } = { start: undefined, end: undefined, columnSelectMode: false };
  desenhos: unknown[][] = [];
  handleSelectionChanged(...args: [Ponto, Ponto, boolean]): void { this.desenhos.push(args); }
}
const terminal = (core?: unknown) => ({ _core: core }) as unknown as Terminal;

test('à vista, a seleção é desenhada na hora, como antes', () => {
  const r = new RenderFalso();
  pausarSelecao(terminal({ _renderService: r }));
  r.handleSelectionChanged([0, 1], [5, 2], true);
  assert.deepEqual(r.desenhos, [[[0, 1], [5, 2], true]]);
  assert.deepEqual([r._needsFullRefresh, r._needsSelectionRefresh], [false, false]);
});

test('fora da vista, nada é desenhado: a última seleção fica guardada e o xterm a desenha, com a tela toda, ao voltar', () => {
  const r = new RenderFalso();
  pausarSelecao(terminal({ _renderService: r }));
  r._isPaused = true;
  r.handleSelectionChanged([0, 1], [5, 2], false);
  r.handleSelectionChanged([0, 3], [5, 4], true);
  assert.deepEqual(r.desenhos, []);
  assert.deepEqual(r._selectionState, { start: [0, 3], end: [5, 4], columnSelectMode: true });
  assert.deepEqual([r._needsFullRefresh, r._needsSelectionRefresh], [true, true]);
});

test('outra versão do xterm, sem essas peças: nada muda e nada falha', () => {
  for (const core of [undefined, {}, { _renderService: {} }]) assert.doesNotThrow(() => pausarSelecao(terminal(core)));
});
