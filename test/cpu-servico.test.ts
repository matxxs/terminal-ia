import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ServicoCpu } from '../src/main/cpu/servico.ts';
import type { Leitor } from '../src/main/cpu/leitor-processos.ts';
import type { Snapshot, Raiz } from '../src/main/cpu/calculo.ts';
import type { MedidaCpu } from '../src/shared/api.ts';

const S = 1_000_000;
const livre = () => new Promise<void>((r) => setImmediate(r));

/** Relógio de mentira: agendar() guarda, avancar() dispara na ordem, esperando as promessas entre um disparo e outro. */
class RelogioFalso {
  agora = 0;
  private fila: Array<{ t: number; fn: () => void; id: number }> = [];
  private ids = 0;
  agendar = (fn: () => void, ms: number): (() => void) => {
    const id = ++this.ids;
    this.fila.push({ t: this.agora + ms, fn, id });
    return () => { this.fila = this.fila.filter((x) => x.id !== id); };
  };
  pendentes(): number { return this.fila.length; }
  async avancar(ms: number): Promise<void> {
    const alvo = this.agora + ms;
    await livre();
    for (;;) {
      const proximo = this.fila.filter((x) => x.t <= alvo).sort((a, b) => a.t - b.t || a.id - b.id)[0];
      if (!proximo) break;
      this.fila = this.fila.filter((x) => x !== proximo);
      this.agora = proximo.t;
      proximo.fn();
      await livre(); await livre();
    }
    this.agora = alvo;
    await livre();
  }
}

/** Processo 100 gasta 0,5 núcleo o tempo todo: com 4 núcleos, 12,5 % do computador. */
function snapshotEm(agoraMs: number, extra: object = {}): Snapshot {
  return { instante: agoraMs * 1000, relogio: 1000 * S + agoraMs * 1000,
    processos: [{ pid: 100, ppid: 4, criacao: 1000 * S - 5 * S, cpu: agoraMs * 500 }], ...extra };
}

class LeitorFalso implements Leitor {
  lendo = 0;
  maxSimultaneas = 0;
  leituras = 0;
  parou = false;
  /** Se definido, resolve com isto; senão fica pendente até `liberar`. */
  roteiro: Array<'ok' | 'erro' | 'pendente' | Snapshot> = [];
  pendentes: Array<{ ok: (s: Snapshot) => void; ruim: (e: Error) => void }> = [];
  private relogio: RelogioFalso;
  constructor(relogio: RelogioFalso) { this.relogio = relogio; }
  ler(): Promise<Snapshot> {
    this.leituras++;
    this.lendo++;
    this.maxSimultaneas = Math.max(this.maxSimultaneas, this.lendo);
    const passo = this.roteiro.shift() ?? 'ok';
    return new Promise<Snapshot>((ok, ruim) => {
      const fim = <T>(f: (v: T) => void) => (v: T) => { this.lendo--; f(v); };
      if (passo === 'ok') fim(ok)(snapshotEm(this.relogio.agora));
      else if (passo === 'erro') fim(ruim)(new Error('falhou'));
      else if (passo === 'pendente') this.pendentes.push({ ok: fim(ok), ruim: fim(ruim) });
      else fim(ok)(passo);
    });
  }
  parar(): void { this.parou = true; }
}

interface Cenario {
  relogio: RelogioFalso;
  leitores: LeitorFalso[];
  medidas: MedidaCpu[];
  servico: ServicoCpu;
  estado: { terminais: Raiz[]; visivel: boolean };
  roteiroProximo: Array<'ok' | 'erro' | 'pendente' | Snapshot>;
}

function montar(): Cenario {
  const relogio = new RelogioFalso();
  const leitores: LeitorFalso[] = [];
  const medidas: MedidaCpu[] = [];
  const estado = { terminais: [{ id: 'a', pid: 100 }] as Raiz[], visivel: true };
  const c = { roteiroProximo: [] as Cenario['roteiroProximo'] } as Cenario;
  const servico = new ServicoCpu({
    criarLeitor: () => { const l = new LeitorFalso(relogio); l.roteiro = [...c.roteiroProximo]; c.roteiroProximo.length = 0; leitores.push(l); return l; },
    terminais: () => estado.terminais,
    janelaVisivel: () => estado.visivel,
    aoMedir: (m) => medidas.push(m),
    nucleos: 4,
    agendar: relogio.agendar,
  });
  Object.assign(c, { relogio, leitores, medidas, servico, estado });
  return c;
}

