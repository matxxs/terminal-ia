import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ServicoCpu } from '../src/main/cpu/servico.ts';
import type { DepsServico } from '../src/main/cpu/servico.ts';
import type { Leitor } from '../src/main/cpu/leitor-processos.ts';
import type { Processo, Raiz, Snapshot } from '../src/main/cpu/calculo.ts';
import { LEITURAS_NA_MEDIA, registrarCpu } from '../src/main/cpu/ipc-cpu.ts';
import type { JanelaCpu, WebContentsCpu } from '../src/main/cpu/ipc-cpu.ts';
import type { MedidaCpu } from '../src/shared/api.ts';

const S = 1_000_000;
const MB = 1024 * 1024;
const livre = () => new Promise<void>((r) => setImmediate(r));

/** Leituras prontas, uma por chamada; o relógio é o do próprio teste (passo() avança 3 s). */
class LeitorRoteiro implements Leitor {
  roteiro: Snapshot[];
  parou = false;
  constructor(roteiro: Snapshot[]) { this.roteiro = roteiro; }
  async ler(): Promise<Snapshot> { const s = this.roteiro.shift(); if (!s) throw new Error('acabou'); return s; }
  parar(): void { this.parou = true; }
}

/** Leitura em `seg` segundos: o processo ocioso (pid 0), a raiz 100 (terminal a) e a raiz 200 (terminal b), com CPU e RAM. */
function leitura(seg: number, o: { ocioso: number; a: number; b: number; ramA: number; ramB: number }): Snapshot {
  const p = (pid: number, cpuSeg: number, ramMb: number): Processo => ({ pid, ppid: 4, criacao: 1, cpu: cpuSeg * S, ram: ramMb * MB });
  return { instante: seg * S, relogio: 1000 * S + seg * S,
    processos: [{ pid: 0, ppid: 0, criacao: 0, cpu: o.ocioso * S, ram: 0 }, p(100, o.a, o.ramA), p(200, o.b, o.ramB)] };
}

function montar(roteiro: Snapshot[], extra: Partial<DepsServico> = {}) {
  const fila: Array<{ fn: () => void }> = [];
  const medidas: MedidaCpu[] = [];
  const leitores: LeitorRoteiro[] = [];
  const estado = { terminais: [{ id: 'a', pid: 100, projeto: 1 }, { id: 'b', pid: 200, projeto: 2 }] as Raiz[], visivel: true };
  const servico = new ServicoCpu({
    criarLeitor: () => { const l = new LeitorRoteiro(roteiro); leitores.push(l); return l; },
    terminais: () => estado.terminais, janelaVisivel: () => estado.visivel, aoMedir: (m) => medidas.push(m), nucleos: 4,
    agendar: (fn) => { const x = { fn }; fila.push(x); return () => { const i = fila.indexOf(x); if (i >= 0) fila.splice(i, 1); }; },
    ...extra,
  });
  const passo = async (): Promise<void> => { const x = fila.shift(); x?.fn(); await livre(); await livre(); };
  return { servico, medidas, estado, passo, leitores };
}

test('a medida traz, além da CPU, a RAM de cada terminal, a pasta de cada um e o computador inteiro', async () => {
  // 3 s × 4 núcleos = 12 s. a: 1,2 s (10%); b: 0,6 s (5%); parado: 9,6 s (computador 20%).
  const c = montar([leitura(10, { ocioso: 100, a: 1, b: 1, ramA: 300, ramB: 50 }), leitura(13, { ocioso: 109.6, a: 2.2, b: 1.6, ramA: 310, ramB: 52 })],
    { memoria: () => ({ total: 16_000 * MB, livre: 4_000 * MB }) });
  c.servico.ligar(true);
  await c.passo(); await c.passo();
  assert.deepEqual(c.medidas, [{
    disponivel: true, porTerminal: { a: 10, b: 5 }, ramPorTerminal: { a: 310 * MB, b: 52 * MB }, projetoPorTerminal: { a: 1, b: 2 },
    computador: { cpu: 20, ramUsada: 12_000 * MB, ramTotal: 16_000 * MB },
  }]);
});

