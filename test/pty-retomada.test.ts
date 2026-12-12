// Retomar a conversa no GerenciadorPty: argumentos, sinal de pronto, conversa sumida e quando o fim do processo apaga a
// conversa. PTY e relógio falsos: nenhum processo e nenhuma espera de verdade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import type { IPty } from '@lydell/node-pty';
import { GerenciadorPty, type ContextoLancamento, type ExtrasLancamento } from '../src/main/pty-manager.ts';
import type { TipoCli } from '../src/shared/eventos.ts';
import { relogioFalso } from './apoio/relogio-falso.ts';

const K1 = '11111111-1111-4111-8111-111111111111';
const SETTINGS = 'C:/dados/hooks/claude-settings.json';

function ptyFalso(pid: number) {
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

interface Opcoes { resolver?: (t: TipoCli) => string | null; extras?: (c: ContextoLancamento) => ExtrasLancamento | null; vivo?: (pid: number) => boolean }
function montar(o: Opcoes = {}) {
  const r = relogioFalso();
  const fatos: string[] = [];
  const chamadas: { arquivo: string; args: string[] | string }[] = [];
  const falsos: ReturnType<typeof ptyFalso>[] = [];
  const g = new GerenciadorPty((e) => { if (e.tipo === 'terminal.estado') fatos.push(`estado ${e.terminalId} ${e.estado}`); }, () => {}, {
    resolverComando: o.resolver ?? ((t) => (t === 'comum' ? 'cmd.exe' : `C:\\bin\\${t}.exe`)),
    spawn: ((arquivo: string, args: string[] | string) => {
      chamadas.push({ arquivo, args });
      const f = ptyFalso(100 + falsos.length);
      falsos.push(f);
      return f.pty;
    }) as never,
    extrasClaude: o.extras ?? ((c) => ({ args: ['--settings', SETTINGS], env: { TERMINAL_IA_TERMINAL_ID: c.terminalId } })),
    aoSairSozinho: (id) => { fatos.push(`saiu ${id}`); },
    aoPronto: (id) => { fatos.push(`pronto ${id}`); },
    aoRetomadaFalhou: (id, linha) => { fatos.push(`falhou ${id} ${linha}`); },
    relogio: r.relogio,
    pidVivo: o.vivo ?? (() => true),
  });
  const abrir = (id: string, tipo: TipoCli, retomar?: string): void => {
    g.criar({ id, tipo, cwd: tmpdir(), cols: 80, rows: 24, ...(retomar === undefined ? {} : { retomar }) });
  };
  return { g, r, fatos, chamadas, falsos, abrir };
}
const ciclo = () => new Promise((r) => setImmediate(r));

test('retomar: --resume <código> antes do --settings, num array, sem shell; sem retomar, como antes', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.abrir('t2', 'claude');
  assert.deepEqual(m.chamadas, [
    { arquivo: 'C:\\bin\\claude.exe', args: ['--resume', K1, '--settings', SETTINGS] },
    { arquivo: 'C:\\bin\\claude.exe', args: ['--settings', SETTINGS] },
  ]);
  m.g.encerrarTodos();
});

test('retomar com código inválido, num tipo que não retoma ou sem a CLI: nada abre, a falha vem sem linha e o terminal fica indisponível', async () => {
  const m = montar();
  m.abrir('a', 'claude', 'nao-e-uuid');
  m.abrir('b', 'codex', K1);
  const semCli = montar({ resolver: () => null });
  semCli.abrir('c', 'claude', K1);
  assert.deepEqual([m.chamadas, semCli.chamadas], [[], []]);
  await ciclo();
  assert.deepEqual(m.fatos, ['falhou a null', 'estado a indisponivel', 'falhou b null', 'estado b indisponivel']);
  assert.deepEqual(semCli.fatos, ['falhou c null', 'estado c indisponivel'], 'falha ao abrir não é a IA terminando: a conversa fica');
  assert.deepEqual([m.g.existe('a'), m.g.estaVivo('a')], [true, false]);
});

test('sinal de pronto: só depois da primeira saída com texto e 500 ms de silêncio, uma vez; terminal novo não tem sinal', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.abrir('t2', 'claude');
  const [p, novo] = m.falsos;
  p!.dados('\x1b[?9001h\x1b[?1004h');
  novo!.dados('conversa nova');
  m.r.andar(2000);
  assert.deepEqual(m.fatos, []);
  p!.dados('mensagem 1 da conversa\r\n');
  m.r.andar(300);
  p!.dados('mensagem 2 da conversa\r\n');
  m.r.andar(499);
  assert.deepEqual(m.fatos, []);
  m.r.andar(1);
  assert.deepEqual(m.fatos, ['pronto t1']);
  p!.dados('mais');
  m.r.andar(20_000);
  assert.deepEqual(m.fatos, ['pronto t1']);
  m.g.encerrarTodos();
});

test('teto: aos 15 s sem o sinal, pronto', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.r.andar(15_000);
  assert.deepEqual(m.fatos, ['pronto t1']);
  m.g.encerrarTodos();
});

