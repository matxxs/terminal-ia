import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  argumentosDeRetomada, CHAVE_TERMINAL_ATIVO, conversaValida, MAX_ULTIMA_LINHA, podeRetomar, TIPOS_COM_CONVERSA,
} from '../src/shared/retomada.ts';

const K1 = '11111111-1111-4111-8111-111111111111';

test('conversaValida: só o UUID do session_id do Claude', () => {
  assert.equal(conversaValida(K1), true);
  assert.equal(conversaValida('5D0C1C4E-7F2A-4B8E-9A51-2F3C6D7E8A90'), true);
  for (const ruim of ['', 'abc', `${K1} `, ` ${K1}`, `${K1}\n`, '--resume', '11111111-1111-4111-8111-11111111111g', '11111111111141118111111111111111', null, 7, {}]) {
    assert.equal(conversaValida(ruim), false, JSON.stringify(ruim));
  }
});

test('só o Claude retoma: o Codex só roda ganchos depois de uma aprovação dentro dele (ver o plano)', () => {
  assert.deepEqual([...TIPOS_COM_CONVERSA], ['claude']);
  assert.deepEqual(['claude', 'codex', 'gemini', 'opencode', 'comum', 'x'].map(podeRetomar), [true, false, false, false, false, false]);
});

test('argumentosDeRetomada: --resume e o código, num array; null fora do formato ou de quem não retoma', () => {
  assert.deepEqual(argumentosDeRetomada('claude', K1), ['--resume', K1]);
  assert.equal(argumentosDeRetomada('claude', 'x & del'), null);
  assert.equal(argumentosDeRetomada('codex', K1), null);
  assert.equal(argumentosDeRetomada('comum', K1), null);
});

test('chave da aba ativa e teto da última linha', () => {
  assert.equal(CHAVE_TERMINAL_ATIVO, 'terminais.ativo');
  assert.equal(MAX_ULTIMA_LINHA, 300);
});
