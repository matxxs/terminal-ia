import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularComputador, calcularCpu } from '../src/main/cpu/calculo.ts';
import type { Processo, Snapshot } from '../src/main/cpu/calculo.ts';
import { MediaMovel } from '../src/main/cpu/media.ts';

const S = 1_000_000;
const MB = 1024 * 1024;
const NUCLEOS = 4;
const snap = (instanteSeg: number, processos: Processo[]): Snapshot =>
  ({ instante: instanteSeg * S, relogio: 1000 * S + instanteSeg * S, processos });
/** Processo com memória privada em MB. */
const p = (pid: number, ppid: number, criacaoSeg: number, cpuSeg: number, ramMb?: number): Processo =>
  ({ pid, ppid, criacao: 1000 * S + criacaoSeg * S, cpu: cpuSeg * S, ...(ramMb === undefined ? {} : { ram: ramMb * MB }) });
/** O processo ocioso do sistema: pid 0, criação 0, o tempo dele é o tempo parado de todos os núcleos. */
const ocioso = (cpuSeg: number): Processo => ({ pid: 0, ppid: 0, criacao: 0, cpu: cpuSeg * S, ram: 8192 });

test('RAM de cada terminal: a raiz e todos os que ela abriu, na leitura de agora; o que é de fora não entra', () => {
  const a = snap(10, [p(100, 4, 1, 1, 50), p(200, 100, 2, 1, 300), p(300, 4, 1, 1, 900)]);
  const b = snap(13, [p(100, 4, 1, 1, 40), p(200, 100, 2, 1, 310), p(250, 200, 11, 0, 25), p(300, 4, 1, 1, 900)]);
  const r = calcularCpu(a, b, [{ id: 't1', pid: 100 }, { id: 't2', pid: 777 }], NUCLEOS)!;
  assert.deepEqual(r.ram, { t1: (40 + 310 + 25) * MB }, 't2, sem a raiz na leitura, fica de fora (não é 0 medido)');
});

test('RAM: órfão que já era do terminal continua contando; aninhado conta para o mais interno', () => {
  const ant = calcularCpu(snap(7, [p(100, 4, 1, 1, 1), p(200, 100, 2, 1, 2), p(300, 200, 3, 1, 4)]),
    snap(10, [p(100, 4, 1, 1, 1), p(200, 100, 2, 1, 2), p(300, 200, 3, 1, 4)]), [{ id: 't', pid: 100 }], NUCLEOS);
  const r = calcularCpu(snap(10, []), snap(13, [p(100, 4, 1, 1, 1), p(300, 200, 3, 1, 4)]), [{ id: 't', pid: 100 }], NUCLEOS, ant?.membros);
  assert.equal(r?.ram?.t, 5 * MB);
  const b = snap(13, [p(100, 4, 1, 0, 10), p(200, 100, 2, 0, 20), p(300, 200, 3, 0, 40), p(400, 300, 4, 0, 80)]);
  const n = calcularCpu(snap(10, []), b, [{ id: 'fora', pid: 100 }, { id: 'dentro', pid: 300 }], NUCLEOS);
  assert.deepEqual(n?.ram, { fora: 30 * MB, dentro: 120 * MB });
});

test('leitura sem memória (auxiliar antigo ou de teste): nada de RAM, que não é 0', () => {
  const a = snap(10, [p(100, 4, 1, 1)]);
  const b = snap(13, [p(100, 4, 1, 2)]);
  assert.equal(calcularCpu(a, b, [{ id: 't', pid: 100 }], NUCLEOS)?.ram, undefined);
});

test('CPU do computador inteiro: o que não foi tempo parado do processo ocioso, sobre todos os núcleos', () => {
  // 3 s × 4 núcleos = 12 s; 6 s parados -> 50% ocupado.
  const a = snap(10, [ocioso(100), p(100, 4, 1, 1)]);
  const b = snap(13, [ocioso(106), p(100, 4, 1, 2)]);
  assert.equal(calcularComputador(a, b, NUCLEOS), 50);
  assert.equal(calcularComputador(a, snap(13, [ocioso(112)]), NUCLEOS), 0, 'tudo parado');
  assert.equal(calcularComputador(a, snap(13, [ocioso(100)]), NUCLEOS), 100, 'nada parado');
  assert.equal(calcularComputador(a, snap(13, [ocioso(130)]), NUCLEOS), 0, 'tempo parado acima do possível fica em 0%');
});

test('CPU do computador: sem o processo ocioso, contador que volta, intervalo curto ou núcleos estranhos', () => {
  const a = snap(10, [ocioso(100)]);
  assert.equal(calcularComputador(snap(10, [p(100, 4, 1, 1)]), snap(13, [ocioso(106)]), NUCLEOS), undefined);
  assert.equal(calcularComputador(a, snap(13, [p(100, 4, 1, 1)]), NUCLEOS), undefined);
  assert.equal(calcularComputador(a, snap(13, [ocioso(99)]), NUCLEOS), undefined, 'o contador do ocioso nunca diminui');
  assert.equal(calcularComputador(a, snap(10.05, [ocioso(100)]), NUCLEOS), undefined);
  assert.equal(calcularComputador(a, snap(9, [ocioso(100)]), NUCLEOS), undefined);
  for (const n of [0, -2, NaN]) assert.equal(calcularComputador(a, snap(13, [ocioso(101.5)]), n), 50, `núcleos ${n} vira 1`);
});

test('média das últimas leituras: cada chave tem a sua; a que some recomeça do zero ao voltar', () => {
  const m = new MediaMovel(3);
  assert.deepEqual(m.proxima({ a: 10 }), { a: 10 });
  assert.deepEqual(m.proxima({ a: 20, b: 5 }), { a: 15, b: 5 });
  assert.deepEqual(m.proxima({ a: 30, b: 8 }), { a: 20, b: 6.5 });
  assert.deepEqual(m.proxima({ a: 60, b: 8 }), { a: 110 / 3, b: 7 }, 'só as três últimas');
  assert.deepEqual(m.proxima({ a: 60 }), { a: 50 });
  assert.deepEqual(m.proxima({ b: 1 }), { b: 1 }, 'b sumiu e voltou: sem passado');
  m.limpar();
  assert.deepEqual(m.proxima({ b: 9 }), { b: 9 });
  const crua = new MediaMovel(1);
  crua.proxima({ a: 10 });
  assert.deepEqual(crua.proxima({ a: 40 }), { a: 40 }, 'com 1, o valor da leitura');
  assert.deepEqual(new MediaMovel(0).proxima({ a: 7 }), { a: 7 });
  assert.deepEqual(new MediaMovel(3).proxima({ a: NaN, b: -1, c: 2 }), { c: 2 }, 'valor inválido não entra');
});