test('conversa sumida: o processo sai em até 10 s sem o sinal; a falha com a última linha, depois o estado; não é a IA terminando sozinha: a conversa fica', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados(`\x1b[?25l\x1b[HNo conversation found with session ID: ${K1}\r\n\x1b[?25h`);
  m.r.andar(200);
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, [`falhou t1 No conversation found with session ID: ${K1}`, 'estado t1 encerrado']);
  m.r.andar(20_000);
  assert.equal(m.fatos.length, 2, 'nada depois da falha');
  m.g.encerrarTodos();
});

test('falha passageira (rede, login): sai em 3 s sem escrever nada; falha sem linha e sem "saiu"', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.r.andar(3000);
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, ['falhou t1 null', 'estado t1 indisponivel']);
  m.g.encerrarTodos();
});

test('Windows: com o processo já morto no fim do silêncio, o sinal espera o "exit", que chega 1 s depois', () => {
  let vivo = true;
  const m = montar({ vivo: () => vivo });
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados('No conversation found with session ID: x\r\n');
  m.r.andar(100);
  vivo = false;
  m.r.andar(1000);
  assert.deepEqual(m.fatos, []);
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, ['falhou t1 No conversation found with session ID: x', 'estado t1 encerrado']);
  m.g.encerrarTodos();
});

test('retomada pronta e depois a IA termina sozinha (mesmo logo depois): pronto, depois "saiu"', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados('conversa redesenhada\r\n');
  m.r.andar(500);
  assert.deepEqual(m.fatos, ['pronto t1']);
  m.r.andar(1000);
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, ['pronto t1', 'saiu t1', 'estado t1 encerrado']);
  m.g.encerrarTodos();
});

test('saída depois de 10 s e antes do pronto: ainda é falha; nem "saiu", nem pronto', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.r.andar(10_500);
  m.falsos[0]!.sair();
  m.r.andar(20_000);
  assert.deepEqual(m.fatos, ['falhou t1 null', 'estado t1 indisponivel']);
  m.g.encerrarTodos();
});

test('conversa longa que cai aos 12 s, ainda redesenhando: falha com a última linha; a conversa fica', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  for (let t = 0; t < 12_000; t += 100) { m.falsos[0]!.dados(`linha ${t}\r\n`); m.r.andar(100); }
  m.falsos[0]!.sair();
  m.r.andar(20_000);
  assert.deepEqual(m.fatos, ['falhou t1 linha 11900', 'estado t1 encerrado']);
  m.g.encerrarTodos();
});

test('saída aos 16 s, depois do pronto do teto (15 s): a IA terminou sozinha', () => {
  const m = montar();
  m.abrir('t1', 'claude', K1);
  m.r.andar(15_000);
  assert.deepEqual(m.fatos, ['pronto t1']);
  m.r.andar(1000);
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, ['pronto t1', 'saiu t1', 'estado t1 indisponivel']);
  m.g.encerrarTodos();
});

test('a IA que termina sozinha com o app aberto avisa aoSairSozinho, também sem retomar', () => {
  const m = montar();
  m.abrir('x', 'claude');
  m.falsos[0]!.dados('oi');
  m.falsos[0]!.sair();
  assert.deepEqual(m.fatos, ['saiu x', 'estado x encerrado']);
  m.g.encerrarTodos();
});

test('fechar a aba e o app saindo (ou instalando uma atualização) não contam como a IA terminar sozinha, nem como falha', async () => {
  const m = montar();
  m.abrir('a', 'claude', K1);
  m.abrir('b', 'claude');
  m.abrir('c', 'comum');
  m.abrir('d', 'claude', K1);
  m.falsos[0]!.dados('No conversation found\r\n');
  m.g.fechar('a');
  await ciclo(); // o kill do PTY falso sai no próximo ciclo
  m.g.marcarSaidaDoApp(true);
  m.falsos[1]!.sair(); // o Windows fechou o Claude antes do app
  m.falsos[3]!.dados('No conversation found\r\n');
  m.falsos[3]!.sair(); // e o retomado que ainda carregava, em até 10 s: nem falha, nem "saiu"
  m.g.encerrarTodos();
  await ciclo();
  m.r.andar(20_000);
  assert.deepEqual(m.fatos.filter((f) => !f.startsWith('estado')), [], 'nem "saiu", nem pronto/falha das abas que o app encerrou');
  const n = montar();
  n.abrir('x', 'claude');
  n.abrir('y', 'claude', K1);
  n.g.marcarSaidaDoApp(true);
  n.g.marcarSaidaDoApp(false); // a instalação falhou: o app continua aberto
  n.falsos[0]!.sair();
  n.falsos[1]!.sair();
  assert.deepEqual(n.fatos.filter((f) => !f.startsWith('estado')), ['saiu x', 'falhou y null']);
  n.g.encerrarTodos();
});

test('existe e estaVivo: o terminal desta execução existe até fechar; vivo só enquanto o processo roda', () => {
  const m = montar();
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [false, false]);
  m.abrir('t1', 'claude', K1);
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [true, true]);
  m.falsos[0]!.sair();
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [true, false]);
  m.g.fechar('t1');
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [false, false]);
});
