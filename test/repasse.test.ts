import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { criarRepasse } from '../src/preload/repasse.ts';

/** Um canal como o do ipcRenderer, com a contagem de `on`. */
function montar() {
  const canal = new EventEmitter();
  let vezes = 0;
  const assinar = criarRepasse<[id: string, n: number]>((repassar) => {
    vezes++;
    canal.on('x', (id: string, n: number) => { repassar(id, n); });
  });
  return { canal, assinar, vezes: () => vezes };
}

test('12 assinaturas no mesmo canal: um ouvinte só, e cada uma recebe o evento, na ordem em que assinou', () => {
  const { canal, assinar, vezes } = montar();
  const recebidos: string[] = [];
  for (let i = 1; i <= 12; i++) assinar((id, n) => { recebidos.push(`${i}:${id}:${n}`); });
  assert.deepEqual([vezes(), canal.listenerCount('x')], [1, 1]);
  canal.emit('x', 't1', 7);
  assert.deepEqual(recebidos, Array.from({ length: 12 }, (_v, i) => `${i + 1}:t1:7`));
});

test('a cancelada deixa de receber, as outras continuam, e cancelar de novo não faz nada', () => {
  const { canal, assinar, vezes } = montar();
  const recebidos: string[] = [];
  const parar = assinar(() => { recebidos.push('a'); });
  assinar(() => { recebidos.push('b'); });
  parar(); parar();
  canal.emit('x', 't1', 1);
  assert.deepEqual(recebidos, ['b']);
  assinar(() => { recebidos.push('c'); });
  canal.emit('x', 't1', 2);
  assert.deepEqual([recebidos, vezes(), canal.listenerCount('x')], [['b', 'b', 'c'], 1, 1]);
});

test('a mesma função assinada duas vezes recebe duas vezes, e cada cancelar tira só a sua', () => {
  const { canal, assinar } = montar();
  let n = 0;
  const contar = (): void => { n++; };
  const parar = assinar(contar);
  assinar(contar);
  canal.emit('x', 't1', 1);
  assert.equal(n, 2);
  parar(); parar();
  canal.emit('x', 't1', 1);
  assert.equal(n, 3);
});

test('durante o repasse: a cancelada por outra já não recebe, a que cancela a si mesma não pula a seguinte, e a nova espera o próximo', () => {
  const { canal, assinar } = montar();
  const recebidos: string[] = [];
  const pararA = assinar(() => { recebidos.push('a'); pararA(); pararC(); assinar(() => { recebidos.push('nova'); }); });
  assinar(() => { recebidos.push('b'); });
  const pararC = assinar(() => { recebidos.push('c'); });
  canal.emit('x', 't1', 1);
  assert.deepEqual(recebidos, ['a', 'b']);
  canal.emit('x', 't1', 2);
  assert.deepEqual(recebidos, ['a', 'b', 'b', 'nova']);
});
