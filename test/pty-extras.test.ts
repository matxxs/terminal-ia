import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import type { IPty } from '@lydell/node-pty';
import { GerenciadorPty, type ContextoLancamento, type ExtrasLancamento } from '../src/main/pty-manager.ts';
import { NomesDoClaude } from '../src/main/nome-claude.ts';
import type { TipoCli } from '../src/shared/eventos.ts';

function ptyFalso() {
  let aoSair: ((e: { exitCode: number }) => void) | null = null;
  const pty = {
    onData() { return { dispose() {} }; },
    onExit(cb: (e: { exitCode: number }) => void) { aoSair = cb; return { dispose() {} }; },
    write() {}, resize() {},
    kill() { setImmediate(() => aoSair?.({ exitCode: 0 })); },
  };
  return { pty: pty as unknown as IPty, sair: () => aoSair?.({ exitCode: 0 }) };
}

function montar(
  extras: ((c: ContextoLancamento) => ExtrasLancamento | null) | undefined,
  resolver: (t: TipoCli) => string | null = (t) => (t === 'comum' ? 'cmd.exe' : `${t}.cmd`),
  // Os testes antigos não olham a tela cheia: com o Codex que não aceita a opção (e prepararCodex antes), argumentos como antes.
  perguntarAoCodex: () => Promise<boolean | null> = async () => false,
  prazoDoCodex?: number,
) {
  const chamadas: { arquivo: string; args: string[]; env: Record<string, string | undefined> }[] = [];
  const encerrados: string[] = [];
  const falsos: ReturnType<typeof ptyFalso>[] = [];
  const g = new GerenciadorPty(() => {}, () => {}, {
    resolverComando: resolver,
    spawn: ((arquivo: string, args: string[], opcoes: { env?: Record<string, string | undefined> }) => {
      chamadas.push({ arquivo, args, env: opcoes.env ?? {} });
      const f = ptyFalso();
      falsos.push(f);
      return f.pty;
    }) as never,
    extrasClaude: extras,
    codexSemTelaCheia: perguntarAoCodex,
    ...(prazoDoCodex === undefined ? {} : { prazoDoCodex }),
    aoTerminalEncerrado: (id) => { encerrados.push(id); },
  });
  return { g, chamadas, encerrados, falsos };
}
const criar = (g: GerenciadorPty, id: string, tipo: TipoCli) => g.criar({ id, tipo, cwd: tmpdir(), cols: 80, rows: 24 });
const ciclo = () => new Promise((r) => setImmediate(r));

test('só o claude recebe argumentos e variáveis extras, com o contexto do lançamento', async () => {
  const ctxs: ContextoLancamento[] = [];
  const m = montar((c) => { ctxs.push(c); return { args: ['--settings', 'C:/x y/s.json'], env: { TERMINAL_IA_TERMINAL_ID: c.terminalId } }; });
  await m.g.prepararCodex();
  try {
    criar(m.g, 'c1', 'claude');
    criar(m.g, 'x1', 'codex');
    criar(m.g, 'p1', 'comum');
    assert.deepEqual(ctxs, [{ terminalId: 'c1', comando: 'claude.cmd', cwd: tmpdir() }]);
    assert.deepEqual(m.chamadas.map((c) => c.args), [['--settings', 'C:/x y/s.json'], [], []]);
    assert.equal(m.chamadas[0]!.env.TERMINAL_IA_TERMINAL_ID, 'c1');
    assert.equal(m.chamadas[1]!.env.TERMINAL_IA_TERMINAL_ID, process.env.TERMINAL_IA_TERMINAL_ID);
  } finally { m.g.encerrarTodos(); }
});

test('extras nulos ou com erro: o Claude abre como antes', () => {
  for (const extras of [() => null, () => { throw new Error('x'); }]) {
    const m = montar(extras as () => ExtrasLancamento | null);
    try {
      criar(m.g, 'c1', 'claude');
      assert.deepEqual(m.chamadas.map((c) => c.args), [[]]);
    } finally { m.g.encerrarTodos(); }
  }
});

