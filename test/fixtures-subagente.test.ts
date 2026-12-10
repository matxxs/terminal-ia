import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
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
  assert.ok(l.some((o) => o.type === 'data-flow-records'), 'data-flow-records');
  assert.ok(l.some((o) => o.type === 'api-request-shape'), 'api-request-shape');
  const ultimaAssistente = [...l].reverse().find((o) => o.type === 'assistant');
  assert.ok(ultimaAssistente.message.content.some((b: { type: string }) => b.type === 'text'), 'resposta final');
});

const MAX_TEXTO = 200;
const COMUNS = /^(user|users|admin|assistant|tool|text|type)$/i;

// Todas as strings (valores e chaves) já decodificadas de um JSON/JSONL, descendo também em strings que são JSON.
// Uma linha que não é JSON nunca descarta o que já foi decodificado: entra crua e é acusada em `invalidas`.
function textos(texto: string): { strings: string[]; invalidas: number } {
  const strings: string[] = [];
  let invalidas = 0;
  const andar = (v: unknown): void => {
    if (typeof v === 'string') {
      strings.push(v);
      const t = v.trim();
      if (t.startsWith('{') || t.startsWith('[')) { try { andar(JSON.parse(t)); } catch { /* texto comum */ } }
      return;
    }
    if (Array.isArray(v)) { v.forEach(andar); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { andar(k); andar(x); }
  };
  try { andar(JSON.parse(texto)); return { strings, invalidas }; } catch { /* talvez JSONL */ }
  for (const linha of texto.split('\n').filter(Boolean)) {
    try { andar(JSON.parse(linha)); } catch { invalidas++; strings.push(linha); }
  }
  return { strings, invalidas };
}

// Depois de um \n, \r ou \t literal (barra + letra) o lookbehind comum não vê o limite da palavra.
const INICIO = String.raw`(?:(?<![A-Za-z0-9])|(?<=\\[nrt]))`;
const RE_CAMINHO = new RegExp(INICIO + String.raw`[A-Za-z]:(?:\\+|\/+)[^"\s\`'<>]*`, 'g');
const RE_PASTA = new RegExp(INICIO + '[A-Za-z]--[A-Za-z0-9-]*', 'g');

// Devolve os problemas de anonimização de um texto (arquivo inteiro, JSON ou JSONL), conferindo os valores decodificados.
function vazamentos(texto: string, usuario: string, home: string): string[] {
  const achados: string[] = [];
  const h = home.toLowerCase();
  const { strings, invalidas } = textos(texto);
  if (invalidas > 0) achados.push('linha que não é JSON');
  for (const t of strings) {
    const baixo = t.toLowerCase();
    if (usuario.length >= 4 && !COMUNS.test(usuario) && baixo.includes(usuario.toLowerCase())) achados.push('nome do usuário');
    if (h && (baixo.includes(h) || baixo.includes(h.replaceAll('\\', '/')))) achados.push('pasta pessoal');
    for (const m of t.matchAll(RE_CAMINHO)) {
      const norm = m[0].replace(/(?:\\+|\/+)/g, '\\').toLowerCase();
      if (!/^c:\\(users\\usuario|dev\\projeto-demo)(\\|$)/.test(norm)) achados.push(`caminho real: ${m[0]}`);
    }
    for (const m of t.matchAll(RE_PASTA)) {
      if (m[0] !== 'C--dev-projeto-demo') achados.push(`pasta codificada: ${m[0]}`);
    }
    if (t.length > MAX_TEXTO + 1) achados.push('texto longo');
  }
  return achados;
}

test('nada pessoal e nenhum texto longo nas fixtures', () => {
  for (const n of readdirSync(dir).filter((x) => /\.(json|jsonl)$/.test(x))) {
    assert.deepEqual(vazamentos(ler(n), userInfo().username, homedir()), [], n);
  }
});

test('a guarda falha para cada tipo de dado pessoal', () => {
  const U = 'maria.silva';
  const H = 'D:\\Users\\maria.silva';
  const falha = (texto: string, parte: string) => {
    const a = vazamentos(texto, U, H);
    assert.ok(a.some((x) => x.includes(parte)), `${parte}: ${JSON.stringify(a)}`);
  };
  falha('{"a":"fala de Maria.Silva aqui"}', 'nome do usuário');
  falha('{"a":"D:\\\\Users\\\\maria.silva\\\\x"}', 'pasta pessoal');
  falha('{"a":"D:/Users/maria.silva/x"}', 'pasta pessoal');
  falha('{"a":"E:\\\\Projetos\\\\cliente"}', 'caminho real');
  falha('{"a":"C:/Windows/System32"}', 'caminho real');
  falha('{"a":"C:\\\\Users\\\\outra\\\\x"}', 'caminho real');
  falha('{"a":"C--Projetos-cliente"}', 'pasta codificada');
  for (const sep of ['\\n', '\\r', '\\t']) {
    falha(`{"a":"x${sep}C:\\\\Users\\\\fulano"}`, 'caminho real');
    falha(`{"a":"x${sep}C--Users-fulano"}`, 'pasta codificada');
    falha(`{"a":"x${sep}D:\\\\Users\\\\maria.silva"}`, 'pasta pessoal');
  }
  // JSON dentro de string JSON, com caminho/pasta depois de \n escapado
  falha(JSON.stringify({ a: JSON.stringify({ p: 'x\nC:\\Users\\zeca' }) }), 'caminho real');
  falha(JSON.stringify({ a: JSON.stringify({ p: 'x\nC--Users-zeca' }) }), 'pasta codificada');
  // uma linha inválida não faz esquecer o que as outras têm
  falha(JSON.stringify({ a: 'x\nC:\\Users\\zeca' }) + '\n{quebrada', 'caminho real');
  falha(JSON.stringify({ a: 'x' }) + '\n{quebrada', 'linha que não é JSON');
  // barra + letra literais no texto cru
  falha('{quebrada x\\nC:\\Users\\zeca', 'caminho real');
  falha('{"C:\\\\Users\\\\fulano":1}', 'caminho real');
  falha(JSON.stringify({ text: 'x'.repeat(250) }), 'texto longo');
  falha(JSON.stringify({ outra_chave: 'x'.repeat(250) }), 'texto longo');
});

test('a guarda aceita arquivo vazio e "time:\\n"', () => {
  assert.deepEqual(vazamentos('', 'maria.silva', 'D:\\Users\\maria.silva'), []);
  assert.deepEqual(vazamentos(JSON.stringify({ a: 'one at a time:\n\n1. x' }), 'maria.silva', 'D:\\Users\\maria.silva'), []);
});

test('a guarda aceita os caminhos de mentira', () => {
  const ok = JSON.stringify({ a: 'C:\\Users\\usuario\\.claude\\projects\\C--dev-projeto-demo\\x.jsonl', b: 'C:/dev/projeto-demo/y' });
  assert.deepEqual(vazamentos(ok, 'maria.silva', 'D:\\Users\\maria.silva'), []);
});
