// A pausa do desenho do xterm (src/renderer/componentes/xterm-pausa.ts) com um RenderService de mentira, e as peças internas de que
// ela depende no xterm instalado. Com o xterm de verdade: "terminais escondidos", em test/tela/guardadas.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Terminal } from '@xterm/xterm';
import headless from '@xterm/headless';
import { PECAS, corrigirAlternativa, prepararPausa } from '../src/renderer/componentes/xterm-pausa.ts';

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
const LINHAS = 24;
type Vista = [baseY: number, viewportY: number];
const terminal = (pecas?: Record<string, unknown>) => {
  const classes: string[] = [];
  const vista = { baseY: 0, viewportY: 0 }; // o fim da saída e a primeira linha à vista
  const modes = { synchronizedOutputMode: false };
  const pedidas: string[] = []; // linhas pedidas para o desenho do quadro
  const naTela = new Set<string>(); // as classes de .xterm-screen
  let rolou = (): void => {};
  // Como o do xterm: lê a saída, que aqui é onde a vista fica depois dela e se algo rolou.
  const leitor = {
    parse(dados: unknown): unknown {
      const { agora: [baseY, viewportY], rola } = dados as { agora: Vista; rola: boolean };
      Object.assign(vista, { baseY, viewportY });
      if (rola) rolou();
      return 'o que o xterm devolve';
    },
  };
  const t = {
    _core: pecas && { _inputHandler: leitor, ...pecas }, rows: LINHAS, buffer: { active: vista }, modes,
    element: { classList: { add: (c: string) => { classes.push(c); } }, querySelector: () => ({ classList: { contains: (c: string) => naTela.has(c) } }) },
    onScroll: (f: () => void) => { rolou = f; return { dispose: () => {} }; },
    refresh: (de: number, ate: number): void => { pedidas.push(`${de} a ${ate}`); },
  } as unknown as Terminal;
  return { classes, vista, modes, pedidas, naTela, leitor, rolar: () => rolou(), t };
};
/** O terminal com o RenderService `r`, já preparado: as classes que o elemento dele ganhou, onde está a vista e o que se pediu. */
const abrir = (r: unknown) => {
  const { t, ...resto } = terminal({ _renderService: r });
  prepararPausa(t);
  return resto;
};
const preparar = (r: unknown): string[] => abrir(r).classes;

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

// O xterm conta as linhas que cada remessa mudou: a conta só vale com a vista no fim da saída, ou fora do alcance dela, antes e depois.
test('a remessa que rola com a vista perto do fim, ou que a leva para lá ou de lá, pede a tela toda; nas outras, o xterm desenha só o que mudou', () => {
  const casos: [oQue: string, antes: Vista, agora: Vista, rola: boolean, pede: boolean][] = [
    ['no fim da saída', [100, 100], [101, 101], true, false],
    ['na tela alternativa, ou sem histórico ainda', [0, 0], [0, 0], true, false],
    ['lendo o histórico', [100, 50], [110, 50], true, false],
    ['lendo o histórico, uma tela inteira acima do fim', [100, 100 - LINHAS], [101, 100 - LINHAS], true, false],
    ['lendo o histórico, cheio: o texto desce nele', [100, 50], [100, 48], true, false],
    ['lendo o histórico, com uma linha da tela da CLI ainda à vista', [100, 101 - LINHAS], [100, 101 - LINHAS], true, true],
    ['um pouco acima do fim', [100, 97], [101, 97], true, true],
    ['um pouco acima do fim, sem rolar: a CLI refaz uma linha dela', [100, 97], [100, 97], false, false],
    ['um pouco acima do fim, que se afastou', [100, 97], [140, 97], true, true],
    ['no fim, sem acompanhar a saída: a pessoa tinha subido, e o terminal alargou', [100, 100], [140, 100], true, true],
    ['voltou ao fim', [100, 97], [101, 101], true, true],
    ['o histórico foi apagado', [100, 50], [0, 0], false, true],
    ['no começo do histórico, que pode ter perdido linhas', [100, 0], [100, 0], true, true],
    ['chegou ao começo do histórico', [100, 2], [100, 0], true, true],
  ];
  for (const [oQue, antes, agora, rola, pede] of casos) {
    const { r, desenhos } = falso();
    const { vista, pedidas, leitor, rolar } = abrir(r);
    Object.assign(vista, { baseY: antes[0], viewportY: antes[1] });
    rolar(); // o que a pessoa rolou antes não conta: a tela toda já foi pedida
    assert.equal(leitor.parse({ agora, rola }), 'o que o xterm devolve');
    assert.deepEqual(pedidas, pede ? [`0 a ${LINHAS - 1}`] : [], oQue);
    r.handleSelectionChanged(undefined, undefined, false);
    assert.deepEqual(desenhos, [], `${oQue}: sem nada marcado, a seleção não desenha`);
  }
});

