import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DIVISORIA, LADO_MINIMO, MEIO, desligar, escolher, faixaDaDivisoria, larguraEsquerda, lerVista, ligar, outroLado, prefixoLivre, projetoEmUso,
  projetosNaTela, proporcaoDaTecla, proporcaoEm, situacaoDaTela, tirar, usar, valorLados, type Vista,
} from '../src/renderer/telas/lados-logica.ts';

const A = 1, B = 2, C = 3, D = 4;
const projetos = [{ id: A }, { id: B }, { id: C }];
const vista = (ids: number[], emUso: 0 | 1 = 0, resto: Partial<Vista> = {}): Vista => ({ ligada: true, ids, emUso, proporcao: MEIO, ...resto });
const resumo = (v: Vista): unknown[] => [v.ids, projetoEmUso(v)];
/** A menor largura em que cabem dois lados. */
const JUSTO = 2 * LADO_MINIMO + DIVISORIA;

test('clique num projeto, com a caixinha desligada: troca o projeto aberto, como sempre', () => {
  const desligada = vista([A], 0, { ligada: false });
  assert.deepEqual(resumo(escolher(desligada, B)), [[B], B]);
  assert.deepEqual(resumo(escolher(vista([], 0, { ligada: false }), B)), [[B], B]);
});

test('clique num projeto que já está à vista: vai para o lado dele, e nada troca de lugar', () => {
  assert.deepEqual(resumo(escolher(vista([A, B], 0), B)), [[A, B], B]);
  assert.deepEqual(resumo(escolher(vista([A, B], 1), A)), [[A, B], A]);
  for (const v of [vista([A, B], 1), vista([A])]) assert.equal(escolher(v, projetoEmUso(v)!), v, 'já era o lado em uso');
});

test('clique com um projeto só à vista: abre ao lado, à direita, e passa a ser o lado em uso', () => {
  assert.deepEqual(resumo(escolher(vista([A]), C)), [[A, C], C]);
  assert.deepEqual(resumo(escolher(vista([]), C)), [[C], C], 'sem nenhum, abre sozinho');
});

test('clique com os dois lados ocupados: troca o lado em uso, no mesmo lugar; o outro não muda', () => {
  assert.deepEqual(resumo(escolher(vista([A, B], 0), C)), [[C, B], C]);
  assert.deepEqual(resumo(escolher(vista([A, B], 1), C)), [[A, C], C]);
});

test('lado em uso: o clicado ou com o foco, ou o outro pelo atalho; sem dois, o atalho não muda nada', () => {
  assert.deepEqual(resumo(usar(vista([A, B], 0), B)), [[A, B], B]);
  for (const v of [vista([A, B], 1), vista([A]), vista([])]) {
    assert.equal(usar(v, D), v, 'um projeto que não está à vista');
    if (v.ids.length < 2) assert.equal(outroLado(v), v);
  }
  assert.equal(usar(vista([A, B], 1), B).emUso, 1);
  assert.equal(projetoEmUso(outroLado(vista([A, B], 1))), A);
  assert.equal(projetoEmUso(outroLado(vista([A, B], 0))), B);
});

test('X, fechar o projeto ou projeto removido: sai da vista, e o outro fica; tirar o outro não troca o lado em uso', () => {
  assert.deepEqual(resumo(tirar(vista([A, B], 0), A)), [[B], B]);
  assert.deepEqual(resumo(tirar(vista([A, B], 1), B)), [[A], A]);
  assert.deepEqual(resumo(tirar(vista([A, B], 1), A)), [[B], B]);
  assert.deepEqual(resumo(tirar(vista([A, B], 0), B)), [[A], A]);
  assert.deepEqual(resumo(tirar(vista([A]), A)), [[], null]);
  const v = vista([A, B], 1);
  assert.equal(tirar(v, D), v);
});

test('ligar: o projeto aberto à esquerda, em uso; à direita um com terminais abertos ou, se não há, o primeiro da lista', () => {
  const aberto = (id: number): Vista => vista([id], 0, { ligada: false, proporcao: 0.6 });
  assert.deepEqual(ligar(aberto(A), projetos, { [A]: 2, [C]: 1 }), vista([A, C], 0, { proporcao: 0.6 }));
  assert.deepEqual(resumo(ligar(aberto(A), projetos, {})), [[A, B], A]);
  assert.deepEqual(resumo(ligar(aberto(B), projetos, { [B]: 3 })), [[B, A], B]);
  assert.deepEqual(resumo(ligar(aberto(A), [{ id: A }], { [A]: 1 })), [[A], A], 'só há um projeto');
  assert.deepEqual(resumo(ligar(vista([], 0, { ligada: false }), projetos, { [B]: 1 })), [[], null], 'projeto fechado pela pessoa não volta sozinho');
});