const ultimo = (c: Cenario) => c.leitores[c.leitores.length - 1]!;

test('desligado: nada é criado nem agendado', async () => {
  const c = montar();
  await c.relogio.avancar(60_000);
  assert.equal(c.leitores.length, 0);
  assert.equal(c.relogio.pendentes(), 0);
  c.servico.ligar(false);
  assert.equal(c.relogio.pendentes(), 0);
});

test('ligado: lê a cada 3 s e o primeiro valor vem na segunda leitura', async () => {
  const c = montar();
  c.servico.ligar(true);
  await c.relogio.avancar(0);
  assert.equal(c.leitores.length, 1);
  assert.equal(ultimo(c).leituras, 1);
  assert.deepEqual(c.medidas, []);
  await c.relogio.avancar(2999);
  assert.equal(ultimo(c).leituras, 1);
  await c.relogio.avancar(1);
  assert.equal(ultimo(c).leituras, 2);
  assert.deepEqual(c.medidas, [{ disponivel: true, porTerminal: { a: 12.5 } }]);
  await c.relogio.avancar(3000);
  assert.equal(c.medidas.length, 2);
  assert.equal(ultimo(c).leituras, 3);
  assert.equal(c.leitores.length, 1, 'o mesmo auxiliar serve todas as leituras');
});

test('sem terminal vivo o auxiliar não existe; ao surgir um terminal volta, e o valor só vem na segunda leitura', async () => {
  const c = montar();
  c.estado.terminais = [];
  c.servico.ligar(true);
  await c.relogio.avancar(10_000);
  assert.equal(c.leitores.length, 0);
  c.estado.terminais = [{ id: 'a', pid: 100 }];
  await c.relogio.avancar(3000);
  assert.equal(c.leitores.length, 1);
  assert.equal(c.medidas.length, 0);
  await c.relogio.avancar(3000);
  assert.equal(c.medidas.length, 1);
  c.estado.terminais = [];
  await c.relogio.avancar(3000);
  assert.ok(ultimo(c).parou, 'sem terminais o auxiliar é encerrado');
  const lidas = ultimo(c).leituras;
  await c.relogio.avancar(30_000);
  assert.equal(ultimo(c).leituras, lidas);
  c.estado.terminais = [{ id: 'a', pid: 100 }];
  await c.relogio.avancar(3000);
  assert.equal(c.leitores.length, 2, 'novo auxiliar');
  const antes = c.medidas.length;
  await c.relogio.avancar(0);
  assert.equal(c.medidas.length, antes, 'a leitura que sobrou de antes não vale: precisa de duas novas');
  await c.relogio.avancar(3000);
  assert.equal(c.medidas.length, antes + 1);
});

test('janela oculta ou minimizada para o auxiliar; visível de novo, retoma', async () => {
  const c = montar();
  c.servico.ligar(true);
  await c.relogio.avancar(6000);
  const primeiro = ultimo(c);
  c.estado.visivel = false;
  await c.relogio.avancar(3000);
  assert.ok(primeiro.parou);
  const lidas = primeiro.leituras;
  await c.relogio.avancar(30_000);
  assert.equal(primeiro.leituras, lidas);
  c.estado.visivel = true;
  await c.relogio.avancar(3000);
  assert.equal(c.leitores.length, 2);
});

test('ligar(false) encerra o auxiliar e silencia tudo; reavaliar() reage na hora', async () => {
  const c = montar();
  c.servico.ligar(true);
  await c.relogio.avancar(3000);
  c.servico.ligar(false);
  assert.ok(ultimo(c).parou);
  assert.equal(c.relogio.pendentes(), 0);
  const n = c.medidas.length;
  await c.relogio.avancar(30_000);
  assert.equal(c.medidas.length, n);
  c.servico.ligar(true);
  c.estado.visivel = false;
  c.servico.reavaliar();
  await c.relogio.avancar(0);
  assert.equal(c.leitores.length, 1, 'não cria auxiliar novo: a janela está oculta');
});

