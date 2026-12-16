// O ambiente e os argumentos exatos com que cada IA abre, em cada conta, com spawn de mentira. Na Principal sem modelo, os de sempre.
import { after, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { IPty } from '@lydell/node-pty';
import { GerenciadorPty, type ExtrasLancamento, type OpcoesCriar } from '../src/main/pty-manager.ts';
import type { NomesDoClaude } from '../src/main/nome-claude.ts';
import type { TipoCli } from '../src/shared/eventos.ts';

const WIN = process.platform === 'win32';
const K1 = '11111111-1111-4111-8111-111111111111';
const SETTINGS = 'C:/dados com espaco/claude-settings.json';
const dir = mkdtempSync(path.join(tmpdir(), 'contas abrir '));
const [PASTA_CLAUDE, PASTA_CODEX] = [path.join(dir, 'contas', 'claude-x'), path.join(dir, 'contas', 'codex-x')];
// O ambiente da pessoa, com o que não pode passar para uma conta extra. As conversas da Principal também ficam na temporária.
const CHAVES = {
  anthropic_api_key: 'k', ANTHROPIC_AUTH_TOKEN: 't', CLAUDE_CODE_OAUTH_TOKEN: 'c', openai_api_key: 'o', CODEX_API_KEY: 'd',
  claude_code_use_bedrock: '1', CLAUDE_CODE_USE_VERTEX: '1', Claude_Code_Use_Foundry: '1', anthropic_base_url: 'https://a', OPENAI_BASE_URL: 'https://o',
  anthropic_profile: 'trabalho', CODEX_ACCESS_TOKEN: 'a', Claude_Config_Dir: path.join(dir, 'principal'), codex_home: path.join(dir, 'codex'),
};
// As de quem roda os testes saem antes, para o ambiente esperado ser só o daqui.
for (const k of Object.keys(process.env)) if (/^(ANTHROPIC|OPENAI|CODEX|CLAUDE)_/i.test(k)) delete process.env[k];
Object.assign(process.env, CHAVES);
after(() => rmSync(dir, { recursive: true, force: true }));

type Env = Record<string, string>;
/** O que o app sempre passou: o ambiente dele e a proteção das CLIs no Windows. */
const deSempre = (extra: Env = {}): Env => ({ ...process.env as Env, ...(WIN ? { NoDefaultCurrentDirectoryInExePath: '1' } : {}), ...extra });
const semChaves = (env: Env): Env => Object.fromEntries(Object.entries(env).filter(([k]) => !(k in CHAVES)));
/** O que o app define na conta extra do Claude. */
const DA_CONTA = { CLAUDE_CONFIG_DIR: PASTA_CLAUDE, ANTHROPIC_CONFIG_DIR: path.join(PASTA_CLAUDE, 'anthropic') };

function montar(t: TestContext, o: { ext?: string; extras?: (id: string) => ExtrasLancamento | null; telaCheia?: boolean; nomes?: NomesDoClaude } = {}) {
  const chamadas: { arquivo: string; args: string[] | string; env: Env; cwd: string }[] = [];
  const g = new GerenciadorPty(() => {}, () => {}, {
    resolverComando: (tipo: TipoCli) => (tipo === 'comum' ? 'cmd.exe' : `C:\\bin\\${tipo}${o.ext ?? '.exe'}`),
    spawn: ((arquivo: string, args: string[] | string, opcoes: { env: Env; cwd: string }) => {
      chamadas.push({ arquivo, args, env: opcoes.env, cwd: opcoes.cwd });
      return { pid: 0, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} } as unknown as IPty;
    }) as never,
    extrasClaude: (c) => (o.extras ? o.extras(c.terminalId) : { args: ['--settings', SETTINGS], env: { TERMINAL_IA_TERMINAL_ID: c.terminalId } }),
    codexTelaCheia: () => o.telaCheia ?? false, nomes: o.nomes,
  });
  t.after(() => g.encerrarTodos());
  return (tipo: TipoCli, extra: Partial<OpcoesCriar> = {}) => {
    g.criar({ id: 't1', tipo, cwd: dir, cols: 80, rows: 24, ...extra });
    const c = chamadas.pop();
    g.fechar('t1');
    return c;
  };
}

