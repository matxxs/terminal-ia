import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LeituraArquivo } from '../src/shared/arquivos.ts';
import { trechosDaDiferenca } from '../src/shared/diff-linhas.ts';
import { montarVista } from '../src/renderer/arquivos/linhas-logica.ts';
import {
  achar, desfazTrechosEditando, escaparHtml, faixaDaPalavra, indentar, jeitoDeTrocar, listaDeNomes, marcasDaMargem, moverAchados, pedacosDasUnidades, posDaLinha, referenciaDaLeitura, teclasDoEditor,
  textoDoRodapeEditando, tiposDaRegua, trechoDaLinha, trechoParaIr, trocaQueDesfaz, trocarNasLinhas, unidadeDaLinha, unidadeDeRecuo,
} from '../src/renderer/arquivos/edicao-logica.ts';

type Texto = Extract<LeituraArquivo, { tipo: 'texto' }>;
const leitura = (o: Partial<Texto>): Texto => ({
  tipo: 'texto', texto: '', codificacao: 'UTF-8', cortado: null, marca: null, trechos: null, git: 'sim', demais: false,
  versao: 'a'.repeat(64), quebra: 'LF', bloqueio: null, ...o,
});

test('a versão do último commit, para a margem ao editar: refeita dos trechos; arquivo novo, nenhuma; sem git, sem marcas', () => {
  const head = ['unit uPedido;', 'interface', 'implementation', 'begin', 'end.'];
  const agora = ['unit uPedido;', 'interface', '// novo', 'implementation', 'end.'];
  assert.deepEqual(referenciaDaLeitura(leitura({ marca: 'M', trechos: trechosDaDiferenca(head, agora) }), agora), head);
  assert.deepEqual(referenciaDaLeitura(leitura({ marca: 'A', trechos: [{ linha: 0, novas: 5, antigas: [] }] }), agora), []);
  assert.deepEqual(referenciaDaLeitura(leitura({}), agora), agora, 'sem mudança desde o commit');
  assert.equal(referenciaDaLeitura(leitura({ git: 'nao' }), agora), null);
  assert.equal(referenciaDaLeitura(leitura({ marca: 'M', trechos: null, demais: true }), agora), null);
  assert.equal(referenciaDaLeitura(leitura({ marca: 'M', trechos: null, git: 'lendo' }), agora), null);
});

test('margem ao editar: + nova, ~ alterada, − onde linhas saíram (na linha de baixo, ou na última no fim do arquivo)', () => {
  const head = ['a', 'b', 'c', 'd', 'e'];
  const agora = ['a', 'B', 'nova', 'c', 'e'];
  assert.deepEqual(marcasDaMargem(agora.length, trechosDaDiferenca(head, agora)), ['', '~', '+', '', '−']);
  assert.deepEqual(marcasDaMargem(2, [{ linha: 2, novas: 0, antigas: ['x'] }]), ['', '−']);
  assert.deepEqual(marcasDaMargem(2, [{ linha: 1, novas: 1, antigas: ['x', 'y'] }]), ['', '~'], 'a marca da alterada fica');
  assert.deepEqual(marcasDaMargem(0, [{ linha: 0, novas: 0, antigas: ['x'] }]), []);
  assert.deepEqual(marcasDaMargem(3, null), ['', '', '']);
});

test('linha da vista → trecho e unidade: a anterior da alterada é a mesma unidade dela; a apagada que sobra é outra', () => {
  const trechos = [{ linha: 1, novas: 3, antigas: ['b'] }, { linha: 5, novas: 1, antigas: ['x', 'y'] }];
  const v = montarVista(7, trechos);
  // 0 a | 1 −b | 2 ~B | 3 +n1 | 4 +n2 | 5 c | 6 −x | 7 ~X | 8 −y | 9 f
  assert.deepEqual(v.linhas.map((_l, i) => unidadeDaLinha(v.inicios, trechos, i)), [
    null, { trecho: 0, unidade: 0 }, { trecho: 0, unidade: 0 }, { trecho: 0, unidade: 1 }, { trecho: 0, unidade: 2 }, null,
    { trecho: 1, unidade: 0 }, { trecho: 1, unidade: 0 }, { trecho: 1, unidade: 1 }, null,
  ]);
  assert.deepEqual(pedacosDasUnidades(trechos, [{ trecho: 1, unidade: 1 }, { trecho: 0, unidade: 2 }, { trecho: 0, unidade: 0 }, { trecho: 0, unidade: 0 }]), [
    { trecho: trechos[0], unidades: [0, 2] }, { trecho: trechos[1], unidades: [1] },
  ]);
});

