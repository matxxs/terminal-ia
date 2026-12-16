// Retomar a conversa no GerenciadorPty: argumentos, sinal de pronto, conversa sumida e quando o fim do processo apaga a
// conversa. PTY e relógio falsos: nenhum processo e nenhuma espera de verdade.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import type { IPty } from '@lydell/node-pty';
import { GerenciadorPty, type ContextoLancamento, type ExtrasLancamento } from '../src/main/pty-manager.ts';
import type { TipoCli } from '../src/shared/eventos.ts';
import { relogioFalso } from './apoio/relogio-falso.ts';

const K1 = '11111111-1111-4111-8111-111111111111';
const SETTINGS = 'C:/dados/hooks/claude-settings.json';

/**
 * `pidPreguicoso`: como o node-pty no Windows, o pid é 0 logo depois do spawn e só aparece quando o ConPTY conecta
 * (aqui, na primeira saída). `sair(codigo)`: o processo terminou com esse código. `mortes`: quantas vezes kill() foi chamado
 * (cada uma dispara o onExit de novo, no próximo ciclo: o pior caso para quem ouve).
 */
function ptyFalso(pid: number, pidPreguicoso = false) {
  let aoSair: ((e: { exitCode: number }) => void) | null = null;
  let aoDados: ((d: string) => void) | null = null;
  const escritos: string[] = [];
  let mortes = 0;
  const pty = {
    pid: pidPreguicoso ? 0 : pid,
    onData(cb: (d: string) => void) { aoDados = cb; return { dispose() {} }; },
    onExit(cb: (e: { exitCode: number }) => void) { aoSair = cb; return { dispose() {} }; },
    write(d: string) { escritos.push(d); }, resize() {},
    kill() { mortes++; setImmediate(() => aoSair?.({ exitCode: 0 })); },
  };
  return {
    pty: pty as unknown as IPty,
    escritos,
    get mortes(): number { return mortes; },
    dados: (d: string) => { pty.pid = pid; aoDados?.(d); },
    sair: (codigo: number) => aoSair?.({ exitCode: codigo }),
  };
}

interface Opcoes {
  resolver?: (t: TipoCli) => string | null;
  extras?: (c: ContextoLancamento) => ExtrasLancamento | null;
  vivo?: (pid: number) => boolean;
  pidPreguicoso?: boolean;
  /** Junto com aoTerminalEncerrado: é ali que o main lê o que ainda esperava na fila dos hooks. */
  aoEncerrado?: (id: string) => void;
}
function montar(t: TestContext, o: Opcoes = {}) {
  const r = relogioFalso();
  const fatos: string[] = [];
  const chamadas: { arquivo: string; args: string[] | string }[] = [];
  const falsos: ReturnType<typeof ptyFalso>[] = [];
  const encerrados: string[] = [];
  const g = new GerenciadorPty((e) => { if (e.tipo === 'terminal.estado') fatos.push(`estado ${e.terminalId} ${e.estado}`); }, () => {}, {
    resolverComando: o.resolver ?? ((tipo) => (tipo === 'comum' ? 'cmd.exe' : `C:\\bin\\${tipo}.exe`)),
    spawn: ((arquivo: string, args: string[] | string) => {
      chamadas.push({ arquivo, args });
      const f = ptyFalso(100 + falsos.length, o.pidPreguicoso);
      falsos.push(f);
      return f.pty;
    }) as never,
    extrasClaude: o.extras ?? ((c) => ({ args: ['--settings', SETTINGS], env: { TERMINAL_IA_TERMINAL_ID: c.terminalId } })),
    aoSairSozinho: (id) => { fatos.push(`saiu ${id}`); },
    aoPronto: (id) => { fatos.push(`pronto ${id}`); },
    aoRetomadaFalhou: (id, linha) => { fatos.push(`falhou ${id} ${linha}`); },
    aoTerminalEncerrado: (id) => { encerrados.push(id); o.aoEncerrado?.(id); },
    relogio: r.relogio,
    pidVivo: o.vivo ?? (() => true),
  });
  // Mesmo com uma asserção falhando no meio, nenhum timer (o do estado, o do observador) segura o processo do teste.
  t.after(() => { g.encerrarTodos(); });
  const abrir = (id: string, tipo: TipoCli, retomar?: string): void => {
    g.criar({ id, tipo, cwd: tmpdir(), cols: 80, rows: 24, ...(retomar === undefined ? {} : { retomar }) });
  };
  return { g, r, fatos, chamadas, falsos, encerrados, abrir };
}
const ciclo = () => new Promise((r) => setImmediate(r));