test('aoTerminalEncerrado: uma vez quando o processo sai sozinho, mesmo se fechar depois', () => {
  const m = montar(undefined);
  criar(m.g, 'a', 'claude');
  m.falsos[0]!.sair();
  assert.deepEqual(m.encerrados, ['a']);
  m.g.fechar('a');
  assert.deepEqual(m.encerrados, ['a']);
});

test('aoTerminalEncerrado: uma vez ao fechar (a saída do processo depois não repete) e ao falhar', async () => {
  const m = montar(undefined);
  criar(m.g, 'a', 'comum');
  m.g.fechar('a');
  assert.deepEqual(m.encerrados, ['a']);
  await ciclo();
  await ciclo();
  assert.deepEqual(m.encerrados, ['a']);
  const f = montar(undefined, () => null);
  criar(f.g, 'b', 'claude');
  assert.deepEqual(f.encerrados, ['b']);
  f.g.encerrarTodos();
  assert.deepEqual(f.encerrados, ['b']);
});

test('erro no aoTerminalEncerrado não impede fechar', () => {
  const falsos: ReturnType<typeof ptyFalso>[] = [];
  const g = new GerenciadorPty(() => {}, () => {}, {
    resolverComando: () => 'cmd.exe',
    spawn: (() => { const f = ptyFalso(); falsos.push(f); return f.pty; }) as never,
    aoTerminalEncerrado: () => { throw new Error('x'); },
  });
  criar(g, 'a', 'comum');
  g.fechar('a');
  assert.equal(g.quantosVivos(), 0);
});

test('extras malformados são ignorados e o Claude abre como antes', () => {
  const ruins: unknown[] = [
    { args: 'x', env: {} }, { args: [1], env: {} }, { args: [], env: null }, { args: [], env: { A: 1 } },
    { args: ['ok'], env: { 'A=B': 'x' } }, { args: ['a\0b'], env: {} }, {}, 'texto', 42,
  ];
  for (const ruim of ruins) {
    const m = montar((() => ruim) as never);
    try {
      criar(m.g, 'c1', 'claude');
      assert.deepEqual(m.chamadas.map((c) => c.args), [[]]);
      assert.equal(m.chamadas[0]!.env.A, process.env.A);
    } finally { m.g.encerrarTodos(); }
  }
});

test('variáveis extras não mudam process.env e não derrubam as do gerenciador', () => {
  const antes = JSON.stringify(process.env);
  const m = montar(() => ({ args: [], env: { TERMINAL_IA_X: '1', NoDefaultCurrentDirectoryInExePath: '0' } }));
  try {
    criar(m.g, 'c1', 'claude');
    assert.equal(m.chamadas[0]!.env.TERMINAL_IA_X, '1');
    assert.equal(JSON.stringify(process.env), antes);
    assert.equal(process.env.TERMINAL_IA_X, undefined);
    if (process.platform === 'win32') assert.equal(m.chamadas[0]!.env.NoDefaultCurrentDirectoryInExePath, '1');
    assert.equal(m.chamadas[0]!.env.PATH ?? m.chamadas[0]!.env.Path, process.env.PATH ?? process.env.Path);
  } finally { m.g.encerrarTodos(); }
});

test('extras: a lista de args é copiada (mudar depois não afeta o lançamento já feito)', () => {
  const args = ['--a'];
  const m = montar(() => ({ args, env: {} }));
  try {
    criar(m.g, 'c1', 'claude');
    args.push('--b');
    assert.deepEqual(m.chamadas[0]!.args, ['--a']);
  } finally { m.g.encerrarTodos(); }
});

test('aoTerminalEncerrado: fechar e sair em corrida, e encerrarTodos, avisam uma vez cada', async () => {
  const m = montar(undefined);
  criar(m.g, 'a', 'claude');
  criar(m.g, 'b', 'claude');
  criar(m.g, 'c', 'comum');
  m.falsos[0]!.sair(); // a sai sozinho
  m.g.fechar('a'); // e é fechado logo depois
  m.g.fechar('b'); // b fechado; o kill gera a saída depois
  m.g.encerrarTodos(); // c
  m.g.encerrarTodos();
  await ciclo();
  await ciclo();
  assert.deepEqual([...m.encerrados].sort(), ['a', 'b', 'c']);
});

