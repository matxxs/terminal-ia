// historico.ts: o desfazer do editor de arquivo, um por arquivo, como no VS Code (Ctrl+Z, Ctrl+Y e Ctrl+Shift+Z): os
// grupos de digitação, o apagar, o cursor que anda, trocar o texto pelo código (descartar, ficar com a do disco, reler) e
// a guarda fora do editor, que só esquece quando a aba fecha.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Historico, diferenca, esquecerHistorico, esquecerHistoricosDoProjeto, historicoDe, tipoDoInput, type Selecao, type Troca,
} from '../src/renderer/arquivos/historico.ts';

/** Um textarea de mentira: digita, apaga e aplica as trocas do histórico como o editor faz (setRangeText). */
function campo(inicial: string) {
  const h = new Historico();
  h.comecar(inicial);
  let texto = inicial;
  let sel: Selecao = [0, 0];
  const mudar = (depois: string, selDepois: Selecao, tipo: Parameters<Historico['registrar']>[3]): void => {
    const antes = sel;
    texto = depois;
    sel = selDepois;
    h.registrar(texto, antes, sel, tipo);
  };
  const aplicar = (t: Troca | null): boolean => {
    if (!t) return false;
    texto = texto.slice(0, t.inicio) + t.texto + texto.slice(t.fim);
    sel = t.selecao;
    return true;
  };
  return {
    h,
    texto: () => texto,
    sel: () => sel,
    ir(pos: number, fim = pos) { sel = [pos, fim]; h.quebrar(); },
    digitar(t: string) {
      for (const c of t) {
        const [a, b] = sel;
        mudar(texto.slice(0, a) + c + texto.slice(b), [a + 1, a + 1], 'digitar');
      }
    },
    apagar(vezes = 1) {
      for (let i = 0; i < vezes; i++) {
        const [a, b] = sel;
        const de = a === b ? a - 1 : a;
        mudar(texto.slice(0, de) + texto.slice(b), [de, de], 'apagarAntes');
      }
    },
    deletar(vezes = 1) {
      for (let i = 0; i < vezes; i++) { const [a] = sel; mudar(texto.slice(0, a) + texto.slice(a + 1), [a, a], 'apagarDepois'); }
    },
    colar(t: string) { const [a, b] = sel; mudar(texto.slice(0, a) + t + texto.slice(b), [a + t.length, a + t.length], 'outro'); },
    desfazer: () => aplicar(h.desfazer(texto)),
    refazer: () => aplicar(h.refazer(texto)),
  };
}

test('digitar: as palavras são os passos, como no VS Code ("olá mundo": Ctrl+Z tira " mundo", depois "olá"); Ctrl+Y refaz', () => {
  const c = campo('');
  c.digitar('olá mundo');
  assert.ok(c.desfazer());
  assert.deepEqual([c.texto(), c.sel()], ['olá', [3, 3]]);
  assert.ok(c.desfazer());
  assert.deepEqual([c.texto(), c.sel()], ['', [0, 0]]);
  assert.equal(c.desfazer(), false, 'nada mais a desfazer');
  assert.ok(c.refazer());
  assert.ok(c.refazer());
  assert.deepEqual([c.texto(), c.sel()], ['olá mundo', [9, 9]]);
  assert.equal(c.refazer(), false);
  // espaços seguidos são um passo só, e a palavra depois deles é outro; a quebra de linha vai com o que se digita depois dela
  const d = campo('');
  d.digitar('a  b\nc');
  const passos: string[] = [];
  while (d.desfazer()) passos.push(d.texto());
  assert.deepEqual(passos, ['a  b', 'a  ', 'a', '']);
});

test('apagar: Backspace seguido é um passo, Delete seguido é outro; digitar depois de apagar começa outro passo', () => {
  const c = campo('abcdef');
  c.ir(4);
  c.apagar(2); // "abef"
  c.deletar(1); // "abf"
  c.digitar('XY'); // "abXYf"
  assert.equal(c.texto(), 'abXYf');
  const passos: string[] = [];
  while (c.desfazer()) passos.push(c.texto());
  assert.deepEqual(passos, ['abf', 'abef', 'abcdef']);
  assert.deepEqual(c.sel(), [4, 4], 'o cursor volta para onde estava antes de apagar');
});

test('o cursor que anda começa outro passo; colar é sempre um passo; digitar por cima da seleção volta com ela selecionada', () => {
  const c = campo('um dois');
  c.ir(2);
  c.digitar('A');
  c.ir(8);
  c.digitar('B'); // contíguo ao fim, mas o cursor andou
  c.colar('!!');
  c.ir(0, 2);
  c.digitar('UM'); // por cima de "um"
  assert.equal(c.texto(), 'UMA doisB!!');
  assert.ok(c.desfazer());
  assert.deepEqual([c.texto(), c.sel()], ['umA doisB!!', [0, 2]]);
  const passos: string[] = [];
  while (c.desfazer()) passos.push(c.texto());
  assert.deepEqual(passos, ['umA doisB', 'umA dois', 'um dois']);
});

