import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tituloNovoTerminal } from '../src/main/titulo-terminal.ts';

test('título do novo terminal: maior número existente + 1 (não a contagem + 1)', () => {
  assert.equal(tituloNovoTerminal([], 'Claude Code'), '1 · Claude Code');
  assert.equal(tituloNovoTerminal(['1 · Claude Code', '2 · Codex'], 'Terminal'), '3 · Terminal');
  // o 1 foi fechado: count+1 repetiria "2"
  assert.equal(tituloNovoTerminal(['2 · Codex'], 'Codex'), '3 · Codex');
  assert.equal(tituloNovoTerminal(['3 · Codex', '1 · Terminal'], 'Terminal'), '4 · Terminal');
});

test('título do novo terminal ignora títulos sem número no início', () => {
  assert.equal(tituloNovoTerminal(['Meu terminal', 'x 9 · y'], 'Codex'), '1 · Codex');
  assert.equal(tituloNovoTerminal(['Meu terminal', '5 · Codex'], 'Codex'), '6 · Codex');
});