test('aoTerminalEncerrado: o spawn que lança, e a pasta inexistente, avisam uma vez', () => {
  const encerrados: string[] = [];
  const g = new GerenciadorPty(() => {}, () => {}, {
    resolverComando: () => 'cmd.exe',
    spawn: (() => { throw new Error('não abriu'); }) as never,
    aoTerminalEncerrado: (id) => { encerrados.push(id); },
  });
  criar(g, 'a', 'comum');
  g.criar({ id: 'b', tipo: 'comum', cwd: tmpdir() + '/nao-existe-xyz', cols: 80, rows: 24 });
  g.encerrarTodos();
  assert.deepEqual(encerrados, ['a', 'b']);
});

test('mesmo id aberto de novo é avisado de novo, uma vez por vida', () => {
  const m = montar(undefined);
  criar(m.g, 'a', 'comum');
  m.g.fechar('a');
  criar(m.g, 'a', 'comum');
  m.falsos[1]!.sair();
  m.g.fechar('a');
  assert.deepEqual(m.encerrados, ['a', 'a']);
});

test('prepararArgumentos: shim .cmd no Windows', async () => {
  const { prepararArgumentos } = await import('../src/main/pty-manager.ts');
  assert.deepEqual(prepararArgumentos('x.exe', ['a&b', '"a b"x'], 'linux'), ['a&b', '"a b"x']);
  assert.deepEqual(prepararArgumentos('C:\\x\\claude.exe', ['a&b', '100%', 'a"b'], 'win32'), ['a&b', '100%', 'a"b']);
  assert.deepEqual(prepararArgumentos('C:\\x\\claude.cmd', ['--s', 'C:/a b/c'], 'win32'), ['--s', 'C:/a b/c']);
  assert.equal(prepararArgumentos('C:\\x\\claude.CMD', ['a&b', 'c d', 'e\\', 'f g\\', ''], 'win32'), '"a&b" "c d" e\\ "f g\\\\" ""');
  assert.equal(prepararArgumentos('c.cmd', ['a%b'], 'win32'), null);
  assert.equal(prepararArgumentos('c.bat', ['a"b'], 'win32'), null);
  assert.equal(prepararArgumentos('c.cmd', ['a!b'], 'win32'), null);
  assert.equal(prepararArgumentos('c.cmd', ['a\nb'], 'win32'), null);
  assert.equal(prepararArgumentos('c.bat', ['a\r\nb'], 'win32'), null);
  assert.equal(prepararArgumentos('c.cmd', ['a\rb'], 'win32'), null);
  assert.deepEqual(prepararArgumentos('c.exe', ['a\nb'], 'win32'), ['a\nb']);
  assert.equal(prepararArgumentos('c.exe', ['"a b"'], 'win32'), null);
});

test('extras que não dá para entregar intactos: o Claude abre sem argumentos e sem variáveis', () => {
  if (process.platform !== 'win32') return;
  const m = montar(() => ({ args: ['a%b'], env: { TERMINAL_IA_X: '1' } }));
  try {
    criar(m.g, 'c1', 'claude');
    assert.deepEqual(m.chamadas.map((c) => c.args), [[]]);
    assert.equal(m.chamadas[0]!.env.TERMINAL_IA_X, undefined);
  } finally { m.g.encerrarTodos(); }
});

test('saída natural: a última saída, depois aoTerminalEncerrado, depois o estado "encerrado"', () => {
  const ordem: string[] = [];
  let aoDados: ((d: string) => void) | null = null;
  let aoSair: (() => void) | null = null;
  const pty = {
    onData(cb: (d: string) => void) { aoDados = cb; return { dispose() {} }; },
    onExit(cb: () => void) { aoSair = cb; return { dispose() {} }; },
    write() {}, resize() {}, kill() {},
  } as unknown as IPty;
  const g = new GerenciadorPty(
    (e) => { if (e.tipo === 'terminal.estado' && e.estado === 'encerrado') ordem.push('estado:encerrado'); },
    (_id, d) => { ordem.push(`saida:${d}`); },
    { resolverComando: () => 'cmd.exe', spawn: (() => pty) as never, aoTerminalEncerrado: (id) => { ordem.push(`fim:${id}`); } },
  );
  try {
    criar(g, 'n1', 'comum');
    aoDados!('ultima');
    aoSair!();
    assert.deepEqual(ordem, ['saida:ultima', 'fim:n1', 'estado:encerrado']);
  } finally { g.encerrarTodos(); }
});