test('editar depois de desfazer: o que estava para refazer se perde (como no VS Code)', () => {
  const c = campo('');
  c.digitar('abc');
  c.desfazer();
  c.digitar('x');
  assert.equal(c.refazer(), false);
  assert.equal(c.texto(), 'x');
});

test('trocar o texto pelo código (descartar, ficar com a do disco, reler) e abrir o editor de novo com outro texto: Ctrl+Z traz de volta', () => {
  const h = historicoDe(7, 'src/a.txt');
  assert.equal(historicoDe(7, 'src/a.txt'), h, 'um por arquivo, guardado fora do editor');
  h.comecar('linha 1\n');
  h.registrar('linha 1\nminha\n', [8, 8], [14, 14], 'digitar');
  // "Ficar com a do disco": o editor troca o texto, e isso também é um passo
  h.registrar('linha 1\ndo disco\n', null, null, 'outro');
  let t = h.desfazer('linha 1\ndo disco\n')!;
  assert.deepEqual(t, { inicio: 8, fim: 16, texto: 'minha', selecao: [13, 13] });
  assert.equal(h.texto, 'linha 1\nminha\n');
  // descartou (fechar o projeto com "Descartar alterações") e o editor abriu de novo: ele começa com o texto do disco
  h.comecar('linha 1\n');
  t = h.desfazer('linha 1\n')!;
  assert.equal(t.texto, 'minha\n');
  assert.equal(h.texto, 'linha 1\nminha\n');
  assert.equal(historicoDe(7, 'src/a.txt'), h, 'descartar e abrir o editor de novo não perde o histórico');
  esquecerHistorico(7, 'src/a.txt'); // a última aba do arquivo fechou
  assert.notEqual(historicoDe(7, 'src/a.txt'), h);
  const outro = historicoDe(7, 'b.txt');
  const deOutroProjeto = historicoDe(8, 'b.txt');
  esquecerHistoricosDoProjeto(7);
  assert.notEqual(historicoDe(7, 'b.txt'), outro);
  assert.equal(historicoDe(8, 'b.txt'), deOutroProjeto);
});

test('o texto do editor mudou sem passar pelo histórico: desfazer guarda a diferença primeiro, e nada se perde', () => {
  const h = new Historico();
  h.comecar('abc');
  h.registrar('abcd', [3, 3], [4, 4], 'digitar');
  const t = h.desfazer('abcdXYZ')!; // o "XYZ" não foi registrado
  assert.deepEqual([t.inicio, t.fim, t.texto], [4, 7, '']);
  assert.equal(h.texto, 'abcd');
  assert.ok(h.desfazer('abcd'));
  assert.equal(h.texto, 'abc');
  assert.equal(h.refazer('abc')?.texto, 'd');
  assert.equal(h.refazer('abcd')?.texto, 'XYZ');
});

test('limite: os passos mais velhos saem; diferenca acha o trecho mudado com e sem a dica do cursor', () => {
  const h = new Historico();
  h.comecar('');
  let t = '';
  for (let i = 0; i < 1100; i++) { h.quebrar(); t += 'x'; h.registrar(t, [i, i], [i + 1, i + 1], 'outro'); }
  let n = 0;
  while (h.desfazer(h.texto!)) n++;
  assert.equal(n, 1000);
  assert.equal(h.texto, 'x'.repeat(100));
  assert.deepEqual(diferenca('aa', 'aaa', 1, 2), { inicio: 1, antes: '', depois: 'a' });
  assert.deepEqual(diferenca('aa', 'aaa', 0, 1), { inicio: 0, antes: '', depois: 'a' }); // a dica decide onde, quando tanto faz
  assert.deepEqual(diferenca('abc', 'aXc', 99, 99), { inicio: 1, antes: 'b', depois: 'X' }); // dica errada: acha mesmo assim
  assert.equal(diferenca('abc', 'abc'), null);
  assert.deepEqual(
    ['insertText', 'insertLineBreak', 'insertCompositionText', 'deleteContentBackward', 'deleteContentForward', 'insertFromPaste', 'deleteWordBackward', 'deleteByCut']
      .map(tipoDoInput),
    ['digitar', 'digitar', 'digitar', 'apagarAntes', 'apagarDepois', 'outro', 'apagarAntes', 'outro'],
  );
});