test('rodapé editando: linguagem, formato, quebra, salvo ou não e o lembrete do Ctrl+S', () => {
  assert.equal(textoDoRodapeEditando('Pascal', 'Windows-1252', 'CRLF', true), 'Pascal · Windows-1252 · CRLF · não salvo · Ctrl+S salva');
  assert.equal(textoDoRodapeEditando('SQL', 'UTF-8', null, false), 'SQL · UTF-8 · salvo · Ctrl+S salva');
  assert.equal(textoDoRodapeEditando('Texto', 'ASCII', 'CRLF', false), 'Texto · ASCII · CRLF · salvo · Ctrl+S salva');
});

test('nomes numa frase (a pergunta de remover a pasta que sumiu com arquivos não salvos)', () => {
  assert.equal(listaDeNomes(['a.pas']), 'a.pas');
  assert.equal(listaDeNomes(['a.pas', 'b.txt']), 'a.pas e b.txt');
  assert.equal(listaDeNomes(['a', 'b', 'c', 'd', 'e']), 'a, b, c, d e e');
  assert.equal(listaDeNomes(['a', 'b', 'c', 'd', 'e', 'f', 'g']), 'a, b, c, d e mais 3');
});

test('próxima e anterior mudança a partir da linha do cursor, sem dar a volta (como lendo)', () => {
  const trechos = [{ linha: 2, novas: 1, antigas: [] }, { linha: 8, novas: 0, antigas: ['x'] }, { linha: 12, novas: 2, antigas: ['y'] }];
  assert.equal(trechoParaIr(trechos, 0, 1), 2);
  assert.equal(trechoParaIr(trechos, 2, 1), 8);
  assert.equal(trechoParaIr(trechos, 12, 1), null, 'depois da última');
  assert.equal(trechoParaIr(trechos, 9, -1), 8);
  assert.equal(trechoParaIr(trechos, 8, -1), 2);
  assert.equal(trechoParaIr(trechos, 2, -1), null, 'antes da primeira');
  assert.equal(trechoParaIr([], 1, 1), null);
});

test('régua editando: o tipo de cada linha do textarea (a vazia depois da quebra do fim também), na escala do texto', () => {
  assert.deepEqual(tiposDaRegua(['', '+', '~', '−'], 5).map((l) => l.tipo), ['', 'nova', 'alterada', 'apagada', '']);
  assert.deepEqual(tiposDaRegua(['+', '+'], 2).map((l) => l.tipo), ['nova', 'nova']);
  assert.deepEqual(tiposDaRegua([], 1).map((l) => l.tipo), ['']);
});

test('as teclas de mudança do editor seguem Configurações › Atalhos; o F7 vale sempre', () => {
  assert.deepEqual(teclasDoEditor('Ctrl+ArrowUp', 'Ctrl+ArrowDown'), {
    aria: 'Control+S Control+F Control+ArrowUp Shift+F7 Control+ArrowDown F7',
    dica: 'Tab põe recuo e Shift+Tab tira; para sair do texto, F6. Ctrl+S salva, Ctrl+F procura, Ctrl+Seta para cima e Ctrl+Seta para baixo vão à mudança anterior e à próxima (F7 também).',
  });
  assert.deepEqual(teclasDoEditor(null, 'Alt+J'), {
    aria: 'Control+S Control+F Shift+F7 Alt+J F7',
    dica: 'Tab põe recuo e Shift+Tab tira; para sair do texto, F6. Ctrl+S salva, Ctrl+F procura, Shift+F7 e Alt+J vão à mudança anterior e à próxima (F7 também).',
  });
});