test('retomar: --resume <código> antes do --settings, num array, sem shell; sem retomar, como antes', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.abrir('t2', 'claude');
  assert.deepEqual(m.chamadas, [
    { arquivo: 'C:\\bin\\claude.exe', args: ['--resume', K1, '--settings', SETTINGS] },
    { arquivo: 'C:\\bin\\claude.exe', args: ['--settings', SETTINGS] },
  ]);
});

test('retomar com código inválido, num tipo que não retoma ou sem a CLI: nada abre, a falha vem sem linha e o terminal fica indisponível', async (t) => {
  const m = montar(t);
  m.abrir('a', 'claude', 'nao-e-uuid');
  m.abrir('b', 'codex', K1);
  const semCli = montar(t, { resolver: () => null });
  semCli.abrir('c', 'claude', K1);
  assert.deepEqual([m.chamadas, semCli.chamadas], [[], []]);
  await ciclo();
  assert.deepEqual(m.fatos, ['falhou a null', 'estado a indisponivel', 'falhou b null', 'estado b indisponivel']);
  assert.deepEqual(semCli.fatos, ['falhou c null', 'estado c indisponivel'], 'falha ao abrir não é a IA terminando: a conversa fica');
  assert.deepEqual([m.g.existe('a'), m.g.estaVivo('a')], [true, false]);
});

test('sinal de pronto: só depois da primeira saída com texto e 500 ms de silêncio, uma vez; terminal novo não tem sinal', (t) => {
  const m = montar(t);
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
});

test('teto: aos 15 s sem o sinal, pronto', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.r.andar(15_000);
  assert.deepEqual(m.fatos, ['pronto t1']);
});

test('conversa sumida: o processo sai em até 10 s sem o sinal; a falha com a última linha, depois o estado; não é a IA terminando sozinha: a conversa fica', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados(`\x1b[?25l\x1b[HNo conversation found with session ID: ${K1}\r\n\x1b[?25h`);
  m.r.andar(200);
  m.falsos[0]!.sair(1);
  assert.deepEqual(m.fatos, ['falhou t1 No conversation found with session ID: …', 'estado t1 encerrado'], 'o código da conversa nunca vai para a tela');
  m.r.andar(20_000);
  assert.equal(m.fatos.length, 2, 'nada depois da falha');
});

test('conversa sumida com o código partido em duas linhas: o pedaço dele na última linha também não vai para a tela', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados(`Sessão ${K1.slice(0, 16)}\r\n${K1.slice(16)} não achada\r\n`);
  m.falsos[0]!.sair(1);
  assert.deepEqual(m.fatos, ['falhou t1 … não achada', 'estado t1 encerrado']);
});

test('falha passageira (rede, login): sai em 3 s sem escrever nada; falha sem linha e sem "saiu"', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.r.andar(3000);
  m.falsos[0]!.sair(1);
  assert.deepEqual(m.fatos, ['falhou t1 null', 'estado t1 indisponivel']);
});

test('Windows: com o processo já morto no fim do silêncio, o sinal espera o "exit", que chega 1 s depois', (t) => {
  let vivo = true;
  const m = montar(t, { vivo: () => vivo });
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados('No conversation found with session ID: x\r\n');
  m.r.andar(100);
  vivo = false;
  m.r.andar(1000);
  assert.deepEqual(m.fatos, []);
  m.falsos[0]!.sair(1);
  assert.deepEqual(m.fatos, ['falhou t1 No conversation found with session ID: x', 'estado t1 encerrado']);
});

