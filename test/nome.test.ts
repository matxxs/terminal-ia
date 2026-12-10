import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarNome, iniciais, saudacao, nomeDaConfig, temTextoVisivel } from '../src/shared/nome.ts';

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
test('saudacao nas bordas de cada faixa de hora', () => {
  const casos: [number, string][] = [
    [0, 'Boa noite'], [4, 'Boa noite'], [5, 'Bom dia'], [11, 'Bom dia'],
    [12, 'Boa tarde'], [17, 'Boa tarde'], [18, 'Boa noite'], [23, 'Boa noite'],
  ];
  for (const [hora, periodo] of casos) assert.equal(saudacao('Ana', hora), `${periodo}, Ana`, String(hora));
});
test('nomeDaConfig aceita só texto (config editada à mão não derruba o início)', () => {
  assert.equal(nomeDaConfig('  Ana  '), 'Ana');
  assert.equal(nomeDaConfig(42), '');
  assert.equal(nomeDaConfig(null), '');
  assert.equal(nomeDaConfig({ nome: 'Ana' }), '');
  assert.equal(nomeDaConfig(undefined), '');
});
test('nome só com caracteres que não aparecem na tela é como um nome vazio', () => {
  // largura zero, hífen suave, marca de direção, preenchimento hangul, braille vazio, seletor de variação, controle
  for (const s of ['\u200b', '\u200b \u200d', '\u00ad', '\u202e\u2066', '\u3164', '\u115f\uffa0', '\u2800', '\ufe0f', '\u0007', '\ufeff', '\u00a0\u3000', '']) {
    const codigos = [...s].map((c) => c.codePointAt(0)!.toString(16)).join(' ');
    assert.equal(temTextoVisivel(s), false, codigos);
    assert.deepEqual(validarNome(s), { ok: false, erro: 'Digite seu nome.' }, codigos);
    assert.equal(nomeDaConfig(s), '', codigos);
  }
  for (const s of ['A', '日本', '👩‍💻', '-', '1', 'A\u200b']) assert.equal(temTextoVisivel(s), true, s);
  assert.deepEqual(validarNome('👩‍💻'), { ok: true, nome: '👩‍💻' }); // o conector do emoji fica
});