test('Principal: ambiente e argumentos iguais aos de sempre, com e sem pedido, retomando, e sem dizer nada da conta', (t) => {
  const abrir = montar(t);
  const env = deSempre({ TERMINAL_IA_TERMINAL_ID: 't1' });
  const claude = { arquivo: 'C:\\bin\\claude.exe', cwd: dir, env };
  for (const conta of [{}, { pastaConta: null, modelo: null, esforco: null }] as Partial<OpcoesCriar>[]) {
    assert.deepEqual(abrir('claude', conta), { ...claude, args: ['--settings', SETTINGS] });
    assert.deepEqual(abrir('claude', { ...conta, pedido: 'corrija isto' }), { ...claude, args: ['--settings', SETTINGS, 'corrija isto'] });
    assert.deepEqual(abrir('claude', { ...conta, retomar: K1 }), { ...claude, args: ['--resume', K1, '--settings', SETTINGS] });
    assert.deepEqual(abrir('codex', conta), { arquivo: 'C:\\bin\\codex.exe', cwd: dir, env: deSempre(), args: ['--no-alt-screen'] });
    assert.deepEqual(abrir('codex', { ...conta, pedido: 'corrija isto' })?.args, ['--no-alt-screen', 'corrija isto']);
    assert.deepEqual(abrir('gemini', conta), { arquivo: 'C:\\bin\\gemini.exe', cwd: dir, env: deSempre(), args: [] });
    assert.deepEqual(abrir('comum', conta), { arquivo: 'cmd.exe', cwd: dir, env: { ...process.env }, args: [] });
  }
});

test('Principal com modelo: só o --model a mais, antes dos extras e do pedido; retomando, nem ele', (t) => {
  const abrir = montar(t);
  const env = deSempre({ TERMINAL_IA_TERMINAL_ID: 't1' });
  assert.deepEqual(abrir('claude', { modelo: 'opus' }), { arquivo: 'C:\\bin\\claude.exe', cwd: dir, env, args: ['--model', 'opus', '--settings', SETTINGS] });
  assert.deepEqual(abrir('claude', { modelo: 'opus', pedido: 'corrija isto' })?.args, ['--model', 'opus', '--settings', SETTINGS, 'corrija isto']);
  assert.deepEqual(abrir('claude', { modelo: 'opus', retomar: K1 })?.args, ['--resume', K1, '--settings', SETTINGS]);
  assert.deepEqual(abrir('codex', { modelo: 'gpt-5.1' }), { arquivo: 'C:\\bin\\codex.exe', cwd: dir, env: deSempre(), args: ['--no-alt-screen', '--model', 'gpt-5.1'] });
  assert.deepEqual(abrir('codex', { modelo: 'gpt-5.1', pedido: 'oi' })?.args, ['--no-alt-screen', '--model', 'gpt-5.1', 'oi']);
  assert.deepEqual(montar(t, { telaCheia: true })('codex', { modelo: 'gpt-5.1' })?.args, ['--model', 'gpt-5.1']);
  assert.deepEqual(abrir('opencode', { modelo: 'openai/gpt-5.1' })?.args, ['--model', 'openai/gpt-5.1']);
  assert.deepEqual(abrir('claude', { modelo: '--dangerously-skip-permissions' })?.args, ['--settings', SETTINGS], 'o que não é nome de modelo nunca vira opção');
});

