import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  areaDaParte, cabe, comNovo, focoAposFechar, MAX_A_VISTA, montarGrade, ordemDeUso, PARTE_MIN_ALTURA, PARTE_MIN_LARGURA, quantosAVista,
  type Area, type Grade,
} from '../src/renderer/telas/grade-logica.ts';

/** A área dos terminais numa janela de 1920x1080 (sem a barra lateral, a barra de abas e o rodapé). */
const GRANDE: Area = { largura: 1688, altura: 1012 };
const ids = (n: number): string[] => Array.from({ length: n }, (_v, i) => `t${i + 1}`);
/** As partes linha a linha, como se vê. */
const linhas = (g: Grade): string[][] => {
  const r: string[][] = [];
  for (const p of g.partes) (r[p.linha - 1] ??= []).push(p.id);
  return r;
};

test('grade: até 6 à vista, cada parte com pelo menos 360x180', () => {
  assert.deepEqual([MAX_A_VISTA, PARTE_MIN_LARGURA, PARTE_MIN_ALTURA], [6, 360, 180]);
});

test('formas de 1 a 8 terminais: [1], [2], [2,1], [2,2], [3,2], [3,3]; com 7 e 8, 6 à vista', () => {
  const esperado: Record<number, string[][]> = {
    1: [['t1']], 2: [['t1', 't2']], 3: [['t1', 't2'], ['t3']], 4: [['t1', 't2'], ['t3', 't4']],
    5: [['t1', 't2', 't3'], ['t4', 't5']], 6: [['t1', 't2', 't3'], ['t4', 't5', 't6']],
  };
  for (let n = 1; n <= 6; n++) {
    const g = montarGrade(ids(n), [], GRANDE);
    assert.deepEqual(linhas(g), esperado[n], `${n}`);
    assert.equal(g.linhas, esperado[n]!.length, `${n}`);
  }
  for (const n of [7, 8]) assert.deepEqual(linhas(montarGrade(ids(n), [], GRANDE)), esperado[6], `${n}`);
  assert.deepEqual(montarGrade([], [], GRANDE), { linhas: 0, partes: [] });
});

test('cada parte numa grade de 6 colunas: linha, coluna e quantas colunas ocupa', () => {
  const areas = (n: number): string[] => montarGrade(ids(n), [], GRANDE).partes.map(areaDaParte);
  assert.deepEqual(areas(1), ['1 / 1 / span 1 / span 6']);
  assert.deepEqual(areas(3), ['1 / 1 / span 1 / span 3', '1 / 4 / span 1 / span 3', '2 / 1 / span 1 / span 6']);
  assert.deepEqual(areas(5), [
    '1 / 1 / span 1 / span 2', '1 / 3 / span 1 / span 2', '1 / 5 / span 1 / span 2', '2 / 1 / span 1 / span 3', '2 / 4 / span 1 / span 3',
  ]);
});

test('não cabe: a maior quantidade cuja forma cabe; um sempre cabe', () => {
  assert.equal(quantosAVista(6, { largura: 1048, altura: 732 }), 4); // janela de 1280x800: com 3 por linha, partes de 348px
  assert.equal(quantosAVista(6, { largura: 842, altura: 976 }), 4); // metade de dois projetos lado a lado em 1920x1080
  assert.equal(quantosAVista(6, { largura: 1688, altura: 300 }), 2); // baixa: uma linha só
  assert.equal(quantosAVista(6, { largura: 700, altura: 1000 }), 1); // estreita: duas lado a lado teriam 349px
  assert.equal(quantosAVista(6, { largura: 652, altura: 493 }), 1); // janela mínima
  assert.equal(quantosAVista(1, { largura: 100, altura: 50 }), 1);
  assert.equal(quantosAVista(0, GRANDE), 0);
  assert.equal(quantosAVista(3, GRANDE), 3);
  assert.equal(quantosAVista(8, GRANDE), 6);
});

test('o mínimo conta a linha de 1px entre as partes', () => {
  assert.equal(cabe(2, { largura: 721, altura: 180 }), true);
  assert.equal(cabe(2, { largura: 720, altura: 180 }), false);
  assert.equal(cabe(2, { largura: 721, altura: 179 }), false);
  assert.equal(cabe(3, { largura: 721, altura: 361 }), true);
  assert.equal(cabe(3, { largura: 721, altura: 360 }), false);
  assert.equal(cabe(7, GRANDE), false);
});

