import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alternarExpandido, areaDaParte, botoesDaAba, cabe, comNovo, focoAposFechar, focoNaGrade, MAX_A_VISTA, montarGrade, ordemDeUso,
  PARTE_MIN_ALTURA, PARTE_MIN_LARGURA, quantosAVista, quantosNaGrade, recolher, SEM_RECOLHA, tirarDaRecolha,
  trazer, trocarNaRecolha, type Area, type Grade,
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

const recolherTodos = (todos: string[]) => ({ recolhidos: [...todos], expandido: null });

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
  const abc = ['a', 'b', 'c'];
  assert.equal(focoAposFechar(abc, ['c', 'a', 'b'], 'c', 'c'), 'a');
  assert.equal(focoAposFechar(abc, ['c', 'a', 'b'], 'c', 'b'), 'c');
  assert.equal(focoAposFechar(['c'], ['c'], 'c', 'c'), null);
  // com outro à vista, os recolhidos não entram, mesmo usados depois
  assert.equal(focoAposFechar(['a', 'b', 'c', 'd'], ['c', 'a', 'b', 'd'], 'c', 'c', ['a', 'b']), 'd');
});

test('fechar o único à vista: volta o recolhido usado por último; sem uso, o vizinho de aba (direita, senão esquerda)', () => {
  const abcd = ['a', 'b', 'c', 'd'];
  // o d estava à vista e os outros recolhidos: o a foi usado por último, e o vizinho de aba do d é o c
  assert.equal(focoAposFechar(abcd, ['d', 'a', 'c', 'b'], 'd', 'd', ['a', 'b', 'c']), 'a');
  assert.equal(focoAposFechar(abcd, ['d', 'b', 'c', 'a'], 'd', 'd', ['a', 'b', 'c']), 'b');
  // fechando o b: o usado por último foi o d (nem o vizinho da direita, c, nem o da esquerda, a)
  assert.equal(focoAposFechar(abcd, ['b', 'd', 'a', 'c'], 'b', 'b', ['a', 'c', 'd']), 'd');
  // sem registro de uso: o vizinho da direita; sem ele, o da esquerda
  assert.equal(focoAposFechar(['a', 'b', 'c'], [], 'b', 'b', ['a', 'c']), 'c');
  assert.equal(focoAposFechar(['a', 'b', 'c'], [], 'c', 'c', ['a', 'b']), 'b');
  assert.equal(focoAposFechar(['a', 'b', 'c'], ['c'], 'a', 'a', ['b', 'c']), 'c', 'o único com uso vale mais que o vizinho');
  // fechar um recolhido enquanto outro está à vista: o foco fica onde estava
  assert.equal(focoAposFechar(['b', 'd'], ['d', 'b'], 'd', 'b', ['b']), 'd');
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

// ---------- recolher e expandir (spec, seção 4b) ----------

test('recolhidos: ficam fora da grade e não contam no limite de 6', () => {
  const r = recolher(recolher(SEM_RECOLHA, 't2'), 't5');
  assert.deepEqual(r, { recolhidos: ['t2', 't5'], expandido: null });
  // 8 terminais, 2 recolhidos: os outros 6 aparecem
  assert.deepEqual(linhas(montarGrade(ids(8), [], GRANDE, r)), [['t1', 't3', 't4'], ['t6', 't7', 't8']]);
  // 4 terminais, 1 recolhido: a forma de 3
  assert.deepEqual(linhas(montarGrade(ids(4), [], GRANDE, recolher(SEM_RECOLHA, 't1'))), [['t2', 't3'], ['t4']]);
  // todos recolhidos: nenhuma parte
  assert.deepEqual(montarGrade(ids(2), [], GRANDE, recolher(recolher(SEM_RECOLHA, 't1'), 't2')), { linhas: 0, partes: [] });
  assert.equal(recolher(r, 't2'), r, 'recolher de novo não muda nada');
});

test('expandido: só ele, na área inteira, mesmo onde não cabem dois; restaurar devolve a grade', () => {
  const r = alternarExpandido(SEM_RECOLHA, 't3');
  assert.deepEqual(r, { recolhidos: [], expandido: 't3' });
  const g = montarGrade(ids(4), [], GRANDE, r);
  assert.deepEqual(g, { linhas: 1, partes: [{ id: 't3', linha: 1, coluna: 1, colunas: 6 }] });
  assert.deepEqual(g.partes.map(areaDaParte), ['1 / 1 / span 1 / span 6']);
  assert.deepEqual(linhas(montarGrade(ids(4), [], { largura: 652, altura: 493 }, r)), [['t3']]);
  assert.deepEqual(alternarExpandido(r, 't3'), SEM_RECOLHA);
  assert.deepEqual(linhas(montarGrade(ids(4), [], GRANDE, alternarExpandido(r, 't3'))), [['t1', 't2'], ['t3', 't4']]);
  assert.deepEqual(alternarExpandido(r, 't1'), { recolhidos: [], expandido: 't1' }, 'expandir outro troca');
  // um recolhido não se expande; um expandido que já fechou não conta
  const rec = recolher(SEM_RECOLHA, 't2');
  assert.equal(alternarExpandido(rec, 't2'), rec);
  assert.deepEqual(linhas(montarGrade(['t1', 't2'], [], GRANDE, alternarExpandido(SEM_RECOLHA, 'fechado'))), [['t1', 't2']]);
});

test('recolher o expandido: ele sai da grade, e a grade volta com os outros', () => {
  const r = recolher(alternarExpandido(SEM_RECOLHA, 't2'), 't2');
  assert.deepEqual(r, { recolhidos: ['t2'], expandido: null });
  assert.deepEqual(linhas(montarGrade(ids(3), [], GRANDE, r)), [['t1', 't3']]);
});

test('trazer pela aba: tira a marca, no lugar do usado há mais tempo; com um expandido, ele passa a ser o expandido', () => {
  const r = recolher(recolher(SEM_RECOLHA, 't2'), 't4');
  assert.deepEqual(trazer(r, 't2'), { recolhidos: ['t4'], expandido: null });
  assert.equal(trazer(r, 't1'), r);
  assert.equal(trazer(SEM_RECOLHA, 't1'), SEM_RECOLHA);
  const e = alternarExpandido(SEM_RECOLHA, 't1');
  assert.deepEqual(trazer(e, 't3'), { recolhidos: [], expandido: 't3' });
  assert.equal(trazer(e, 't1'), e);
  // 7 terminais, o t2 recolhido: os outros 6 cabem; ao voltar, sai o usado há mais tempo (t6)
  const r7 = recolher(SEM_RECOLHA, 't2');
  assert.deepEqual(linhas(montarGrade(ids(7), [], GRANDE, r7)), [['t1', 't3', 't4'], ['t5', 't6', 't7']]);
  const uso = ordemDeUso(ids(7), ['t7', 't5', 't4', 't3', 't1', 't6'], 't2');
  assert.deepEqual(linhas(montarGrade(ids(7), uso, GRANDE, trazer(r7, 't2'))), [['t1', 't2', 't3'], ['t4', 't5', 't7']]);
});

test('botões da aba: Recolher e Expandir em cada uma das 2 ou mais na tela; Restaurar só no expandido; nenhum com 1 só, no recolhido e em quem está fora', () => {
  /** Os botões de cada aba, na ordem das abas. */
  const botoes = (todos: string[], r = SEM_RECOLHA, area: Area = GRANDE) => {
    const g = montarGrade(todos, [], area, r);
    return todos.map((id) => botoesDaAba(g, r, id));
  };
  assert.deepEqual(botoes(ids(4)), ['parte', 'parte', 'parte', 'parte'], '4 na tela');
  assert.deepEqual(botoes(ids(1)), [null], '1 só: ele ocupa a área toda');
  assert.deepEqual(botoes(ids(3), recolher(SEM_RECOLHA, 't1')), [null, 'parte', 'parte'], 'o recolhido não tem botões');
  assert.deepEqual(botoes(ids(3), recolher(recolher(SEM_RECOLHA, 't1'), 't2')), [null, null, null], 'sobrou 1 na tela: nenhum');
  assert.deepEqual(botoes(ids(3), alternarExpandido(SEM_RECOLHA, 't2')), [null, 'expandido', null], 'expandido: só o Restaurar dele');
  assert.deepEqual(botoes(ids(3), trazer(alternarExpandido(SEM_RECOLHA, 't2'), 't3')), [null, null, 'expandido'], 'a aba de outro troca o expandido');
  assert.deepEqual(botoes(ids(7)), ['parte', 'parte', 'parte', 'parte', 'parte', 'parte', null], 'o 7º, sem lugar, fica só na aba: sem botões');
  assert.deepEqual(botoes(ids(3), SEM_RECOLHA, { largura: 600, altura: 400 }), [null, null, null], 'cabe 1 só: nenhum');
  assert.deepEqual(botoes(ids(3), recolherTodos(ids(3))), [null, null, null], 'nenhum na tela');
  assert.equal(botoesDaAba(null, SEM_RECOLHA, 't1'), null, 'sem a grade');
  assert.equal(botoesDaAba(null, alternarExpandido(SEM_RECOLHA, 't1'), 't1'), null, 'sem a grade, nem o expandido que ficou lembrado');
});

test('o foco na grade: nunca num recolhido (vai para o usado mais recentemente que ficou); com um expandido, ele', () => {
  const abas = ['a', 'b', 'c'];
  const r = recolher(SEM_RECOLHA, 'b');
  assert.equal(focoNaGrade(abas, ['b', 'c', 'a'], 'b', r), 'c');
  assert.equal(focoNaGrade(abas, ['b', 'c', 'a'], 'a', r), 'a');
  assert.equal(focoNaGrade(abas, [], 'b', r), 'a'); // sem histórico: a ordem das abas
  assert.equal(focoNaGrade(abas, ['b', 'c', 'a'], 'b', recolherTodos(abas)), 'b', 'nenhum à vista (não acontece na tela): devolve o foco que já tinha');
  assert.equal(focoNaGrade(abas, ['a'], 'a', alternarExpandido(SEM_RECOLHA, 'c')), 'c');
  assert.equal(focoNaGrade(abas, [], null, SEM_RECOLHA), null);
});

test('fechar: o foco pula os recolhidos; o fechado sai da recolha; "Começar uma nova" fica no lugar da antiga', () => {
  assert.equal(focoAposFechar(['a', 'b', 'c'], ['c', 'a', 'b'], 'c', 'c', ['a']), 'b');
  assert.equal(focoAposFechar(['a', 'c'], ['c', 'a'], 'c', 'c', ['a']), 'a', 'só recolhidos: volta o usado por último');
  assert.equal(focoAposFechar(['a', 'b', 'c'], ['c', 'a', 'b'], 'a', 'c', ['b']), 'a');
  const r = { recolhidos: ['t1', 't2'], expandido: null };
  assert.deepEqual(tirarDaRecolha(r, 't1'), { recolhidos: ['t2'], expandido: null });
  assert.equal(tirarDaRecolha(r, 't3'), r);
  assert.deepEqual(tirarDaRecolha(alternarExpandido(SEM_RECOLHA, 't3'), 't3'), SEM_RECOLHA, 'fechar o expandido volta à grade');
  assert.deepEqual(trocarNaRecolha(r, 't2', 't2r'), { recolhidos: ['t1', 't2r'], expandido: null });
  assert.deepEqual(trocarNaRecolha(alternarExpandido(SEM_RECOLHA, 't3'), 't3', 't3r'), { recolhidos: [], expandido: 't3r' });
  assert.equal(trocarNaRecolha(r, 't9', 't9r'), r);
});

test('quantosNaGrade: as partes que a grade teria, sem os recolhidos; com um expandido, 1', () => {
  assert.equal(quantosNaGrade(ids(8), GRANDE), 6);
  assert.equal(quantosNaGrade(ids(8), { largura: 1048, altura: 732 }, recolher(SEM_RECOLHA, 't1')), 4);
  assert.equal(quantosNaGrade(ids(3), GRANDE, recolher(recolher(SEM_RECOLHA, 't1'), 't2')), 1);
  assert.equal(quantosNaGrade(ids(3), GRANDE, recolherTodos(ids(3))), 0);
  assert.equal(quantosNaGrade(ids(5), GRANDE, alternarExpandido(SEM_RECOLHA, 't4')), 1);
});
