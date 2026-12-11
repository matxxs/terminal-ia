import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mensagemFalhaInicio, tituloFalhaInicio } from '../src/main/falha-inicio.ts';

test('falha ao iniciar: título com o nome do app e mensagem com o erro e o caminho do banco', () => {
  assert.equal(tituloFalhaInicio('Terminal IA v2'), 'Terminal IA v2 não conseguiu iniciar');
  assert.equal(tituloFalhaInicio('Terminal IA'), 'Terminal IA não conseguiu iniciar');
  const m = mensagemFalhaInicio(new Error('database disk image is malformed'), 'C:\\dados\\terminal-ia.db');
  assert.match(m, /database disk image is malformed/);
  assert.match(m, /C:\\dados\\terminal-ia\.db/);
});

test('falha ao iniciar: erro que não é Error nem tem texto ainda gera mensagem útil', () => {
  assert.match(mensagemFalhaInicio('texto solto', 'X.db'), /texto solto/);
  const vazio = mensagemFalhaInicio(undefined, 'X.db');
  assert.match(vazio, /Erro desconhecido/);
  assert.match(vazio, /X\.db/);
});