test('extras, aviso de fim e nome da conversa juntos: ao sair sozinho, ao fechar e ao encerrar todos', () => {
  const ordem: string[] = [];
  const argumentos: unknown[] = [];
  const ptys: { dados(d: string): void; sair(): void }[] = [];
  const nomes = new NomesDoClaude({ gravar: (id, nome) => { ordem.push(`nome:${id}:${nome}`); }, avisar: () => {} });
  const g = new GerenciadorPty(
    (e) => { if (e.tipo === 'terminal.estado' && e.estado === 'encerrado') ordem.push(`estado:${e.terminalId}`); }, () => {},
    {
      nomes, resolverComando: () => 'claude.exe',
      extrasClaude: (c) => ({ args: ['--settings', c.terminalId], env: {} }),
      aoTerminalEncerrado: (id) => { ordem.push(`fim:${id}`); },
      spawn: ((_arquivo: string, args: unknown) => {
        argumentos.push(args);
        let aoDados = (_d: string): void => {};
        let aoSair = (): void => {};
        ptys.push({ dados: (d) => aoDados(d), sair: () => aoSair() });
        return {
          onData(cb: typeof aoDados) { aoDados = cb; return { dispose() {} }; },
          onExit(cb: typeof aoSair) { aoSair = cb; return { dispose() {} }; },
          write() {}, resize() {}, kill() {},
        } as unknown as IPty;
      }) as never,
    },
  );
  try {
    for (const [i, id] of ['sai', 'fecha', 'fica'].entries()) {
      criar(g, id, 'claude');
      ptys[i]!.dados(`\x1b]0;✳ Conversa ${id}\x07`);
    }
    assert.deepEqual(argumentos, [['--settings', 'sai'], ['--settings', 'fecha'], ['--settings', 'fica']]);
    ptys[0]!.sair();
    assert.deepEqual(ordem.splice(0), ['fim:sai', 'nome:sai:Conversa sai', 'estado:sai']);
    g.fechar('fecha'); // fechado pela pessoa: sai do banco, então o nome que esperava não é gravado
    assert.deepEqual(ordem.splice(0), ['fim:fecha']);
    g.encerrarTodos(); // saída do app: o terminal continua no banco, com o último nome
    assert.deepEqual(ordem.splice(0), ['nome:fica:Conversa fica', 'fim:fica']);
  } finally { g.encerrarTodos(); }
});

test('pedido inicial (Corrigir com agente): vai como último argumento do Claude e do Codex, depois dos extras', async () => {
  const m = montar(() => ({ args: ['--settings', 'C:/x y/s.json'], env: {} }), (t) => (t === 'comum' ? 'cmd.exe' : `C:/bin/${t}.exe`));
  await m.g.prepararCodex();
  const pedido = 'Resolva os conflitos da junção de feature/desconto em main. Arquivos com conflito: src/a b.ts, c&d.ts. Não faça commit.';
  try {
    m.g.criar({ id: 'c1', tipo: 'claude', cwd: tmpdir(), cols: 80, rows: 24, pedido });
    m.g.criar({ id: 'x1', tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24, pedido });
    m.g.criar({ id: 'p1', tipo: 'comum', cwd: tmpdir(), cols: 80, rows: 24, pedido });
    assert.deepEqual(m.chamadas.map((c) => c.args), [['--settings', 'C:/x y/s.json', pedido], [pedido], []]);
  } finally { m.g.encerrarTodos(); }
});

test('pedido inicial num .cmd: a linha já vem com aspas; pedido que o cmd.exe estragaria não vai', async () => {
  const m = montar(undefined);
  await m.g.prepararCodex();
  try {
    m.g.criar({ id: 'x1', tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24, pedido: 'Junte a & b. Não faça commit.' });
    m.g.criar({ id: 'x2', tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24, pedido: 'Use 100% "aspas"' });
    assert.deepEqual(m.chamadas.map((c) => c.args), ['"Junte a & b. Não faça commit."', []]);
  } finally { m.g.encerrarTodos(); }
});