test('desligar: fica o projeto do lado em uso; a largura é lembrada', () => {
  assert.deepEqual(desligar(vista([A, B], 1, { proporcao: 0.7 })), { ligada: false, ids: [B], emUso: 0, proporcao: 0.7 });
  assert.deepEqual(desligar(vista([])).ids, []);
});

test('o mesmo projeto nunca aparece dos dois lados, e o lado em uso sempre existe, em qualquer sequência', () => {
  let v = vista([A]);
  let n = 7;
  const sorte = (ate: number): number => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor(n / 65536) % ate; };
  for (let i = 0; i < 3000; i++) {
    const id = 1 + sorte(4);
    const passo = [escolher, escolher, usar, tirar][sorte(4)]!;
    const antes = v;
    v = sorte(12) === 0 ? ligar(desligar(v), projetos, {}) : sorte(6) === 0 ? outroLado(v) : passo(v, id);
    assert.ok(v.ids.length <= 2 && new Set(v.ids).size === v.ids.length, JSON.stringify([antes, v]));
    assert.ok(v.ids.length === 0 ? v.emUso === 0 : v.ids[v.emUso] !== undefined, JSON.stringify([antes, v]));
    assert.deepEqual(lerVista(true, JSON.parse(JSON.stringify(valorLados(v))), v.ids.map((x) => ({ id: x })), {}), v, 'o que se grava volta igual');
  }
});

test('ao abrir o app desligada: o primeiro da lista, como sempre, qualquer que seja o valor dos lados', () => {
  for (const salvo of [null, { ids: [B, C], proporcao: 0.7, emUso: 1 }, 'x']) {
    for (const ligada of [false, null, undefined, 'true', 1, {}]) assert.deepEqual(resumo(lerVista(ligada, salvo, projetos, { [C]: 1 })), [[A], A]);
  }
  assert.equal(lerVista(false, { ids: [B, C], proporcao: 0.7, emUso: 1 }, projetos, {}).proporcao, 0.7, 'a largura espera a caixinha ligar de novo');
  assert.deepEqual(resumo(lerVista(false, null, [], {})), [[], null]);
});

test('ao abrir o app ligada: os projetos, a largura e o lado em uso gravados', () => {
  assert.deepEqual(lerVista(true, { ids: [C, A], proporcao: 0.62, emUso: 1 }, projetos, {}), vista([C, A], 1, { proporcao: 0.62 }));
  assert.deepEqual(resumo(lerVista(true, { ids: [B], proporcao: 0.5, emUso: 0 }, projetos, {})), [[B], B], 'a pessoa deixou um só');
  assert.deepEqual(resumo(lerVista(true, { ids: [D, A], proporcao: 0.5, emUso: 0 }, projetos, {})), [[A], A], 'o da esquerda foi removido');
  assert.deepEqual(resumo(lerVista(true, { ids: [A, D], proporcao: 0.5, emUso: 1 }, projetos, {})), [[A], A], 'o em uso foi removido');
  assert.deepEqual(lerVista(true, null, [], {}), vista([]), 'nenhum projeto');
});

test('valor gravado inválido volta ao padrão, sem erro: o mesmo par de quando se liga, no meio', () => {
  const padrao = vista([A, C], 0);
  const contagem = { [C]: 2 };
  const invalidos: unknown[] = [
    undefined, null, 'x', 7, [], {}, { ids: 'x' }, { ids: [] }, { ids: ['1', '2'] }, { ids: [A, A] }, { ids: [A, B, C] }, { ids: [1.5] }, { ids: [null] }, { ids: [D] },
  ];
  for (const salvo of invalidos) assert.deepEqual(lerVista(true, salvo, projetos, contagem), padrao, JSON.stringify(salvo));
  for (const proporcao of [undefined, null, '0.5', Number.NaN, Infinity, 0, 1, -1, 3]) {
    assert.deepEqual(lerVista(true, { ids: [A, B], proporcao, emUso: 1 }, projetos, {}), vista([A, B], 1), String(proporcao));
  }
  for (const emUso of [undefined, null, 2, -1, '1', true]) assert.equal(lerVista(true, { ids: [A, B], proporcao: 0.5, emUso }, projetos, {}).emUso, 0, String(emUso));
});

test('janela estreita: só o lado em uso; os dois voltam quando cabem com 400px cada', () => {
  assert.equal(LADO_MINIMO, 400);
  const v = vista([A, B], 1, { proporcao: 0.9 });
  assert.deepEqual([projetosNaTela(v, JUSTO), projetosNaTela(v, JUSTO - 1), projetosNaTela(outroLado(v), 300)], [[A, B], [B], [A]]);
  assert.deepEqual([projetosNaTela(vista([A]), 2000), projetosNaTela(vista([]), 2000)], [[A], []]);
  // Estreita, a regra do clique é a mesma: o que estava escondido vem para a vista, e outro projeto toma o lado em uso.
  assert.deepEqual(projetosNaTela(escolher(v, A), 600), [A]);
  assert.deepEqual([escolher(v, C).ids, projetosNaTela(escolher(v, C), 600)], [[A, C], [C]]);
});

