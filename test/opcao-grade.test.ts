import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAVE_GRADE, erroDaGrade, gradeLigada } from '../src/shared/opcao-grade.ts';
import { criarOpcaoGrade } from '../src/renderer/opcao-grade.ts';

function montar(gravado: unknown = undefined) {
  const c = { gravado, falhar: false, lancar: false };
  const opcao = criarOpcaoGrade(() => ({
    obter: async <T>(chave: string, padrao: T) => { assert.equal(chave, CHAVE_GRADE); if (c.lancar) throw new Error('x'); return (c.gravado ?? padrao) as T; },
    salvar: async (chave, valor) => {
      assert.equal(chave, CHAVE_GRADE);
      if (c.lancar) throw new Error('x');
      if (c.falhar) return { ok: false as const, erro: 'x' };
      c.gravado = valor;
      return { ok: true as const, dados: null };
    },
  }));
  return { c, opcao };
}

test('terminais.grade: só true liga; sem a chave, desligada (um terminal por vez, como sempre)', () => {
  assert.equal(CHAVE_GRADE, 'terminais.grade');
  for (const [valor, ligada] of [[undefined, false], [null, false], [true, true], [false, false], ['true', false], [1, false]] as const) {
    assert.equal(gradeLigada(valor), ligada, JSON.stringify(valor));
  }
});

test('terminais.grade: o main só grava true ou false', () => {
  assert.equal(erroDaGrade(true), null);
  assert.equal(erroDaGrade(false), null);
  for (const ruim of [null, undefined, 'true', 1, 0, {}, []]) assert.equal(erroDaGrade(ruim), 'Valor inválido.', JSON.stringify(ruim));
});

test('a opção da grade na página começa desligada e vale o que foi lido', async () => {
  for (const [gravado, ligada] of [[undefined, false], [true, true], [false, false], ['true', false]] as const) {
    const { opcao } = montar(gravado);
    assert.equal(opcao.ligada(), false);
    await opcao.iniciar();
    assert.equal(opcao.ligada(), ligada, JSON.stringify(gravado));
  }
  const { c, opcao } = montar(true);
  c.lancar = true;
  await opcao.iniciar();
  assert.equal(opcao.ligada(), false, 'sem ler, fica desligada');
});

test('definir grava e avisa quem observa; sem gravar, nada muda e ninguém é avisado', async () => {
  const { c, opcao } = montar();
  const vistos: boolean[] = [];
  const parar = opcao.aoMudar((ligada) => { vistos.push(ligada); });
  assert.equal(await opcao.definir(true), null);
  assert.deepEqual([opcao.ligada(), c.gravado, vistos], [true, true, [true]]);
  for (const modo of ['falhar', 'lancar'] as const) {
    c[modo] = true;
    assert.equal(await opcao.definir(false), 'Não foi possível salvar a opção de dividir a tela.', modo);
    assert.deepEqual([opcao.ligada(), vistos], [true, [true]], modo);
  }
  c.falhar = false; c.lancar = false;
  parar();
  await opcao.definir(false);
  assert.deepEqual([opcao.ligada(), vistos], [false, [true]], 'depois de parar, não é mais avisado');
});
