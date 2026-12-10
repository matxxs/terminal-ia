import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const dir = new URL('./fixtures/subagente/', import.meta.url);
const ler = (n: string): string => readFileSync(new URL(n, dir), 'utf8');
const json = (n: string) => JSON.parse(ler(n));
const transcript = () => ler('transcript-agente.jsonl').split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('os 4 payloads reais de hook estão lá', () => {
  const pares: [string, string][] = [
    ['hook-session-start.json', 'SessionStart'], ['hook-subagent-start.json', 'SubagentStart'],
    ['hook-subagent-stop.json', 'SubagentStop'], ['hook-session-end.json', 'SessionEnd'],
  ];
  for (const [n, ev] of pares) assert.equal(json(n).hook_event_name, ev, n);
});

test('fato do spike: o caminho derivado no início é o que o Claude informa no fim', () => {
  const ini = json('hook-subagent-start.json');
  const fim = json('hook-subagent-stop.json');
  assert.equal(ini.agent_id, fim.agent_id);
  assert.equal(
    path.win32.join(path.win32.dirname(ini.transcript_path), ini.session_id, 'subagents', `agent-${ini.agent_id}.jsonl`),
    fim.agent_transcript_path,
  );
});

test('transcript tem prompt, ferramenta, resultado, resposta final e linhas internas', () => {
  const l = transcript();
  assert.ok(l.some((o) => o.type === 'user' && typeof o.message?.content === 'string'), 'prompt');
  assert.ok(l.some((o) => o.type === 'assistant' && o.message.content.some((b: { type: string }) => b.type === 'tool_use')), 'tool_use');
  assert.ok(l.some((o) => o.type === 'user' && Array.isArray(o.message?.content) && o.message.content.some((b: { type: string }) => b.type === 'tool_result')), 'tool_result');
  assert.ok(l.some((o) => o.type === 'attachment'), 'attachment');
  assert.ok(l.some((o) => o.type === 'api-request-blob'), 'api-request-blob');
  const ultimaAssistente = [...l].reverse().find((o) => o.type === 'assistant');
  assert.ok(ultimaAssistente.message.content.some((b: { type: string }) => b.type === 'text'), 'resposta final');
});

test('nada pessoal e nenhum texto longo nas fixtures', () => {
  const home = homedir().toLowerCase();
  const longos: string[] = [];
  const andar = (v: unknown, chave: string): void => {
    if (typeof v === 'string') {
      if (['content', 'text', 'thinking', 'last_assistant_message', 'prompt', 'description'].includes(chave) && v.length > 201) longos.push(chave);
      return;
    }
    if (Array.isArray(v)) { for (const x of v) andar(x, chave); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) andar(x, k);
  };
  for (const n of readdirSync(dir).filter((x) => /\.(json|jsonl)$/.test(x))) {
    const t = ler(n);
    assert.doesNotMatch(t, /[A-Za-z]:(\\\\|\/)+Users(\\\\|\/)+(?!usuario)/i, n);
    assert.equal(t.toLowerCase().includes(home.replaceAll('\\', '\\\\')), false, n);
    for (const linha of t.split('\n').filter(Boolean)) {
      try { andar(JSON.parse(linha), ''); } catch { /* arquivo .json com várias linhas: lido inteiro abaixo */ }
    }
    if (n.endsWith('.json')) andar(JSON.parse(t), '');
  }
  assert.deepEqual(longos, []);
});
