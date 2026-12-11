import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAVE_SALVAR_SOZINHO, criarOpcaoSalvar } from '../src/renderer/arquivos/opcao-salvar.ts';

function montar(gravado: unknown = undefined) {
  const c = { gravado, falhar: false, lancar: false };
  const opcao = criarOpcaoSalvar(() => ({
    obter: async <T>(chave: string, padrao: T) => { assert.equal(chave, CHAVE_SALVAR_SOZINHO); if (c.lancar) throw new Error('x'); return (c.gravado ?? padrao) as T; },
    salvar: async (chave, valor) => {
      assert.equal(chave, CHAVE_SALVAR_SOZINHO);
      if (c.lancar) throw new Error('x');
      if (c.falhar) return { ok: false as const, erro: 'x' };
      c.gravado = valor;
      return { ok: true as const, dados: null };
    },
  }));
  return { c, opcao };
}

test('"Salvar sozinho" começa desmarcada; só true gravado liga', async () => {
  assert.equal(CHAVE_SALVAR_SOZINHO, 'arquivos.salvarSozinho');
  for (const [gravado, ligada] of [[undefined, false], [true, true], [false, false], ['true', false], [1, false]] as const) {
    const { opcao } = montar(gravado);
    assert.equal(opcao.ligada(), false);
    await opcao.iniciar();
    assert.equal(opcao.ligada(), ligada, JSON.stringify(gravado));
  }
  const { c, opcao } = montar(true);
  c.lancar = true;
  await opcao.iniciar();
  assert.equal(opcao.ligada(), false, 'sem ler, fica desmarcada');
});

test('"Salvar sozinho": o que não foi gravado não vale', async () => {
  const { c, opcao } = montar();
  assert.equal(await opcao.definir(true), null);
  assert.deepEqual([opcao.ligada(), c.gravado], [true, true]);
  for (const modo of ['falhar', 'lancar'] as const) {
    c[modo] = true;
    assert.equal(await opcao.definir(false), 'Não foi possível salvar a opção de salvar sozinho.', modo);
    assert.equal(opcao.ligada(), true, modo);
  }
});
