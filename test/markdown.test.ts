import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analisar, criarLeitor, enderecoSeguro, textoPlano, type Bloco, type Trecho } from '../src/renderer/componentes/markdown.ts';
import { lerTrechos } from '../src/renderer/componentes/markdown-trechos.ts';
import { conferirTempo, cronometrar } from './apoio-tempo.ts';

/** Forma curta, para comparar: **forte**, _ênfase_, `código`, [texto|endereço|destino à vista], ⏎. */
const curto = (ts: Trecho[]): string => ts.map((t): string => {
  switch (t.tipo) {
    case 'texto': return t.texto;
    case 'codigo': return `\`${t.texto}\``;
    case 'forte': return `**${curto(t.filhos)}**`;
    case 'enfase': return `_${curto(t.filhos)}_`;
    case 'link': return `[${curto(t.filhos)}|${t.url}|${t.destino ?? ''}]`;
    case 'quebra': return '⏎';
  }
}).join('');
const forma = (b: Bloco): unknown => {
  switch (b.tipo) {
    case 'paragrafo': return curto(b.trechos);
    case 'titulo': return { [`h${b.nivel}`]: curto(b.trechos) };
    case 'codigo': return { cod: b.linguagem, texto: b.texto, fechado: b.fechado };
    case 'lista': return { [b.ordenada ? `ol${b.inicio}` : 'ul']: b.itens.map((i) => i.map(forma)) };
    case 'citacao': return { cit: b.blocos.map(forma) };
    case 'tabela': return { tab: [b.cabeca.map(curto), ...b.linhas.map((l) => l.map(curto))], col: b.colunas.join() };
    case 'regra': return '———';
  }
};
const ler = (t: string): unknown[] => analisar(t, false).map(forma);
const chegando = (t: string): unknown[] => analisar(t, true).map(forma);

test('parágrafos, títulos e linha divisória', () => {
  assert.deepEqual(ler('Um\ndois\n\n# Título #\n## Dois\n###### Seis\n#sem espaço\n\n---\n* * *\nfim'),
    ['Um⏎dois', { h1: 'Título' }, { h2: 'Dois' }, { h6: 'Seis' }, '#sem espaço', '———', '———', 'fim']);
  assert.deepEqual(ler(''), []);
  assert.deepEqual(ler(' \r\n\r\n '), []);
  assert.deepEqual(ler('a\r\nb\rc'), ['a⏎b⏎c']);
});

test('negrito, itálico e código no meio do texto', () => {
  assert.deepEqual(ler('Use **git *reset* agora** e `a * b` ou ***tudo***.'), ['Use **git _reset_ agora** e `a * b` ou _**tudo**_.']);
  assert.deepEqual(ler('snake_case_aqui e 2*3*4 = 24; 5 * 3 * 2'), ['snake_case_aqui e 2_3_4 = 24; 5 * 3 * 2']);
  assert.deepEqual(ler('__forte__ _ênfase_ **aberto e _solto'), ['**forte** _ênfase_ **aberto e _solto']);
  assert.deepEqual(ler('``a ` b`` e \\*sem\\* e `sem fim'), ['`a ` b` e *sem* e `sem fim']);
});

test('sem HTML: marcas e entidades da resposta são texto', () => {
  assert.deepEqual(ler('<b>oi</b> <img src=x onerror=alert(1)> &lt;'), ['<b>oi</b> <img src=x onerror=alert(1)> &lt;']);
  assert.deepEqual(ler('<script>\nalert(1)\n</script>'), ['<script>⏎alert(1)⏎</script>']);
});