test('Tab indenta e Shift+Tab desindenta as linhas marcadas; sem seleção, Tab põe o recuo no cursor', () => {
  const t = 'a\n  b\nc';
  assert.deepEqual(indentar(t, 0, t.length, '  ', false), { inicio: 0, fim: t.length, novo: '  a\n    b\n  c', selIni: 0, selFim: 13 });
  assert.deepEqual(indentar(t, 2, 7, '  ', true), { inicio: 2, fim: 7, novo: 'b\nc', selIni: 2, selFim: 5 });
  assert.deepEqual(indentar(t, 1, 1, '\t', false), { inicio: 1, fim: 1, novo: '\t', selIni: 2, selFim: 2 });
  assert.deepEqual(indentar('\tx', 2, 2, '\t', true), { inicio: 0, fim: 2, novo: 'x', selIni: 0, selFim: 1 }, 'Shift+Tab sem seleção: a linha do cursor');
  // a seleção que acaba no começo de uma linha não leva essa linha
  assert.deepEqual(indentar('a\nb\nc', 0, 2, '\t', false), { inicio: 0, fim: 1, novo: '\ta', selIni: 0, selFim: 2 });
  assert.equal(unidadeDeRecuo(['begin', '\tx;', '\ty;', 'end']), '\t');
  assert.equal(unidadeDeRecuo(['begin', '    x;', '        y;', 'end']), '    ');
  assert.equal(unidadeDeRecuo(['a', 'b']), '  ');
});

test('busca: sem diferenciar maiúsculas, com caracteres especiais tratados como texto; posição de cada linha', () => {
  assert.deepEqual(achar('Total := total + (x)', 'total'), [[0, 5], [9, 14]]);
  assert.deepEqual(achar('a.b a*b', '.'), [[1, 2]]);
  assert.deepEqual(achar('abc', ''), []);
  assert.deepEqual([posDaLinha('a\nbc\nd', 0), posDaLinha('a\nbc\nd', 2), posDaLinha('a\nbc\nd', 9)], [0, 5, 6]);
});

// O que se digita, apaga, cola e recorta é do navegador (só a linha mexida se refaz). O que o próprio editor faz (Tab,
// Ctrl+Backspace, Ctrl+Delete, o Ctrl+Z e o Ctrl+Y dele) também passa pelo navegador, pelo jeito mais barato para o texto.
test('faixaDaPalavra: Ctrl+Backspace como no VS Code (espaços, pontuação e começo de linha); com seleção, o navegador tira a seleção', () => {
  const antes = (texto: string, p: number) => { const r = faixaDaPalavra('deleteWordBackward', texto, p, p); return r && texto.slice(0, r[0]) + texto.slice(r[1]); };
  assert.equal(antes('foo bar', 7), 'foo ');
  assert.equal(antes('foo bar ', 8), 'foo ', 'um espaço vai junto com a palavra');
  assert.equal(antes('foo bar   ', 10), 'foo bar', 'dois espaços ou mais: só os espaços');
  assert.equal(antes('Total := Soma', 9), 'Total Soma', 'a pontuação é uma palavra à parte');
  assert.equal(antes('a.b', 3), 'a.');
  assert.equal(antes('a\n  ', 4), 'a\n', 'só espaço até o começo da linha: só ele');
  assert.equal(antes('a\nb', 2), 'ab', 'no começo da linha: a quebra');
  assert.equal(antes('abc', 0), null);
  assert.equal(faixaDaPalavra('deleteWordBackward', 'foo bar', 1, 5), undefined, 'com seleção: a do navegador');
  assert.equal(faixaDaPalavra('deleteContentBackward', 'foo bar', 3, 3), undefined, 'outro tipo: o navegador');
});

