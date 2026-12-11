import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularCpu } from '../src/main/cpu/calculo.ts';
import type { Processo, Snapshot } from '../src/main/cpu/calculo.ts';

const S = 1_000_000; // 1 s em microssegundos
const NUCLEOS = 4;

/** Snapshot em que o instante monotônico e o relógio avançam juntos (relógio = 1000 s + instante). */
const snap = (instanteSeg: number, processos: Processo[]): Snapshot =>
  ({ instante: instanteSeg * S, relogio: 1000 * S + instanteSeg * S, processos });
const p = (pid: number, ppid: number, criacaoSeg: number, cpuSeg: number): Processo =>
  ({ pid, ppid, criacao: 1000 * S + criacaoSeg * S, cpu: cpuSeg * S });

const valido = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;

test('raiz e filho: a soma dos dois sobre o computador inteiro', () => {
  const a = snap(10, [p(100, 4, 1, 5), p(200, 100, 2, 1), p(300, 4, 1, 50)]);
  const b = snap(13, [p(100, 4, 1, 5.6), p(200, 100, 2, 2.4), p(300, 4, 1, 80)]);
  const r = calcularCpu(a, b, [{ id: 't1', pid: 100 }], NUCLEOS);
  assert.ok(r);
  // (0,6 + 1,4) s de CPU em 3 s de relógio, 4 núcleos
  assert.ok(Math.abs((r.cpu.t1 ?? -1) - (2 / 3 / 4) * 100) < 1e-9);
});

test('processo que nasce entre as leituras conta o CPU gasto desde a criação', () => {
  const a = snap(10, [p(100, 4, 1, 1)]);
  const b = snap(13, [p(100, 4, 1, 1), p(200, 100, 11, 1.2)]);
  const r = calcularCpu(a, b, [{ id: 't1', pid: 100 }], NUCLEOS);
  assert.ok(Math.abs((r?.cpu.t1 ?? -1) - (1.2 / 3 / 4) * 100) < 1e-9);
});

test('processo que existia e não foi visto antes não traz CPU de um passado desconhecido', () => {
  const a = snap(10, [p(100, 4, 1, 1)]);
  const b = snap(13, [p(100, 4, 1, 1), p(200, 100, 5, 9)]); // criado antes da primeira leitura
  assert.equal(calcularCpu(a, b, [{ id: 't1', pid: 100 }], NUCLEOS)?.cpu.t1, 0);
});

test('processo que termina entre as leituras some sem afetar os demais', () => {
  const a = snap(10, [p(100, 4, 1, 1), p(200, 100, 2, 1)]);
  const b = snap(13, [p(100, 4, 1, 2.2)]);
  const r = calcularCpu(a, b, [{ id: 't1', pid: 100 }], NUCLEOS);
  assert.ok(Math.abs((r?.cpu.t1 ?? -1) - (1.2 / 3 / 4) * 100) < 1e-9);
});

test('pid reaproveitado (mesmo pid, outra criação) é um processo novo, sem herdar o CPU do antigo', () => {
  const a = snap(10, [p(100, 4, 1, 1), p(200, 100, 2, 900)]);
  const b = snap(13, [p(100, 4, 1, 1), p(200, 100, 11, 0.3)]);
  const r = calcularCpu(a, b, [{ id: 't1', pid: 100 }], NUCLEOS);
  assert.ok(Math.abs((r?.cpu.t1 ?? -1) - (0.3 / 3 / 4) * 100) < 1e-9);
});

test('filho cujo pai informado é um pid reaproveitado (pai mais novo que o filho) fica fora da árvore', () => {
  // 150 morreu; o Windows deu o pid 150 a um processo novo, que não é o pai verdadeiro do filho 200.
  const a = snap(10, [p(100, 4, 1, 1), p(200, 150, 2, 1)]);
  const b = snap(13, [p(100, 4, 1, 1), p(150, 4, 12, 3), p(200, 150, 2, 4)]);
  const r = calcularCpu(a, b, [{ id: 't1', pid: 150 }], NUCLEOS);
  // a raiz 150 existe agora, mas o filho 200 é mais velho que ela: só conta a própria 150 (nova: 3 s)
  assert.ok(Math.abs((r?.cpu.t1 ?? -1) - (3 / 3 / 4) * 100) < 1e-9);
});

