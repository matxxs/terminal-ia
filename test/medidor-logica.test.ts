import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  medidorDaPasta, nivelCpu, nivelRam, pastasComConsumo, textoRam, type ConsumoMedido,
} from '../src/renderer/componentes/medidor-logica.ts';
import { textoCpu } from '../src/renderer/telas/cpu-logica.ts';

const MB = 1024 * 1024;
const GB = 1024 * MB;
const consumo = (o: Partial<ConsumoMedido> = {}): ConsumoMedido =>
  ({ ligada: true, indisponivel: false, cpu: {}, ram: {}, projetoDe: {}, computador: null, ...o });
const titulos = new Map([['a', 'Claude Code - Login'], ['b', 'Codex'], ['c', 'Terminal']]);

test('níveis da CPU, pelo número mostrado: normal abaixo de 30%, atenção de 30% a 59%, alto a partir de 60%', () => {
  assert.deepEqual([0, 29, 30, 59, 60, 100].map(nivelCpu), ['normal', 'normal', 'atencao', 'atencao', 'alto', 'alto']);
});

test('níveis da RAM: atenção a partir de 25% da memória do computador, alto a partir de 50%; sem o total, normal', () => {
  assert.deepEqual([0, 3.99, 4, 7.99, 8, 16].map((g) => nivelRam(g * GB, 16 * GB)), ['normal', 'normal', 'atencao', 'atencao', 'alto', 'alto']);
  assert.equal(nivelRam(15 * GB, undefined), 'normal');
  assert.equal(nivelRam(15 * GB, 0), 'normal');
});

test('RAM no formato do Brasil: MB inteiros até 999, depois GB com uma casa, e GB inteiros a partir de 100', () => {
  assert.equal(textoRam(620 * MB), '620 MB');
  assert.equal(textoRam(0), '0 MB');
  assert.equal(textoRam(0.4 * MB), '0 MB');
  assert.equal(textoRam(999.4 * MB), '999 MB');
  assert.equal(textoRam(999.6 * MB), '1,0 GB', 'arredonda para 1000 MB: passa a GB, sem "1000 MB"');
  assert.equal(textoRam(3.4 * GB), '3,4 GB');
  assert.equal(textoRam(3.46 * GB), '3,5 GB');
  assert.equal(textoRam(99.9 * GB), '99,9 GB');
  assert.equal(textoRam(99.96 * GB), '100 GB');
  assert.equal(textoRam(1536 * GB), '1536 GB', 'sem separador de milhar: cabe no mesmo lugar');
  for (const ruim of [NaN, -1, Infinity]) assert.equal(textoRam(ruim), '…');
});

test('soma por pasta: só os terminais vivos de cada pasta; a CPU nunca passa de 100%; sem valor é "não medido", não 0', () => {
  const c = consumo({ cpu: { a: 40.4, b: 21.3, c: 70, x: 5 }, ram: { a: 2 * GB, b: 1 * GB, c: 0.5 * GB }, projetoDe: { a: 1, b: 1, c: 2, d: 3 } });
  const p = pastasComConsumo(c);
  assert.deepEqual([...p.keys()], [1, 2, 3]);
  assert.deepEqual(p.get(1), { ids: ['a', 'b'], cpu: 61.7, ram: 3 * GB });
  assert.deepEqual(p.get(3), { ids: ['d'], cpu: undefined, ram: undefined });
  const cheia = pastasComConsumo(consumo({ cpu: { a: 70, b: 60 }, projetoDe: { a: 1, b: 1 } }));
  assert.equal(cheia.get(1)?.cpu, 100);
});

test('faixa da pasta: número, altura e nível; a RAM só no leitor de tela e no detalhe, com cada terminal', () => {
  const c = consumo({ cpu: { a: 40.4, b: 21.3 }, ram: { a: 2.1 * GB, b: 1.3 * GB }, projetoDe: { a: 1, b: 1 }, computador: { ramTotal: 16 * GB } });
  const m = medidorDaPasta(c, 1, titulos)!;
  assert.deepEqual({ ...m, dica: undefined }, { numero: '62%', cheio: 0.62, nivel: 'alto', leitor: 'CPU 62%, alto. RAM 3,4 GB', dica: undefined });
  assert.deepEqual(m.dica, ['CPU 62% (alto) · RAM 3,4 GB', 'Claude Code - Login: 40% · 2,1 GB', 'Codex: 21% · 1,3 GB']);
  assert.equal(medidorDaPasta(c, 2, titulos), null, 'pasta sem terminal vivo: a linha fica como hoje');
});

