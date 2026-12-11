// O Codex como processo de verdade (simulado em apoio/codex-falso.mjs, direto e pelo codex.cmd do npm), e a linha de comando.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  ARGUMENTOS_CODEX, INSTRUCAO_CODEX, VERSAO_MINIMA_CODEX, acharCodex, ambienteDoCodex, montarComandoCodex, versaoServeCodex,
} from '../src/main/chat/comando-codex.ts';
import { lerVersao } from '../src/main/chat/comando.ts';
import { ProcessoCodex } from '../src/main/chat/processo-codex.ts';
import type { FimProcesso } from '../src/main/chat/processo.ts';
import { MontadorCodex } from '../src/main/chat/montador-codex.ts';
import { JEITOS, ate, espera, montarCena } from './apoio/chat.ts';
import type { Cena } from './apoio/chat.ts';

const win = process.platform === 'win32';

// ---- comando

test('linha de comando: a medida em fatos.md, sem nada da pessoa nem caminho, pergunta pela entrada', () => {
  const com = (o: string) => ARGUMENTOS_CODEX[ARGUMENTOS_CODEX.indexOf(o) + 1];
  assert.equal(ARGUMENTOS_CODEX[0], 'exec');
  assert.equal(ARGUMENTOS_CODEX.at(-1), '-', 'a pergunta vem toda pela entrada');
  for (const o of ['--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check']) assert.ok(ARGUMENTOS_CODEX.includes(o), o);
  assert.equal(com('--sandbox'), 'read-only');
  assert.equal(com('--color'), 'never');
  const c = ARGUMENTOS_CODEX.filter((_a, i) => ARGUMENTOS_CODEX[i - 1] === '-c');
  assert.deepEqual(c, [
    'approval_policy=never', 'web_search=live', 'project_doc_max_bytes=0', 'skills.bundled.enabled=false', 'skills.include_instructions=false',
    'history.persistence=none', 'analytics.enabled=false', 'feedback.enabled=false', 'check_for_update_on_startup=false',
    'model_reasoning_summary=auto', `developer_instructions=${INSTRUCAO_CODEX}`,
  ]);
  const desligadas = ARGUMENTOS_CODEX.filter((_a, i) => ARGUMENTOS_CODEX[i - 1] === '--disable');
  for (const f of ['shell_tool', 'unified_exec', 'view_image', 'image_generation', 'multi_agent', 'multi_agent_v2', 'hooks', 'plugins', 'apps',
    'browser_use', 'browser_use_external', 'computer_use', 'in_app_browser', 'memories', 'goals', 'sleep_tool', 'tool_suggest',
    'skill_mcp_dependency_install', 'shell_snapshot', 'daemon_auto_start', 'daemon_updates', 'remote_plugin', 'workspace_dependencies',
    'tool_call_mcp_elicitation', 'unbounded_connection_retries']) assert.ok(desligadas.includes(f), f);
  assert.ok(!desligadas.includes('code_mode_host'), 'sem ele não há pesquisa');
  assert.equal(desligadas.length, 25);
  for (const proibida of ['-C', '--cd', '--dangerously-bypass-approvals-and-sandbox', '--full-auto', 'openai_base_url', 'cli_auth_credentials_store']) {
    assert.ok(!ARGUMENTOS_CODEX.some((a) => a === proibida || a.startsWith(`${proibida}=`)), proibida);
  }
  for (const a of ARGUMENTOS_CODEX) assert.doesNotMatch(a, /["%^&|<>!\r\n]|^$|\\$/, 'nada que o cmd.exe interprete');
});

test('versão mínima: a medida', () => {
  assert.equal(VERSAO_MINIMA_CODEX, '0.175.0');
  for (const v of ['0.175.0', '0.175.1', '0.180.0', '1.0.0']) assert.equal(versaoServeCodex(v), true, v);
  for (const v of ['0.174.9', '0.166.0', '0.99.0']) assert.equal(versaoServeCodex(v), false, v);
});

test('ambiente: mantém o login e a pasta do Codex da pessoa; bancos do Codex na pasta do app; tira sessões de fora', () => {
  const e = ambienteDoCodex({ Path: 'x', CODEX_HOME: 'D:\\codex', OPENAI_API_KEY: 'k', HTTPS_PROXY: 'p', CODEX_SQLITE_HOME: 'D:\\outra', rust_log: 'trace',
    CLAUDECODE: '1', ELECTRON_RUN_AS_NODE: '1', CODEX_SANDBOX: 'seatbelt', CODEX_SANDBOX_NETWORK_DISABLED: '1', CODEX_THREAD_ID: 't' }, 'C:\\app\\chat-codex');
  for (const k of ['Path', 'CODEX_HOME', 'OPENAI_API_KEY', 'HTTPS_PROXY']) assert.ok(e[k], k);
  for (const k of ['CLAUDECODE', 'ELECTRON_RUN_AS_NODE', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'CODEX_THREAD_ID', 'rust_log']) assert.equal(e[k], undefined, k);
  assert.deepEqual([e.CODEX_SQLITE_HOME, e.RUST_LOG, e.NoDefaultCurrentDirectoryInExePath], ['C:\\app\\chat-codex', 'error', '1']);
});

test('acharCodex: só em pasta absoluta do PATH, só .exe, .cmd ou .bat', { skip: !win }, (t) => {
  const base = mkdtempSync(path.join(tmpdir(), 'tia-acharcodex-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  for (const d of ['npm', 'js']) mkdirSync(path.join(base, d));
  writeFileSync(path.join(base, 'npm', 'codex.cmd'), '');
  writeFileSync(path.join(base, 'js', 'codex.js'), '');
  assert.equal(acharCodex({ PATH: `.;npm;${path.join(base, 'npm')}` }), path.join(base, 'npm', 'codex.cmd'));
  assert.equal(acharCodex({ PATH: path.join(base, 'js'), PATHEXT: '.JS' }), null);
  assert.equal(acharCodex({}), null);
});

test('comando pelo codex.cmd: caminho numa variável própria, argumentos entre aspas', () => {
  const cmd = montarComandoCodex('C:\\a & b\\%PATH%\\codex.cmd', ['exec', '-c', 'approval_policy=never'], { SystemRoot: 'C:\\Windows' });
  assert.deepEqual(cmd.args, ['/d', '/v:off', '/s', '/c', '""%TERMINAL_IA_CODEX%" exec -c "approval_policy=never""']);
  assert.equal(cmd.env.TERMINAL_IA_CODEX, 'C:\\a & b\\%PATH%\\codex.cmd');
  assert.equal(cmd.env.TERMINAL_IA_CLAUDE, undefined);
  assert.equal(montarComandoCodex('C:\\x\\codex.exe', ['exec'], {}).literal, false);
});

// ---- processo de verdade

interface Ligado { p: ProcessoCodex; m: MontadorCodex; fins: FimProcesso[] }
function ligar(c: Cena, prazo?: number): Ligado {
  const l: Ligado = { m: new MontadorCodex(), fins: [], p: null as unknown as ProcessoCodex };
  l.p = new ProcessoCodex({
    comando: c.comando(c.caminho, ARGUMENTOS_CODEX, ambienteDoCodex(c.env, path.join(c.base, 'dados', 'chat-codex'))), pasta: c.pasta, prazoFechar: prazo,
    aoItem: (i) => { l.m.receber(i); }, aoFim: (f) => { l.fins.push(f); },
  });
  return l;
}
const saiu = (l: Ligado) => ate(() => l.fins.length > 0, 'fim do processo');

for (const jeito of JEITOS) {
  const teste = (nome: string, fn: (t: TestContext, c: (env?: Record<string, string>) => Cena) => Promise<void>) =>
    test(`codex ${jeito}: ${nome}`, (t) => fn(t, (env) => montarCena(t, jeito, env, 'codex')));

  teste('argumentos, pasta e ambiente chegam iguais; contexto e pergunta pela entrada; responde e sai sozinho', async (_t, cena) => {
    const c = cena();
    const l = ligar(c);
    const pergunta = 'olá "mundo" %PATH% & ação 👩‍💻\nlinha 2 \ud83d';
    l.p.perguntar(pergunta, 'Contexto antes. Fim das mensagens anteriores. A pergunta nova é todo o texto a seguir.\n\n');
    await saiu(l);
    assert.equal(l.m.texto, 'Codex disse: olá "mundo" %PATH% & ação 👩‍💻\nlinha 2 \ufffd');
    assert.equal(l.m.fim?.ok, true);
    assert.equal(c.entradaTexto(), `Contexto antes. Fim das mensagens anteriores. A pergunta nova é todo o texto a seguir.\n\n${pergunta.slice(0, -1)}\ufffd`, 'metade de emoji vira U+FFFD');
    const { args, cwd, valores } = c.chamada();
    assert.deepEqual(args, [...ARGUMENTOS_CODEX]);
    assert.equal(cwd.toLowerCase(), c.pasta.toLowerCase());
    assert.deepEqual(valores, { CODEX_SQLITE_HOME: path.join(c.base, 'dados', 'chat-codex'), RUST_LOG: 'error', NoDefaultCurrentDirectoryInExePath: '1', CODEX_SANDBOX: null, CLAUDECODE: null });
    assert.ok(!args.some((a) => a.includes(pergunta.slice(0, 5))), 'o texto da pessoa nunca na linha de comando');
    assert.deepEqual(readdirSync(c.pasta), [], 'a pasta de trabalho continua vazia');
    await ate(() => c.vivos() === 0, 'nenhum vivo', 2000);
    assert.equal(l.fins.length, 1);
    l.p.perguntar('outra', null);
    await l.p.encerrar();
    assert.equal(c.abertos(), 1, 'uma pergunta por processo');
  });

  teste('Parar mata a árvore inteira, com o neto, e o que não chegou se perde', async (_t, cena) => {
    const c = cena();
    const l = ligar(c, 30_000);
    l.p.perguntar('NETO', null);
    await ate(() => c.abertos() === 2 && l.m.atividade?.tipo === 'pensando', 'neto');
    assert.equal(c.vivos(), 2);
    const t0 = Date.now();
    l.p.interromper();
    await saiu(l);
    assert.ok(Date.now() - t0 < 5000, 'na hora, sem esperar o prazo de fechar');
    await ate(() => c.vivos() === 0, 'árvore encerrada', 3000);
    assert.deepEqual([l.m.texto, l.m.fim], ['', null]);
    l.p.interromper();
    await l.p.encerrar();
    assert.equal(l.fins.length, 1);
  });

  teste('encerrar antes da pergunta: a entrada fecha e ele sai; prazo 0 mata na hora', async (_t, cena) => {
    const c = cena();
    const l = ligar(c);
    await ate(() => c.vivos() === 1, 'aberto');
    await l.p.encerrar();
    assert.equal(l.fins.length, 1);
    const m = ligar(c);
    m.p.perguntar('LENTO', null);
    await ate(() => c.vivos() === 1 && m.m.atividade !== null, 'pensando');
    await Promise.all([m.p.encerrar(0), m.p.encerrar()]);
    await ate(() => c.vivos() === 0, 'encerrado', 2000);
    assert.equal(m.fins.length, 1);
  });

  teste('versão antiga recusa as opções: o fim diz, e nada do stderr vai para a resposta', async (_t, cena) => {
    const l = ligar(cena({ FALSO_SEM_OPCAO: '1' }));
    l.p.perguntar('oi', null);
    await saiu(l);
    assert.equal(l.fins[0]?.opcaoDesconhecida, true);
    assert.equal(l.m.texto, '');
  });

  teste('queda do processo no meio, sem fim do turno; versão lida pelo --version', async (_t, cena) => {
    const c = cena();
    const l = ligar(c);
    l.p.perguntar('CAI', null);
    await saiu(l);
    assert.deepEqual([l.m.fim, l.fins[0]?.opcaoDesconhecida], [null, false]);
    assert.equal(await lerVersao(c.comando(c.caminho, ['--version'], c.env), c.pasta), '0.175.0');
    await espera(10);
  });
}
