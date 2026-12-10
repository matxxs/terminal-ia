import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventoValido, TIPOS_CLI } from '../src/shared/eventos.ts';

test('aceita eventos bem formados', () => {
  assert.ok(eventoValido({ tipo: 'terminal.estado', terminalId: 't1', estado: 'ocioso', ts: 1 }));
  assert.ok(eventoValido({ tipo: 'agente.tokens', terminalId: 't1', entrada: 10, saida: 5, ts: 1 }));
  assert.ok(eventoValido({ tipo: 'agente.iniciou', terminalId: 't1', agenteId: 'a', descricao: 'x', ts: 1 }));
});
test('terminal.nome: texto ou null (conversa sem nome); o resto é recusado', () => {
  const e = { tipo: 'terminal.nome', terminalId: 't1', ts: 1 };
  assert.ok(eventoValido({ ...e, nome: 'Corrigir login' }));
  assert.ok(eventoValido({ ...e, nome: null }));
  for (const nome of [undefined, '', 5, {}, ['x']]) assert.equal(eventoValido({ ...e, nome }), false, JSON.stringify(nome));
  assert.equal(eventoValido({ ...e, terminalId: '', nome: 'x' }), false);
  // até MAX_NOME_CONVERSA caracteres, contados como no corte (um emoji é um)
  for (const c of ['x', '😀']) assert.deepEqual([80, 81].map((n) => eventoValido({ ...e, nome: c.repeat(n) })), [true, false], c);
});
test('rejeita formato errado', () => {
  assert.equal(eventoValido(null), false);
  assert.equal(eventoValido({ tipo: 'terminal.estado', terminalId: 't1', estado: 'dormindo', ts: 1 }), false);
  assert.equal(eventoValido({ tipo: 'agente.tokens', terminalId: 't1', entrada: '10', saida: 5, ts: 1 }), false);
  assert.equal(eventoValido({ tipo: 'inventado', terminalId: 't1', ts: 1 }), false);
});
test('tipos de CLI conhecidos', () => {
  assert.deepEqual(TIPOS_CLI, ['claude', 'codex', 'gemini', 'opencode', 'comum']);
});