test('RAM em atenção ou alta: o nível só em texto ("atenção", "alto"), no leitor e no detalhe; nível da CPU pelo número arredondado', () => {
  const c = consumo({ cpu: { a: 29.6 }, ram: { a: 9 * GB }, projetoDe: { a: 1 }, computador: { ramTotal: 16 * GB } });
  const m = medidorDaPasta(c, 1, titulos)!;
  assert.deepEqual([m.numero, m.nivel, m.leitor, m.dica[0]], ['30%', 'atencao', 'CPU 30%, atenção. RAM 9,0 GB, alto', 'CPU 30% (atenção) · RAM 9,0 GB (alto)']);
  const atencao = medidorDaPasta(consumo({ cpu: { a: 3 }, ram: { a: 5 * GB }, projetoDe: { a: 1 }, computador: { ramTotal: 16 * GB } }), 1, titulos)!;
  assert.deepEqual([atencao.nivel, atencao.leitor, atencao.dica[0]], ['normal', 'CPU 3%, normal. RAM 5,0 GB, atenção', 'CPU 3% (normal) · RAM 5,0 GB (atenção)']);
});

test('faixa sem valor (antes da primeira medida, ou velho): nunca um número antigo, nem 0%', () => {
  const m = medidorDaPasta(consumo({ projetoDe: { a: 1, z: 1 } }), 1, titulos)!;
  assert.deepEqual({ ...m, dica: undefined }, { numero: '…', cheio: 0, nivel: null, leitor: 'CPU medindo. RAM medindo', dica: undefined });
  assert.deepEqual(m.dica, ['Medindo o consumo…', 'Claude Code - Login: medindo…', 'Terminal: medindo…'], 'quem ainda não tem nome aparece como Terminal');
  const so = medidorDaPasta(consumo({ cpu: { a: 8 }, projetoDe: { a: 1 } }), 1, titulos)!;
  assert.deepEqual([so.numero, so.leitor, so.dica[0]], ['8%', 'CPU 8%, normal. RAM medindo', 'CPU 8% (normal) · RAM medindo…']);
});

test('a faixa da pasta aberta é a mesma soma da barra de baixo (a de antes e a da dica do Computador), para quaisquer valores', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const terminais = ids.map((id) => ({ id, tipo: 'claude' as const, titulo: id, estado: 'ocioso' as const }));
  for (let i = 0; i < 300; i++) {
    const cpu = Object.fromEntries(ids.filter(() => Math.random() < 0.8).map((id) => [id, Math.round(Math.random() * 600) / 10]));
    const c = consumo({ cpu, projetoDe: Object.fromEntries(ids.map((id) => [id, 1])) });
    const e = { ligada: true, indisponivel: false, porTerminal: cpu };
    const m = medidorDaPasta(c, 1, new Map())!;
    const naFaixa = m.numero === '…' ? undefined : m.numero;
    const antes = /CPU (\d+)%/.exec(textoCpu(terminais, e)!.soma)?.[1];
    const naDica = /^CPU neste projeto: (\d+)%/m.exec(textoCpu(terminais, e, { cpu: 5 })!.dica)?.[1];
    assert.deepEqual([antes, naDica].map((v) => (v === undefined ? undefined : `${v}%`)), [naFaixa, naFaixa], JSON.stringify(cpu));
  }
});

test('a soma da pasta é em décimos e para em 100%: nada de 4,4999… virar 4%', () => {
  const um = (cpu: Record<string, number>): string =>
    medidorDaPasta(consumo({ cpu, projetoDe: Object.fromEntries(Object.keys(cpu).map((id) => [id, 1])) }), 1, titulos)!.numero;
  assert.deepEqual([um({ a: 0.1, b: 4.1, c: 0.3 }), um({ a: 70, b: 50 })], ['5%', '100%']);
});

test('caixa das pastas desmarcada ou medição indisponível: nenhuma faixa', () => {
  for (const o of [{ indisponivel: true }, { ligada: false }]) {
    assert.equal(medidorDaPasta(consumo({ ...o, projetoDe: { a: 1 }, cpu: { a: 5 } }), 1, new Map()), null, JSON.stringify(o));
  }
});