test('bloco de código: linguagem, recuo, cerca maior por fora e cerca sem fim', () => {
  assert.deepEqual(ler('```ts title="a"\nconst a = 1;\n\n  **b**\n```\nfim'), [{ cod: 'ts', texto: 'const a = 1;\n\n  **b**', fechado: true }, 'fim']);
  assert.deepEqual(ler('````md\n```\nx\n```\n````'), [{ cod: 'md', texto: '```\nx\n```', fechado: true }]);
  assert.deepEqual(ler('~~~\na\n~~~'), [{ cod: '', texto: 'a', fechado: true }]);
  assert.deepEqual(ler('```\na\nb'), [{ cod: '', texto: 'a\nb', fechado: true }], 'a resposta acabou: dá para copiar');
  assert.deepEqual(ler('texto\n```\na\n```'), ['texto', { cod: '', texto: 'a', fechado: true }]);
});

test('listas: aninhadas com 2, 3 ou 4 espaços, numeradas com o começo certo, com código e parágrafo dentro', () => {
  assert.deepEqual(ler('- a\n  - b\n    - c\n- d'), [{ ul: [['a', { ul: [['b', { ul: [['c']] }]] }], ['d']] }]);
  assert.deepEqual(ler('3. a\n   - b\n4. c\n  - d\n5) e'), [{ ol3: [['a', { ul: [['b']] }], ['c', { ul: [['d']] }], ['e']] }]);
  assert.deepEqual(ler('1. Rode:\n\n   ```sh\n   git status\n     x\n   ```\n\n   E veja.\n\n2. Fim\n\nFora'),
    [{ ol1: [['Rode:', { cod: 'sh', texto: 'git status\n  x', fechado: true }, 'E veja.'], ['Fim']] }, 'Fora']);
  assert.deepEqual(ler('- a\ncontinua\n\n- b'), [{ ul: [['a⏎continua'], ['b']] }]);
  assert.deepEqual(ler('Nasceu em\n1984. Foi bom'), ['Nasceu em⏎1984. Foi bom'], 'número no meio do parágrafo não é lista');
  assert.deepEqual(ler('Passos:\n1. um\n- dois'), ['Passos:', { ol1: [['um']] }, { ul: [['dois']] }]);
});

test('citação com blocos dentro', () => {
  assert.deepEqual(ler('> **a**\n> - b\ncontinua\n>\n> > c\n\nfora'), [{ cit: ['**a**', { ul: [['b⏎continua']] }, { cit: ['c'] }] }, 'fora']);
});

test('tabela: alinhamento, barra escapada e células a menos', () => {
  assert.deepEqual(ler('Veja:\n| a | b |\n|:--|--:|\n| **1** | x \\| y |\n| só |\ndepois'),
    ['Veja:', { tab: [['a', 'b'], ['**1**', 'x | y'], ['só']], col: 'esquerda,direita' }, 'depois']);
  assert.deepEqual(ler('a | b\n--- | :-:\n1 | 2'), [{ tab: [['a', 'b'], ['1', '2']], col: 'esquerda,centro' }]);
  assert.deepEqual(ler('| não é | tabela |\noutra linha'), ['| não é | tabela |⏎outra linha']);
});

test('tabela: a barra dentro de código não separa células, e o que sobra fica na última', () => {
  const linha = (l: string): unknown => {
    const [b] = analisar(`| Uso | O que faz |\n|---|---|\n${l}`, false);
    assert.ok(b?.tipo === 'tabela');
    return b.linhas[0]!.map(curto);
  };
  assert.deepEqual(linha('| `||` | OU lógico |'), ['`||`', 'OU lógico']);
  assert.deepEqual(linha('| `||` ou `or` | vale `a | b` |'), ['`||` ou `or`', 'vale `a | b`']);
  assert.deepEqual(linha('| ``a`|`b`` | duas crases |'), ['`a`|`b`', 'duas crases']);
  assert.deepEqual(linha('| `x \\| y | z` | escapada e solta |'), ['`x | y | z`', 'escapada e solta']);
  assert.deepEqual(linha('| \\` | crase escapada | ` |'), ['`', 'crase escapada | `'], 'crase escapada não abre código');
  assert.deepEqual(linha('| `||` |'), ['`||`']);
  assert.deepEqual(linha('| 1 | 2 | 3 | **4** |'), ['1', '2 | 3 | **4**']);
  assert.deepEqual(linha('| `a|b` | 2 | 3 |'), ['`a|b`', '2 | 3']);
  assert.deepEqual(linha('| `sem fim | 2 | 3 |'), ['`sem fim', '2 | 3']);
  assert.deepEqual(linha('| 1 | 2 | | |'), ['1', '2'], 'célula vazia a mais não é conteúdo');
  assert.deepEqual(linha('| `a | b` |'), ['`a', 'b`'], 'com o número certo de células, vale a regra do Markdown');
});

