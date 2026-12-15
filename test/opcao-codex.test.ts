import { test } from 'node:test';
import assert from 'node:assert/strict';
import { argumentosDoCodex, erroDaTelaCheia, telaCheiaDe, CHAVE_CODEX_TELA_CHEIA } from '../src/shared/opcao-codex.ts';

test('chave e padrão: sem chave ou com valor inválido vale false (sem tela cheia)', () => {
  assert.equal(CHAVE_CODEX_TELA_CHEIA, 'codex.telaCheia');
  for (const v of [undefined, null, 'true', 1, 0, {}]) assert.equal(telaCheiaDe(v), false, String(v));
  assert.equal(telaCheiaDe(true), true);
  assert.equal(telaCheiaDe(false), false);
});

test('validador: só booleano', () => {
  assert.equal(erroDaTelaCheia(true), null);
  assert.equal(erroDaTelaCheia(false), null);
  for (const v of ['true', 1, null, undefined, {}]) assert.equal(erroDaTelaCheia(v), 'Escolha ligado ou desligado.', String(v));
});

test('argumentos do Codex: --no-alt-screen só com a tela cheia desligada', () => {
  assert.deepEqual(argumentosDoCodex(false), ['--no-alt-screen']);
  assert.deepEqual(argumentosDoCodex(true), []);
});