test('divisória: cada lado tem no mínimo 400px, e a largura pedida volta quando a janela cresce', () => {
  const largura = 1000 + DIVISORIA;
  assert.equal(larguraEsquerda(MEIO, largura), 500);
  assert.deepEqual([larguraEsquerda(0.01, largura), larguraEsquerda(0.99, largura)], [400, 600]);
  assert.equal(larguraEsquerda(0.7, 2000 + DIVISORIA), 1400);
  for (const [x, px] of [[450, 450], [-50, 400], [5000, 600]] as const) assert.equal(Math.round(larguraEsquerda(proporcaoEm(x, largura), largura)), px, String(x));
  assert.equal(proporcaoEm(123, JUSTO), MEIO, 'na largura justa só há um lugar para ela');
});

test('divisória pelo teclado: setas andam, Home e End vão aos limites, Enter volta ao meio; as outras teclas não são dela', () => {
  const largura = 1000 + DIVISORIA;
  const depois = (tecla: string, p = MEIO): number => Math.round(larguraEsquerda(proporcaoDaTecla(tecla, p, largura)!, largura));
  assert.ok(depois('ArrowLeft') < 500 && depois('ArrowLeft') >= 470);
  assert.equal(depois('ArrowRight') - 500, 500 - depois('ArrowLeft'));
  assert.deepEqual([depois('Home'), depois('End'), depois('Enter', 0.58)], [400, 600, 500]);
  assert.deepEqual([depois('ArrowLeft', 0.4), depois('ArrowRight', 0.6)], [400, 600], 'no limite, para');
  assert.ok(depois('ArrowLeft', 0.95) < 600, 'parte de onde ela está à vista, e não da largura pedida numa janela maior');
  for (const t of ['ArrowUp', 'ArrowDown', 'Tab', 'a', 'Escape', ' ']) assert.equal(proporcaoDaTecla(t, MEIO, largura), null, t);
});

test('divisória para o leitor de tela: a parte da esquerda, em porcentagem, com os limites', () => {
  assert.deepEqual(faixaDaDivisoria(0.5, 1000 + DIVISORIA), { agora: 50, min: 40, max: 60 });
  assert.deepEqual(faixaDaDivisoria(0.9, 1000 + DIVISORIA), { agora: 60, min: 40, max: 60 });
});

test('o CSS usa as mesmas medidas', () => {
  const css = readFileSync(new URL('../src/renderer/app.css', import.meta.url), 'utf8');
  const colunas = /#principal\.ld \{[^}]*grid-template: [^;]*\/ minmax\((\d+)px, var\(--ld-esquerda\)\) (\d+)px minmax\((\d+)px, var\(--ld-direita\)\)/.exec(css);
  assert.deepEqual(colunas?.slice(1).map(Number), [LADO_MINIMO, DIVISORIA, LADO_MINIMO]);
});

// ---------- as telas de projeto montadas (telas/lados.ts): uma por projeto aberto nesta execução do app ----------

test('situacaoDaTela: à vista, escondida na janela estreita ou guardada (fora da vista, ou o app em outra tela)', () => {
  const dois = vista([A, B], 1);
  assert.deepEqual([A, B, C].map((id) => situacaoDaTela(id, dois, [A, B], true)), ['aVista', 'aVista', 'guardada']);
  assert.deepEqual([A, B, C].map((id) => situacaoDaTela(id, dois, [B], true)), ['escondida', 'aVista', 'guardada'], 'só cabe o lado em uso');
  assert.deepEqual([A, B, C].map((id) => situacaoDaTela(id, dois, [A, B], false)), ['guardada', 'guardada', 'guardada'], 'outra tela do app');
  const um = vista([C], 0, { ligada: false });
  assert.deepEqual([A, B, C].map((id) => situacaoDaTela(id, um, [C], true)), ['guardada', 'guardada', 'aVista'], 'trocar de pasta guarda a que sai');
});

test('prefixoLivre: o primeiro que nenhuma tela montada usa, para os ids da página nunca se repetirem', () => {
  assert.equal(prefixoLivre([]), 'tt');
  assert.equal(prefixoLivre(['tt']), 'tt2');
  assert.equal(prefixoLivre(['tt', 'tt2', 'tt3']), 'tt4');
  assert.equal(prefixoLivre(['tt2', 'tt3']), 'tt', 'o de uma tela desmontada volta a servir');
  assert.equal(prefixoLivre(new Set(['tt', 'tt3'])), 'tt2');
});