test('onde cada bloco acaba: o que vem colado entra nele ou começa outro', () => {
  assert.deepEqual(ler('> a\n>\nfora'), [{ cit: ['a'] }, 'fora'], 'depois de uma linha vazia da citação, o texto é de fora');
  assert.deepEqual(ler('> a\n# b'), [{ cit: ['a'] }, { h1: 'b' }]);
  assert.deepEqual(ler('a | b\n--|--\n1 | 2\n# t'), [{ tab: [['a', 'b'], ['1', '2']], col: 'esquerda,esquerda' }, { h1: 't' }], 'tabela sem barra nas pontas');
  assert.deepEqual(ler('- a\n* * *\n- b'), [{ ul: [['a']] }, '———', { ul: [['b']] }]);
  assert.deepEqual(ler('  ```\n    a\n  b\n ```'), [{ cod: '', texto: '  a\nb', fechado: true }], 'sai só o recuo da cerca');
  const item = { cod: '', texto: '# sem recuo', fechado: true };
  assert.deepEqual(ler('- a\n  ```\n# sem recuo\n  ```\n- b'), [{ ul: [['a', item], ['b']] }], 'o código do item vai até a cerca fechar');
  assert.deepEqual(ler('- ```\n# sem recuo\n  ```\n- b'), [{ ul: [[item], ['b']] }]);
});

test('citação e item vazios: aparecem no texto pronto e esperam no que ainda chega', () => {
  assert.deepEqual(ler('>'), [{ cit: [] }]);
  assert.deepEqual(ler('-\n- b'), [{ ul: [[], ['b']] }]);
  assert.deepEqual(chegando('> -'), []);
  assert.deepEqual(chegando('- > -'), []);
  assert.deepEqual(chegando('- a\n- > -'), [{ ul: [['a']] }]);
  assert.deepEqual(chegando('# a **b'), [{ h1: 'a **b**' }], 'a marca aberta do título também já aparece como vai ficar');
});

test('listas e citações umas dentro das outras: do oitavo nível em diante, as marcas são texto', () => {
  const dentro = (t: unknown, n: number): unknown => (n === 0 ? t : dentro((t as [{ ul?: [unknown[]]; cit?: unknown[] }])[0].ul?.[0] ?? (t as [{ cit: unknown[] }])[0].cit, n - 1));
  assert.deepEqual(dentro(ler(`${'- '.repeat(10)}a`), 8), ['- - a']);
  assert.deepEqual(dentro(ler(`${'>'.repeat(10)} a`), 8), ['>> a']);
});

test('links: só http e https, com o destino à vista quando o texto não o mostra', () => {
  assert.deepEqual(ler('[Git](https://git-scm.com/docs "Docs") e <https://a.com/x> e https://b.com/y_(z).'),
    ['[Git|https://git-scm.com/docs|git-scm.com] e [https://a.com/x|https://a.com/x|] e [https://b.com/y_(z)|https://b.com/y_(z)|].']);
  assert.deepEqual(ler('[**n** `c`](http://x.com/a_(b))'), ['[**n** `c`|http://x.com/a_(b)|x.com]']);
  assert.deepEqual(ler('(https://a.com/b) **https://a.com**'), ['([https://a.com/b|https://a.com/b|]) **[https://a.com|https://a.com/|]**']);
  for (const t of ['[a](javascript:alert(1))', '[a](file:///c:/x)', '[a](/relativo)', '[a](data:text/html,x)', '[a](https://u:p@b.com)', '[a](https://u@b.com)', '[a](https://)']) {
    assert.ok(!JSON.stringify(analisar(t, false)).includes('"link"'), t);
  }
  assert.deepEqual(ler('[a](javascript:alert(1))'), ['[a](javascript:alert(1))'], 'o que não é link continua à vista, inteiro');
  assert.deepEqual(ler('a[0](b) [x] [y][z]'), ['a[0](b) [x] [y][z]']);
});

