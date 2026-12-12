import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ehDigitacao, ehRespostaAutomatica } from '../src/shared/respostas-terminal.ts';
import { ehRespostaAutomatica as daTela } from '../src/renderer/telas/terminais-logica.ts';

test('ehDigitacao: o aviso de foco e as respostas automáticas do terminal não são a pessoa digitando', () => {
  for (const r of ['', '\x1b[I', '\x1b[O', '\x1b[I\x1b[O', '\x1b[24;1R', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[0n', '\x1b[?2004;2$y',
    '\x1b[?0u', '\x1b]11;rgb:1e1e/1f1f/2323\x1b\\', '\x1b]10;rgb:ffff/ffff/ffff\x07', '\x1b[I\x1b[24;1R\x1b[?1;2c']) {
    assert.equal(ehDigitacao(r), false, JSON.stringify(r));
  }
  for (const d of ['a', '\r', '/exit\r', '\x03', '\x1b', '\x1b[A', '\x1b[15~', '\x1b[Ix', '\x1b[24;1Rx', '\x1b[200~colado\x1b[201~']) {
    assert.equal(ehDigitacao(d), true, JSON.stringify(d));
  }
});

test('ehRespostaAutomatica é a mesma na tela e no shared; o foco não entra nela (a reprodução continua igual)', () => {
  assert.equal(daTela, ehRespostaAutomatica);
  assert.equal(ehRespostaAutomatica('\x1b[I'), false);
});
