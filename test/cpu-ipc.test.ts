import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { contarNucleos, registrarCpu } from '../src/main/cpu/ipc-cpu.ts';
import type { JanelaCpu, WebContentsCpu } from '../src/main/cpu/ipc-cpu.ts';
import type { DepsServico } from '../src/main/cpu/servico.ts';

class WebContentsFalso extends EventEmitter {
  destruido = false;
  enviados: unknown[][] = [];
  isDestroyed() { return this.destruido; }
  send(canal: string, ...a: unknown[]) { this.enviados.push([canal, ...a]); }
}
const janelaDe = (wc: WebContentsFalso): JanelaCpu & { visivel: boolean } => ({
  webContents: wc as unknown as WebContentsCpu, visivel: true,
  isDestroyed: () => wc.destruido, isVisible() { return this.visivel; }, isMinimized: () => false,
});

function montar(os?: { cpus(): unknown[]; availableParallelism(): number }) {
  const canais = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
  const chamadas: Array<boolean | 'parar'> = [];
  let deps: DepsServico | null = null;
  const wcA = new WebContentsFalso();
  const wcB = new WebContentsFalso();
  const estado = { atual: janelaDe(wcA) as ReturnType<typeof janelaDe> | null };
  const r = registrarCpu({
    ipcMain: { handle: (c, f) => { canais.set(c, f); } },
    gerenciador: { processos: () => [{ id: 't', pid: 5 }] },
    janela: () => estado.atual,
    ...(os ? { os } : {}),
    fabricarServico: (d) => { deps = d; return { ligar: (b) => { chamadas.push(b); }, parar: () => { chamadas.push('parar'); } }; },
  });
  const invocar = (wc: WebContentsFalso, v: unknown) => canais.get('cpu:ligar')!({ sender: wc }, v);
  return { r, chamadas, wcA, wcB, estado, invocar, deps: () => deps! };
}

test('liga e desliga pela janela e valida o argumento', () => {
  const c = montar();
  assert.deepEqual(c.invocar(c.wcA, true), { ok: true, dados: null });
  assert.deepEqual(c.chamadas, [true]);
  assert.deepEqual(c.invocar(c.wcA, false), { ok: true, dados: null });
  assert.deepEqual(c.chamadas, [true, false]);
  for (const ruim of ['true', 1, null, undefined, {}]) {
    const r = c.invocar(c.wcA, ruim) as { ok: boolean };
    assert.equal(r.ok, false);
  }
  assert.deepEqual(c.chamadas, [true, false], 'argumento inválido não mexe no serviço');
});

test('recarregar (did-navigate) desliga; navegação na mesma página e navegação bloqueada não', () => {
  const c = montar();
  c.invocar(c.wcA, true);
  c.wcA.emit('did-navigate-in-page');
  c.wcA.emit('did-start-navigation'); // dispara antes de will-navigate poder cancelar: não pode desligar
  c.wcA.emit('will-navigate');
  assert.deepEqual(c.chamadas, [true]);
  c.wcA.emit('did-navigate');
  assert.deepEqual(c.chamadas, [true, false]);
  c.wcA.emit('did-navigate');
  assert.deepEqual(c.chamadas, [true, false], 'só desliga uma vez');
  // depois de recarregar o renderer liga de novo e vale
  c.invocar(c.wcA, true);
  assert.deepEqual(c.chamadas, [true, false, true]);
  c.wcA.emit('did-navigate');
  assert.deepEqual(c.chamadas, [true, false, true, false]);
});

test('janela destruída ou processo da página que caiu desliga', () => {
  const c = montar();
  c.invocar(c.wcA, true);
  c.wcA.emit('render-process-gone');
  assert.deepEqual(c.chamadas, [true, false]);
  c.invocar(c.wcA, true);
  c.wcA.destruido = true;
  c.wcA.emit('destroyed');
  assert.deepEqual(c.chamadas, [true, false, true, false]);
});

test('duas janelas: só a janela atual pode ligar, e o evento de outra não desliga a ativa', () => {
  const c = montar();
  assert.equal((c.invocar(c.wcB, true) as { ok: boolean }).ok, false, 'outra janela é recusada');
  assert.deepEqual(c.chamadas, []);
  c.invocar(c.wcA, true);
  c.wcB.emit('did-navigate');
  c.wcB.emit('destroyed');
  assert.deepEqual(c.chamadas, [true]);
  // a janela A fecha e a B passa a ser a atual
  c.wcA.destruido = true;
  c.wcA.emit('destroyed');
  c.estado.atual = janelaDe(c.wcB);
  assert.equal((c.invocar(c.wcA, true) as { ok: boolean }).ok, false, 'a antiga não liga mais');
  assert.deepEqual(c.invocar(c.wcB, true), { ok: true, dados: null });
  assert.deepEqual(c.chamadas, [true, false, true]);
  c.estado.atual = null;
  assert.equal((c.invocar(c.wcB, true) as { ok: boolean }).ok, false, 'sem janela');
});

test('as dependências do serviço: terminais, visibilidade, envio só ao dono e núcleos', () => {
  const c = montar();
  const d = c.deps();
  assert.deepEqual(d.terminais(), [{ id: 't', pid: 5 }]);
  assert.ok(Number.isInteger(d.nucleos) && d.nucleos >= 1);
  assert.equal(d.janelaVisivel(), true);
  c.estado.atual!.visivel = false;
  assert.equal(d.janelaVisivel(), false);
  d.aoMedir({ disponivel: false });
  assert.deepEqual(c.wcA.enviados, [], 'sem dono, nada é enviado');
  c.invocar(c.wcA, true);
  d.aoMedir({ disponivel: true, porTerminal: { t: 1 } });
  assert.deepEqual(c.wcA.enviados, [['cpu:medida', { disponivel: true, porTerminal: { t: 1 } }]]);
  assert.deepEqual(c.wcB.enviados, []);
  c.r.parar();
  assert.equal(c.chamadas.at(-1), 'parar');
});

test('núcleos: conta os do computador (cpus), não os da afinidade do processo', () => {
  assert.equal(contarNucleos({ cpus: () => new Array(16).fill({}), availableParallelism: () => 4 }), 16);
  assert.equal(contarNucleos({ cpus: () => [], availableParallelism: () => 4 }), 4);
  assert.equal(contarNucleos({ cpus: () => { throw new Error('x'); }, availableParallelism: () => 0 }), 1);
  const c = montar({ cpus: () => new Array(12).fill({}), availableParallelism: () => 2 });
  assert.equal(c.deps().nucleos, 12);
});
