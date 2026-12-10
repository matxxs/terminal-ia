import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  dadosSubagenteValidos, eventoValido, ID_TERMINAL, subagenteAtivoValido, tipoDeAgenteValido, TIPOS_CLI,
} from '../src/shared/eventos.ts';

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

const INI = {
  tipo: 'subagente.iniciado', terminalId: 't1', sessionId: '3b51410b-cbf0-44db-afa0-9a01e6e5cf32',
  agentId: 'a720f47516b25d720', agentType: 'general-purpose', transcriptPath: 'C:\\x\\s.jsonl', ts: 1,
};

test('subagente.iniciado e subagente.encerrado bem formados', () => {
  assert.ok(eventoValido(INI));
  for (const motivo of ['fim', 'sessao', 'terminal']) {
    assert.ok(eventoValido({ tipo: 'subagente.encerrado', terminalId: 't1', agentId: 'a1', motivo, ts: 2 }), motivo);
  }
});

test('subagente: ids com barra, ponto-ponto ou controle e motivo desconhecido são rejeitados', () => {
  assert.equal(eventoValido({ ...INI, agentId: '../x' }), false);
  assert.equal(eventoValido({ ...INI, sessionId: 'a/b' }), false);
  assert.equal(eventoValido({ ...INI, terminalId: 't 1' }), false);
  assert.equal(eventoValido({ ...INI, agentType: 'tipo\u001b[31m' }), false);
  assert.equal(eventoValido({ ...INI, agentType: 'x'.repeat(101) }), false);
  assert.equal(eventoValido({ ...INI, transcriptPath: '' }), false);
  assert.equal(eventoValido({ tipo: 'subagente.encerrado', terminalId: 't1', agentId: 'a1', motivo: 'sumiu', ts: 1 }), false);
});

test('tipoDeAgenteValido', () => {
  assert.equal(tipoDeAgenteValido('superpowers:code-reviewer'), true);
  assert.equal(tipoDeAgenteValido(''), false);
  assert.equal(tipoDeAgenteValido('a\nb'), false);
  assert.equal(tipoDeAgenteValido(3), false);
});

test('dadosSubagenteValidos exige ids válidos, texto não vazio e início inteiro a partir de 0', () => {
  const d = { terminalId: 't1', agentId: 'a1', texto: 'oi', inicio: 0 };
  assert.equal(dadosSubagenteValidos(d), true);
  assert.equal(dadosSubagenteValidos({ ...d, inicio: 204800 }), true);
  assert.equal(dadosSubagenteValidos({ ...d, texto: '' }), false);
  assert.equal(dadosSubagenteValidos({ ...d, agentId: '..' }), false);
  for (const inicio of [undefined, null, -1, 1.5, NaN, Infinity, '0']) assert.equal(dadosSubagenteValidos({ ...d, inicio }), false, String(inicio));
  assert.equal(dadosSubagenteValidos(null), false);
});

test('subagenteAtivoValido', () => {
  const a = { terminalId: 't1', sessionId: 's-1', agentId: 'a1', agentType: 'Explore', texto: '', entregues: 0, iniciadoEm: 5 };
  assert.equal(subagenteAtivoValido(a), true);
  assert.equal(subagenteAtivoValido({ ...a, texto: 'abc', entregues: 3 }), true);
  assert.equal(subagenteAtivoValido({ ...a, texto: 'abc', entregues: 900 }), true, 'texto cortado no limite');
  for (const entregues of [undefined, -1, 2, 3.5, NaN, '3']) assert.equal(subagenteAtivoValido({ ...a, texto: 'abc', entregues }), false, String(entregues));
  assert.equal(subagenteAtivoValido({ ...a, iniciadoEm: 'x' }), false);
  assert.equal(subagenteAtivoValido({ ...a, texto: 1 }), false);
});

test('ID_TERMINAL aceita o randomUUID usado pelo main', () => {
  assert.ok(ID_TERMINAL.test(randomUUID()));
});
