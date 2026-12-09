import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modeloClis, cartoesLiberados, rotuloBotaoNome, MARCA_MONO } from '../src/renderer/telas/boas-vindas-modelo.ts';

test('modeloClis cobre as quatro CLIs na ordem fixa, ignorando comum', () => {
  const m = modeloClis([
    { tipo: 'comum', nome: 'Terminal', caminho: 'C:/x' },
    { tipo: 'gemini', nome: 'Gemini CLI', caminho: null },
    { tipo: 'claude', nome: 'Claude Code', caminho: 'C:/c' },
  ]);
  assert.deepEqual(m.map((c) => c.tipo), ['claude', 'codex', 'gemini', 'opencode']);
  assert.equal(m[0]!.encontrada, true);
  assert.equal(m[0]!.situacao, 'encontrada');
  assert.equal(m[2]!.situacao, 'não encontrada');
  assert.equal(m[1]!.encontrada, false); // ausente da lista = não encontrada
  assert.equal(m[1]!.nome, 'Codex');
  assert.equal(m[3]!.nome, 'OpenCode');
});

test('CLI ausente traz a instrução; presente não', () => {
  const m = modeloClis([{ tipo: 'claude', nome: 'Claude Code', caminho: 'C:/c' }]);
  assert.equal(m[0]!.instrucao, null);
  assert.equal(m[1]!.instrucao, 'Instale a CLI e reabra o app');
});

test('logos monocromáticos: codex e opencode', () => {
  assert.equal(MARCA_MONO.has('codex'), true);
  assert.equal(MARCA_MONO.has('opencode'), true);
  assert.equal(MARCA_MONO.has('claude'), false);
  const m = modeloClis([]);
  assert.deepEqual(m.map((c) => c.mono), [false, true, false, true]);
  assert.equal(m[0]!.logo, 'assets/ias/claude.svg');
});

test('cartões 2 e 3 só liberam com nome salvo', () => {
  assert.equal(cartoesLiberados(''), false);
  assert.equal(cartoesLiberados('   '), false);
  assert.equal(cartoesLiberados('Ana'), true);
});

test('rótulo do botão: Continuar sem nome salvo, Salvar com nome', () => {
  assert.equal(rotuloBotaoNome(''), 'Continuar');
  assert.equal(rotuloBotaoNome('Ana'), 'Salvar');
});
