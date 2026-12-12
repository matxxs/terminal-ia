// Captura do código da conversa do Claude (SessionStart): o gancho no --settings, a linha na fila e o aviso ao main.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENTOS_HOOK, EVENTOS_SESSAO, montarConfigHooks, prepararHooks } from '../src/main/subagentes/hooks-config.ts';
import { interpretarLinhaFila, ObservadorFila } from '../src/main/subagentes/fila.ts';
import { criarServicoSubagentes } from '../src/main/subagentes/servico.ts';

const FONTE = fileURLToPath(new URL('../src/main/subagentes/hook.cjs', import.meta.url));
const INICIO = readFileSync(new URL('./fixtures/subagente/hook-session-start.json', import.meta.url), 'utf8');
const K1 = (JSON.parse(INICIO) as { session_id: string }).session_id;
const K2 = '6e1d2d5f-8a3b-4c9f-ab62-3a4d7e8f9b01';
const esperar = async (cond: () => boolean, ms = 10_000): Promise<void> => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 10)); }
};
function pasta(t: TestContext, nome: string): string {
  const d = mkdtempSync(join(tmpdir(), nome));
  t.after(() => { try { rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* não esconde o erro do teste */ } });
  return d;
}
const linha = (evento: string, sessionId: unknown = K1, ts: unknown = 1): string => JSON.stringify({ evento, ts, session_id: sessionId });

test('o SessionStart entra no claude-settings.json (com os painéis) e sozinho no claude-sessao.json (sem eles)', (t) => {
  assert.deepEqual([...EVENTOS_HOOK], ['SubagentStart', 'SubagentStop', 'SessionEnd', 'SessionStart']);
  assert.deepEqual([...EVENTOS_SESSAO], ['SessionStart']);
  assert.deepEqual(JSON.parse(montarConfigHooks('C:/a b/hook.cjs', EVENTOS_SESSAO)),
    { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node "C:/a b/hook.cjs" SessionStart', async: true }] }] } });
  const dir = pasta(t, 'captura com espaco ');
  const r = prepararHooks({ pastaUserData: dir, fonteHook: FONTE, nodeDisponivel: true });
  if (!r.ok) throw new Error(r.motivo);
  assert.equal(r.arquivoSessao, join(dir, 'hooks', 'claude-sessao.json'));
  assert.deepEqual(Object.keys((JSON.parse(readFileSync(r.arquivoSettings, 'utf8')) as { hooks: object }).hooks), [...EVENTOS_HOOK]);
  assert.deepEqual(Object.keys((JSON.parse(readFileSync(r.arquivoSessao, 'utf8')) as { hooks: object }).hooks), ['SessionStart']);
});

test('hook.cjs grava o SessionStart na fila só com os campos de sempre, e nada em stdout (o Claude poria isso na conversa)', (t) => {
  const dir = pasta(t, 'hook sessao ');
  const hook = join(dir, 'hook.cjs');
  copyFileSync(FONTE, hook);
  const r = spawnSync(process.execPath, [hook, 'SessionStart'], {
    input: INICIO, encoding: 'utf8', timeout: 10_000, env: { ...process.env, TERMINAL_IA_TERMINAL_ID: 't-1' },
  });
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
  const linhas = readFileSync(join(dir, 'fila', 't-1.jsonl'), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x) as Record<string, unknown>);
  assert.equal(linhas.length, 1);
  const { ts, ...campos } = linhas[0]!;
  assert.equal(typeof ts, 'number');
  assert.deepEqual(campos, { evento: 'SessionStart', session_id: K1, transcript_path: (JSON.parse(INICIO) as { transcript_path: string }).transcript_path });
});

test('interpretarLinhaFila: SessionStart com UUID vira "conversa"; fora do formato, descartado; o resto igual', () => {
  assert.deepEqual(interpretarLinhaFila(linha('SessionStart'), 't-1'), { tipo: 'conversa', terminalId: 't-1', conversa: K1, ts: 1 });
  for (const ruim of ['s1', '', `${K1}x`, 'abc-def', null, 42]) {
    assert.deepEqual(interpretarLinhaFila(linha('SessionStart', ruim), 't-1'), { tipo: 'invalido', motivo: 'session_id' }, String(ruim));
  }
  assert.deepEqual(interpretarLinhaFila(linha('SessionStart', K1, 'x'), 't-1'), { tipo: 'invalido', motivo: 'ts' });
  assert.equal(interpretarLinhaFila(linha('SessionEnd'), 't-1').tipo, 'sinal');
});

test('ObservadorFila: cada SessionStart chama aoConversa (o /clear troca o código); um aoConversa que lança não perde as seguintes', async (t) => {
  const dir = pasta(t, 'fila sessao ');
  const conversas: string[] = [];
  let lancar = true;
  const f = new ObservadorFila({
    pasta: dir, intervaloMs: 20, aoSinal: () => {},
    aoConversa: (id, c) => { conversas.push(`${id} ${c}`); if (lancar) { lancar = false; throw new Error('banco'); } },
  });
  try {
    f.iniciar();
    appendFileSync(join(dir, 't-1.jsonl'), `${linha('SessionStart')}\n${linha('SessionStart', K2, 2)}\n`);
    await esperar(() => conversas.length === 2);
    assert.deepEqual(conversas, [`t-1 ${K1}`, `t-1 ${K2}`]);
  } finally { f.parar(); }
});

test('serviço: o código chega ao main com e sem os painéis; sem eles o Claude recebe só o claude-sessao.json', async (t) => {
  for (const paineis of [true, false]) {
    const dir = pasta(t, 'servico sessao ');
    const conversas: string[] = [];
    const s = criarServicoSubagentes({
      pastaUserData: join(dir, 'dados'), fonteHook: FONTE, raizProjetos: join(dir, 'claude', 'projects'), nodeDisponivel: true,
      ligado: () => paineis, aoEvento: () => {}, aoDados: () => {}, intervaloFilaMs: 20,
      aoConversa: (id, c) => { conversas.push(`${id} ${c}`); },
    });
    try {
      const x = s.extrasClaude({ terminalId: 't-1', comando: 'C:\\bin\\claude.exe', cwd: dir });
      const arquivo = paineis ? 'claude-settings.json' : 'claude-sessao.json';
      assert.deepEqual(x, { args: ['--settings', join(dir, 'dados', 'hooks', arquivo)], env: { TERMINAL_IA_TERMINAL_ID: 't-1' } }, arquivo);
      mkdirSync(join(dir, 'dados', 'hooks', 'fila'), { recursive: true });
      appendFileSync(join(dir, 'dados', 'hooks', 'fila', 't-1.jsonl'), `${linha('SessionStart')}\n`);
      await esperar(() => conversas.length === 1);
      assert.deepEqual(conversas, [`t-1 ${K1}`]);
      assert.deepEqual(s.estado(), { disponivel: true, motivo: null, ativos: [] });
    } finally { s.parar(); }
  }
});