test('Windows: o pid do node-pty é 0 logo depois do spawn; a pergunta usa o pid de agora, não o do spawn', (t) => {
  let vivo = true;
  const consultados: number[] = [];
  const m = montar(t, { pidPreguicoso: true, vivo: (pid) => { consultados.push(pid); return pid === 0 ? true : vivo; } });
  m.abrir('t1', 'claude', K1);
  assert.equal(m.falsos[0]!.pty.pid, 0, 'como o node-pty: sem pid até o ConPTY conectar');
  m.falsos[0]!.dados('No conversation found with session ID: x\r\n'); // conectou: o pid aparece
  m.r.andar(100);
  vivo = false; // a CLI recusou a conversa e saiu
  m.r.andar(1000);
  assert.deepEqual(consultados, [100], 'o fim do silêncio pergunta pelo pid de verdade');
  m.falsos[0]!.sair(1); // o 'exit' chega 1 s depois
  assert.deepEqual(m.fatos, ['falhou t1 No conversation found with session ID: x', 'estado t1 encerrado'], 'falha; nem pronto, nem "saiu"');
});

test('saída depois de 10 s e antes do pronto, até com código 0: ainda é falha; nem "saiu", nem pronto', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.r.andar(10_500);
  m.falsos[0]!.sair(0);
  m.r.andar(20_000);
  assert.deepEqual(m.fatos, ['falhou t1 null', 'estado t1 indisponivel']);
});

test('conversa longa que cai aos 12 s, ainda redesenhando: falha com a última linha; a conversa fica', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  for (let ms = 0; ms < 12_000; ms += 100) { m.falsos[0]!.dados(`linha ${ms}\r\n`); m.r.andar(100); }
  m.falsos[0]!.sair(1);
  m.r.andar(20_000);
  assert.deepEqual(m.fatos, ['falhou t1 linha 11900', 'estado t1 encerrado']);
});

test('saída aos 16 s com código 0, depois do pronto do teto (15 s): a IA terminou sozinha', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.r.andar(15_000);
  assert.deepEqual(m.fatos, ['pronto t1']);
  m.r.andar(1000);
  m.falsos[0]!.sair(0);
  assert.deepEqual(m.fatos, ['pronto t1', 'saiu t1', 'estado t1 indisponivel']);
});

test('depois do pronto, código 0 (com ou sem digitação): a IA terminou sozinha', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.abrir('t2', 'claude', K1);
  for (const f of m.falsos) f.dados('conversa redesenhada\r\n');
  m.r.andar(500);
  m.g.escrever('t2', '/exit\r');
  m.falsos[0]!.sair(0);
  m.falsos[1]!.sair(0);
  assert.deepEqual(m.fatos, ['pronto t1', 'pronto t2', 'saiu t1', 'estado t1 encerrado', 'saiu t2', 'estado t2 encerrado']);
});

test('depois do pronto, código diferente de 0 com a pessoa tendo digitado: nada; a conversa fica e a aba só encerra', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados('conversa redesenhada\r\n');
  m.r.andar(500);
  m.g.escrever('t1', 'continua\r');
  m.falsos[0]!.dados('resposta\r\n');
  m.falsos[0]!.sair(1);
  assert.deepEqual(m.fatos, ['pronto t1', 'estado t1 encerrado']);
  assert.deepEqual(m.falsos[0]!.escritos, ['continua\r']);
});

