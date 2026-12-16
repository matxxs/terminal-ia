import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modeloClis, cartoesLiberados, rotuloBotaoNome, MARCA_MONO, tituloBoasVindas } from '../src/renderer/telas/boas-vindas-modelo.ts';

test('título do Início: boas-vindas sem nome; com nome salvo, a saudação pela hora', () => {
  assert.equal(tituloBoasVindas('', 9), 'Bem-vindo ao Terminal IA');
  assert.equal(tituloBoasVindas('   ', 15), 'Bem-vindo ao Terminal IA');
  assert.equal(tituloBoasVindas('Ana Souza', 9), 'Bom dia, Ana');
  assert.equal(tituloBoasVindas('Ana Souza', 15), 'Boa tarde, Ana');
  assert.equal(tituloBoasVindas(' Ana ', 22), 'Boa noite, Ana');
});

test('modeloClis cobre as quatro CLIs na ordem fixa, ignorando comum', () => {
  const m = modeloClis([
    { tipo: 'comum', nome: 'Terminal', caminho: 'C:/x', emDuvida: false },
    { tipo: 'gemini', nome: 'Gemini', caminho: null, emDuvida: false },
    { tipo: 'claude', nome: 'Claude Code', caminho: 'C:/c', emDuvida: false },
  ]);
  assert.deepEqual(m.map((c) => c.tipo), ['claude', 'codex', 'gemini', 'opencode']);
  assert.equal(m[0]!.encontrada, true);
  assert.equal(m[0]!.situacao, 'encontrada');
  assert.equal(m[2]!.situacao, 'não encontrada');
  assert.equal(m[1]!.encontrada, false); // ausente da lista = não encontrada
  assert.equal(m[1]!.nome, 'Codex');
  assert.equal(m[3]!.nome, 'OpenCode');
});

test('CLI ausente traz a instrução; presente não; em dúvida, diz o que houve, e não manda instalar', () => {
  const m = modeloClis([{ tipo: 'claude', nome: 'Claude Code', caminho: 'C:/c', emDuvida: false }, { tipo: 'gemini', nome: 'Gemini', caminho: null, emDuvida: true }]);
  assert.equal(m[0]!.instrucao, null);
  assert.equal(m[1]!.instrucao, 'Instale a CLI e reabra o app');
  assert.deepEqual([m[2]!.encontrada, m[2]!.situacao, m[2]!.instrucao], [false, 'não deu para conferir', 'Uma pasta do PATH não respondeu']);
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
