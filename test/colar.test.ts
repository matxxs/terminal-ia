// Com uma janela de mentira: o webContents.paste() de verdade usaria a área de transferência do usuário.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tratarColar } from '../src/main/colar.ts';

const janelaFalsa = (destruida = false) => {
  const colagens: unknown[][] = [];
  return { colagens, isDestroyed: () => destruida, webContents: { paste: (...a: unknown[]) => { colagens.push(a); } } };
};

test('colar: cola na página da janela que pediu, sem argumentos', () => {
  const j = janelaFalsa();
  assert.deepEqual(tratarColar(j, j.webContents, []), { ok: true, dados: null });
  assert.deepEqual(j.colagens, [[]]);
});

test('colar: outra página, janela fechada ou nenhuma janela não colam nada', () => {
  const j = janelaFalsa();
  const fechada = janelaFalsa(true);
  for (const [janela, remetente] of [[j, janelaFalsa().webContents], [j, null], [fechada, fechada.webContents], [null, j.webContents]] as const) {
    assert.deepEqual(tratarColar(janela, remetente, []), { ok: false, erro: 'Janela inválida.' });
  }
  assert.deepEqual([j.colagens, fechada.colagens], [[], []]);
});