test('depois do pronto, código diferente de 0 sem a pessoa digitar (foco, respostas do terminal e redimensionar não contam): falha com a última linha', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados('Erro: a sessão expirou\r\n');
  m.r.andar(500);
  m.g.escrever('t1', '\x1b[I'); // a aba ganhou o foco
  m.g.escrever('t1', '\x1b[24;1R\x1b[?1;2c'); // o xterm respondendo a perguntas da CLI
  m.g.escrever('t1', '\x1b[O');
  m.g.redimensionar('t1', 100, 30);
  m.falsos[0]!.sair(1);
  assert.deepEqual(m.fatos, ['pronto t1', 'falhou t1 Erro: a sessão expirou', 'estado t1 encerrado']);
  assert.deepEqual(m.falsos[0]!.escritos, ['\x1b[I', '\x1b[24;1R\x1b[?1;2c', '\x1b[O'], 'os bytes automáticos chegam à CLI do mesmo jeito');
});

test('depois do pronto, a falha sem digitação também traz a última linha sem o código da conversa', (t) => {
  const m = montar(t);
  m.abrir('t1', 'claude', K1);
  m.falsos[0]!.dados(`A sessão ${K1} expirou\r\n`);
  m.r.andar(500);
  m.falsos[0]!.sair(1);
  assert.deepEqual(m.fatos, ['pronto t1', 'falhou t1 A sessão … expirou', 'estado t1 encerrado']);
});

test('sem retomar: código 0 é a IA terminando sozinha; outro código só encerra a aba', (t) => {
  const m = montar(t);
  m.abrir('x', 'claude');
  m.abrir('y', 'claude');
  m.falsos[0]!.dados('oi');
  m.falsos[1]!.dados('oi');
  m.falsos[0]!.sair(0);
  m.falsos[1]!.sair(1);
  assert.deepEqual(m.fatos, ['saiu x', 'estado x encerrado', 'estado y encerrado']);
});

test('fechar a aba e o app saindo (ou instalando uma atualização) não contam como a IA terminar sozinha, nem como falha', async (t) => {
  const m = montar(t);
  m.abrir('a', 'claude', K1);
  m.abrir('b', 'claude');
  m.abrir('c', 'comum');
  m.abrir('d', 'claude', K1);
  m.falsos[0]!.dados('No conversation found\r\n');
  m.g.fechar('a');
  await ciclo(); // o kill do PTY falso sai no próximo ciclo
  m.g.marcarSaidaDoApp(true);
  m.falsos[1]!.sair(0); // o Windows fechou o Claude antes do app
  m.falsos[3]!.dados('No conversation found\r\n');
  m.falsos[3]!.sair(1); // e o retomado que ainda carregava: nem falha, nem "saiu"
  m.g.encerrarTodos();
  await ciclo();
  m.r.andar(20_000);
  assert.deepEqual(m.fatos.filter((f) => !f.startsWith('estado')), [], 'nem "saiu", nem pronto/falha das abas que o app encerrou');
  const n = montar(t);
  n.abrir('x', 'claude');
  n.abrir('y', 'claude', K1);
  n.g.marcarSaidaDoApp(true);
  n.g.marcarSaidaDoApp(false); // a instalação falhou: o app continua aberto
  n.falsos[0]!.sair(0);
  n.falsos[1]!.sair(1);
  assert.deepEqual(n.fatos.filter((f) => !f.startsWith('estado')), ['saiu x', 'falhou y null']);
});