test('faixaDaPalavra: Ctrl+Delete como no VS Code (cursorWordOperations, deleteWordRight com whitespaceHeuristics)', () => {
  const depois = (texto: string, p: number) => { const r = faixaDaPalavra('deleteWordForward', texto, p, p); return r && texto.slice(0, r[0]) + texto.slice(r[1]); };
  assert.equal(depois('foo bar', 3), 'foobar', 'espaço depois do cursor: só os espaços, mesmo um só');
  assert.equal(depois('foo   bar', 3), 'foobar');
  assert.equal(depois('foo \nbar', 3), 'foo\nbar', 'espaço e fim da linha: só o espaço');
  assert.equal(depois('foo\n    bar', 3), 'foobar', 'no fim da linha: junta com a de baixo e tira o recuo dela');
  assert.equal(depois('foo\nbar', 3), 'foobar');
  assert.equal(depois('foo\n\nbar', 3), 'foo\nbar', 'a de baixo vazia: só a quebra');
  assert.equal(depois('foo\n   \nbar', 3), 'foo\nbar', 'a de baixo só com espaços: a quebra e os espaços dela');
  assert.equal(depois('foo\n\t \nbar', 3), 'foo\nbar', 'tabs também');
  assert.equal(depois('foo\n  ', 3), 'foo', 'a última linha só com espaços: até o fim do texto');
  assert.equal(depois('foo\n', 3), 'foo', 'a quebra do fim');
  assert.equal(depois('foo bar', 0), ' bar');
  assert.equal(depois('foo.bar', 2), 'fo.bar', 'do meio da palavra até o fim dela');
  assert.equal(depois('foo.bar', 3), 'foobar', 'a pontuação é uma palavra à parte');
  assert.equal(depois(':= x', 0), ' x');
  assert.equal(depois('abc', 3), null, 'no fim do texto: nada');
  assert.equal(faixaDaPalavra('deleteWordForward', 'foo bar', 1, 5), undefined, 'com seleção: a do navegador');
});

test('jeitoDeTrocar: apagar, digitar (uma linha) ou colar (várias, como o colar do navegador); com NUL, o texto todo', () => {
  assert.equal(jeitoDeTrocar(''), 'apagar');
  assert.equal(jeitoDeTrocar('abc  \t'), 'digitar');
  assert.equal(jeitoDeTrocar('a\nb'), 'colar');
  assert.equal(jeitoDeTrocar('\n'), 'colar');
  assert.equal(jeitoDeTrocar('a\0b'), 'direto', 'o insertHTML perde o NUL');
  assert.equal(escaparHtml('<b>a & "c"</b>\n\t'), '&lt;b&gt;a &amp; "c"&lt;/b&gt;\n\t');
});

test('trocarNasLinhas: só as linhas tocadas se refazem, e os começos das de baixo andam junto', () => {
  const de = (texto: string) => {
    const linhas = texto.split('\n');
    const inicios: number[] = [];
    let p = 0;
    for (const l of linhas) { inicios.push(p); p += l.length + 1; }
    return { linhas, inicios };
  };
  const conferir = (antes: string, inicio: number, tirar: number, por: string, esperado: { linha: number; saiu: number; entrou: number }) => {
    const x = de(antes);
    const r = trocarNasLinhas(x.linhas, x.inicios, { inicio, antes: antes.slice(inicio, inicio + tirar), depois: por });
    const depois = antes.slice(0, inicio) + por + antes.slice(inicio + tirar);
    assert.deepEqual(x, de(depois), JSON.stringify([antes, inicio, tirar, por]));
    assert.deepEqual(r, esperado, JSON.stringify([antes, inicio, tirar, por]));
  };
  conferir('ab\ncd\nef', 4, 0, 'x', { linha: 1, saiu: 1, entrou: 1 }); // uma letra no meio
  conferir('ab\ncd\nef', 5, 0, '\n', { linha: 1, saiu: 1, entrou: 2 }); // Enter
  conferir('ab\ncd\nef', 2, 1, '', { linha: 0, saiu: 2, entrou: 1 }); // Backspace no começo de linha
  conferir('ab\ncd\nef', 1, 6, 'Z', { linha: 0, saiu: 3, entrou: 1 }); // seleção de várias linhas
  conferir('ab\ncd\nef', 8, 0, '\n1\n2', { linha: 2, saiu: 1, entrou: 3 }); // no fim
  conferir('', 0, 0, 'abc\n', { linha: 0, saiu: 1, entrou: 2 }); // texto vazio
  conferir('ab\n', 3, 0, 'x', { linha: 1, saiu: 1, entrou: 1 }); // a linha vazia depois da quebra do fim
  const muitas = Array.from({ length: 70_000 }, (_v, i) => `l${i}`).join('\n'); // colar muitas linhas de uma vez
  conferir('ab\ncd', 3, 0, muitas, { linha: 1, saiu: 1, entrou: 70_000 });
});