test('sem o que medir, a medida não inventa: sem pasta, sem RAM na leitura e sem processo ocioso ela fica como era', async () => {
  const sem = (seg: number, cpu: number): Snapshot => ({ instante: seg * S, relogio: 1000 * S + seg * S, processos: [{ pid: 100, ppid: 4, criacao: 1, cpu: cpu * S }] });
  const c = montar([sem(10, 1), sem(13, 2.2)]);
  c.estado.terminais = [{ id: 'a', pid: 100 }];
  c.servico.ligar(true);
  await c.passo(); await c.passo();
  assert.deepEqual(c.medidas, [{ disponivel: true, porTerminal: { a: 10 } }]);
  const m = montar([sem(10, 1), sem(13, 2.2)], { memoria: () => { throw new Error('sem memória'); } });
  m.estado.terminais = [{ id: 'a', pid: 100, projeto: 7 }];
  m.servico.ligar(true);
  await m.passo(); await m.passo();
  assert.deepEqual(m.medidas, [{ disponivel: true, porTerminal: { a: 10 }, projetoPorTerminal: { a: 7 } }]);
});

test('números que não pulam: com a média de 3 leituras, CPU e RAM acompanham as últimas; pausar esquece o passado', async () => {
  const roteiro: Snapshot[] = [];
  const cpus = [0, 1.2, 1.2, 4.8, 4.8, 4.8]; // a: 10%, 10%, 40%, 40%, 40% do computador
  let acumulado = 0;
  cpus.forEach((d, i) => { acumulado += d; roteiro.push(leitura(10 + 3 * i, { ocioso: 100 + i * 6, a: acumulado, b: 0, ramA: 100 * (i + 1), ramB: 1 })); });
  const c = montar(roteiro, { leiturasNaMedia: 3 });
  c.servico.ligar(true);
  for (let i = 0; i < 6; i++) await c.passo();
  const cpuA = c.medidas.map((m) => (m.disponivel ? m.porTerminal.a : NaN));
  assert.deepEqual(cpuA, [10, 10, 20, 30, 40]);
  const ramA = c.medidas.map((m) => (m.disponivel ? m.ramPorTerminal!.a! / MB : NaN));
  assert.deepEqual(ramA, [200, 250, 300, 400, 500]);
  assert.deepEqual(c.medidas.map((m) => (m.disponivel ? m.computador?.cpu : NaN)), [50, 50, 50, 50, 50]);
  // A janela some e volta: o primeiro valor novo não carrega a média de antes.
  c.estado.visivel = false;
  c.servico.reavaliar();
  c.estado.visivel = true;
  roteiro.push(leitura(100, { ocioso: 200, a: 0, b: 0, ramA: 50, ramB: 1 }), leitura(103, { ocioso: 206, a: 0, b: 0, ramA: 50, ramB: 1 }));
  c.servico.reavaliar();
  for (let i = 0; i < 10 && c.medidas.length < 6; i++) await c.passo();
  assert.deepEqual([c.medidas[5]!.disponivel && c.medidas[5]!.porTerminal.a, c.medidas[5]!.disponivel && c.medidas[5]!.ramPorTerminal!.a], [0, 50 * MB]);
});

test('o computador também vai pela média das últimas leituras (CPU e memória em uso), não pelo valor de uma só', async () => {
  // Parado em cada intervalo de 12 s de CPU: 9,6 s, 6 s e 2,4 s, ou seja, 20%, 50% e 80% de uso.
  const ociosos = [100, 109.6, 115.6, 118];
  const roteiro = ociosos.map((o, i) => leitura(10 + 3 * i, { ocioso: o, a: 1, b: 1, ramA: 1, ramB: 1 }));
  const livres = [12_000, 8_000, 4_000];
  const c = montar(roteiro, { leiturasNaMedia: 3, memoria: () => ({ total: 16_000 * MB, livre: (livres.shift() ?? 0) * MB }) });
  c.servico.ligar(true);
  for (let i = 0; i < 4; i++) await c.passo();
  assert.deepEqual(c.medidas.map((m) => (m.disponivel ? [m.computador?.cpu, m.computador!.ramUsada! / MB] : null)),
    [[20, 4_000], [35, 6_000], [50, 8_000]]);
});