test('nunca há duas leituras ao mesmo tempo: uma lenta segura o relógio', async () => {
  const c = montar();
  c.roteiroProximo = ['pendente'];
  c.servico.ligar(true);
  await c.relogio.avancar(20_000);
  const l = ultimo(c);
  assert.equal(l.leituras, 1);
  assert.equal(l.maxSimultaneas, 1);
  l.pendentes[0]!.ok(snapshotEm(c.relogio.agora));
  await c.relogio.avancar(3000);
  assert.equal(l.leituras, 2);
  assert.equal(l.maxSimultaneas, 1);
});

test('leitura que termina depois de a janela ser ocultada é descartada', async () => {
  const c = montar();
  c.roteiroProximo = ['ok', 'pendente'];
  c.servico.ligar(true);
  await c.relogio.avancar(3000);
  const l = ultimo(c);
  c.estado.visivel = false;
  c.servico.reavaliar();
  l.pendentes[0]!.ok(snapshotEm(c.relogio.agora));
  await c.relogio.avancar(30_000);
  assert.deepEqual(c.medidas, []);
  assert.ok(l.parou);
});

test('indisponível: depois de falhas em todas as tentativas avisa uma vez e para de vez', async () => {
  const relogio = new RelogioFalso();
  const quando: number[] = [];
  const medidas: MedidaCpu[] = [];
  let criados = 0;
  const s = new ServicoCpu({
    criarLeitor: () => { criados++; quando.push(relogio.agora); const l = new LeitorFalso(relogio); l.roteiro = ['erro']; return l; },
    terminais: () => [{ id: 'a', pid: 100 }], janelaVisivel: () => true, aoMedir: (m) => medidas.push(m), nucleos: 4, agendar: relogio.agendar,
  });
  s.ligar(true);
  await relogio.avancar(60_000);
  assert.deepEqual(quando, [0, 1000, 4000, 13_000], 'atrasos de 1 s, 3 s e 9 s');
  assert.equal(criados, 4);
  assert.deepEqual(medidas, [{ disponivel: false }]);
  assert.equal(relogio.pendentes(), 0, 'nenhum timer sobra');
  await relogio.avancar(600_000);
  assert.equal(criados, 4);
  // Desligar e ligar de novo é o que reabre a tentativa.
  s.ligar(false);
  s.ligar(true);
  await relogio.avancar(0);
  assert.equal(criados, 5);
  s.parar();
});

test('uma falha isolada não vira "indisponível": o contador zera com leituras boas', async () => {
  const c = montar();
  c.roteiroProximo = ['erro'];
  c.servico.ligar(true);
  await c.relogio.avancar(1000);
  assert.equal(c.leitores.length, 2);
  await c.relogio.avancar(3000);
  assert.equal(c.medidas.length, 1);
  assert.equal(c.medidas[0]?.disponivel, true);
});

test('criar o leitor que lança conta como falha e não derruba nada', async () => {
  const relogio = new RelogioFalso();
  const medidas: MedidaCpu[] = [];
  let n = 0;
  const s = new ServicoCpu({
    criarLeitor: () => { n++; throw new Error('sem auxiliar'); },
    terminais: () => [{ id: 'a', pid: 100 }], janelaVisivel: () => true, aoMedir: (m) => medidas.push(m), nucleos: 4, agendar: relogio.agendar,
  });
  s.ligar(true);
  await relogio.avancar(60_000);
  assert.equal(n, 4);
  assert.deepEqual(medidas, [{ disponivel: false }]);
});

test('relógio do auxiliar que volta ou leituras coladas não geram valor, e o serviço segue', async () => {
  const c = montar();
  c.roteiroProximo = [snapshotEm(10_000), snapshotEm(10_010), snapshotEm(9_000), snapshotEm(16_000)];
  c.servico.ligar(true);
  await c.relogio.avancar(0);
  await c.relogio.avancar(3000); // 10 000 -> 10 010: perto de zero
  await c.relogio.avancar(3000); // 10 000 -> 9 000: voltou
  assert.deepEqual(c.medidas, []);
  await c.relogio.avancar(3000); // 9 000 -> 16 000
  assert.equal(c.medidas.length, 1);
  const m: MedidaCpu | undefined = (c.medidas as MedidaCpu[])[0];
  assert.ok(m && 'porTerminal' in m);
  assert.ok(Number.isFinite(m.porTerminal.a));
});

