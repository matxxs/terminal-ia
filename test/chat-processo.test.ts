import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ARGUMENTOS, acharClaude, ambienteDoChat, lerVersao, montarComando, versaoServe } from '../src/main/chat/comando.ts';
import type { Comando } from '../src/main/chat/comando.ts';
import { rodarCurto, type FimCurto } from '../src/main/chat/filho.ts';
import { ProcessoClaude } from '../src/main/chat/processo.ts';
import type { FimProcesso } from '../src/main/chat/processo.ts';
import { Montador } from '../src/main/chat/montador.ts';
import { JEITOS, ate, espera, montarCena } from './apoio/chat.ts';
import type { Cena, Jeito } from './apoio/chat.ts';

const win = process.platform === 'win32';

// ---- comando

test('só o necessário fica disponível, e nenhum argumento depende da pessoa', () => {
  const com = (o: string) => ARGUMENTOS[ARGUMENTOS.indexOf(o) + 1];
  for (const o of ['-p', '--verbose', '--include-partial-messages', '--no-session-persistence', '--safe-mode', '--strict-mcp-config', '--disable-slash-commands']) assert.ok(ARGUMENTOS.includes(o), o);
  assert.equal(com('--input-format'), 'stream-json');
  assert.equal(com('--output-format'), 'stream-json');
  assert.equal(com('--tools'), 'WebSearch');
  assert.equal(com('--allowedTools'), 'WebSearch');
  assert.equal(com('--permission-mode'), 'dontAsk');
  assert.ok(!ARGUMENTOS.includes('--setting-sources'), 'ela tiraria também o modelo padrão da pessoa');
  for (const a of ARGUMENTOS) assert.doesNotMatch(a, /["%^&|<>!\r\n]|^$/, 'nada que o cmd.exe interprete');
});

test('acharClaude: só em pasta absoluta do PATH, só .exe, .cmd ou .bat', { skip: !win }, (t) => {
  const base = mkdtempSync(path.join(tmpdir(), 'tia-chat-path-'));
  const antes = process.cwd();
  t.after(() => { process.chdir(antes); rmSync(base, { recursive: true, force: true }); });
  for (const d of ['local/bin', 'boa pasta', 'js']) mkdirSync(path.join(base, d), { recursive: true });
  writeFileSync(path.join(base, 'claude.exe'), '');
  writeFileSync(path.join(base, 'local/bin/claude.exe'), '');
  writeFileSync(path.join(base, 'boa pasta/claude.cmd'), '');
  writeFileSync(path.join(base, 'js/claude.js'), '');
  process.chdir(base);
  const semUnidade = path.join(base, 'local/bin').slice(2);
  assert.equal(acharClaude({ PATH: `.;local\\bin;;${semUnidade};C:local;%NADA%\\x` }), null, 'nada da pasta atual');
  assert.equal(acharClaude({ Path: `.;"${path.join(base, 'boa pasta')}"` }), path.join(base, 'boa pasta', 'claude.cmd'));
  assert.equal(acharClaude({ PATH: path.join(base, 'js'), PATHEXT: '.JS' }), null);
  assert.equal(acharClaude({}), null);
});

test('montarComando: .exe direto; .cmd pelo cmd.exe do Windows, com o caminho fora da linha de comando', { skip: !win }, () => {
  const exe = montarComando('C:\\x y\\claude.exe', ['-p'], { SystemRoot: 'C:\\Windows' });
  assert.deepEqual([exe.arquivo, exe.args, exe.literal], ['C:\\x y\\claude.exe', ['-p'], false]);
  const cmd = montarComando('C:\\a & b\\%PATH%\\claude.cmd', ['-p', 'com espaço'], { SystemRoot: 'C:\\Windows' });
  assert.equal(cmd.arquivo, 'C:\\Windows\\System32\\cmd.exe');
  assert.equal(cmd.literal, true);
  assert.ok(!cmd.args.join(' ').includes('a & b'));
  // /d: sem os comandos de AutoRun que a pessoa ou outro programa pôs no registro; /v:off: "!" é só texto.
  assert.deepEqual(cmd.args, ['/d', '/v:off', '/s', '/c', '""%TERMINAL_IA_CLAUDE%" -p "com espaço""']);
  assert.equal(cmd.env.TERMINAL_IA_CLAUDE, 'C:\\a & b\\%PATH%\\claude.cmd');
  for (const ruim of ['a"b', 'a%b', 'a&b', 'a\nb', 'a|b', 'a^b', 'a!b', 'a>b']) assert.throws(() => montarComando('C:\\x\\claude.cmd', [ruim], {}), /cmd\.exe/, JSON.stringify(ruim));
  // O argumento vazio (`--tools ""`) vai como "": o claude.cmd o repassa ao node como um argumento vazio.
  assert.equal(montarComando('C:\\x\\claude.cmd', ['--tools', '', '-p'], {}).args.at(-1), '""%TERMINAL_IA_CLAUDE%" --tools "" -p"');
});

test('ambiente: mantém o login da pessoa, tira a sessão do Claude que abriu o app e desliga memória e conectores', () => {
  const e = ambienteDoChat({ Path: 'x', CLAUDE_CONFIG_DIR: 'D:\\claude', ANTHROPIC_API_KEY: 'k', CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDE_CODE_USE_BEDROCK: '1', HTTPS_PROXY: 'p',
    CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_MESSAGING_SOCKET: 'm', CLAUDE_CODE_MESSAGING_TOKEN: 'm', CLAUDE_CODE_CHILD_SESSION: '1', CLAUDE_PID: '1', CLAUDE_EFFORT: 'max', AI_AGENT: 'x', ELECTRON_RUN_AS_NODE: '1' });
  for (const k of ['Path', 'CLAUDE_CONFIG_DIR', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'HTTPS_PROXY']) assert.ok(e[k], k);
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_PID', 'CLAUDE_EFFORT', 'AI_AGENT', 'ELECTRON_RUN_AS_NODE']) assert.equal(e[k], undefined, k);
  assert.equal(e.CLAUDE_CODE_DISABLE_AUTO_MEMORY, '1');
  assert.equal(e.CLAUDE_CODE_DISABLE_CLAUDE_MDS, '1');
  assert.equal(e.ENABLE_CLAUDEAI_MCP_SERVERS, 'false');
  assert.equal(e.NoDefaultCurrentDirectoryInExePath, '1');
  // Prazos da conexão: os do Chat, se a pessoa não definiu os dela.
  assert.deepEqual([e.API_TIMEOUT_MS, e.CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS, e.CLAUDE_CODE_MAX_RETRIES], ['300000', '30000', '3']);
  assert.equal(ambienteDoChat({ API_TIMEOUT_MS: '900000' }).API_TIMEOUT_MS, '900000');
});

test('versão mínima: a primeira em que o texto da pessoa não abre arquivo', () => {
  for (const v of ['2.1.280', '2.1.341', '2.2.0', '3.0.0']) assert.equal(versaoServe(v), true, v);
  for (const v of ['2.1.279', '2.0.999', '1.9.9']) assert.equal(versaoServe(v), false, v);
});

// ---- processo de verdade

interface Ligado { p: ProcessoClaude; m: Montador; fins: FimProcesso[] }
function ligar(c: Cena, prazo?: number): Ligado {
  const l: Ligado = { m: new Montador(), fins: [], p: null as unknown as ProcessoClaude };
  l.p = new ProcessoClaude({
    comando: c.comando(c.caminho, ARGUMENTOS, ambienteDoChat(c.env)), pasta: c.pasta, prazoFechar: prazo,
    aoItem: (i) => { l.m.receber(i); }, aoFim: (f) => { l.fins.push(f); },
  });
  return l;
}
const terminou = (l: Ligado) => ate(() => l.m.fim !== null, 'fim da resposta');

for (const jeito of JEITOS) {
  const teste = (nome: string, fn: (t: TestContext, c: (env?: Record<string, string>) => Cena, j: Jeito) => Promise<void>) =>
    test(`${jeito}: ${nome}`, (t) => fn(t, (env) => montarCena(t, jeito, env), jeito));

  teste('argumentos, pasta e ambiente chegam iguais; duas perguntas no mesmo processo; fechar a entrada termina', async (_t, cena) => {
    const c = cena();
    const l = ligar(c);
    l.p.perguntar('olá "mundo" %PATH% & ação 👩‍💻\nlinha 2', null);
    await terminou(l);
    assert.equal(l.m.texto, 'Você disse: olá "mundo" %PATH% & ação 👩‍💻\nlinha 2.');
    l.m = new Montador();
    l.p.perguntar('CONTEXTO', 'antes');
    await terminou(l);
    assert.deepEqual(JSON.parse(l.m.texto), { blocos: ['antes', 'CONTEXTO'], perguntas: 2 });
    const { args, cwd, env } = c.chamada();
    assert.deepEqual(args, [...ARGUMENTOS]);
    assert.equal(cwd.toLowerCase(), c.pasta.toLowerCase());
    assert.ok(env.includes('CLAUDE_CODE_DISABLE_AUTO_MEMORY'));
    assert.deepEqual(readdirSync(c.pasta), [], 'a pasta de trabalho continua vazia');
    assert.equal(c.abertos(), 1);
    await l.p.encerrar();
    await ate(() => c.vivos() === 0, 'nenhum vivo', 1000);
    assert.equal(l.fins.length, 1);
  });

  teste('interrompe pelo protocolo e o processo segue útil', async (_t, cena) => {
    const c = cena();
    const l = ligar(c);
    l.p.perguntar('LENTO', null);
    await ate(() => l.m.texto.length > 10, 'texto');
    l.p.interromper();
    await terminou(l);
    assert.equal(l.m.fim!.ok, false);
    assert.ok(l.m.texto.startsWith('p0 p1 ') && !l.m.texto.includes('p199'));
    l.m = new Montador();
    l.p.perguntar('de novo', null);
    await terminou(l);
    assert.equal(l.m.texto, 'Você disse: de novo.');
    await l.p.encerrar();
  });

  teste('encerrar no meio da resposta: interrompe antes de fechar a entrada', async (_t, cena) => {
    const c = cena();
    const l = ligar(c, 5000);
    l.p.perguntar('LENTO', null);
    await ate(() => l.m.texto.length > 10, 'texto');
    const t0 = Date.now();
    await l.p.encerrar();
    assert.ok(Date.now() - t0 < 3000, 'saiu sozinho');
    assert.deepEqual(c.entrada().map((x) => x.type), ['user', 'control_request']);
  });

  teste('desistir de ler a versão encerra o processo na hora', async (_t, cena) => {
    const c = cena({ FALSO_VERSAO: 'travada' });
    const d = new AbortController();
    const leitura = lerVersao(c.comando(c.caminho, ['--version'], c.env), c.pasta, 30_000, d.signal);
    await ate(() => c.vivos() === 1, 'aberto');
    d.abort();
    assert.equal(await leitura, null);
    await ate(() => c.vivos() === 0, 'encerrado', 1000);
    assert.equal(await lerVersao(c.comando(c.caminho, ['--version'], c.env), c.pasta, 30_000, d.signal), null);
    assert.equal(c.abertos(), 1, 'quem já desistiu não abre outro');
  });

  teste('saiu e deixou um neto com a saída aberta: lê o que ainda vem por 1 s e termina', async (_t, cena) => {
    const c = cena();
    const l = ligar(c);
    l.p.perguntar('HERDEIRO', null);
    await ate(() => l.fins.length > 0, 'fim do processo', 8000);
    assert.equal(l.m.texto, 'antes de sair e depois', 'o que chegou depois da saída conta');
    assert.equal(c.vivos(), 1, 'o neto continua, e não prende o app');
  });

  teste('processo que ignora tudo é morto com os filhos, dentro do prazo', async (_t, cena) => {
    const c = cena();
    const l = ligar(c, 300);
    l.p.perguntar('NETO', null);
    await ate(() => c.abertos() === 2 && l.m.texto !== '', 'neto');
    assert.equal(c.vivos(), 2);
    const t0 = Date.now();
    await l.p.encerrar();
    assert.ok(Date.now() - t0 >= 250, 'primeiro pede');
    await ate(() => c.vivos() === 0, 'árvore encerrada', 3000);
    assert.equal(l.fins.length, 1);
  });

  teste('encerrar com prazo 0 mata na hora; encerrar duas vezes não faz mal', async (_t, cena) => {
    const c = cena();
    const l = ligar(c);
    l.p.perguntar('SURDO', null);
    await ate(() => l.m.texto !== '', 'texto');
    await Promise.all([l.p.encerrar(), l.p.encerrar(0)]);
    await ate(() => c.vivos() === 0, 'encerrado', 1500);
    await l.p.encerrar();
    assert.equal(l.fins.length, 1);
  });

  teste('queda no meio: entrega o que veio e avisa uma vez só', async (_t, cena) => {
    const l = ligar(cena());
    l.p.perguntar('CAI', null);
    await ate(() => l.fins.length > 0, 'fim do processo');
    assert.equal(l.m.texto, 'metade da resposta');
    assert.equal(l.m.fim, null);
    l.p.perguntar('depois de morto', null);
    l.p.interromper();
    await espera(100);
    assert.equal(l.fins.length, 1);
  });

  teste('lixo, UTF-8 cortado entre blocos, linha de 5 MB, saída sem fim de linha e entrada fechada pelo Claude', async (_t, cena) => {
    const c = cena();
    const l = ligar(c);
    l.p.perguntar('LIXO', null);
    await terminou(l);
    assert.equal(l.m.texto, 'ação 👩‍💻 ok');
    l.m = new Montador();
    l.p.perguntar('PESQUISA preço do café', null);
    await terminou(l);
    assert.equal(l.m.texto, 'Achei: preço do café');
    l.m = new Montador();
    l.p.perguntar('SEMLINHA', null);
    await ate(() => l.fins.length > 0, 'fim do processo');
    assert.deepEqual([l.m.texto, l.m.fim?.ok], ['fim sem linha', true], 'a última linha é lida antes de avisar o fim');
    const e = ligar(c, 300);
    e.p.perguntar('FECHAENTRADA', null);
    await terminou(e);
    e.m = new Montador();
    for (let i = 0; i < 20; i++) e.p.perguntar('x'.repeat(50_000), null); // EPIPE não derruba o app
    await espera(100);
    await e.p.encerrar();
    await ate(() => c.vivos() === 0, 'nenhum vivo', 1000);
  });

  teste('Claude antigo demais para as opções: diz isso', async (_t, cena) => {
    const l = ligar(cena({ FALSO_SEM_OPCAO: '1' }));
    l.p.perguntar('oi', null);
    await ate(() => l.fins.length > 0, 'fim do processo');
    assert.equal(l.fins[0]!.opcaoDesconhecida, true);
  });

  teste('lê a versão; versão que trava não prende o app nem deixa processo', async (_t, cena) => {
    const c = cena({ FALSO_VERSAO: '2.1.300' });
    const ler = (x: Cena, limite?: number) => lerVersao(x.comando(x.caminho, ['--version'], x.env), x.pasta, limite);
    assert.equal(await ler(c), '2.1.300');
    const t0 = Date.now();
    const travada = cena({ FALSO_VERSAO: 'travada' });
    assert.equal(await ler(travada, 1000), null);
    assert.ok(Date.now() - t0 < 5000);
    assert.equal(travada.abertos(), 1);
    await ate(() => travada.vivos() === 0, 'encerrado', 1000);
  });
}

const NODE = (codigo: string): Comando => ({ arquivo: process.execPath, args: ['-e', codigo], literal: false, env: process.env });
test('rodarCurto: o código e as duas saídas em UTF-8, inteiras até o teto; o que passa dele é cortado', async () => {
  const r = await rodarCurto(NODE("process.stdout.write('ação ✓'); process.stderr.write('avisó'); process.exitCode = 3"), tmpdir());
  assert.deepEqual(r, { codigo: 3, saida: 'ação ✓', erro: 'avisó', cortado: false });
  const grande = await rodarCurto(NODE("process.stdout.write('x'.repeat(300000))"), tmpdir(), { teto: 1000 });
  assert.equal(grande.codigo, 0);
  assert.ok(grande.saida.length >= 1000 && grande.saida.length < 300_000, String(grande.saida.length));
  assert.equal((await rodarCurto(NODE("process.stdout.write('x'.repeat(300000))"), tmpdir())).saida.length, 300_000);
});

test('rodarCurto: quem acaba e deixa um programa com a saída aberta já respondeu: não espera por ele', async (t) => {
  // A resposta é o número do programa que fica: o teste o encerra.
  const solto = "const f = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 100000)'], { stdio: 'inherit', detached: true }); f.unref(); process.stdout.write(String(f.pid)); process.exitCode = 3";
  let deixou = 0;
  const rodar = async (c: Comando, desistir?: AbortSignal): Promise<FimCurto> => {
    const r = await rodarCurto(c, tmpdir(), { limite: 120_000, desistir, aoDeixarFilho: () => { deixou++; } });
    assert.match(r.saida, /^\d+$/);
    process.kill(Number(r.saida)); // vivo: senão, lança
    return { ...r, saida: '' };
  };
  const t0 = Date.now();
  assert.deepEqual(await rodar(NODE(solto)), { codigo: 3, saida: '', erro: '', cortado: false });
  assert.ok(Date.now() - t0 < 80_000, 'não espera o programa que ficou');
  assert.equal(deixou, 1);
  await rodarCurto(NODE("process.stdout.write('oi')"), tmpdir(), { aoDeixarFilho: () => { deixou++; } });
  assert.equal(deixou, 1, 'quem não deixa ninguém');
  // Encerrado no meio, com um programa que a árvore não alcança: quem o abriu já tinha acabado.
  const pasta = mkdtempSync(path.join(tmpdir(), 'tia-solto-'));
  t.after(() => { rmSync(pasta, { recursive: true, force: true }); });
  const marca = path.join(pasta, 'abriu');
  const preso = NODE(`require('node:child_process').spawnSync(process.execPath, ['-e', ${JSON.stringify(solto)}], { stdio: 'inherit' }); require('node:fs').writeFileSync(${JSON.stringify(marca)}, ''); setInterval(() => {}, 1000)`);
  const corte = new AbortController();
  const cortado = rodar(preso, corte.signal);
  await ate(() => existsSync(marca), 'quem o abriu acabou', 60_000);
  corte.abort();
  assert.deepEqual(await cortado, { codigo: null, saida: '', erro: '', cortado: true });
  assert.equal(deixou, 2);
});

test('rodarCurto: passou do limite ou desistiram, cortado, sem código e com o que já tinha lido; programa que não abre também não lança', async () => {
  const preso = NODE("process.stdout.write('oi'); setInterval(() => {}, 1000)");
  assert.deepEqual(await rodarCurto(preso, tmpdir(), { limite: 4000 }), { codigo: null, saida: 'oi', erro: '', cortado: true });
  const c = new AbortController();
  setTimeout(() => { c.abort(); }, 100);
  const t0 = Date.now();
  const r = await rodarCurto(preso, tmpdir(), { desistir: c.signal, limite: 120_000 });
  assert.deepEqual([r.codigo, r.cortado], [null, true]);
  assert.ok(Date.now() - t0 < 60_000, 'desistir não espera o limite');
  const nada = { codigo: null, saida: '', erro: '', cortado: true };
  assert.deepEqual(await rodarCurto(preso, tmpdir(), { desistir: c.signal }), nada, 'já desistiram: nem abre');
  assert.deepEqual(await rodarCurto({ arquivo: path.join(tmpdir(), 'nao-existe-xyz.exe'), args: [], literal: false, env: {} }, tmpdir()), { ...nada, cortado: false });
  assert.deepEqual(await rodarCurto({ arquivo: 'a\0b', args: [], literal: false, env: {} }, tmpdir()), { ...nada, cortado: false });
});

test('programa que não existe: avisa o fim, sem exceção', async (t) => {
  const c = montarCena(t, 'exe');
  const fins: FimProcesso[] = [];
  const p = new ProcessoClaude({ comando: { arquivo: path.join(c.base, 'nao-existe.exe'), args: [], literal: false, env: {} }, pasta: c.pasta, aoItem: () => {}, aoFim: (f) => { fins.push(f); } });
  p.perguntar('oi', null);
  await ate(() => fins.length === 1, 'fim');
  await p.encerrar();
  assert.equal(await lerVersao({ arquivo: path.join(c.base, 'nao-existe.exe'), args: [], literal: false, env: {} }, c.pasta), null);
});
