import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LeituraArquivo } from '../src/shared/arquivos.ts';
import { trechosDaDiferenca } from '../src/shared/diff-linhas.ts';
import { montarVista } from '../src/renderer/arquivos/linhas-logica.ts';
import {
  achar, indentar, listaDeNomes, marcasDaMargem, pedacosDasUnidades, posDaLinha, referenciaDaLeitura, teclasDoEditor, textoDoRodapeEditando,
  tiposDaRegua, trechoParaIr, unidadeDaLinha, unidadeDeRecuo,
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