test('o fim do processo libera o ConPTY na hora (um kill), sem aviso repetido; fechar e encerrarTodos não o matam de novo', async (t) => {
  const m = montar(t);
  m.abrir('a', 'claude'); // termina sozinho (código 0) e a pessoa fecha a aba
  m.abrir('b', 'claude', K1); // vivo até o app sair
  m.abrir('c', 'claude'); // cai (código 3) e fica "encerrado" até o app sair
  m.abrir('d', 'claude'); // vivo, fechado pela pessoa
  const [a, b, c, d] = m.falsos;
  a!.dados('conversa nova');
  c!.dados('conversa nova');
  a!.sair(0);
  assert.equal(a!.mortes, 1, 'liberado logo na saída');
  c!.sair(3);
  assert.deepEqual([a!.mortes, b!.mortes, c!.mortes, d!.mortes], [1, 0, 1, 0]);
  const fatos = [...m.fatos];
  assert.deepEqual(fatos, ['saiu a', 'estado a encerrado', 'estado c encerrado'], 'a liberação não muda o que o fim avisa');
  await ciclo(); // o kill do PTY falso dispara o onExit de novo: não decide nem avisa nada
  assert.deepEqual([a!.mortes, c!.mortes], [1, 1]);
  assert.deepEqual([m.fatos, m.encerrados], [fatos, ['a', 'c']]);
  assert.deepEqual([m.g.existe('a'), m.g.estaVivo('a'), m.g.reproduzir('a').estado], [true, false, 'encerrado'], 'a aba continua "encerrado"');
  m.g.fechar('a');
  m.g.fechar('d');
  assert.deepEqual([a!.mortes, d!.mortes], [1, 1], 'o já liberado não morre de novo; o vivo morre uma vez');
  await ciclo(); // a saída do d, que o kill do fechar gerou, não o libera de novo
  m.g.encerrarTodos();
  await ciclo();
  m.g.encerrarTodos();
  m.r.andar(20_000);
  assert.deepEqual([a!.mortes, b!.mortes, c!.mortes, d!.mortes], [1, 1, 1, 1]);
  assert.deepEqual(m.fatos, fatos, 'fechar não avisa nada: nem "saiu", nem pronto ou falha, nem estado');
  assert.deepEqual(m.encerrados, ['a', 'c', 'd', 'b'], 'aoTerminalEncerrado uma vez por terminal: no fim de a e c, ao fechar d e b');
});

test('o SessionStart que ainda esperava na fila fica guardado ao fechar a aba, ao sair do app e no fim do processo; o código 0 ainda apaga depois', async (t) => {
  const K2 = '22222222-2222-4222-8222-222222222222';
  // A fila dos hooks como o main a lê no fim (servico.ts, aoTerminalEncerrado), com a mesma porta de main.ts (aoConversa):
  // só guarda a conversa de um terminal que ainda roda. Ex.: /clear e, em menos de 0,5 s, fechar a aba ou sair do app.
  const fila = new Map<string, string>();
  const m: ReturnType<typeof montar> = montar(t, {
    aoEncerrado: (id) => {
      const c = fila.get(id);
      fila.delete(id);
      if (c !== undefined) m.fatos.push(`${m.g.estaVivo(id) ? 'guardou' : 'recusou'} ${id} ${c}`);
    },
  });
  for (const id of ['a', 'b', 'c', 'd', 'e']) { m.abrir(id, 'claude'); m.falsos.at(-1)!.dados('conversa\r\n'); fila.set(id, K2); }
  m.g.escrever('d', '/clear\r');
  m.g.fechar('a');
  m.falsos[3]!.sair(1); // cai depois de a pessoa digitar: a conversa fica
  m.falsos[4]!.sair(0); // /exit logo depois do /clear: guarda a nova e o código 0 a apaga em seguida
  m.g.marcarSaidaDoApp(true);
  m.g.encerrarTodos(); // b e c
  await ciclo();
  assert.deepEqual(m.fatos, ['guardou a K2', 'guardou d K2', 'estado d encerrado', 'guardou e K2', 'saiu e', 'estado e encerrado', 'guardou b K2', 'guardou c K2']
    .map((f) => f.replace('K2', K2)));
  assert.deepEqual([m.g.existe('b'), m.g.estaVivo('d'), m.g.estaVivo('e')], [false, false, false], 'depois da leitura, a porta fecha: a linha atrasada não traz nada');
});

test('existe e estaVivo: o terminal desta execução existe até fechar; vivo só enquanto o processo roda', (t) => {
  const m = montar(t);
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [false, false]);
  m.abrir('t1', 'claude', K1);
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [true, true]);
  m.falsos[0]!.sair(1);
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [true, false]);
  m.g.fechar('t1');
  assert.deepEqual([m.g.existe('t1'), m.g.estaVivo('t1')], [false, false]);
});
