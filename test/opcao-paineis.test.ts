import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAVE_PAINEIS, paineisLigados } from '../src/shared/opcao-paineis.ts';
import { criarOpcaoPaineis } from '../src/renderer/opcao-paineis.ts';

test('só false desliga: ausente ou ilegível vale ligada', () => {
  assert.equal(paineisLigados(false), false);
  for (const v of [true, undefined, null, 0, '', 'false', {}, []]) assert.equal(paineisLigados(v), true, JSON.stringify(v));
});

function montar(gravado: unknown = true) {
  const c = { gravado, falhar: false, lancar: false };
  const opcao = criarOpcaoPaineis(() => ({
    obter: async <T>(chave: string, padrao: T) => { assert.equal(chave, CHAVE_PAINEIS); if (c.lancar) throw new Error('x'); return (c.gravado ?? padrao) as T; },
    salvar: async (chave, valor) => {
      assert.equal(chave, CHAVE_PAINEIS);
      if (c.lancar) throw new Error('x');
      if (c.falhar) return { ok: false as const, erro: 'x' };
      c.gravado = valor;
      return { ok: true as const, dados: null };
    },
  }));
  return { c, opcao };
}

test('lê a opção gravada ao abrir o app', async () => {
  for (const [gravado, ligada] of [[true, true], [false, false], [undefined, true], ['talvez', true]] as const) {
    const { opcao } = montar(gravado);
    await opcao.iniciar();
    assert.equal(opcao.ligada(), ligada, JSON.stringify(gravado));
  }
});

test('o que não foi gravado não vale: o main lê do banco', async () => {
  const { c, opcao } = montar();
  assert.equal(await opcao.definir(false), null);
  assert.deepEqual([opcao.ligada(), c.gravado], [false, false]);
  for (const modo of ['falhar', 'lancar'] as const) {
    c[modo] = true;
    assert.equal(await opcao.definir(true), 'Não foi possível salvar a opção dos painéis de subagente.', modo);
    assert.equal(opcao.ligada(), false, modo);
  }
});
