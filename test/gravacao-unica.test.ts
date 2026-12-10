import { test } from 'node:test';
import assert from 'node:assert/strict';
import { umPorVez } from '../src/renderer/componentes/gravacao.ts';

const adiada = (): { promessa: Promise<void>; soltar: () => void } => {
  let soltar = (): void => {};
  const promessa = new Promise<void>((r) => { soltar = r; });
  return { promessa, soltar };
};

test('umPorVez: com uma gravação em andamento, outro pedido não grava de novo e espera a primeira', async () => {
  const exclusivo = umPorVez();
  const lenta = adiada();
  let gravacoes = 0;
  const primeira = exclusivo(async () => { gravacoes++; await lenta.promessa; });
  let segundaTerminou = false;
  // Salvar duas vezes: quem espera a segunda (para sair da tela) tem de esperar a gravação de verdade.
  const segunda = exclusivo(async () => { gravacoes++; }).then(() => { segundaTerminou = true; });
  await new Promise((r) => { setImmediate(r); });
  assert.deepEqual([gravacoes, segundaTerminou], [1, false]);
  lenta.soltar();
  await Promise.all([primeira, segunda]);
  assert.equal(gravacoes, 1);
  await exclusivo(async () => { gravacoes++; });
  assert.equal(gravacoes, 2);
});

test('umPorVez: uma gravação que lança não trava as seguintes', async () => {
  const exclusivo = umPorVez();
  await assert.rejects(exclusivo(async () => { throw new Error('disco cheio'); }), /disco cheio/);
  let rodou = false;
  await exclusivo(async () => { rodou = true; });
  assert.equal(rodou, true);
});