test('com o mouse num link, a remessa que rola pede a tela toda, para o sublinhado não ficar no texto que saiu do lugar', () => {
  const { pedidas, naTela, leitor } = abrir(falso().r);
  naTela.add('xterm-cursor-pointer');
  leitor.parse({ agora: [0, 0], rola: false });
  assert.deepEqual(pedidas, []);
  leitor.parse({ agora: [0, 0], rola: true });
  assert.deepEqual(pedidas, [`0 a ${LINHAS - 1}`]);
});

test('com a saída sincronizada aberta, a seleção desenha a cada rolagem, como no xterm: é o único desenho que ele não segura', () => {
  const { r, desenhos } = falso();
  const { modes } = abrir(r);
  for (const aberta of [true, true, false]) { modes.synchronizedOutputMode = aberta; r.handleSelectionChanged(undefined, undefined, false); }
  assert.equal(desenhos.length, 2);
  Object.assign(modes, { synchronizedOutputMode: true });
  r._isPaused = true;
  r.handleSelectionChanged(undefined, undefined, false);
  assert.equal(desenhos.length, 2, 'fora da vista, nada');
});

test('o texto marcado é desenhado a cada rolagem; desmarcado, sai num desenho só, e um ponto sem texto vale como nada', () => {
  const { r, desenhos } = falso();
  abrir(r);
  const rolar = (...marca: [Ponto, Ponto]): unknown[][] => {
    desenhos.length = 0;
    r.handleSelectionChanged(...marca, false);
    return structuredClone(desenhos);
  };
  const LIMPO = [[0, 0], [0, 0], false];
  assert.deepEqual(rolar([4, 9], [4, 9]), [], 'um clique');
  const [inicio, fim]: [[number, number], [number, number]] = [[3, 7], [3, 8]];
  for (let i = 0; i < 2; i++) assert.deepEqual(rolar(inicio, fim), [[[3, 7], [3, 8], false]], 'marcado');
  // O xterm muda os pontos dele no lugar: estes passam a ser um ponto só, e o desenho ainda tem a marca de antes.
  fim[1] = 7;
  assert.deepEqual(rolar(inicio, fim), [LIMPO], 'a marca que encolheu até sumir');
  assert.deepEqual(rolar(inicio, fim), []);
  assert.deepEqual(rolar([0, 1], [5, 1]), [[[0, 1], [5, 1], false]], 'marcado de novo');
  assert.deepEqual([rolar(undefined, undefined), rolar(undefined, undefined)], [[LIMPO], []], 'limpo');
});