test('pai que morreu deixa filhos vivos: continuam do terminal quando já eram dele', () => {
  const a = snap(10, [p(100, 4, 1, 1), p(200, 100, 2, 1), p(300, 200, 3, 1)]);
  const b = snap(13, [p(100, 4, 1, 1), p(300, 200, 3, 4)]); // 200 morreu; 300 ficou órfão
  const r1 = calcularCpu(a, b, [{ id: 't1', pid: 100 }], NUCLEOS);
  assert.equal(r1?.cpu.t1, 0, 'sem memória o órfão não é alcançável');
  const ant = calcularCpu(snap(7, [p(100, 4, 1, 1), p(200, 100, 2, 1), p(300, 200, 3, 1)]), a, [{ id: 't1', pid: 100 }], NUCLEOS);
  const r2 = calcularCpu(a, b, [{ id: 't1', pid: 100 }], NUCLEOS, ant?.membros);
  assert.ok(Math.abs((r2?.cpu.t1 ?? -1) - (3 / 3 / 4) * 100) < 1e-9);
  // e continua vindo na leitura seguinte
  const c = snap(16, [p(100, 4, 1, 1), p(300, 200, 3, 5)]);
  const r3 = calcularCpu(b, c, [{ id: 't1', pid: 100 }], NUCLEOS, r2?.membros);
  assert.ok(Math.abs((r3?.cpu.t1 ?? -1) - (1 / 3 / 4) * 100) < 1e-9);
});

test('memória de um terminal que não está mais na lista é ignorada', () => {
  const a = snap(10, [p(100, 4, 1, 1), p(200, 100, 2, 1)]);
  const b = snap(13, [p(100, 4, 1, 2), p(200, 100, 2, 3)]);
  const r = calcularCpu(a, b, [{ id: 't1', pid: 100 }], NUCLEOS)!;
  const c = calcularCpu(a, b, [{ id: 't2', pid: 999 }], NUCLEOS, r.membros);
  assert.deepEqual(c?.cpu, {}, 't2 não leva nada de t1 (e, sem a própria raiz na leitura, fica de fora)');
});

test('ciclos de pai não travam nem contam duas vezes', () => {
  const a = snap(10, [p(100, 200, 1, 1), p(200, 100, 1, 1), p(300, 300, 1, 1)]);
  const b = snap(13, [p(100, 200, 1, 2), p(200, 100, 1, 2), p(300, 300, 1, 2)]);
  const r = calcularCpu(a, b, [{ id: 't1', pid: 100 }, { id: 't3', pid: 300 }], NUCLEOS);
  assert.ok(r);
  assert.ok(Math.abs((r.cpu.t1 ?? -1) - (1 / 3 / 4) * 100) < 1e-9, 'só a raiz: o "filho" tem a mesma criação');
  assert.ok(Math.abs((r.cpu.t3 ?? -1) - (1 / 3 / 4) * 100) < 1e-9);
});

test('terminais aninhados: o processo conta uma vez só, para o terminal mais interno', () => {
  const a = snap(10, [p(100, 4, 1, 0), p(200, 100, 2, 0), p(300, 200, 3, 0), p(400, 300, 4, 0)]);
  const b = snap(13, [p(100, 4, 1, 1), p(200, 100, 2, 1), p(300, 200, 3, 1), p(400, 300, 4, 1)]);
  const r = calcularCpu(a, b, [{ id: 'fora', pid: 100 }, { id: 'dentro', pid: 300 }], NUCLEOS);
  const un = (1 / 3 / 4) * 100;
  assert.ok(Math.abs((r?.cpu.fora ?? -1) - 2 * un) < 1e-9); // 100 e 200
  assert.ok(Math.abs((r?.cpu.dentro ?? -1) - 2 * un) < 1e-9); // 300 e 400
});

test('dois terminais com o mesmo pid: o primeiro leva, o outro fica com zero', () => {
  const a = snap(10, [p(100, 4, 1, 0)]);
  const b = snap(13, [p(100, 4, 1, 1)]);
  const r = calcularCpu(a, b, [{ id: 'x', pid: 100 }, { id: 'y', pid: 100 }], NUCLEOS);
  assert.ok((r?.cpu.x ?? 0) > 0);
  assert.equal(r?.cpu.y, 0);
});

