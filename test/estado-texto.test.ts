import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textoDoEstado } from '../src/renderer/componentes/estado-texto.ts';

test('textoDoEstado traduz os cinco estados para texto visível', () => {
  assert.equal(textoDoEstado('ocupado'), 'Trabalhando');
  assert.equal(textoDoEstado('ocioso'), 'Aguardando');
  assert.equal(textoDoEstado('pergunta'), 'Precisa da sua resposta');
  assert.equal(textoDoEstado('encerrado'), 'Encerrado');
  assert.equal(textoDoEstado('indisponivel'), 'Indisponível');
});