test('desmarcado fora da vista, o terminal volta sem a marca, e a rolagem seguinte não desenha de novo', () => {
  const { r, desenhos } = falso();
  preparar(r);
  r.handleSelectionChanged([0, 1], [5, 2], false);
  r._isPaused = true;
  r.handleSelectionChanged(undefined, undefined, false);
  assert.deepEqual(r._selectionState, { start: [0, 0], end: [0, 0], columnSelectMode: false });
  assert.deepEqual([r._needsFullRefresh, r._needsSelectionRefresh], [true, true], 'o xterm a tira ao voltar');
  r._isPaused = false;
  r.handleSelectionChanged(undefined, undefined, false);
  assert.equal(desenhos.length, 1, 'só o de antes de esconder');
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
  for (const pecas of [undefined, {}, { _renderService: {} }, { _renderService: falso().r, _inputHandler: undefined }, { _renderService: falso().r, _inputHandler: {} }]) {
    const { classes, t } = terminal(pecas);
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
  // Quem recebe a saída chama o parse do leitor pelo nome, a cada remessa: trocado no objeto, o trocado é o que vale.
  assert.match(lib, /\((\w+),(\w+)\)=>this\._inputHandler\.parse\(\1,\2\)/, '_inputHandler.parse');
  assert.match(lib, /classList\.add\("xterm-cursor-pointer"\)/);
  assert.match(lib, /this\._core=/);
  assert.match(lib, /this\._renderService=/);
});

// A tela alternativa, com o xterm de verdade (o headless: a mesma versão e as mesmas telas, sem o desenho). Na janela: rolagem.cjs.
type Linha = { length: number; translateToString(aparar: boolean, de: number, ate: number): string; getFg(c: number): number };
interface Tela { ybase: number; ydisp: number; x: number; y: number; savedX: number; savedY: number; scrollTop: number; scrollBottom: number; lines: { length: number; maxLength: number; get(i: number): Linha } }
interface Interno { _bufferService: { buffers: { active: Tela; normal: Tela; alt: Tela } }; _writeBuffer: { writeSync(s: string): void } }
type Opcoes = { cols: number; rows: number; scrollback?: number; windowsPty?: { backend?: 'conpty' } };
const deVerdade = (o: Opcoes, corrigido = true) => {
  const t = new headless.Terminal({ allowProposedApi: true, ...o });
  if (corrigido) corrigirAlternativa(t);
  const { _bufferService: { buffers }, _writeBuffer } = (t as unknown as { _core: Interno })._core;
  // Lê na hora: a falha que calaria o terminal aparece aqui.
  return { t, telas: buffers, ler: (s: string) => _writeBuffer.writeSync(s) };
};
type DeVerdade = ReturnType<typeof deVerdade>;
/** Tudo o que se vê numa tela, histórico incluído, e o que decide onde a próxima saída entra. */
const retrato = ({ t }: DeVerdade, b: Tela) => ({
  historico: b.ybase, vista: b.ydisp, cursor: [b.x, b.y], regiao: [b.scrollTop, b.scrollBottom],
  linhas: Array.from({ length: b.lines.length }, (_v, i) => {
    const l = b.lines.get(i);
    return [l.translateToString(false, 0, t.cols), Array.from({ length: t.cols }, (_w, c) => l.getFg(c)).join(' ')];
  }),
});
const conferirTela = (a: DeVerdade, b: DeVerdade, tela: 'normal' | 'alt', oQue?: string): void => {
  const [ra, rb] = [retrato(a, a.telas[tela]), retrato(b, b.telas[tela])];
  if (JSON.stringify(ra) !== JSON.stringify(rb)) assert.deepEqual(ra, rb, oQue); // deepEqual é lento: só para mostrar a diferença
};
const numeradas = (n: number): string => Array.from({ length: n }, (_v, i) => `linha ${i}`).join('\r\n');
/** Uma linha nova numa região perto do fim: a conversa de um programa que deixa a parte de baixo fixa. */
const regiaoNoFim = (linhas: number): string => `\x1b[${linhas - 3};${linhas - 1}r\x1b[${linhas - 1};1H\r\numa\r\nduas\x1b[r`;

test('tela alternativa: o terminal que encolheu antes do programa em tela cheia e cresce com ele aberto continua lendo, e mostra o mesmo que um aberto já no tamanho', () => {
  for (const windowsPty of [{ backend: 'conpty' as const }, {}]) for (const cursor of ['', '\x1b[H']) {
    const x = deVerdade({ cols: 80, rows: 42, windowsPty });
    x.t.resize(80, 24);
    x.ler(`\x1b[?1049h${numeradas(40)}${cursor}`);
    assert.deepEqual([x.telas.alt.ybase, x.telas.alt.lines.length], [0, 24], 'ela não tem histórico');
    x.t.resize(80, 31);
    assert.doesNotThrow(() => x.ler(regiaoNoFim(31)), JSON.stringify([windowsPty, cursor]));
    const redesenho = `\x1b[H\x1b[2J${numeradas(40)}${regiaoNoFim(31)}`;
    const novo = deVerdade({ cols: 80, rows: 31, windowsPty }, false);
    x.ler(redesenho); novo.ler(`\x1b[?1049h${redesenho}`);
    conferirTela(x, novo, 'alt');
  }
});

test('tela alternativa: vale depois de reiniciar o terminal, de mudar as linhas guardadas e para quem já tinha encolhido', () => {
  const abertas = (x: DeVerdade): number[] => { x.ler(`\x1b[?1049h${numeradas(60)}`); const r = [x.telas.alt.ybase, x.telas.alt.lines.length]; x.ler('\x1b[?1049l'); return r; };
  const x = deVerdade({ cols: 80, rows: 42 }, false);
  x.t.resize(80, 24);
  corrigirAlternativa(x.t);
  assert.deepEqual(abertas(x), [0, 24], 'já tinha encolhido');
  x.t.reset(); // troca as duas telas por outras
  x.t.resize(80, 20);
  assert.deepEqual(abertas(x), [0, 20], 'reiniciado');
  x.t.options.scrollback = 10;
  x.t.resize(80, 12);
  assert.deepEqual(abertas(x), [0, 12], 'com menos linhas guardadas');
});

test('tela alternativa: em sequências sorteadas, ela é a de um terminal aberto já no tamanho, e a tela normal é a do xterm sem a correção', () => {
  const conferidas = { alternativa: 0, redesenhada: 0, normal: 0 };
  for (let semente = 1; semente <= 60; semente++) {
    let s = semente;
    const sorte = (n: number): number => { // mulberry32, como em test/tela/rolagem.cjs
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return Math.floor(((t ^ (t >>> 14)) >>> 0) / 4294967296 * n);
    };
    const o = { cols: 20 + sorte(60), rows: 5 + sorte(30), scrollback: [0, 30, 100][sorte(3)]!, windowsPty: sorte(2) ? { backend: 'conpty' as const } : {} };
    const x = deVerdade(o);
    const semCorrecao = deVerdade(o, false); // até a falha dele, a tela normal tem de ser a mesma
    let vivo = true;
    let noTamanho: DeVerdade | null = null; // aberto quando o programa abriu a alternativa, já no tamanho de agora
    let n = 0;
    const texto = (): string => `\x1b[3${sorte(8)}mtexto ${++n}${sorte(3) ? '' : ' ' + 'x'.repeat(20 + sorte(80))}\x1b[0m`;
    const varias = (q: number): string => Array.from({ length: q }, () => `${texto()}\r\n`).join('');
    const regiao = (de: number, ate: number, q: number): string => `\x1b[${de};${ate}r\x1b[${ate};1H${varias(q)}\x1b[r\x1b[${x.t.rows};1H`;
    const onde = (): string => `\x1b[${1 + sorte(x.t.rows)};1H`;
    const saidas = [
      () => varias(1 + sorte(4)), () => varias(sorte(2 * x.t.rows)), texto, () => onde() + texto(), () => regiao(x.t.rows - 3, x.t.rows - 1, 1 + sorte(5)),
      () => { const de = 1 + sorte(x.t.rows - 1); return regiao(de, de + 1 + sorte(x.t.rows - de), 1 + sorte(5)); }, () => regiao(1, 2 + sorte(x.t.rows - 1), 1 + sorte(30)),
      () => `\x1b[${1 + sorte(3)}S${texto()}`, () => `\x1b[${1 + sorte(3)}T${texto()}`, () => `\x1b[H\x1bM${texto()}`, () => `${onde()}\x1b[${1 + sorte(5)}L${texto()}`,
      () => `${onde()}\x1b[${1 + sorte(5)}M`, () => '\x1b[3J', () => `\x1b[H\x1b[J${varias(1 + sorte(x.t.rows))}`, () => '\x1b7', () => `\x1b8${texto()}`,
    ];
    const ler = (dados: string): void => { x.ler(dados); noTamanho?.ler(dados); if (vivo) try { semCorrecao.ler(dados); } catch { vivo = false; } };
    for (let passo = 0; passo < 40; passo++) {
      const oQue = `semente ${semente}, passo ${passo}`;
      const q = sorte(10);
      if (q < 3) {
        const [cols, rows] = [sorte(3) ? x.t.cols : 20 + sorte(60), 5 + sorte(30)];
        for (const t of [x, noTamanho, vivo ? semCorrecao : null]) t?.t.resize(cols, rows);
        if (noTamanho && sorte(2)) { // a CLI redesenha a tela no tamanho novo
          const redesenho = `\x1b[0m\x1b[r\x1b[H\x1b[2J${varias(sorte(2 * rows))}${regiao(rows - 3, rows - 1, 1 + sorte(5))}`;
          const novo = deVerdade({ ...o, cols, rows }, false);
          ler(redesenho); novo.ler(`\x1b[?1049h${redesenho}`);
          conferirTela(x, novo, 'alt', `${oQue}: redesenhada`);
          conferidas.redesenhada++;
        }
      } else if (q === 3 && noTamanho) { noTamanho = null; ler(`\x1b[?1049l${texto()}`); } else if (q === 3) {
        const { normal, alt } = x.telas;
        ler(`\x1b[0m\x1b[${normal.y + 1};1H`);
        noTamanho = deVerdade({ ...o, cols: x.t.cols, rows: x.t.rows }, false);
        Object.assign(noTamanho.telas.alt, { savedX: alt.savedX, savedY: alt.savedY });
        noTamanho.ler(`\x1b[${normal.y + 1};1H`);
        ler('\x1b7\x1b[?1049h\x1b7');
      } else ler(saidas[sorte(saidas.length)]!());
      if (noTamanho) { conferirTela(x, noTamanho, 'alt', oQue); conferidas.alternativa++; }
      if (vivo) { conferirTela(x, semCorrecao, 'normal', `${oQue}: a normal`); conferidas.normal++; }
    }
  }
  assert.ok(conferidas.alternativa > 500 && conferidas.redesenhada > 80 && conferidas.normal > 1000, JSON.stringify(conferidas));
});

test('tela alternativa: sem alguma das peças do xterm, ninguém é trocado nem falha', () => {
  const resize = (): void => {};
  const lines = { length: 0, maxLength: 42 };
  for (const buffers of [undefined, null, {}, { resize }, { alt: { lines } }, { resize, alt: {} }, { resize, alt: { lines: { maxLength: 42 } } }, { resize, alt: { lines: { length: 0 } } }]) {
    assert.doesNotThrow(() => corrigirAlternativa({ rows: 24, _core: { _bufferService: { buffers } } } as { rows: number }), JSON.stringify(buffers));
    if (buffers && 'resize' in buffers) assert.equal(buffers.resize, resize);
  }
  assert.equal(lines.maxLength, 42);
  for (const t of [{ rows: 24 }, { rows: 24, _core: {} }]) assert.doesNotThrow(() => corrigirAlternativa(t));
});

test('o xterm instalado, na janela e no processo principal, tem as peças da tela alternativa', () => {
  for (const arquivo of ['xterm/lib/xterm.mjs', 'headless/lib-headless/xterm-headless.js']) {
    const lib = readFileSync(new URL(`../node_modules/@xterm/${arquivo}`, import.meta.url), 'utf8');
    assert.match(lib, /this\.buffers\.resize\(/, `${arquivo}: o tamanho novo passa pelo resize trocado`);
    assert.match(lib, /get alt\(\)\{return this\._alt\}/, arquivo);
    assert.match(lib, /set maxLength\(/, arquivo);
    assert.match(lib, /this\._bufferService=/, arquivo);
    assert.match(lib, /this\._core=/, arquivo);
  }
});
