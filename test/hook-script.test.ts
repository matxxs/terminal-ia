import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FONTE = new URL('../src/main/subagentes/hook.cjs', import.meta.url);
const fixture = (n: string): string => readFileSync(new URL(`./fixtures/subagente/${n}`, import.meta.url), 'utf8');

function preparar(): { dir: string; hook: string; fila: (id: string) => string } {
  const dir = mkdtempSync(join(tmpdir(), 'hook com espaco '));
  const hook = join(dir, 'hook.cjs');
  copyFileSync(FONTE, hook);
  return { dir, hook, fila: (id) => join(dir, 'fila', `${id}.jsonl`) };
}
const linhas = (arquivo: string) => readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const rodar = (hook: string, evento: string, entrada: string, id?: string) =>
  spawnSync(process.execPath, [hook, evento], {
    input: entrada, encoding: 'utf8', timeout: 10000,
    env: { ...process.env, TERMINAL_IA_TERMINAL_ID: id ?? '' },
  });

test('grava uma linha só com os campos permitidos', () => {
  const p = preparar();
  try {
    const entrada = JSON.stringify({ ...JSON.parse(fixture('hook-subagent-start.json')), segredo: 'não copiar' });
    const r = rodar(p.hook, 'SubagentStart', entrada, 't-1');
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
    const [l] = linhas(p.fila('t-1'));
    const orig = JSON.parse(fixture('hook-subagent-start.json'));
    assert.equal(l.evento, 'SubagentStart');
    assert.equal(typeof l.ts, 'number');
    assert.equal(l.session_id, orig.session_id);
    assert.equal(l.agent_id, orig.agent_id);
    assert.equal(l.agent_type, orig.agent_type);
    assert.equal(l.transcript_path, orig.transcript_path);
    assert.equal('segredo' in l, false);
    assert.equal('prompt_id' in l, false);
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('sem id, id inválido, evento desconhecido ou JSON quebrado: não grava nada e sai com 0', () => {
  const p = preparar();
  try {
    const ok = fixture('hook-subagent-start.json');
    for (const [ev, entrada, id] of [
      ['SubagentStart', ok, undefined], ['SubagentStart', ok, '../x'], ['SubagentStart', ok, 'a b'],
      ['Outro', ok, 't-1'], ['SubagentStart', '{quebrado', 't-1'], ['SubagentStart', '[]', 't-1'],
    ] as [string, string, string | undefined][]) {
      const r = rodar(p.hook, ev, entrada, id);
      assert.equal(r.status, 0);
      assert.equal(r.stdout + r.stderr, '');
    }
    assert.equal(existsSync(join(p.dir, 'fila', 't-1.jsonl')), false);
    assert.equal(existsSync(join(p.dir, 'fila', '..', 'x.jsonl')), false);
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('last_assistant_message acima de 4096 bytes é descartado; abaixo é mantido', () => {
  const p = preparar();
  try {
    const base = JSON.parse(fixture('hook-subagent-stop.json'));
    rodar(p.hook, 'SubagentStop', JSON.stringify({ ...base, last_assistant_message: 'x'.repeat(5000) }), 't-1');
    rodar(p.hook, 'SubagentStop', JSON.stringify({ ...base, last_assistant_message: 'pronto' }), 't-1');
    const [grande, pequeno] = linhas(p.fila('t-1'));
    assert.equal('last_assistant_message' in grande, false);
    assert.equal(pequeno.last_assistant_message, 'pronto');
    assert.equal(pequeno.agent_id, base.agent_id);
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('pelo cmd, como o Claude chama: node "<caminho com espaço>" Evento', { skip: process.platform !== 'win32' }, () => {
  const p = preparar();
  try {
    const r = spawnSync(`node "${p.hook.replaceAll('\\', '/')}" SessionEnd`, {
      shell: true, input: fixture('hook-session-end.json'), encoding: 'utf8', timeout: 10000,
      env: { ...process.env, TERMINAL_IA_TERMINAL_ID: 't-2' },
    });
    assert.equal(r.status, 0);
    assert.equal(linhas(p.fila('t-2'))[0].evento, 'SessionEnd');
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});

test('stdin que nunca fecha: grava o que recebeu e sai sozinho em ~3 s', { timeout: 10000 }, async () => {
  const p = preparar();
  try {
    const filho = spawn(process.execPath, [p.hook, 'SubagentStart'], {
      env: { ...process.env, TERMINAL_IA_TERMINAL_ID: 't-3' }, stdio: ['pipe', 'ignore', 'ignore'],
    });
    filho.stdin.write(fixture('hook-subagent-start.json'));
    const inicio = Date.now();
    const codigo = await new Promise<number | null>((res) => filho.on('exit', res));
    assert.equal(codigo, 0);
    assert.ok(Date.now() - inicio < 6000);
    assert.equal(linhas(p.fila('t-3'))[0].evento, 'SubagentStart');
    filho.stdin.destroy();
  } finally { rmSync(p.dir, { recursive: true, force: true }); }
});