test('callback que lança não derruba o serviço', async () => {
  const relogio = new RelogioFalso();
  let n = 0;
  const s = new ServicoCpu({
    criarLeitor: () => new LeitorFalso(relogio), terminais: () => [{ id: 'a', pid: 100 }], janelaVisivel: () => true,
    aoMedir: () => { n++; throw new Error('janela fechando'); }, nucleos: 4, agendar: relogio.agendar,
  });
  s.ligar(true);
  await relogio.avancar(12_000);
  assert.ok(n >= 3);
  s.parar();
});

test('parar() encerra o auxiliar, cancela os timers e impede qualquer retomada', async () => {
  const c = montar();
  c.servico.ligar(true);
  await c.relogio.avancar(6000);
  c.servico.parar();
  assert.ok(ultimo(c).parou);
  assert.equal(c.relogio.pendentes(), 0);
  c.servico.ligar(true);
  c.servico.reavaliar();
  await c.relogio.avancar(60_000);
  assert.equal(c.leitores.length, 1);
  assert.equal(c.relogio.pendentes(), 0);
});

function montarComRoteiros(roteiros: Array<Array<'ok' | 'erro' | 'pendente'>>) {
  const relogio = new RelogioFalso();
  const medidas: MedidaCpu[] = [];
  const leitores: LeitorFalso[] = [];
  const s = new ServicoCpu({
    criarLeitor: () => { const l = new LeitorFalso(relogio); l.roteiro = [...(roteiros[leitores.length] ?? [])]; leitores.push(l); return l; },
    terminais: () => [{ id: 'a', pid: 100 }], janelaVisivel: () => true, aoMedir: (m) => medidas.push(m), nucleos: 4, agendar: relogio.agendar,
  });
  return { relogio, medidas, leitores, s };
}

test('auxiliar que responde uma vez e morre não reinicia para sempre: acaba em "indisponível"', async () => {
  const { relogio, medidas, leitores, s } = montarComRoteiros(Array.from({ length: 50 }, () => ['ok', 'erro'] as Array<'ok' | 'erro'>));
  s.ligar(true);
  await relogio.avancar(3_600_000);
  assert.equal(leitores.length, 4, 'a primeira tentativa e as três com atraso');
  assert.deepEqual(medidas, [{ disponivel: false }]);
  assert.equal(relogio.pendentes(), 0);
});

test('o contador de falhas só zera depois de uma sequência de valores', async () => {
  // 3 falhas, um leitor que dá 11 valores seguidos e cai, 2 falhas, depois leitor bom: nunca chega a "indisponível".
  const { relogio, medidas, s } = montarComRoteiros([['erro'], ['erro'], ['erro'], [...Array.from({ length: 12 }, () => 'ok' as const), 'erro'], ['erro'], ['erro']]);
  s.ligar(true);
  await relogio.avancar(120_000);
  assert.ok(!medidas.some((m) => !m.disponivel), 'sem indisponível');
  assert.ok(medidas.filter((m) => m.disponivel).length > 5);
  s.parar();
});

test('uma leitura atrasada que chega depois de desligar não deixa timer nem valor', async () => {
  const { relogio, medidas, leitores, s } = montarComRoteiros([['ok', 'pendente']]);
  s.ligar(true);
  await relogio.avancar(3000);
  const l = leitores[0]!;
  s.ligar(false);
  l.pendentes[0]!.ok(snapshotEm(relogio.agora));
  await livre();
  assert.equal(relogio.pendentes(), 0, 'a leitura atrasada não agenda nada');
  await relogio.avancar(60_000);
  assert.deepEqual(medidas, []);
  assert.equal(relogio.pendentes(), 0);
  assert.ok(l.parou);
});

test('auxiliar que cai a cada dois valores também acaba "indisponível"', async () => {
  const { relogio, medidas, leitores, s } = montarComRoteiros(Array.from({ length: 600 }, () => ['ok', 'ok', 'ok', 'erro'] as Array<'ok' | 'erro'>));
  s.ligar(true);
  await relogio.avancar(3_600_000);
  assert.equal(leitores.length, 4);
  assert.equal(medidas.filter((m) => !m.disponivel).length, 1);
  assert.equal(relogio.pendentes(), 0);
});