test('moverAchados: os achados antes da troca ficam, os depois andam junto, e o que ela tocou sai', () => {
  const achados: [number, number][] = [[0, 3], [10, 13], [20, 23]];
  assert.deepEqual(moverAchados(achados, { inicio: 5, antes: '', depois: 'xy' }), [[0, 3], [12, 15], [22, 25]]);
  assert.deepEqual(moverAchados(achados, { inicio: 11, antes: 'a', depois: '' }), [[0, 3], [19, 22]], 'a troca dentro de um achado o tira');
  assert.deepEqual(moverAchados(achados, { inicio: 3, antes: '', depois: 'q' }), [[0, 3], [11, 14], [21, 24]], 'logo depois de um achado: ele fica');
  assert.deepEqual(moverAchados(achados, { inicio: 10, antes: '', depois: 'q' }), [[0, 3], [11, 14], [21, 24]], 'logo antes: ele anda');
});

// ---------- "Desfazer este trecho" editando ----------
const aplicarTroca = (t: string, x: { inicio: number; fim: number; texto: string }): string => t.slice(0, x.inicio) + x.texto + t.slice(x.fim);

test('desfazTrechosEditando: no arquivo mudado ("M") e no sem mudança (o que se digita vira trecho); no novo ("A") esvaziaria o arquivo, e no conflito ("C") jogaria fora o que veio do outro ramo', () => {
  assert.equal(desfazTrechosEditando(leitura({ marca: 'M', trechos: [{ linha: 0, novas: 1, antigas: ['x'] }] })), true);
  assert.equal(desfazTrechosEditando(leitura({})), true, 'sem mudança desde o commit: a marca é do disco ao ler, não do texto editado');
  assert.equal(desfazTrechosEditando(leitura({ marca: 'A', trechos: [{ linha: 0, novas: 5, antigas: [] }] })), false);
  assert.equal(desfazTrechosEditando(leitura({ marca: 'C' })), false, 'conflito');
  assert.equal(desfazTrechosEditando(leitura({ git: 'nao' })), false);
  assert.equal(desfazTrechosEditando(leitura({ marca: 'M', git: 'nao' })), false);
  assert.equal(desfazTrechosEditando(leitura({ git: 'lendo' })), false);
  assert.equal(desfazTrechosEditando(leitura({ marca: 'M', cortado: { bytesLidos: 1, bytesTotal: 2 } })), false);
  assert.equal(desfazTrechosEditando(null), false);
});

test('trechoDaLinha: a linha nova ou alterada é do trecho dela; a linha do "−" (onde linhas saíram) também', () => {
  const trechos = [{ linha: 1, novas: 2, antigas: ['b'] }, { linha: 5, novas: 0, antigas: ['x'] }, { linha: 7, novas: 1, antigas: ['p', 'q'] }];
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map((l) => trechoDaLinha(trechos, 9, l)), [null, 0, 0, null, null, 1, null, 2, 2]);
  assert.equal(trechoDaLinha([{ linha: 3, novas: 0, antigas: ['fim'] }], 3, 2), 0, 'apagadas no fim: a marca fica na última linha');
  assert.equal(trechoDaLinha(null, 3, 1), null);
});

