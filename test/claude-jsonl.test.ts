import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { interpretarLinha, pastaDeSessoes } from '../src/main/leitores/claude-jsonl.ts';

const linhas = readFileSync(new URL('./fixtures/claude-sessao.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean);
const ev = (i: number) => interpretarLinha(linhas[i]!, 't1');

test('tokens e início de subagente', () => {
  const e = ev(0);
  assert.ok(e.some((x) => x.tipo === 'agente.tokens' && x.entrada === 120 && x.saida === 45));
  assert.ok(e.some((x) => x.tipo === 'agente.iniciou' && x.agenteId === 'toolu_A' && x.descricao === 'Escrever testes'));
});
test('arquivo alterado', () => {
  assert.ok(ev(1).some((x) => x.tipo === 'arquivo.alterado' && x.caminho === 'src/routes/pedidos.py'));
});
test('fim do subagente por tool_result', () => {
  assert.deepEqual(ev(2).map((x) => x.tipo), ['agente.terminou']);
});
test('lixo e tipos desconhecidos não lançam', () => {
  assert.deepEqual(ev(3), []);
  assert.deepEqual(ev(4), []);
  assert.deepEqual(interpretarLinha('{"type":"assistant","message":{"usage":{"input_tokens":"x"}}}', 't1'), []);
});
test('timestamp da linha vira ts', () => {
  assert.equal(ev(0)[0]!.ts, Date.parse('2026-12-09T16:00:00.000Z'));
});
test('pastaDeSessoes', () => {
  assert.equal(pastaDeSessoes('C:\\dev\\api-pedidos', 'C:\\Users\\x').replaceAll('\\', '/'), 'C:/Users/x/.claude/projects/C--dev-api-pedidos');
});
