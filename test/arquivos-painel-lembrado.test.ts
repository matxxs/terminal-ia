import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comPaineisLidos, esquecerPainel, lembrarPainel, painelLembrado } from '../src/renderer/arquivos/painel-lembrado.ts';

// Um teste só, do começo ao fim: a lembrança é lida uma vez a cada carga da página.
test('painel lembrado: lê as duas chaves uma vez, ignora o que não é projeto e grava só a chave que mudou', async () => {
  const pedidos: unknown[] = [];
  const guardado: Record<string, unknown> = { 'arquivos.painel': [1, 'x', 2.5, null, 3], 'commit.painel': [3] };
  (globalThis as { window?: unknown }).window = {
    api: { config: {
      obter: async (chave: string) => { pedidos.push(chave); return guardado[chave]; },
      salvar: async (chave: string, valor: unknown) => { pedidos.push([chave, valor]); return { ok: true, dados: null }; },
    } },
  };
  lembrarPainel(1, null);
  esquecerPainel(1);
  assert.equal(painelLembrado(1), null);
  assert.deepEqual(pedidos, [], 'antes de ler, nada se sabe e nada é gravado');

  const ordem: string[] = [];
  const [a, b] = [comPaineisLidos(() => { ordem.push(`a ${painelLembrado(1)}`); }), comPaineisLidos(() => { ordem.push('b'); })];
  assert.equal(ordem.length, 0, 'ainda lendo');
  await Promise.all([a, b]);
  assert.deepEqual(ordem, ['a arquivos', 'b']);
  assert.deepEqual(pedidos.splice(0), ['arquivos.painel', 'commit.painel']);
  void comPaineisLidos(() => { ordem.push('c'); });
  assert.equal(ordem.at(-1), 'c', 'já lido: na hora');

  assert.deepEqual([1, 2, 3].map(painelLembrado), ['arquivos', null, 'commit'], 'com os dois, o Commit');
  lembrarPainel(1, 'arquivos');
  assert.deepEqual(pedidos, [], 'igual ao lembrado: não grava');
  lembrarPainel(1, 'commit');
  assert.deepEqual(pedidos.splice(0), [['arquivos.painel', [3]], ['commit.painel', [3, 1]]]);
  lembrarPainel(3, null);
  assert.deepEqual(pedidos.splice(0), [['arquivos.painel', []], ['commit.painel', [1]]]);
  esquecerPainel(1);
  esquecerPainel(9);
  assert.deepEqual(pedidos, [['commit.painel', []]]);
  assert.equal(painelLembrado(1), null);
});