test('Codex que aceita: sem tela cheia, --no-alt-screen antes do pedido, que continua o último argumento; Claude e comum não recebem', async () => {
  const m = montar(undefined, (t) => (t === 'comum' ? 'cmd.exe' : `C:/bin/${t}.exe`), async () => true);
  await m.g.prepararCodex();
  const pedido = 'Resolva os conflitos. Não faça commit.';
  try {
    m.g.criar({ id: 'x1', tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24 });
    m.g.criar({ id: 'x2', tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24, pedido });
    m.g.criar({ id: 'x3', tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24, pedido: '--help me' });
    m.g.criar({ id: 'c1', tipo: 'claude', cwd: tmpdir(), cols: 80, rows: 24, pedido });
    m.g.criar({ id: 'p1', tipo: 'comum', cwd: tmpdir(), cols: 80, rows: 24 });
    assert.deepEqual(m.chamadas.map((c) => c.args), [['--no-alt-screen'], ['--no-alt-screen', pedido], ['--no-alt-screen', '--help me'], [pedido], []]);
  } finally { m.g.encerrarTodos(); }
});

test('Codex: só a primeira pergunta segura o terminal, até o prazo; sem resposta, os próximos perguntam de novo sem esperar; a resposta que chega depois vale para os próximos', async () => {
  const PRAZO = 300;
  const respostas: ('demora' | 'erro' | boolean)[] = ['demora', 'erro', false];
  let vezes = 0;
  let soltar: (r: boolean | null) => void = () => {};
  const perguntar = (): Promise<boolean | null> => {
    vezes++;
    const r = respostas.shift();
    if (r === 'erro') return Promise.reject(new Error('x'));
    if (r === 'demora') return new Promise((resolver) => { soltar = resolver; });
    return Promise.resolve(r ?? null);
  };
  const m = montar(undefined, (t) => `C:/bin/${t}.exe`, perguntar, PRAZO);
  /** Quanto o Codex esperou para abrir, em ms. */
  const abrir = async (id: string): Promise<number> => {
    const desde = Date.now();
    await m.g.prepararCodex();
    m.g.criar({ id, tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24, pedido: 'oi' });
    await ciclo(); // a resposta, se veio, já vale
    return Date.now() - desde;
  };
  try {
    const esperas = [await abrir('x1'), await abrir('x2')]; // a primeira pergunta demora além do prazo: as duas esperam por ela
    soltar(null); // e acaba sem resposta
    await ciclo();
    esperas.push(await abrir('x3'), await abrir('x4')); // perguntam de novo (falha; depois, não aceita), sem esperar
    esperas.push(await abrir('x5'), await abrir('x6'));
    assert.deepEqual([vezes, esperas.map((ms) => ms >= PRAZO - 20)], [3, [true, true, false, false, false, false]]);
    const COM = ['--no-alt-screen', 'oi'];
    assert.deepEqual(m.chamadas.map((c) => c.args), [COM, COM, COM, COM, ['oi'], ['oi']], 'quem abriu antes de a resposta chegar ficou sem tela cheia');
  } finally { m.g.encerrarTodos(); }
});

test('Codex: as abas que abrem juntas esperam a mesma pergunta; o login nunca leva a opção', async () => {
  let vezes = 0;
  let soltar: (r: boolean | null) => void = () => {};
  const m = montar(undefined, (t) => `C:/bin/${t}.exe`, () => { vezes++; return new Promise((r) => { soltar = r; }); });
  try {
    const juntas = Promise.all([m.g.prepararCodex(), m.g.prepararCodex()]).then(() => {
      for (const id of ['x1', 'x2']) m.g.criar({ id, tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24 });
    });
    await ciclo(); // a pergunta começa num passo seguinte
    soltar(true);
    await juntas;
    m.g.criar({ id: 'e1', tipo: 'codex', cwd: tmpdir(), cols: 80, rows: 24, entrar: true });
    assert.deepEqual([vezes, m.chamadas.map((c) => c.args)], [1, [['--no-alt-screen'], ['--no-alt-screen'], ['login']]]);
  } finally { m.g.encerrarTodos(); }
});