test('esforço: depois do modelo, no jeito de cada IA; retomando, entrando e nas IAs que não têm, nada', (t) => {
  const abrir = montar(t);
  assert.deepEqual(abrir('claude', { esforco: 'xhigh' })?.args, ['--effort', 'xhigh', '--settings', SETTINGS]);
  assert.deepEqual(abrir('claude', { modelo: 'opus', esforco: 'max', pedido: 'oi' })?.args, ['--model', 'opus', '--effort', 'max', '--settings', SETTINGS, 'oi']);
  assert.deepEqual(abrir('codex', { modelo: 'gpt-5.1', esforco: 'high', pedido: 'oi' })?.args, ['--no-alt-screen', '--model', 'gpt-5.1', '-c', 'model_reasoning_effort=high', 'oi']);
  assert.deepEqual(abrir('codex', { pastaConta: PASTA_CODEX, esforco: 'low' })?.args, ['--no-alt-screen', '-c', 'model_reasoning_effort=low']);
  assert.deepEqual(abrir('claude', { esforco: 'high', retomar: K1 })?.args, ['--resume', K1, '--settings', SETTINGS]);
  assert.deepEqual(abrir('codex', { esforco: 'high', entrar: true })?.args, ['login']);
  for (const tipo of ['gemini', 'opencode', 'comum'] as const) assert.deepEqual(abrir(tipo, { esforco: 'high' })?.args, [], tipo);
  for (const ruim of ['--yolo', 'ultra', '']) assert.deepEqual(abrir('claude', { esforco: ruim as never })?.args, ['--settings', SETTINGS], 'o que não é nível nunca vira opção');
});

test('entrar: só o comando de login da IA, sem extras, opções nem modelo, no ambiente da conta; o título que ele escreve não vira nome de aba', (t) => {
  const acompanhados: string[] = [];
  const nomes = { abrir: (id: string) => { acompanhados.push(id); }, receber() {}, encerrar() {}, esquecer() {} } as unknown as NomesDoClaude;
  const abrir = montar(t, { nomes, extras: () => { throw new Error('nem pede os extras'); } });
  for (const resto of [{}, { modelo: 'opus', pedido: 'oi' }] as Partial<OpcoesCriar>[]) {
    assert.deepEqual(abrir('claude', { ...resto, entrar: true }), { arquivo: 'C:\\bin\\claude.exe', cwd: dir, env: deSempre(), args: ['auth', 'login'] });
    assert.deepEqual(abrir('codex', { ...resto, entrar: true }), { arquivo: 'C:\\bin\\codex.exe', cwd: dir, env: deSempre(), args: ['login'] });
    assert.deepEqual(abrir('claude', { ...resto, entrar: true, pastaConta: PASTA_CLAUDE }), { arquivo: 'C:\\bin\\claude.exe', cwd: dir, env: semChaves(deSempre(DA_CONTA)), args: ['auth', 'login'] });
  }
  assert.deepEqual(acompanhados, []);
  assert.equal(abrir('gemini', { entrar: true }), undefined, 'IA sem contas não abre');
  abrir('claude');
  assert.deepEqual(acompanhados, ['t1']);
});

test('conta extra: a pasta dela no ambiente, sem as chaves da pessoa em nenhuma caixa; os argumentos são os mesmos', (t) => {
  const abrir = montar(t);
  const claude = { arquivo: 'C:\\bin\\claude.exe', cwd: dir, env: semChaves(deSempre({ TERMINAL_IA_TERMINAL_ID: 't1', ...DA_CONTA })) };
  const codex = { arquivo: 'C:\\bin\\codex.exe', cwd: dir, env: semChaves(deSempre({ CODEX_HOME: PASTA_CODEX })) };
  assert.deepEqual(abrir('claude', { pastaConta: PASTA_CLAUDE }), { ...claude, args: ['--settings', SETTINGS] });
  assert.deepEqual(abrir('claude', { pastaConta: PASTA_CLAUDE, modelo: 'haiku', pedido: 'oi' }), { ...claude, args: ['--model', 'haiku', '--settings', SETTINGS, 'oi'] });
  assert.deepEqual(abrir('claude', { pastaConta: PASTA_CLAUDE, modelo: 'haiku', retomar: K1 }), { ...claude, args: ['--resume', K1, '--settings', SETTINGS] });
  assert.deepEqual(abrir('codex', { pastaConta: PASTA_CODEX }), { ...codex, args: ['--no-alt-screen'] });
  assert.deepEqual(abrir('codex', { pastaConta: PASTA_CODEX, modelo: 'gpt-5.1', pedido: 'oi' }), { ...codex, args: ['--no-alt-screen', '--model', 'gpt-5.1', 'oi'] });
  const chaves = Object.keys(abrir('claude', { pastaConta: PASTA_CLAUDE })!.env).map((k) => k.toUpperCase());
  assert.equal(chaves.filter((k) => k === 'CLAUDE_CONFIG_DIR').length, 1);
});

