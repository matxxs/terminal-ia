import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import type { IPty } from '@lydell/node-pty';
import { GerenciadorPty } from '../src/main/pty-manager.ts';
import type { TipoCli } from '../src/shared/eventos.ts';

// PTY falso: sem processo real; kill() dispara o onExit como o node-pty faz (assíncrono).
function ptyFalso() {
  let aoSair: ((e: { exitCode: number }) => void) | null = null;
  let aoDados: ((d: string) => void) | null = null;
  const pty = {
    onData(cb: (d: string) => void) { aoDados = cb; return { dispose() {} }; },
    onExit(cb: (e: { exitCode: number }) => void) { aoSair = cb; return { dispose() {} }; },
    write() {}, resize() {},
    kill() { setImmediate(() => aoSair?.({ exitCode: 0 })); },
  };
  return { pty: pty as unknown as IPty, dados: (d: string) => aoDados?.(d), sair: () => aoSair?.({ exitCode: 1 }) };
}

const proximoCiclo = () => new Promise((r) => setImmediate(r));

function montar() {
  const estados: string[] = [];
  const envs: Record<string, string | undefined>[] = [];
  const falsos: ReturnType<typeof ptyFalso>[] = [];
  const g = new GerenciadorPty((e) => { if (e.tipo === 'terminal.estado') estados.push(e.estado); }, () => {}, {
    resolverComando: (tipo: TipoCli) => (tipo === 'comum' ? 'cmd.exe' : `${tipo}.cmd`),
    spawn: ((_arquivo: string, _args: string[], opcoes: { env?: Record<string, string | undefined> }) => {
      envs.push(opcoes.env ?? {});
      const f = ptyFalso();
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
