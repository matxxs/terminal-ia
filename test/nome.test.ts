import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarNome, iniciais, saudacao } from '../src/shared/nome.ts';

test('validarNome', () => {
  assert.deepEqual(validarNome('  Ana   Souza '), { ok: true, nome: 'Ana Souza' });
  assert.equal(validarNome('   ').ok, false);
  assert.equal(validarNome('a'.repeat(41)).ok, false);
  assert.equal(validarNome('a'.repeat(40)).ok, true);
});
test('iniciais', () => {
  assert.equal(iniciais('Matheus Machado'), 'MM');
  assert.equal(iniciais('ana'), 'AN');
  assert.equal(iniciais('Maria da Silva Santos'), 'MS');
  assert.equal(iniciais('é'), 'É');
});
test('saudacao por hora', () => {
  assert.equal(saudacao('Ana Souza', 8), 'Bom dia, Ana');
  assert.equal(saudacao('Ana Souza', 14), 'Boa tarde, Ana');
  assert.equal(saudacao('Ana Souza', 21), 'Boa noite, Ana');
  assert.equal(saudacao('Ana Souza', 3), 'Boa noite, Ana');
});