test('raiz que não aparece na leitura fica de fora da medida (nunca um 0 medido, nem na média): a tela diz "medindo…"', async () => {
  const roteiro = [10, 13, 16].map((s, i) => leitura(s, { ocioso: 100 + 6 * i, a: 1 + 1.2 * i, b: 1, ramA: 300, ramB: 50 }));
  const c = montar(roteiro, { leiturasNaMedia: 3 });
  c.estado.terminais = [{ id: 'a', pid: 100, projeto: 1 }, { id: 'novo', pid: 999, projeto: 3 }];
  c.servico.ligar(true);
  await c.passo(); await c.passo();
  c.estado.terminais = [{ id: 'a', pid: 100, projeto: 1 }, { id: 'novo', pid: 200, projeto: 3 }]; // agora aparece (o pid 200)
  await c.passo();
  const [m1, m2] = c.medidas;
  assert.deepEqual(m1, {
    disponivel: true, porTerminal: { a: 10 }, ramPorTerminal: { a: 300 * MB }, projetoPorTerminal: { a: 1, novo: 3 }, computador: { cpu: 50 },
  }, 'sem valor do novo, mas com a pasta dele');
  assert.deepEqual(m2?.disponivel && m2.porTerminal, { a: 10, novo: 0 }, 'a primeira leitura com ele: 0 de verdade, sem um 0 antigo na média');
});

test('sem terminal vivo: uma medida vazia, uma vez só, e o auxiliar para (antes, a tela ficava com os números de quem saiu)', async () => {
  const roteiro = [10, 13].map((s, i) => leitura(s, { ocioso: 100 + 6 * i, a: 1 + 1.2 * i, b: 1, ramA: 300, ramB: 50 }));
  const c = montar(roteiro);
  c.servico.ligar(true);
  await c.passo(); await c.passo();
  assert.equal(c.medidas.length, 1);
  c.estado.terminais = [];
  for (let i = 0; i < 3; i++) await c.passo();
  assert.deepEqual(c.medidas.slice(1), [{ disponivel: true, porTerminal: {} }]);
  assert.equal(c.leitores[0]!.parou, true);
  // Nunca mediu nada: sem terminal, não manda nada. Com a janela oculta quando o último sai, manda do mesmo jeito.
  const nada = montar([]);
  nada.estado.terminais = [];
  nada.servico.ligar(true);
  for (let i = 0; i < 3; i++) await nada.passo();
  assert.deepEqual(nada.medidas, []);
  const oculta = montar([10, 13].map((s, i) => leitura(s, { ocioso: 100 + 6 * i, a: 1, b: 1, ramA: 1, ramB: 1 })));
  oculta.servico.ligar(true);
  await oculta.passo(); await oculta.passo();
  oculta.estado.visivel = false;
  await oculta.passo();
  assert.equal(oculta.medidas.length, 1, 'só oculta: nada de medida vazia (a tela esquece sozinha)');
  oculta.estado.terminais = [];
  await oculta.passo();
  assert.deepEqual(oculta.medidas.slice(1), [{ disponivel: true, porTerminal: {} }]);
});

class WcFalso extends EventEmitter {
  enviados: unknown[][] = [];
  isDestroyed() { return false; }
  send(canal: string, ...a: unknown[]) { this.enviados.push([canal, ...a]); }
}