test('por um atalho .cmd: o mesmo ambiente e os argumentos, com aspas na linha só quando o cmd.exe precisa delas', { skip: !WIN }, (t) => {
  const abrir = montar(t, { ext: '.cmd' });
  const env = semChaves(deSempre({ TERMINAL_IA_TERMINAL_ID: 't1', ...DA_CONTA }));
  assert.deepEqual(abrir('claude'), { arquivo: 'C:\\bin\\claude.cmd', cwd: dir, env: deSempre({ TERMINAL_IA_TERMINAL_ID: 't1' }), args: ['--settings', SETTINGS] });
  assert.deepEqual(abrir('claude', { pastaConta: PASTA_CLAUDE, modelo: 'claude-opus-4-1[1m]' }),
    { arquivo: 'C:\\bin\\claude.cmd', cwd: dir, env, args: ['--model', 'claude-opus-4-1[1m]', '--settings', SETTINGS] });
  assert.equal(abrir('claude', { pastaConta: PASTA_CLAUDE, modelo: 'opus', pedido: 'junte a & b' })?.args, `--model opus --settings "${SETTINGS}" "junte a & b"`);
  assert.deepEqual(abrir('claude', { pastaConta: PASTA_CLAUDE, modelo: 'opus', retomar: K1 })?.args, ['--resume', K1, '--settings', SETTINGS]);
  assert.deepEqual(abrir('codex', { pastaConta: PASTA_CODEX, modelo: 'gpt-5.1', pedido: '100% "certo"' })?.args, ['--no-alt-screen', '--model', 'gpt-5.1'], 'o pedido que o cmd estragaria não vai; o modelo, sim');
});

test('esforço do Codex por um atalho .cmd: chega inteiro, com o "=" entre aspas para o cmd.exe não o partir', { skip: !WIN }, (t) => {
  const abrir = montar(t, { ext: '.cmd' });
  assert.equal(abrir('codex', { modelo: 'gpt-5.1', esforco: 'high' })?.args, '--no-alt-screen --model gpt-5.1 -c "model_reasoning_effort=high"');
  assert.deepEqual(abrir('claude', { esforco: 'high' })?.args, ['--effort', 'high', '--settings', SETTINGS]);
});

test('os extras do painel de subagentes não desfazem a pasta da conta; na Principal valem como antes', (t) => {
  const abrir = montar(t, { extras: () => ({ args: [], env: { CLAUDE_CONFIG_DIR: 'D:\\outra', claude_config_dir: 'D:\\mais-uma', ANTHROPIC_API_KEY: 'x', TERMINAL_IA_X: '1' } }) });
  assert.deepEqual(abrir('claude', { pastaConta: PASTA_CLAUDE })?.env, semChaves(deSempre({ ...DA_CONTA, TERMINAL_IA_X: '1' })));
  assert.equal(abrir('claude')?.env.CLAUDE_CONFIG_DIR, 'D:\\outra');
});

test('pasta de conta que não vale: o terminal não abre, em vez de abrir na Principal', (t) => {
  const abrir = montar(t);
  assert.deepEqual([abrir('claude', { pastaConta: '' }), abrir('claude', { pastaConta: 'contas\\x' }), abrir('gemini', { pastaConta: PASTA_CLAUDE }), abrir('comum', { pastaConta: PASTA_CLAUDE })],
    [undefined, undefined, undefined, undefined]);
});