/** Cada texto e como ele fica, numa tabela. */
const conferirCasos = (como: (t: string) => unknown, casos: readonly (readonly [string, string])[]): void => {
  for (const [t, esperado] of casos) assert.deepEqual(como(t), [esperado], JSON.stringify(t));
};

test('negrito e itálico: quem abre e quem fecha depende dos vizinhos, como no CommonMark', () => {
  conferirCasos(ler, [
    ['a*"b"*', 'a*"b"*'], ['*"b"*a', '*"b"*a'], ['a *"b"* c', 'a _"b"_ c'], // colada numa palavra e num sinal, não abre (ou não fecha)
    ['a__b__', 'a__b__'], ['__a__b', '__a__b'], ['(a)__b__', '(a)**b**'], ['__b__(a)', '**b**(a)'], // o _ não abre nem fecha no meio de uma palavra
    ['*a**b*', '_a**b_'], ['***a***b', '_**a**_b'], // a soma das duas marcas múltipla de 3
    ['*a __b* c__', '_a __b_ c__'], // o que ficou sem par dentro de um par não casa mais com o que vem depois
  ]);
  const fundo = (ts: Trecho[]): number => Math.max(0, ...ts.map((t) => (t.tipo === 'forte' || t.tipo === 'enfase' ? 1 + fundo(t.filhos) : 0)));
  const dez = lerTrechos(`${'*'.repeat(20)}x${'*'.repeat(20)}`, false);
  assert.deepEqual([fundo(dez), textoPlano([{ tipo: 'paragrafo', trechos: dez }])], [6, 'x'], 'daí em diante as marcas somem e o texto continua');
});

test('código no meio do texto: a quebra vira espaço, e um espaço de cada lado sai se sobra conteúdo', () => {
  conferirCasos(ler, [['``a\nb``', '`a b`'], ['` a `', '`a`'], ['`  a `', '` a`'], ['`   `', '`   `'], ['a ``b` c', 'a ``b` c']]);
  conferirCasos(chegando, [['a ``b', 'a `b`'], ['a ```b', 'a ```b'], ['`a\nb', '`a⏎b']]);
});

test('link: o que não é um fica inteiro à vista, e dentro de um link não há outro', () => {
  conferirCasos(ler, [
    ['[](https://a.com)', '[https://a.com/|https://a.com/|]'], ['xhttps://a.com', 'xhttps://a.com'],
    ['https://u@b.com/https://a.com', 'https://u@b.com/https://a.com'], // o de dentro não vira link sozinho
    ['[a https://b.com](https://c.com)', '[a https://b.com|https://c.com/|c.com]'], ['[a <https://b.com>](https://c.com)', '[a <https://b.com>|https://c.com/|c.com]'],
    ['[![x](https://b.com/i.png)](https://c.com)', '[![x](https://b.com/i.png)|https://c.com/|c.com]'],
  ]);
  conferirCasos(chegando, [
    ['[ ]', '[ ]'], ['[ x', '[ x'], ['[a\nb', '[a⏎b'], ['[a [b', '[a b'], ['[a](relativo', '[a](relativo'], ['[a](https://u@b.com) b', '[a](https://u@b.com) b'],
    ['[a **b](h', 'a **b'], // o texto do link já está inteiro: a marca sem par dele não abre
    ['**a *b _c', '**a _b _c__'], // só as duas últimas marcas sem par ficam abertas até o fim
  ]);
});

test('quebra de linha no meio do texto: os espaços de antes e de depois dela saem', () => {
  assert.equal(curto(lerTrechos('a  \n \tb \\\nc', false)), 'a⏎b \\⏎c');
});

