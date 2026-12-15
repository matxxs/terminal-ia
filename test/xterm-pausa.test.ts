// A pausa do desenho do xterm (src/renderer/componentes/xterm-pausa.ts) com um RenderService de mentira, e as peças internas de que
// ela depende no xterm instalado. Com o xterm de verdade: "terminais escondidos", em test/tela/guardadas.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Terminal } from '@xterm/xterm';
import { PECAS, prepararPausa } from '../src/renderer/componentes/xterm-pausa.ts';

type Ponto = [number, number] | undefined;
const falso = () => {
  const desenhos: unknown[][] = [];
  const handleSelectionChanged = (...args: unknown[]): void => { desenhos.push(args); };
  return {
    desenhos, original: handleSelectionChanged,
    r: {
      _isPaused: false, _needsFullRefresh: false, _needsSelectionRefresh: false,
      _selectionState: { start: undefined as Ponto, end: undefined as Ponto, columnSelectMode: false },
      handleSelectionChanged, _handleIntersectionChange: (): void => {},
    },
  };
};
const terminal = (core?: unknown) => ({ _core: core, element: {} }) as unknown as Terminal;

test('à vista, a seleção é desenhada na hora, como antes', () => {
  const { r, desenhos } = falso();
  prepararPausa(terminal({ _renderService: r }));
  r.handleSelectionChanged([0, 1], [5, 2], true);
  assert.deepEqual(desenhos, [[[0, 1], [5, 2], true]]);
  assert.deepEqual([r._needsFullRefresh, r._needsSelectionRefresh], [false, false]);
});

test('fora da vista, nada é desenhado: a última seleção fica guardada e o xterm a desenha, com a tela toda, ao voltar', () => {
  const { r, desenhos } = falso();
  prepararPausa(terminal({ _renderService: r }));
  r._isPaused = true;
  r.handleSelectionChanged([0, 1], [5, 2], false);
  r.handleSelectionChanged([0, 3], [5, 4], true);
  assert.deepEqual(desenhos, []);
  assert.deepEqual(r._selectionState, { start: [0, 3], end: [5, 4], columnSelectMode: true });
  assert.deepEqual([r._needsFullRefresh, r._needsSelectionRefresh], [true, true]);
});

test('outra versão do xterm, sem qualquer uma das peças: nada é trocado e nada falha', () => {
  for (const core of [undefined, {}, { _renderService: {} }]) assert.doesNotThrow(() => prepararPausa(terminal(core)));
  for (const peca of Object.keys(PECAS)) {
    const { r, original } = falso();
    delete (r as Record<string, unknown>)[peca];
    prepararPausa(terminal({ _renderService: r }));
    if (peca !== 'handleSelectionChanged') assert.equal(r.handleSelectionChanged, original, `sem ${peca}`);
  }
});

// O renderer é montado com lib/xterm.mjs. Uma atualização do xterm que mude isto desliga a pausa em silêncio: falha aqui.
test('o xterm instalado tem as peças internas, todas na classe que pausa o desenho', () => {
  const lib = readFileSync(new URL('../node_modules/@xterm/xterm/lib/xterm.mjs', import.meta.url), 'utf8');
  const metodo = lib.search(/(?<![\w$.])_handleIntersectionChange\(\w+\)\{/);
  assert.notEqual(metodo, -1, '_handleIntersectionChange');
  const fim = lib.indexOf('class ', metodo);
  const classe = lib.slice(lib.lastIndexOf('class ', metodo), fim === -1 ? undefined : fim);
  for (const [peca, tipo] of Object.entries(PECAS)) {
    assert.match(classe, tipo === 'function' ? new RegExp(`[;}]${peca}\\([\\w,]*\\)\\{`) : new RegExp(`this\\.${peca}=`), peca);
  }
  assert.match(lib, /this\._core=/);
  assert.match(lib, /this\._renderService=/);
});