test('trocaQueDesfaz: as linhas do trecho voltam às do último commit; o resto do texto, o fim com ou sem quebra, igual', () => {
  const head = ['unit a;', 'interface', 'implementation', 'begin', 'end.'];
  const agora = ['unit a;', 'interface', '// novo', 'implementation', 'BEGIN', 'end.'];
  const texto = `${agora.join('\n')}\n`;
  const trechos = trechosDaDiferenca(head, agora)!;
  assert.equal(trechos.length, 2);
  assert.equal(aplicarTroca(texto, trocaQueDesfaz(texto, texto, trechos[0]!)!), 'unit a;\ninterface\nimplementation\nBEGIN\nend.\n');
  assert.equal(aplicarTroca(texto, trocaQueDesfaz(texto, texto, trechos[1]!)!), 'unit a;\ninterface\n// novo\nimplementation\nbegin\nend.\n');
  // linhas que saíram voltam; no fim, sem a quebra final, continua sem
  assert.equal(aplicarTroca('a\nc', trocaQueDesfaz('a\nc', 'a\nc', { linha: 1, novas: 0, antigas: ['b'] })!), 'a\nb\nc');
  assert.equal(aplicarTroca('a', trocaQueDesfaz('a', 'a', { linha: 1, novas: 0, antigas: ['b', 'c'] })!), 'a\nb\nc');
  assert.equal(aplicarTroca('a\n', trocaQueDesfaz('a\n', 'a\n', { linha: 1, novas: 0, antigas: ['b'] })!), 'a\nb\n');
  assert.equal(aplicarTroca('a\nnovo', trocaQueDesfaz('a\nnovo', 'a\nnovo', { linha: 1, novas: 1, antigas: [] })!), 'a');
  assert.equal(aplicarTroca('tudo novo\n', trocaQueDesfaz('tudo novo\n', 'tudo novo\n', { linha: 0, novas: 1, antigas: [] })!), '');
  assert.equal(trocaQueDesfaz('a\n', 'a\n', { linha: 3, novas: 1, antigas: [] }), null, 'trecho que não cabe no texto');
});

test('trocaQueDesfaz: mexido depois das marcas fora do trecho, desfaz no lugar certo; mexido dentro (ou bem na borda), recusa', () => {
  const marcado = 'a\nB\nc\nd\n'; // o trecho: B (era b)
  const t = { linha: 1, novas: 1, antigas: ['b'] };
  const em = (atual: string): string | null => { const x = trocaQueDesfaz(marcado, atual, t); return x ? aplicarTroca(atual, x) : null; };
  assert.equal(em('xa\nB\nc\nd\n'), 'xa\nb\nc\nd\n', 'antes do trecho: ele anda junto');
  assert.equal(em('a\n\nB\nc\nd\n'), 'a\n\nb\nc\nd\n', 'uma linha a mais antes');
  assert.equal(em('a\nB\nc\ndd\n'), 'a\nb\nc\ndd\n', 'depois do trecho');
  assert.equal(em('a\nB\n\nc\nd\n'), 'a\nb\n\nc\nd\n', 'uma linha nova logo depois dele');
  assert.equal(em('a\nB\nxc\nd\n'), 'a\nb\nxc\nd\n', 'na linha de baixo');
  assert.equal(em('a\nBx\nc\nd\n'), null, 'dentro do trecho');
  assert.equal(em('a\nxB\nc\nd\n'), null, 'no começo dele');
  assert.equal(em('a\nc\nd\n'), null, 'apagou a linha dele');
  assert.equal(em('ab\nc\nd\n'), null, 'juntou com a de cima');
  // onde linhas saíram (o "−"): linha posta bem ali não diz se as antigas voltam antes ou depois dela
  const apagado = 'a\nc\n';
  assert.equal(trocaQueDesfaz(apagado, 'a\nx\nc\n', { linha: 1, novas: 0, antigas: ['b'] }), null);
  assert.equal(aplicarTroca('A\nc\n', trocaQueDesfaz(apagado, 'A\nc\n', { linha: 1, novas: 0, antigas: ['b'] })!), 'A\nb\nc\n');
});

test('trocaQueDesfaz: com todas as linhas apagadas (texto vazio), as do commit voltam com a quebra do fim, como o arquivo tinha', () => {
  assert.equal(aplicarTroca('', trocaQueDesfaz('', '', { linha: 0, novas: 0, antigas: ['d'] })!), 'd\n');
  assert.equal(aplicarTroca('', trocaQueDesfaz('', '', { linha: 0, novas: 0, antigas: ['a', 'b'] })!), 'a\nb\n');
  assert.equal(trocaQueDesfaz('', '', { linha: 0, novas: 0, antigas: [] }), null, 'nada a desfazer');
});