test('imagem da resposta não é carregada: vira um link com o destino', () => {
  assert.deepEqual(ler('![Gato](https://x.com/g.png)'), ['[Gato|https://x.com/g.png|x.com]']);
  assert.deepEqual(ler('![](https://x.com/g.png)'), ['[imagem|https://x.com/g.png|x.com]']);
});

test('o texto do link não engana sobre o destino', () => {
  const destino = (t: string): string | null => {
    const achar = (ts: Trecho[]): Trecho | undefined => ts.flatMap((x) => (x.tipo === 'link' ? [x] : 'filhos' in x ? [achar(x.filhos)!] : [])).filter(Boolean)[0];
    const p = analisar(t, false)[0];
    const l = p?.tipo === 'paragrafo' ? achar(p.trechos) : undefined;
    return l?.tipo === 'link' ? l.destino : null;
  };
  assert.equal(destino('[https://banco.com.br](https://roubo.com)'), 'roubo.com');
  assert.equal(destino('[banco.com.br@roubo.com](https://roubo.com)'), 'roubo.com');
  assert.equal(destino('[roubo.community](https://roubo.com)'), 'roubo.com');
  assert.equal(destino('[banco.com.br](https://banco.com.br.roubo.com)'), 'banco.com.br.roubo.com');
  assert.equal(destino('[git-scm.com/docs](https://git-scm.com/docs)'), null);
  assert.equal(destino('[Git-SCM.com](https://git-scm.com/outra)'), null);
  assert.equal(destino('[roubo.com](https://roubo.com:8443/)'), 'roubo.com:8443');
  assert.equal(destino('https://\u0430pple.com/x'), 'xn--pple-43d.com', 'letra cirílica igual ao "a"');
  assert.equal(destino('[a](https://exam\u00adple.com)'), 'example.com');
});

test('endereço com caracteres invisíveis ou de direção: o que se mostra é o que se abre, só com ASCII', () => {
  for (const u of ['https://a.com/\u202egpj.exe', 'https://a.com/\u200bx?q=\u2066y#\u2069', 'https://b\u00fccher.de/\u05d0']) {
    const e = enderecoSeguro(u);
    assert.ok(e && /^[\x21-\x7e]+$/.test(e.url + e.host), JSON.stringify(e));
  }
  const solto = analisar('https://a.com/x\u202egpj', false)[0];
  assert.deepEqual(solto, { tipo: 'paragrafo', trechos: [
    { tipo: 'link', url: 'https://a.com/x', destino: null, filhos: [{ tipo: 'texto', texto: 'https://a.com/x' }] }, { tipo: 'texto', texto: '\u202egpj' }] });
  assert.equal(enderecoSeguro('https://a.com/' + 'x'.repeat(10_000)), null);
  assert.equal(enderecoSeguro('https:a.com'), null);
});

test('texto que ainda chega: a marca pela metade não aparece, e o que já se sabe aparece formatado', () => {
  for (const t of ['#', '##', '-', '- ', '1', '1.', '>', '`', '```', '```py', '***', '--', '|', '| a | b', '| a | b |', '| a | b |\n', '| a | b |\n|--', '| a | b |\n|---|---|']) {
    assert.deepEqual(chegando(t), [], JSON.stringify(t));
  }
  assert.deepEqual(chegando('Use **neg'), ['Use **neg**']);
  assert.deepEqual(chegando('Use **neg*'), ['Use **neg**']);
  assert.deepEqual(chegando('Use **neg**'), ['Use **neg**']);
  assert.deepEqual(chegando('Use *itá'), ['Use _itá_']);
  assert.deepEqual(chegando('São 2*3'), ['São 2*3']);
  assert.deepEqual(chegando('Rode `git re'), ['Rode `git re`']);
  assert.deepEqual(chegando('Veja [a docu'), ['Veja a docu']);
  assert.deepEqual(chegando('Veja [a docu]'), ['Veja a docu']);
  assert.deepEqual(chegando('Veja [a docu](https://git-s'), ['Veja a docu']);
  assert.deepEqual(chegando('Veja [a docu](https://git-scm.com)'), ['Veja [a docu|https://git-scm.com/|git-scm.com]']);
  assert.deepEqual(chegando('Veja https://git-s'), ['Veja https://git-s'], 'endereço pela metade ainda não é link');
  assert.deepEqual(chegando('Olá!'), ['Olá!']);
  assert.deepEqual(chegando('v[0'), ['v[0']);
  assert.deepEqual(chegando('- a\n-'), [{ ul: [['a']] }]);
  assert.deepEqual(chegando('- a\n  - '), [{ ul: [['a']] }]);
  assert.deepEqual(chegando('| a | b |\n|---|---|\n| 1 | 2 |\n| 3'), [{ tab: [['a', 'b'], ['1', '2']], col: 'esquerda,esquerda' }], 'linha da tabela entra inteira');
});

