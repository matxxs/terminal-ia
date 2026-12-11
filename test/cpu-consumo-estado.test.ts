import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarCpu } from '../src/renderer/cpu-estado.ts';
import type { MedidaCpu, Resp } from '../src/shared/api.ts';
import type { Evento } from '../src/shared/eventos.ts';

const GB = 1024 ** 3;

function montar() {
  const ouvintes: ((m: MedidaCpu) => void)[] = [];
  const eventos: ((e: Evento) => void)[] = [];
  const timers = new Map<number, () => void>();
  let n = 0;
  const ok = async (): Promise<Resp<null>> => ({ ok: true, dados: null });
  const cpu = criarCpu({
    api: () => ({
      config: { obter: async () => true as never, salvar: ok },
      cpu: { ligar: ok, aoMedir: (cb) => { ouvintes.push(cb); return () => {}; } },
      aoEvento: (cb) => { eventos.push(cb); return () => {}; },
    }),
    agendar: (fn) => { const id = ++n; timers.set(id, fn); return () => { timers.delete(id); }; },
  });
  let mudancas = 0;
  cpu.aoMudar(() => { mudancas++; });
  return {
    cpu, mudancas: () => mudancas,
    medir: (m: MedidaCpu) => { for (const cb of ouvintes) cb(m); },
    evento: (e: Evento) => { for (const cb of eventos) cb(e); },
    passarTempo: () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } },
  };
}

const MEDIDA: MedidaCpu = {
  disponivel: true, porTerminal: { a: 40, b: 2 }, ramPorTerminal: { a: 2 * GB, b: GB }, projetoPorTerminal: { a: 1, b: 2 },
  computador: { cpu: 71, ramUsada: 12 * GB, ramTotal: 16 * GB },
};

test('consumo: a medida inteira, com a pasta de cada terminal; o estado do rodapé continua o mesmo', async () => {
  const c = montar();
  await c.cpu.iniciar();
  // Antes da primeira medida: o computador sendo medido (vazio), não "sem computador" (null).
  assert.deepEqual(c.cpu.consumo(), { ligada: true, indisponivel: false, cpu: {}, ram: {}, projetoDe: {}, computador: {} });
  c.medir(MEDIDA);
  assert.deepEqual(c.cpu.estado(), { ligada: true, indisponivel: false, porTerminal: { a: 40, b: 2 } });
  assert.deepEqual(c.cpu.consumo(), {
    ligada: true, indisponivel: false, cpu: { a: 40, b: 2 }, ram: { a: 2 * GB, b: GB }, projetoDe: { a: 1, b: 2 },
    computador: { cpu: 71, ramUsada: 12 * GB, ramTotal: 16 * GB },
  });
  c.medir({ disponivel: true, porTerminal: { a: 5 } }); // medida sem o resto (main antigo): nada inventado
  assert.deepEqual(c.cpu.consumo(), { ligada: true, indisponivel: false, cpu: { a: 5 }, ram: {}, projetoDe: {}, computador: null });
});

test('valor velho ou janela escondida: os números saem, as pastas com terminal vivo ficam (a linha não muda de altura)', async () => {
  const c = montar();
  await c.cpu.iniciar();
  c.medir(MEDIDA);
  c.passarTempo();
  assert.deepEqual(c.cpu.consumo(), { ligada: true, indisponivel: false, cpu: {}, ram: {}, projetoDe: { a: 1, b: 2 }, computador: {} });
  c.medir(MEDIDA);
  c.cpu.esquecer();
  assert.deepEqual(c.cpu.consumo().projetoDe, { a: 1, b: 2 });
  assert.deepEqual(c.cpu.consumo().cpu, {});
});

test('desligar as duas caixas, ou a medição indisponível, esquece tudo', async () => {
  const c = montar();
  await c.cpu.iniciar();
  c.medir(MEDIDA);
  await c.cpu.definir(false);
  await c.cpu.definirPastas(false);
  assert.deepEqual(c.cpu.consumo(), { ligada: false, indisponivel: false, cpu: {}, ram: {}, projetoDe: {}, computador: null });
  await c.cpu.definirPastas(true);
  await c.cpu.definir(true);
  c.medir(MEDIDA);
  c.medir({ disponivel: false });
  assert.deepEqual(c.cpu.consumo(), { ligada: true, indisponivel: true, cpu: {}, ram: {}, projetoDe: {}, computador: null });
});

test('terminal que terminou sai da pasta na hora, e uma medida atrasada não o traz de volta', async () => {
  const c = montar();
  await c.cpu.iniciar();
  c.medir(MEDIDA);
  const antes = c.mudancas();
  c.evento({ tipo: 'terminal.estado', terminalId: 'b', estado: 'ocupado', ts: 1 });
  assert.equal(c.mudancas(), antes, 'outro estado não mexe');
  c.evento({ tipo: 'terminal.estado', terminalId: 'b', estado: 'encerrado', ts: 2 });
  assert.deepEqual([c.cpu.consumo().projetoDe, c.mudancas()], [{ a: 1 }, antes + 1]);
  assert.deepEqual(c.cpu.consumo().cpu, { a: 40, b: 2 }, 'o rodapé já tira o encerrado pela aba');
  c.medir(MEDIDA);
  assert.deepEqual(c.cpu.consumo().projetoDe, { a: 1 });
  c.evento({ tipo: 'terminal.estado', terminalId: 'a', estado: 'indisponivel', ts: 3 });
  assert.deepEqual(c.cpu.consumo().projetoDe, {});
});

test('pasta removida do app: os terminais dela saem da pasta na hora, sem evento nenhum, e uma medida atrasada não os traz de volta', async () => {
  const c = montar();
  await c.cpu.iniciar();
  c.medir(MEDIDA);
  const antes = c.mudancas();
  c.cpu.esquecerTerminais(['x']); // nenhum deles na medida: nada muda
  assert.equal(c.mudancas(), antes);
  c.cpu.esquecerTerminais(['b', 'x']);
  assert.deepEqual([c.cpu.consumo().projetoDe, c.mudancas()], [{ a: 1 }, antes + 1]);
  c.medir(MEDIDA);
  assert.deepEqual(c.cpu.consumo().projetoDe, { a: 1 });
});

test('medida com números estranhos: o que não é número fica de fora', async () => {
  const c = montar();
  await c.cpu.iniciar();
  c.medir({ disponivel: true, porTerminal: { a: 1 }, ramPorTerminal: { a: NaN, b: -1, c: 5 }, projetoPorTerminal: { a: 1.5, b: 2, c: Infinity },
    computador: { cpu: NaN, ramUsada: 3, ramTotal: 0 } } as MedidaCpu);
  assert.deepEqual(c.cpu.consumo(), { ligada: true, indisponivel: false, cpu: { a: 1 }, ram: { c: 5 }, projetoDe: { b: 2 }, computador: { ramUsada: 3 } });
});