test('raiz que não está na leitura fica de fora (não é um 0 medido); com um órfão herdado dela, conta o órfão', () => {
  const r = calcularCpu(snap(10, [p(100, 4, 1, 1)]), snap(13, [p(100, 4, 1, 2)]), [{ id: 't', pid: 777 }], NUCLEOS);
  assert.deepEqual([r?.cpu, r?.membros.get('t')?.size], [{}, 0]);
  const comRam = calcularCpu(snap(10, [{ ...p(100, 4, 1, 1), ram: 5 }]), snap(13, [{ ...p(100, 4, 1, 2), ram: 5 }]),
    [{ id: 'x', pid: 100 }, { id: 't', pid: 777 }], NUCLEOS);
  assert.deepEqual(Object.keys(comRam?.ram ?? {}), ['x']);
  const antes = snap(10, [p(777, 4, 1, 1), p(800, 777, 2, 1)]);
  const herdado = calcularCpu(snap(7, [p(777, 4, 1, 1), p(800, 777, 2, 1)]), antes, [{ id: 't', pid: 777 }], NUCLEOS)!;
  const r2 = calcularCpu(antes, snap(13, [p(800, 777, 2, 2.2)]), [{ id: 't', pid: 777 }], NUCLEOS, herdado.membros);
  assert.ok(Math.abs((r2?.cpu.t ?? -1) - (1.2 / 3 / 4) * 100) < 1e-9);
});

test('relógio que volta, ou intervalo perto de zero, não dá resultado', () => {
  const a = snap(10, [p(100, 4, 1, 1)]);
  assert.equal(calcularCpu(a, snap(9, [p(100, 4, 1, 2)]), [{ id: 't', pid: 100 }], NUCLEOS), null);
  assert.equal(calcularCpu(a, snap(10, [p(100, 4, 1, 2)]), [{ id: 't', pid: 100 }], NUCLEOS), null);
  assert.equal(calcularCpu(a, snap(10.01, [p(100, 4, 1, 2)]), [{ id: 't', pid: 100 }], NUCLEOS), null);
  assert.ok(calcularCpu(a, snap(10.5, [p(100, 4, 1, 1.1)]), [{ id: 't', pid: 100 }], NUCLEOS));
});

test('hora do sistema que volta não quebra a conta', () => {
  const a = snap(10, [p(100, 4, 1, 1)]);
  const b: Snapshot = { instante: 13 * S, relogio: 500 * S, processos: [p(100, 4, 1, 2), p(200, 100, 11, 1)] };
  const r = calcularCpu(a, b, [{ id: 't', pid: 100 }], NUCLEOS);
  assert.ok(r && valido(r.cpu.t ?? NaN));
});

test('nunca NaN, negativo ou acima de 100', () => {
  const a = snap(10, [p(100, 4, 1, 50), p(200, 100, 2, 9)]);
  const b = snap(13, [p(100, 4, 1, 10), p(200, 100, 2, 9e9), p(300, 100, 12, 9e9)]); // CPU que diminui e CPU absurdo
  const r = calcularCpu(a, b, [{ id: 't', pid: 100 }], NUCLEOS);
  assert.ok(r && valido(r.cpu.t ?? NaN));
  assert.equal(r.cpu.t, 100);
  const sujo: Snapshot = { instante: 13 * S, relogio: 1013 * S, processos: [
    { pid: NaN, ppid: 1, criacao: 1, cpu: 1 }, { pid: 100, ppid: 4, criacao: NaN, cpu: 5 },
    { pid: 101, ppid: 100, criacao: 1000 * S + 2 * S, cpu: Infinity }, p(100, 4, 1, -5)] };
  const r2 = calcularCpu(a, sujo, [{ id: 't', pid: 100 }], NUCLEOS);
  // As duas entradas do pid 100 são inválidas: a raiz não está na leitura e o terminal fica de fora, em vez de um número.
  assert.ok(r2 && !Object.values(r2.cpu).some((v) => !valido(v)));
  assert.equal(r2.cpu.t, undefined);
  for (const n of [0, -3, NaN, 1.5]) {
    const r3 = calcularCpu(a, b, [{ id: 't', pid: 100 }], n);
    assert.ok(r3 && valido(r3.cpu.t ?? NaN));
  }
});
