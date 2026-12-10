import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  linhaComputador, medidorDaPasta, nivelCpu, nivelRam, pastasComConsumo, textoRam, type ConsumoMedido,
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

test('medidor da pasta: número, altura, nível, RAM, leitor de tela e o detalhe de cada terminal', () => {
  const c = consumo({ cpu: { a: 40.4, b: 21.3 }, ram: { a: 2.1 * GB, b: 1.3 * GB }, projetoDe: { a: 1, b: 1 }, computador: { ramTotal: 16 * GB } });
  const m = medidorDaPasta(c, 1, titulos)!;
  assert.deepEqual({ ...m, dica: undefined }, {
    numero: '62%', cheio: 0.62, nivel: 'alto', ram: 'RAM 3,4 GB', nivelRam: 'normal', leitor: 'CPU 62%, alto. RAM 3,4 GB', dica: undefined,
  });
  assert.deepEqual(m.dica, ['CPU 62% (alto) · RAM 3,4 GB', 'Claude Code - Login: 40% · 2,1 GB', 'Codex: 21% · 1,3 GB']);
  assert.equal(medidorDaPasta(c, 2, titulos), null, 'pasta sem terminal vivo: a linha fica como hoje');
});

test('medidor: RAM em atenção ou alta vai no leitor e no detalhe; nível vem do número arredondado', () => {
  const c = consumo({ cpu: { a: 29.6 }, ram: { a: 9 * GB }, projetoDe: { a: 1 }, computador: { ramTotal: 16 * GB } });
  const m = medidorDaPasta(c, 1, titulos)!;
  assert.deepEqual([m.numero, m.nivel, m.nivelRam, m.leitor, m.dica[0]], ['30%', 'atencao', 'alto', 'CPU 30%, atenção. RAM 9,0 GB, alta', 'CPU 30% (atenção) · RAM 9,0 GB (alta)']);
  const atencao = medidorDaPasta(consumo({ cpu: { a: 3 }, ram: { a: 5 * GB }, projetoDe: { a: 1 }, computador: { ramTotal: 16 * GB } }), 1, titulos)!;
  assert.deepEqual([atencao.nivel, atencao.nivelRam, atencao.leitor], ['normal', 'atencao', 'CPU 3%, normal. RAM 5,0 GB, atenção']);
});

test('medidor sem valor (antes da primeira medida, ou velho): nunca um número antigo, nem 0%', () => {
  const m = medidorDaPasta(consumo({ projetoDe: { a: 1, z: 1 } }), 1, titulos)!;
  assert.deepEqual({ ...m, dica: undefined }, {
    numero: '…', cheio: 0, nivel: null, ram: 'RAM medindo…', nivelRam: null, leitor: 'CPU medindo. RAM medindo', dica: undefined,
  });
  assert.deepEqual(m.dica, ['Medindo o consumo…', 'Claude Code - Login: medindo…', 'Terminal: medindo…'], 'quem ainda não tem nome aparece como Terminal');
  const so = medidorDaPasta(consumo({ cpu: { a: 8 }, projetoDe: { a: 1 } }), 1, titulos)!;
  assert.deepEqual([so.numero, so.ram, so.nivelRam, so.leitor], ['8%', 'RAM medindo…', null, 'CPU 8%, normal. RAM medindo']);
});

test('a soma da pasta aberta é a mesma do rodapé, para quaisquer valores', () => {
  const ids = ['a', 'b', 'c', 'd'];
  for (let i = 0; i < 300; i++) {
    const cpu = Object.fromEntries(ids.filter(() => Math.random() < 0.8).map((id) => [id, Math.round(Math.random() * 600) / 10]));
    const c = consumo({ cpu, projetoDe: Object.fromEntries(ids.map((id) => [id, 1])) });
    const rodape = textoCpu(ids.map((id) => ({ id, tipo: 'claude' as const, titulo: id, estado: 'ocioso' as const })), { ligada: true, indisponivel: false, porTerminal: cpu });
    const m = medidorDaPasta(c, 1, new Map())!;
    const doRodape = /CPU (\d+)%/.exec(rodape!.soma)?.[1];
    assert.equal(m.numero === '…' ? undefined : m.numero, doRodape === undefined ? undefined : `${doRodape}%`, JSON.stringify(cpu));
  }
});

test('linha Computador: some sem terminal vivo, com a opção desligada e com a medição indisponível; sem valor novo, diz que mede', () => {
  assert.equal(linhaComputador(consumo({ ligada: false, projetoDe: { a: 1 }, computador: { cpu: 5 } })), null);
  assert.equal(linhaComputador(consumo({ computador: { cpu: 71, ramUsada: 13.4 * GB, ramTotal: 16 * GB } })), null, 'nenhum terminal vivo');
  assert.deepEqual(linhaComputador(consumo({ projetoDe: { a: 1 }, computador: { cpu: 71.4, ramUsada: 13.44 * GB, ramTotal: 16 * GB } })), {
    rotulo: 'Computador', valor: 'CPU 71% · RAM 84%', leitor: 'Computador inteiro: CPU 71%, RAM 84%',
    dica: 'Todos os programas do computador. Memória em uso: 13,4 GB de 16,0 GB',
  });
  assert.deepEqual(linhaComputador(consumo({ projetoDe: { a: 1 } })),
    { rotulo: 'Computador', valor: 'medindo…', leitor: 'Computador inteiro: medindo', dica: 'Todos os programas do computador.' });
  assert.deepEqual(linhaComputador(consumo({ projetoDe: { a: 1 }, computador: { cpu: 7 } }))?.valor, 'CPU 7% · RAM …');
  assert.equal(linhaComputador(consumo({ indisponivel: true, projetoDe: { a: 1 } })), null, 'o rodapé é quem avisa');
  for (const o of [{ indisponivel: true }, { ligada: false }]) {
    assert.equal(medidorDaPasta(consumo({ ...o, projetoDe: { a: 1 }, cpu: { a: 5 } }), 1, new Map()), null, JSON.stringify(o));
  }
});
