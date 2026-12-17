// As regras das contas que os dois lados usam: o id que vira pasta, o nome digitado e o nome do modelo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { contaExtra, ehEsforco, ehPrincipal, ESFORCOS, esforcosAceitos, IAS_DA_TELA, ID_CONTA_EXTRA, lerNomeDeConta, modeloValido, TAM_NOME_CONTA, temContas } from '../src/shared/contas.ts';

test('id de conta extra: só UUID v4 minúsculo; nada que possa virar outro caminho', () => {
  for (let i = 0; i < 20; i++) assert.ok(ID_CONTA_EXTRA.test(randomUUID()));
  const bom = '3f2b8c1a-5d4e-4f6a-9b7c-0123456789ab';
  for (const ruim of ['', '..', '../x', 'a/b', 'a\\b', 'claude', bom.toUpperCase(), `${bom}\n`, ` ${bom}`, `${bom}/..`, bom.replace('-4f6a', '-1f6a'), bom.replace('-9b7c', '-cb7c')]) {
    assert.equal(ID_CONTA_EXTRA.test(ruim), false, JSON.stringify(ruim));
  }
});

test('só Claude e Codex têm contas extras; a Principal é a que tem o nome da IA como id', () => {
  assert.deepEqual(IAS_DA_TELA.filter(temContas), ['claude', 'codex']);
  assert.equal(temContas('comum'), false);
  assert.equal(ehPrincipal({ id: 'claude', ia: 'claude' }), true);
  assert.equal(ehPrincipal({ id: 'codex', ia: 'claude' }), false);
});

test('a Principal é null na aba e o nome da IA na tabela: as duas formas viram null, e só a conta extra fica com id', () => {
  const extra = '3f2b8c1a-5d4e-4f6a-9b7c-0123456789ab';
  for (const ia of [...IAS_DA_TELA, 'comum'] as const) {
    assert.deepEqual([contaExtra(ia, null), contaExtra(ia, ia), contaExtra(ia, extra)], [null, null, extra], ia);
  }
  for (const ruim of ['codex', 'Claude', '', '../fora']) assert.equal(contaExtra('claude', ruim), ruim, 'o que não é a Principal nunca vira a Principal');
});

test('nome da conta: espaços arrumados e o que não aparece na tela fora; vazio, longo ou com caractere de controle é recusado', () => {
  assert.equal(lerNomeDeConta('  Trabalho   da  Ana '), 'Trabalho da Ana');
  assert.equal(lerNomeDeConta('Trabalho​'), 'Trabalho', 'igual na tela, igual aqui');
  assert.equal(lerNomeDeConta('Café'), 'Café', 'o acento separado vira a mesma letra');
  assert.equal(lerNomeDeConta('x'.repeat(TAM_NOME_CONTA)), 'x'.repeat(30));
  assert.equal(lerNomeDeConta('🚀'.repeat(30)), '🚀'.repeat(30));
  for (const ruim of ['', '   ', '​', 'x'.repeat(31), 'a\nb', 'a\tb', 'Trabalho\n', 'a\0', 'a\x1b[31m', null, undefined, 7, {}]) {
    assert.equal(lerNomeDeConta(ruim), null, JSON.stringify(ruim));
  }
});

test('esforço: só os cinco níveis, escritos como as IAs escrevem', () => {
  assert.deepEqual(ESFORCOS, ['low', 'medium', 'high', 'xhigh', 'max']);
  for (const bom of ESFORCOS) assert.equal(ehEsforco(bom), true, bom);
  for (const ruim of ['', 'High', 'ultra', 'high ', 'high\n', '--yolo', null, undefined, 3, ['high']]) assert.equal(ehEsforco(ruim), false, JSON.stringify(ruim));
});

test('níveis de esforço aceitos: no Claude, os cinco; no Codex, os do modelo, e três quando não se sabe; nas outras, nenhum', () => {
  const lista = [{ nome: 'gpt-a', esforcos: ['low', 'xhigh'] as const }, { nome: 'gpt-b', esforcos: [] }];
  for (const modelo of [null, 'opus', 'claude-x']) assert.deepEqual(esforcosAceitos('claude', modelo, []), ESFORCOS);
  assert.deepEqual(esforcosAceitos('codex', 'gpt-a', lista), ['low', 'xhigh']);
  assert.deepEqual(esforcosAceitos('codex', 'gpt-b', lista), [], 'modelo que não aceita nenhum');
  for (const modelo of [null, 'digitado']) assert.deepEqual(esforcosAceitos('codex', modelo, lista), ['low', 'medium', 'high'], String(modelo));
  for (const ia of ['gemini', 'opencode'] as const) assert.deepEqual(esforcosAceitos(ia, 'x', lista), [], ia);
});

test('modelo: 1 a 100 letras, números e . _ : / [ ] -, sem começar por -, que viraria outra opção da CLI', () => {
  for (const bom of ['opus', 'claude-opus-4-1[1m]', 'gpt-5.1-codex', 'openrouter/anthropic/claude:beta', 'a_b', 'x'.repeat(100)]) assert.equal(modeloValido(bom), true, bom);
  for (const ruim of ['', '-p', '--dangerously-skip-permissions', 'a b', 'a"b', 'a%b', 'a&b', 'a\nb', 'opus\n', 'ação', 'x'.repeat(101), null, undefined, 7]) {
    assert.equal(modeloValido(ruim), false, JSON.stringify(ruim));
  }
});
