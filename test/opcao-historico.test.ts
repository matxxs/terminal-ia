import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAVE_HISTORICO, HISTORICO_PADRAO, OPCOES_HISTORICO, erroDoHistorico, historicoDe, rotuloDoHistorico } from '../src/shared/opcao-historico.ts';
import { criarOpcaoHistorico } from '../src/renderer/opcao-historico.ts';

test('as opções são 5.000, 10.000, 20.000 e 50.000, e o padrão é 10.000', () => {
  assert.equal(CHAVE_HISTORICO, 'terminais.historico');
  assert.deepEqual([...OPCOES_HISTORICO], [5000, 10000, 20000, 50000]);
  assert.equal(HISTORICO_PADRAO, 10000);
  assert.deepEqual(OPCOES_HISTORICO.map(rotuloDoHistorico), ['5.000', '10.000', '20.000', '50.000']);
});

test('o validador aceita só os 4 valores', () => {
  for (const v of OPCOES_HISTORICO) assert.equal(erroDoHistorico(v), null, String(v));
  for (const v of ['10000', 'abc', 0, 7000, -5000, 10000.5, NaN, Infinity, null, undefined, true, {}, [], 100000]) {
    assert.equal(erroDoHistorico(v), 'Escolha 5.000, 10.000, 20.000 ou 50.000 linhas.', String(v));
  }
});

test('a leitura devolve 10.000 sem chave ou com valor inválido', () => {
  assert.equal(historicoDe(undefined), 10000);
  for (const v of ['20000', 0, 7000, null, -1, 1.5, {}]) assert.equal(historicoDe(v), 10000, JSON.stringify(v));
  for (const v of OPCOES_HISTORICO) assert.equal(historicoDe(v), v);
});

function montar(gravado: unknown = undefined) {
  const c = { gravado, falhar: false, lancar: false };
  const opcao = criarOpcaoHistorico(() => ({
    obter: async <T>(chave: string, padrao: T) => { assert.equal(chave, CHAVE_HISTORICO); if (c.lancar) throw new Error('x'); return (c.gravado ?? padrao) as T; },
    salvar: async (chave, valor) => {
      assert.equal(chave, CHAVE_HISTORICO);
      if (c.lancar) throw new Error('x');
      if (c.falhar) return { ok: false as const, erro: 'x' };
      c.gravado = valor;
      return { ok: true as const, dados: null };
    },
  }));
  return { c, opcao };
}

test('lê o valor gravado ao abrir o app; sem nada ou com lixo, 10.000', async () => {
  for (const [gravado, linhas] of [[20000, 20000], [undefined, 10000], ['x', 10000], [7000, 10000]] as const) {
    const { opcao } = montar(gravado);
    assert.equal(opcao.linhas(), 10000);
    await opcao.iniciar();
    assert.equal(opcao.linhas(), linhas, JSON.stringify(gravado));
  }
  const { c, opcao } = montar(50000);
  c.lancar = true;
  await opcao.iniciar();
  assert.equal(opcao.linhas(), 10000);
});

test('definir grava e avisa quem observa; sem gravar, nada muda e ninguém é avisado', async () => {
  const { c, opcao } = montar();
  const vistos: number[] = [];
  const parar = opcao.aoMudar((n) => vistos.push(n));
  assert.equal(await opcao.definir(20000), null);
  assert.deepEqual([opcao.linhas(), c.gravado, vistos], [20000, 20000, [20000]]);
  for (const modo of ['falhar', 'lancar'] as const) {
    c[modo] = true;
    assert.equal(await opcao.definir(50000), 'Não foi possível salvar as linhas guardadas por terminal.', modo);
    assert.equal(opcao.linhas(), 20000, modo);
  }
  c.falhar = false; c.lancar = false;
  parar();
  await opcao.definir(5000);
  assert.deepEqual(vistos, [20000], 'depois de parar, não é mais avisado');
});