test('cerca aberta: o código cresce só pelo fim, e a cerca de fechar não pisca dentro dele', () => {
  assert.deepEqual(chegando('```py\n'), [{ cod: 'py', texto: '', fechado: false }]);
  const doc = '```py\na = 1\n\nb = 2\n```\nfim';
  let antes = '';
  for (let i = 6; i <= doc.length; i++) {
    const b = analisar(doc.slice(0, i), true)[0];
    assert.ok(b?.tipo === 'codigo');
    assert.ok(b.texto.startsWith(antes) && 'a = 1\n\nb = 2'.startsWith(b.texto), JSON.stringify([i, b.texto]));
    antes = b.texto;
  }
});

// Gerador com semente fixa: os mesmos textos em toda execução.
function sorteio(semente: number): () => number {
  let s = semente;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const PECAS = ['texto ', 'a', '1', '1. ', '2) ', '| `||` | x |\n', '| x | `a|b` | y |\n', '- ', '* ', '*', '**', '_', '`', '```', '```js\n', '~~~\n', '\n', '\n', '\n\n', '  ', '    ', '> ', '#', '## ', '---', '|', ' | ', '| a | b |\n', '|---|---|\n',
  '--- | ---\n', 'a | b\n', '+ ', '\t', '\r', '[', ']', '](', '(', ')', 'https://a.com/b', 'http', '\\', '!', '<', '>', '"', ' ', '\r\n', 'ção', '👩‍💻', ': '];

test('ler aos pedaços dá o mesmo que ler tudo de uma vez, em cada passo, e o que ficou para trás nunca muda', () => {
  const r = sorteio(20261210);
  for (let n = 0; n < 1500; n++) {
    const doc = Array.from({ length: 4 + Math.floor(r() * 30) }, () => PECAS[Math.floor(r() * PECAS.length)]!).join('');
    const leitor = criarLeitor();
    let anteriores: Bloco[] = [];
    for (let i = 0; i < doc.length;) {
      i = Math.min(doc.length, i + 1 + Math.floor(r() * 6));
      const parte = doc.slice(0, i);
      const { blocos, mudouDe } = leitor.ler(parte, true);
      assert.deepEqual(blocos, analisar(parte, true), JSON.stringify(parte));
      for (let k = 0; k < mudouDe; k++) assert.equal(blocos[k], anteriores[k]);
      anteriores = [...blocos];
    }
    assert.deepEqual(leitor.ler(doc, false).blocos, analisar(doc, false), JSON.stringify(doc));
  }
});

test('o texto à vista nunca perde letras: tudo o que não é marca aparece no fim', () => {
  const r = sorteio(7);
  for (let n = 0; n < 1500; n++) {
    const doc = Array.from({ length: 2 + Math.floor(r() * 20) }, () => PECAS[Math.floor(r() * PECAS.length)]!).join('');
    const letras = (t: string): string => t.replace(/```js|https:\/\/a\.com\/b/g, '').replace(/[^\p{L}👩💻]/gu, '');
    const todas = textoPlano(analisar(doc, false));
    const blocoDeCodigo = /```js/.test(doc) || /```|~~~/.test(doc); // a linguagem não é texto
    if (blocoDeCodigo) continue;
    assert.equal(letras(todas), letras(doc), JSON.stringify(doc));
  }
});

test('texto hostil: tempo proporcional ao tamanho e profundidade limitada', () => {
  /** `Q` cresce com a raiz de N, para os casos em que o tamanho do texto é o quadrado dela. */
  const casosDe = (N: number, Q: number): Record<string, string> => ({
    asteriscos: '*'.repeat(N), 'abre ênfase': '*a '.repeat(N / 2), 'abre e fecha alternado': '*a **b '.repeat(N / 4) + 'b** a*'.repeat(N / 4), 'sublinhas': '_a_'.repeat(N / 2), 'a**b': 'a**b'.repeat(N / 4),
    colchetes: '['.repeat(N), 'fecha colchetes': ']'.repeat(N), 'colchetes aninhados': '['.repeat(N / 2) + ']'.repeat(N / 2), 'meio link': '[a]('.repeat(N / 4), 'meio link com endereço': '[a](https://b.c/'.repeat(N / 8),
    'meio link com título': '[a](https://b.c "'.repeat(N / 8), 'parênteses no endereço': 'https://a.com/' + '('.repeat(N), 'fecha parênteses no endereço': 'https://a.com/' + ')'.repeat(N), 'muitos endereços': 'https://a.com/ '.repeat(N / 10), 'endereço na ponta de endereço': '<https://'.repeat(N / 8), 'endereço dentro de endereço': 'https://'.repeat(N / 8), 'link comprido': '[a](https://b.c/' + 'ç('.repeat(N / 2) + ')'.repeat(N / 2) + ')', 'endereço comprido entre sinais': '<https://b.c/' + 'ç'.repeat(N) + '>',
    crases: '`'.repeat(N), 'crases de tamanhos diferentes': Array.from({ length: Q }, (_v, i) => '`'.repeat(i + 1)).join(' '), 'crase solta': '`a '.repeat(N / 2), citações: '>'.repeat(N), 'citações em linhas': '> '.repeat(50).concat('a\n').repeat(N / 100),
    'listas na mesma linha': '- '.repeat(N / 2) + 'a', 'listas cada vez mais fundas': Array.from({ length: Q }, (_v, i) => ' '.repeat(i * 2) + '- a').join('\n'), 'muitos itens': '- a\n'.repeat(N / 4), 'linha única enorme': 'x'.repeat(N * 10), 'espaços enormes': '# ' + ' '.repeat(N) + 'x', 'espaços no meio': ('a' + ' '.repeat(50)).repeat(N / 50),
    'linhas vazias': '- a' + '\n'.repeat(N) + '- b', barras: '\\'.repeat(N), 'tabela larga': '|a'.repeat(N / 20) + '|\n' + '|-'.repeat(N / 20) + '|\n' + '|\n'.repeat(N / 10), 'barras verticais': '|'.repeat(N) + '\n' + '|'.repeat(N), 'traços e espaços': '- '.repeat(N) + 'x', 'cercas': '```\n'.repeat(N / 4), 'crases e barras na tabela': '|a|b|\n|-|-|\n' + '|`a'.repeat(N / 4) + '\n' + '|`|`'.repeat(N / 4), 'números': '1'.repeat(N) + '. a', 'letras combinadas': 'a' + '\u0301'.repeat(N), 'invisíveis': '\u200b\u202e'.repeat(N / 2),
  });
  const oitavos = casosDe(12_500, 141);
  for (const [nome, t] of Object.entries(casosDe(100_000, 400))) {
    for (const aberto of [false, true]) {
      conferirTempo(nome, 400, (parte) => cronometrar(() => { analisar(parte === 1 ? t : oitavos[nome]!, aberto); }));
      const blocos = analisar(t, aberto);
      let fundo = 0;
      const pilha: [unknown, number][] = [[blocos, 0]];
      while (pilha.length > 0) {
        const [x, p] = pilha.pop()!;
        fundo = Math.max(fundo, p);
        if (Array.isArray(x)) for (const y of x) pilha.push([y, p]);
        else if (x && typeof x === 'object') for (const y of Object.values(x)) if (typeof y === 'object') pilha.push([y, p + 1]);
      }
      assert.ok(fundo <= 24, `${nome}: ${fundo} níveis`);
      textoPlano(blocos);
    }
  }
});

test('texto plano para o leitor de tela: sem marcas, com a linguagem e o destino fora', () => {
  assert.equal(textoPlano(analisar('## Oi\n\nUse **git** [aqui](https://a.com).\n\n- um\n- dois\n\n```sh\nls\n```\n\n| a | b |\n|--|--|\n| 1 | 2 |', false)),
    'Oi\nUse git aqui.\num\ndois\nls\na, b\n1, 2');
});

const RESPOSTA = `Dá para desfazer de **três jeitos**, e a escolha depende do que você quer *manter*.

## 1. Manter os arquivos

Rode \`git reset --soft HEAD~1\`. Ele desfaz o commit e **deixa tudo preparado** (veja a [documentação do Git](https://git-scm.com/docs/git-reset)):

\`\`\`bash
# desfaz só o commit
git reset --soft HEAD~1

git status
\`\`\`

- Para **tirar** da preparação:
  1. rode \`git restore --staged .\`
  2. confira com \`git status\`
- Já enviou? Então use \`git revert\`.

> **Cuidado:** \`--hard\` apaga as mudanças.
> Não há volta.

| Comando | Commit | Arquivos |
|:--------|:------:|---------:|
| \`reset --soft\` | desfaz | **ficam** |
| \`reset --hard\` | desfaz | somem |

---

Mais em https://git-scm.com/book e ***boa sorte***!
`;

test('resposta de verdade, letra por letra: o que está à vista só cresce, e nenhum bloco muda de tipo', () => {
  const fim = analisar(RESPOSTA, false);
  const tipos = (bs: readonly Bloco[]): string[] => bs.map((b) => b.tipo);
  let antes = '';
  for (let i = 1; i <= RESPOSTA.length; i++) {
    const blocos = analisar(RESPOSTA.slice(0, i), true);
    const plano = textoPlano(blocos);
    assert.ok(plano.startsWith(antes.trimEnd()), JSON.stringify([RESPOSTA.slice(Math.max(0, i - 20), i), antes.slice(-30), plano.slice(-30)]));
    assert.deepEqual(tipos(blocos), tipos(fim).slice(0, blocos.length), RESPOSTA.slice(Math.max(0, i - 20), i));
    antes = plano;
  }
  assert.deepEqual(analisar(RESPOSTA, true), fim, 'nada muda quando a resposta termina');
});

test('texto que encurta ou muda no meio (trecho refeito): o leitor dá o mesmo que ler tudo de novo', () => {
  const leitor = criarLeitor();
  let semente = 3;
  const sorte = (n: number): number => { semente = (semente * 1103515245 + 12345) % 2147483648; return Math.floor(semente / 65536) % n; };
  const partes = ['texto ', '\n\n', '# T\n', '- a\n', '  - b\n', '```js\n', 'x = 1\n', '```\n', '| a | b |\n', '|---|---|\n', '> q\n', '**f', '** ', '[l](https://a.com)', '1. um\n'];
  let texto = '';
  let antes: Bloco[] = [];
  for (let i = 0; i < 3000; i++) {
    if (sorte(8) === 0) texto = texto.slice(0, sorte(texto.length + 1));
    texto += partes[sorte(partes.length)]!;
    if (texto.length > 400) texto = texto.slice(0, 30);
    const { blocos, mudouDe } = leitor.ler(texto, true);
    assert.deepEqual(blocos, analisar(texto, true), JSON.stringify(texto));
    assert.deepEqual(blocos.slice(0, mudouDe), antes.slice(0, mudouDe), 'o que ele diz que não mudou não mudou');
    antes = blocos;
  }
});
