import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executarAcao } from '../src/renderer/componentes/acao.ts';

function ctx(aberta = true) {
  const r = { fechou: 0, erros: [] as string[], aberta };
  return { r, fechar: () => { r.fechou++; }, ainda: () => r.aberta, erro: (t: string) => { r.erros.push(t); } };
}

test('ação síncrona fecha a instância', async () => {
  const c = ctx();
  await executarAcao(() => {}, c.fechar, c.ainda, c.erro);
  assert.equal(c.r.fechou, 1);
});
test('modal encadeado: instância antiga não fecha o novo', async () => {
  const c = ctx();
  await executarAcao(() => { c.r.aberta = false; }, c.fechar, c.ainda, c.erro);
  assert.equal(c.r.fechou, 0);
});
test('ação que lança fecha e reporta o erro', async () => {
  const c = ctx();
  await executarAcao(() => { throw new Error('falhou'); }, c.fechar, c.ainda, c.erro);
  assert.equal(c.r.fechou, 1);
  assert.deepEqual(c.r.erros, ['falhou']);
});
test('ação assíncrona fecha só depois de resolver', async () => {
  const c = ctx();
  let resolve!: () => void;
  const p = executarAcao(() => new Promise<void>((r) => { resolve = r; }), c.fechar, c.ainda, c.erro);
  await Promise.resolve();
  assert.equal(c.r.fechou, 0);
  resolve();
  await p;
  assert.equal(c.r.fechou, 1);
});
test('promessa rejeitada fecha e reporta; pendente liga e desliga', async () => {
  const c = ctx();
  const marcas: boolean[] = [];
  await executarAcao(() => Promise.reject(new Error('rej')), c.fechar, c.ainda, c.erro, (p) => marcas.push(p));
  assert.equal(c.r.fechou, 1);
  assert.deepEqual(c.r.erros, ['rej']);
  assert.deepEqual(marcas, [true, false]);
});
