import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import type { IPty } from '@lydell/node-pty';
import { GerenciadorPty } from '../src/main/pty-manager.ts';
import type { TipoCli } from '../src/shared/eventos.ts';

// PTY falso: sem processo real; kill() dispara o onExit como o node-pty faz (assíncrono).
function ptyFalso(pid = 0) {
  let aoSair: ((e: { exitCode: number }) => void) | null = null;
  let aoDados: ((d: string) => void) | null = null;
  const pty = {
    pid,
    onData(cb: (d: string) => void) { aoDados = cb; return { dispose() {} }; },
    onExit(cb: (e: { exitCode: number }) => void) { aoSair = cb; return { dispose() {} }; },
    write() {}, resize() {},
    kill() { setImmediate(() => aoSair?.({ exitCode: 0 })); },
  };
  return { pty: pty as unknown as IPty, dados: (d: string) => aoDados?.(d), sair: () => aoSair?.({ exitCode: 1 }) };
}

const proximoCiclo = () => new Promise((r) => setImmediate(r));

function montar(pids: number[] = []) {
  const estados: string[] = [];
  const envs: Record<string, string | undefined>[] = [];
  const falsos: ReturnType<typeof ptyFalso>[] = [];
  const g = new GerenciadorPty((e) => { if (e.tipo === 'terminal.estado') estados.push(e.estado); }, () => {}, {
    resolverComando: (tipo: TipoCli) => (tipo === 'comum' ? 'cmd.exe' : `${tipo}.cmd`),
    spawn: ((_arquivo: string, _args: string[], opcoes: { env?: Record<string, string | undefined> }) => {
      envs.push(opcoes.env ?? {});
      const f = ptyFalso(pids.shift());
      falsos.push(f);
      return f.pty;
    }) as never,
  });
  return { g, estados, envs, falsos };
}

test('fechar() não emite "encerrado" quando o processo morto pelo app sai depois', async () => {
  const { g, estados, falsos } = montar();
  try {
    g.criar({ id: 'a', tipo: 'comum', cwd: tmpdir(), cols: 80, rows: 24 });
    assert.equal(falsos.length, 1, 'spawn injetado');
    falsos[0]!.dados('PS> ');
    g.fechar('a');
    await proximoCiclo();
    await proximoCiclo();
    assert.equal(estados.includes('encerrado'), false, estados.join(','));
  } finally { g.encerrarTodos(); }
});

test('processos(): o pid de cada terminal que roda, para a medição de CPU; sai quem terminou, foi fechado ou ficou sem pid', async () => {
  const { g, falsos } = montar([101, 102, 0, 104]);
  try {
    assert.deepEqual(g.processos(), []);
    for (const id of ['a', 'b', 'semPid', 'c']) g.criar({ id, tipo: 'comum', cwd: tmpdir(), cols: 80, rows: 24 });
    assert.deepEqual(g.processos(), [{ id: 'a', pid: 101 }, { id: 'b', pid: 102 }, { id: 'c', pid: 104 }]);
    falsos[0]!.sair();
    assert.deepEqual(g.processos(), [{ id: 'b', pid: 102 }, { id: 'c', pid: 104 }]);
    g.fechar('b');
    assert.deepEqual(g.processos(), [{ id: 'c', pid: 104 }]);
  } finally { g.encerrarTodos(); }
  await proximoCiclo();
  assert.deepEqual(g.processos(), []);
});

test('processo que termina sozinho (sem fechar) ainda vira "encerrado"', () => {
  const { g, estados, falsos } = montar();
  try {
    g.criar({ id: 'a', tipo: 'comum', cwd: tmpdir(), cols: 80, rows: 24 });
    assert.equal(falsos.length, 1, 'spawn injetado');
    falsos[0]!.dados('PS> ');
    falsos[0]!.sair();
    assert.deepEqual(estados, ['encerrado']);
  } finally { g.encerrarTodos(); }
});

test('NoDefaultCurrentDirectoryInExePath só vai para as CLIs, não para o terminal comum', () => {
  const antes = process.env.NoDefaultCurrentDirectoryInExePath;
  delete process.env.NoDefaultCurrentDirectoryInExePath;
  const { g, envs } = montar();
  try {
    g.criar({ id: 'comum', tipo: 'comum', cwd: tmpdir(), cols: 80, rows: 24 });
    g.criar({ id: 'cli', tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24 });
    assert.equal(envs.length, 2, 'spawn injetado');
    assert.equal(envs[0]!.NoDefaultCurrentDirectoryInExePath, undefined);
    assert.equal(envs[1]!.NoDefaultCurrentDirectoryInExePath, process.platform === 'win32' ? '1' : undefined);
  } finally {
    g.encerrarTodos();
    if (antes !== undefined) process.env.NoDefaultCurrentDirectoryInExePath = antes;
  }
});