test('ordem de uso: o com o foco na frente, depois os usados antes; quem nunca teve o foco vai para o fim, na ordem das abas', () => {
  assert.deepEqual(ordemDeUso(['a', 'b', 'c', 'd'], [], 'c'), ['c', 'a', 'b', 'd']);
  assert.deepEqual(ordemDeUso(['a', 'b', 'c', 'd'], ['b', 'd'], 'c'), ['c', 'b', 'd', 'a']);
  assert.deepEqual(ordemDeUso(['a', 'b', 'c'], ['x', 'b', 'a', 'b'], 'b'), ['b', 'a', 'c']); // o fechado sai, nada se repete
  assert.deepEqual(ordemDeUso(['a', 'b'], ['b', 'a'], null), ['b', 'a']);
  assert.deepEqual(ordemDeUso(['a', 'b'], ['b'], 'zz'), ['b', 'a']); // foco que não existe mais não entra
});

test('quais ficam à vista: os usados mais recentemente, na ordem das abas; trazer um de fora tira o usado há mais tempo', () => {
  // 7 terminais, o t7 com o foco e os outros nunca usados: o t6 fica só na aba
  assert.deepEqual(linhas(montarGrade(ids(7), ordemDeUso(ids(7), [], 't7'), GRANDE)), [['t1', 't2', 't3'], ['t4', 't5', 't7']]);
  // trazer o t6 (clique na aba, Ctrl+Tab): sai o t5, e a ordem continua a das abas
  const uso = ordemDeUso(ids(7), ['t7', 't1', 't2', 't3', 't4', 't5', 't6'], 't6');
  assert.deepEqual(uso, ['t6', 't7', 't1', 't2', 't3', 't4', 't5']);
  assert.deepEqual(linhas(montarGrade(ids(7), uso, GRANDE)), [['t1', 't2', 't3'], ['t4', 't6', 't7']]);
  // o foco num que já está à vista não muda a grade
  const deNovo = ordemDeUso(ids(7), uso, 't3');
  assert.deepEqual(linhas(montarGrade(ids(7), deNovo, GRANDE)), [['t1', 't2', 't3'], ['t4', 't6', 't7']]);
  // menos espaço: os 4 mais recentes, na ordem das abas
  assert.deepEqual(linhas(montarGrade(ids(7), deNovo, { largura: 1048, altura: 732 })), [['t1', 't3'], ['t6', 't7']]);
});

test('fechar: o foco vai para o usado mais recentemente que ficou; fechar outro não muda o foco', () => {
  assert.equal(focoAposFechar(['c', 'a', 'b'], 'c', 'c'), 'a');
  assert.equal(focoAposFechar(['c', 'a', 'b'], 'c', 'b'), 'c');
  assert.equal(focoAposFechar(['c'], 'c', 'c'), null);
});

test('terminal novo sem o foco: entra como o segundo mais recente, à vista, sem tirar o lugar de quem tem o foco', () => {
  assert.deepEqual(comNovo(['t7', 't1', 't2'], 'novo'), ['t7', 'novo', 't1', 't2']);
  assert.deepEqual(comNovo([], 'novo'), ['novo']);
  const uso = ordemDeUso([...ids(7), 'novo'], comNovo(ordemDeUso(ids(7), [], 't7'), 'novo'), 't7');
  assert.deepEqual(linhas(montarGrade([...ids(7), 'novo'], uso, GRANDE)), [['t1', 't2', 't3'], ['t4', 't7', 'novo']]);
});

// A tela conta com isto: quem está fora fica, escondido, no lugar da primeira parte, e entra já do tamanho certo.
test('havendo terminal de fora, todas as partes são iguais', () => {
  for (let n = 1; n <= 9; n++) {
    for (let largura = 300; largura <= 1700; largura += 50) {
      for (let altura = 150; altura <= 1050; altura += 50) {
        const g = montarGrade(ids(n), [], { largura, altura });
        if (g.partes.length < n) assert.equal(new Set(g.partes.map((p) => p.colunas)).size, 1, `${n} em ${largura}x${altura}`);
      }
    }
  }
});
