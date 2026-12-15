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
  const tamanhos: string[] = [];
  const handleSelectionChanged = (...args: unknown[]): void => { desenhos.push(args); };
  let adiado: (() => void) | null = null;
  const r = {
    _isPaused: false, _needsFullRefresh: false, _needsSelectionRefresh: false,
    _selectionState: { start: undefined as Ponto, end: undefined as Ponto, columnSelectMode: false },
    _pausedResizeTask: { flush: (): void => { adiado?.(); adiado = null; } },
    handleSelectionChanged, _handleIntersectionChange: (): void => {},
    // Como o do xterm: pausado, o tamanho novo fica para uma tarefa ociosa.
    handleResize(cols: number, rows: number): void {
      const aplicar = (): void => { tamanhos.push(`${cols}x${rows}`); };
      if (this._isPaused) adiado = aplicar; else aplicar();
    },
  };
  return { desenhos, tamanhos, r };
};
const terminal = (core?: unknown) => {
  const classes: string[] = [];
  return { classes, t: { _core: core, element: { classList: { add: (c: string) => { classes.push(c); } } } } as unknown as Terminal };
};
/** O terminal com o RenderService `r`, já preparado: as classes que o elemento dele ganhou. */
const preparar = (r: unknown): string[] => {
  const { classes, t } = terminal({ _renderService: r });
  prepararPausa(t);
  return classes;
};

test('à vista, a seleção é desenhada na hora, como antes', () => {
  const { r, desenhos } = falso();
  preparar(r);
  r.handleSelectionChanged([0, 1], [5, 2], true);
  assert.deepEqual(desenhos, [[[0, 1], [5, 2], true]]);
  assert.deepEqual([r._needsFullRefresh, r._needsSelectionRefresh], [false, false]);
});

test('fora da vista, nada é desenhado: a última seleção fica guardada e o xterm a desenha, com a tela toda, ao voltar', () => {
  const { r, desenhos } = falso();
  preparar(r);
  r._isPaused = true;
  r.handleSelectionChanged([0, 1], [5, 2], false);
  r.handleSelectionChanged([0, 3], [5, 4], true);
  assert.deepEqual(desenhos, []);
  assert.deepEqual(r._selectionState, { start: [0, 3], end: [5, 4], columnSelectMode: true });
  assert.deepEqual([r._needsFullRefresh, r._needsSelectionRefresh], [true, true]);
});

// Adiado, a rolagem se acertaria com a altura antiga e o terminal ficaria preso numa parte antiga da saída.
test('o tamanho novo vale na hora, à vista e fora da vista: nada fica para a tarefa ociosa do xterm', () => {
  const { r, tamanhos } = falso();
  preparar(r);
  r.handleResize(80, 24);
  r._isPaused = true;
  r.handleResize(80, 20);
  assert.deepEqual(tamanhos, ['80x24', '80x20']);
});

test('o terminal com todas as peças ganha a classe que deixa o app.css tirá-lo da vista do xterm', () => {
  assert.deepEqual(preparar(falso().r), ['ct-pausa']);
});

test('outra versão do xterm, sem qualquer uma das peças: nada é trocado, nada falha e o terminal fica sem a classe', () => {
  for (const core of [undefined, {}, { _renderService: {} }]) {
    const { classes, t } = terminal(core);
    assert.doesNotThrow(() => prepararPausa(t));
    assert.deepEqual(classes, []);
  }
  const conferir = (oQue: string, estragar: (r: Record<string, unknown>) => void): void => {
    const { r } = falso();
    estragar(r);
    const antes = { ...r };
    assert.deepEqual(preparar(r), [], oQue);
    assert.deepEqual({ ...r }, antes, oQue);
  };
  for (const peca of Object.keys(PECAS)) conferir(`sem ${peca}`, (r) => { delete r[peca]; });
  conferir('_pausedResizeTask sem flush', (r) => { r._pausedResizeTask = {}; });
  conferir('_pausedResizeTask nulo', (r) => { r._pausedResizeTask = null; });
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
  const tarefa = /this\._pausedResizeTask=new (\w+)/.exec(classe)?.[1];
  assert.match(lib, new RegExp(`\\b${tarefa}=class\\{constructor\\(\\)\\{[^}]*\\}set\\(\\w\\)\\{[^}]*\\}flush\\(\\)\\{`), '_pausedResizeTask.flush');
  assert.match(lib, /this\._core=/);
  assert.match(lib, /this\._renderService=/);
});