test('trocaQueDesfaz nas bordas: nada a desfazer, trecho no fim sem quebra e texto posto encostado nele', () => {
  assert.equal(trocaQueDesfaz('a\nb\n', 'a\nb\n', { linha: 1, novas: 1, antigas: ['b'] }), null, 'as linhas já são as do commit');
  const noFim = { linha: 1, novas: 1, antigas: [] }; // a última linha, nova e sem quebra: ela leva a quebra da de cima
  assert.deepEqual(trocaQueDesfaz('a\nnovo', 'a\nnovo', noFim), { inicio: 1, fim: 6, texto: '' });
  assert.equal(trocaQueDesfaz('a\nnovo', 'ax\nnovo', noFim), null, 'mexido na quebra que sairia');
  assert.equal(trocaQueDesfaz('a\nnovo', 'a\nx\nnovo', noFim), null);
  assert.equal(trocaQueDesfaz('a\nB', 'a\nB\nc', { linha: 1, novas: 1, antigas: ['b'] }), null, 'linha posta depois da última, que não tinha quebra');
  assert.equal(trocaQueDesfaz('a\nB\nc\n', 'a\nx\n\nc\n', { linha: 1, novas: 1, antigas: ['b'] }), null, 'trocar a linha dele não é pôr uma antes');
});

test('trocaQueDesfaz ao acaso: desfazer cada trecho dá o texto de agora com aquele trecho como no commit, e anda junto com uma linha posta antes', () => {
  // mulberry32: um gerador de verdade (o LCG com `% n` repete nos bits de baixo e dava só 5 casos)
  let semente = 0x9e3779b9;
  const acaso = (n: number): number => {
    semente = (semente + 0x6d2b79f5) | 0;
    let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
  const casos = new Set<string>();
  let trechos = 0;
  for (let caso = 0; caso < 1000; caso++) {
    const h = Array.from({ length: acaso(8) }, () => 'abcd'[acaso(4)]!);
    const n = [...h];
    for (let k = acaso(4); k > 0; k--) {
      const p = acaso(n.length + 1);
      if (acaso(3) === 0 && n.length > 0) n.splice(Math.min(p, n.length - 1), 1);
      else if (acaso(2) === 0 && p < n.length) n[p] = n[p]!.toUpperCase();
      else n.splice(p, 0, 'xyz'[acaso(3)]!);
    }
    const quebra = acaso(2) === 0;
    const texto = n.join('\n') + (quebra && n.length > 0 ? '\n' : '');
    casos.add(JSON.stringify([h, n, quebra]));
    for (const tr of trechosDaDiferenca(h, n) ?? []) {
      trechos++;
      const esperadas = [...n.slice(0, tr.linha), ...tr.antigas, ...n.slice(tr.linha + tr.novas)];
      // o fim continua com ou sem a quebra; no texto vazio (tudo apagado), as linhas voltam com ela
      const esperado = esperadas.length === 0 ? '' : esperadas.join('\n') + (quebra || n.length === 0 ? '\n' : '');
      const x = trocaQueDesfaz(texto, texto, tr);
      assert.ok(x, JSON.stringify({ h, n, tr }));
      assert.equal(aplicarTroca(texto, x), esperado, JSON.stringify({ h, n, tr, quebra }));
      // uma linha inteira posta no começo depois das marcas: a troca anda junto
      if (tr.linha > 0 && n.length > 0) {
        const atual = `novo\n${texto}`;
        const y = trocaQueDesfaz(texto, atual, tr);
        assert.ok(y, JSON.stringify({ h, n, tr, antes: true }));
        assert.equal(aplicarTroca(atual, y), `novo\n${esperado}`, JSON.stringify({ h, n, tr, quebra, antes: true }));
      }
    }
  }
  assert.ok(casos.size > 800 && trechos > 800, `casos diferentes: ${casos.size}; trechos: ${trechos}`); // 826 e 972
});
