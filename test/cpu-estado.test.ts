import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAVE_CPU, CHAVE_PASTAS, VALIDADE_MS, criarCpu } from '../src/renderer/cpu-estado.ts';
import type { MedidaCpu, Resp } from '../src/shared/api.ts';

const tique = (): Promise<void> => new Promise((r) => { setImmediate(r); });

function montar(salvo: unknown = false) {
  const pedidos: string[] = [];
  const ouvintes: ((m: MedidaCpu) => void)[] = [];
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let n = 0;
  const resposta = { ligar: async (): Promise<Resp<null>> => ({ ok: true, dados: null }), salvar: async (): Promise<Resp<null>> => ({ ok: true, dados: null }) };
  const cpu = criarCpu({
    api: () => ({
      config: {
        obter: async (chave) => { pedidos.push(`obter ${chave}`); return salvo as never; },
        salvar: (chave, valor) => { pedidos.push(`salvar ${chave} ${String(valor)}`); return resposta.salvar(); },
      },
      cpu: {
        ligar: (v) => { pedidos.push(`ligar ${v}`); return resposta.ligar(); },
        aoMedir: (cb) => { pedidos.push('ouvir'); ouvintes.push(cb); return () => {}; },
      },
    }),
    agendar: (fn, ms) => { const id = ++n; timers.set(id, { fn, ms }); return () => { timers.delete(id); }; },
  });
  let mudancas = 0;
  cpu.aoMudar(() => { mudancas++; });
  return {
    cpu, pedidos, resposta, timers, mudancas: () => mudancas,
    medir: (porTerminal: Record<string, number> | null) => { for (const cb of ouvintes) cb(porTerminal ? { disponivel: true, porTerminal } : { disponivel: false }); },
    passarTempo: () => { for (const [id, x] of [...timers]) { timers.delete(id); x.fn(); } },
  };
}

test('ao abrir a página: ouve as medidas antes de ligar, e só liga se a opção está gravada', async () => {
  const c = montar(true);
  await c.cpu.iniciar();
  // A segunda caixa (pastas do menu) é lida também; os outros casos dela estão em cpu-duas-opcoes.test.ts.
  assert.deepEqual(c.pedidos, ['ouvir', `obter ${CHAVE_CPU}`, `obter ${CHAVE_PASTAS}`, 'ligar true']);
  assert.deepEqual(c.cpu.estado(), { ligada: true, indisponivel: false, porTerminal: {} });
  for (const v of [false, undefined, null, 'true', 1, {}]) { // desligada de início
    const d = montar(v);
    await d.cpu.iniciar();
    assert.deepEqual([d.pedidos, d.cpu.estado().ligada], [['ouvir', `obter ${CHAVE_CPU}`, `obter ${CHAVE_PASTAS}`], false], JSON.stringify(v));
  }
});

test('marcar liga e grava; desmarcar desliga, grava e esquece os valores', async () => {
  const c = montar();
  await c.cpu.iniciar();
  c.pedidos.length = 0;
  assert.equal(await c.cpu.definir(true), null);
  c.medir({ a: 8 });
  assert.deepEqual(c.cpu.estado(), { ligada: true, indisponivel: false, porTerminal: { a: 8 } });
  assert.equal(await c.cpu.definir(false), null);
  assert.deepEqual(c.cpu.estado(), { ligada: false, indisponivel: false, porTerminal: {} });
  assert.deepEqual(c.pedidos, ['ligar true', `salvar ${CHAVE_CPU} true`, 'ligar false', `salvar ${CHAVE_CPU} false`]);
  c.medir({ a: 9 }); // já estava a caminho quando desligou
  assert.deepEqual(c.cpu.estado().porTerminal, {});
  assert.equal(c.timers.size, 0);
});

test('não gravou: a opção vale até fechar o app, e quem chamou recebe o aviso', async () => {
  const c = montar();
  await c.cpu.iniciar();
  for (const salvar of [async (): Promise<Resp<null>> => ({ ok: false, erro: 'x' }), async (): Promise<Resp<null>> => { throw new Error('ipc'); }]) {
    c.resposta.salvar = salvar;
    assert.match((await c.cpu.definir(true)) ?? '', /até fechar o app/);
    assert.equal(c.cpu.estado().ligada, true);
  }
});

test('sem medida por um tempo (último terminal fechado, janela escondida), os valores velhos somem', async () => {
  const c = montar(true);
  await c.cpu.iniciar();
  c.medir({ a: 8 });
  c.medir({ a: 9 });
  assert.deepEqual([...c.timers.values()].map((x) => x.ms), [VALIDADE_MS], 'um prazo só, contado da última medida');
  const antes = c.mudancas();
  c.passarTempo();
  assert.deepEqual([c.cpu.estado(), c.mudancas()], [{ ligada: true, indisponivel: false, porTerminal: {} }, antes + 1]);
  c.medir({ a: 7 });
  c.cpu.esquecer(); // a janela sumiu
  assert.deepEqual([c.cpu.estado().porTerminal, c.timers.size], [{}, 0]);
});

test('a validade é maior que o intervalo entre duas medidas (3 s) mais o prazo de uma leitura (5 s)', () => {
  assert.ok(VALIDADE_MS > 8000);
});

test('indisponível chega uma vez e fica guardado; só desligar e ligar tenta de novo', async () => {
  const c = montar(true);
  await c.cpu.iniciar();
  c.medir({ a: 8 });
  c.medir(null);
  assert.deepEqual(c.cpu.estado(), { ligada: true, indisponivel: true, porTerminal: {} });
  c.passarTempo();
  c.cpu.esquecer();
  assert.equal(c.cpu.estado().indisponivel, true);
  await c.cpu.definir(false);
  await c.cpu.definir(true);
  assert.equal(c.cpu.estado().indisponivel, false);
});

test('o main recusou ou não respondeu ao ligar: indisponível; a resposta atrasada de um pedido antigo não conta', async () => {
  for (const ligar of [async (): Promise<Resp<null>> => ({ ok: false, erro: 'x' }), async (): Promise<Resp<null>> => { throw new Error('ipc'); }]) {
    const c = montar(true);
    c.resposta.ligar = ligar;
    await c.cpu.iniciar();
    await tique();
    assert.equal(c.cpu.estado().indisponivel, true);
  }
  const c = montar();
  await c.cpu.iniciar();
  let recusar = (): void => {};
  c.resposta.ligar = () => new Promise((r) => { recusar = () => { r({ ok: false, erro: 'x' }); }; });
  await c.cpu.definir(true);
  const primeira = recusar;
  await c.cpu.definir(false);
  await c.cpu.definir(true);
  primeira();
  await tique();
  assert.equal(c.cpu.estado().indisponivel, false);
});

test('quem ouve as mudanças e falha não impede os outros, e deixar de ouvir funciona', async (t) => {
  const g = globalThis as unknown as Record<string, unknown>; // reportError só existe no navegador
  const antes = g.reportError;
  const erros: unknown[] = [];
  g.reportError = (e: unknown) => { erros.push(e); };
  t.after(() => { g.reportError = antes; });
  const c = montar(true);
  const falha = new Error('falhou');
  let vezes = 0;
  c.cpu.aoMudar(() => { throw falha; });
  const parar = c.cpu.aoMudar(() => { vezes++; });
  await c.cpu.iniciar();
  c.medir({ a: 1 });
  const ate = vezes;
  parar();
  c.medir({ a: 2 });
  assert.ok(ate > 0 && vezes === ate);
  assert.ok(erros.length > 0 && erros.every((e) => e === falha));
});