test('main: cada terminal vai com a pasta dele (perguntada uma vez enquanto vive), a memória do computador e a média de 3 leituras', () => {
  let deps: DepsServico | null = null;
  const perguntas: string[] = [];
  const vivos = [{ id: 't1', pid: 5 }, { id: 't2', pid: 6 }, { id: 'sem-pasta', pid: 7 }];
  const wc = new WcFalso();
  const janela: JanelaCpu = { webContents: wc as unknown as WebContentsCpu, isDestroyed: () => false, isVisible: () => true, isMinimized: () => false };
  registrarCpu({
    ipcMain: { handle: () => {} }, gerenciador: { processos: () => vivos }, janela: () => janela,
    projetoDe: (id) => { perguntas.push(id); return id === 't1' ? 1 : id === 't2' ? 2 : null; },
    memoria: () => ({ total: 8 * 1024 * MB, livre: 2 * 1024 * MB }),
    fabricarServico: (d) => { deps = d; return { ligar: () => {}, parar: () => {} }; },
  });
  const d = deps as unknown as DepsServico;
  assert.deepEqual(d.terminais(), [{ id: 't1', pid: 5, projeto: 1 }, { id: 't2', pid: 6, projeto: 2 }, { id: 'sem-pasta', pid: 7 }]);
  assert.deepEqual(d.terminais(), [{ id: 't1', pid: 5, projeto: 1 }, { id: 't2', pid: 6, projeto: 2 }, { id: 'sem-pasta', pid: 7 }]);
  assert.deepEqual(perguntas, ['t1', 't2', 'sem-pasta', 'sem-pasta'], 'a pasta de um terminal não muda: só pergunta de novo quem não tinha');
  vivos.splice(0, 1);
  d.terminais();
  vivos.push({ id: 't1', pid: 9 });
  d.terminais();
  assert.equal(perguntas.filter((x) => x === 't1').length, 2, 'quem saiu da lista é esquecido');
  assert.deepEqual(d.memoria?.(), { total: 8 * 1024 * MB, livre: 2 * 1024 * MB });
  assert.equal(d.leiturasNaMedia, LEITURAS_NA_MEDIA);
  assert.equal(LEITURAS_NA_MEDIA, 3);
});

test('main: pasta que não dá para saber (erro ou valor que não é número inteiro) deixa o terminal sem pasta, e é perguntada de novo', () => {
  let deps: DepsServico | null = null;
  const respostas: unknown[] = [];
  registrarCpu({
    ipcMain: { handle: () => {} }, gerenciador: { processos: () => [{ id: 't', pid: 5 }] }, janela: () => null,
    projetoDe: () => {
      const r = respostas.shift();
      if (r instanceof Error) throw r;
      return r as number;
    },
    fabricarServico: (d) => { deps = d; return { ligar: () => {}, parar: () => {} }; },
  });
  const d = deps as unknown as DepsServico;
  for (const r of [new Error('banco fechado'), undefined, 1.5, NaN, '1', null]) {
    respostas.push(r);
    assert.deepEqual(d.terminais(), [{ id: 't', pid: 5 }], String(r));
  }
  respostas.push(0);
  assert.deepEqual(d.terminais(), [{ id: 't', pid: 5, projeto: 0 }]);
  assert.deepEqual(d.terminais(), [{ id: 't', pid: 5, projeto: 0 }]);
});

test('main: sem projetoDe a lista de terminais é a de sempre, e a memória padrão vem do Windows', () => {
  let deps: DepsServico | null = null;
  registrarCpu({ ipcMain: { handle: () => {} }, gerenciador: { processos: () => [{ id: 't', pid: 5 }] }, janela: () => null,
    fabricarServico: (d) => { deps = d; return { ligar: () => {}, parar: () => {} }; } });
  const d = deps as unknown as DepsServico;
  assert.deepEqual(d.terminais(), [{ id: 't', pid: 5 }]);
  const m = d.memoria?.();
  assert.ok(m && m.total > 0 && m.livre >= 0 && m.livre <= m.total);
});
