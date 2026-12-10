import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LeitorTitulo, LIMITE_TITULO } from '../src/main/leitor-titulo.ts';

const ler = (...blocos: string[]): string[] => {
  const l = new LeitorTitulo();
  return blocos.flatMap((b) => l.ler(b));
};

test('lê OSC 0 e OSC 2, com fim por BEL ou por ESC \\, no meio de outra saída', () => {
  assert.deepEqual(ler('antes\x1b]0;claude\x07meio\x1b[2J\x1b]2;✳ Claude Code\x1b\\depois'), ['claude', '✳ Claude Code']);
  assert.deepEqual(ler('\x1b]0;a;b; c\x07'), ['a;b; c']); // só o primeiro ";" separa
  assert.deepEqual(ler('\x1b]0;\x07'), ['']);
});

test('sequência cortada em qualquer ponto, inclusive no meio de um emoji e do terminador', () => {
  for (const fim of ['\x07', '\x1b\\']) {
    const tudo = `x\x1b[1m\x1b]0;✳ Corrigir 👩‍💻 login${fim}y\x1b]2;outro${fim}z`;
    const esperado = ['✳ Corrigir 👩‍💻 login', 'outro'];
    for (let i = 0; i <= tudo.length; i++) {
      for (let j = i; j <= tudo.length; j++) {
        assert.deepEqual(ler(tudo.slice(0, i), tudo.slice(i, j), tudo.slice(j)), esperado, `${JSON.stringify(fim)} ${i} ${j}`);
      }
    }
    assert.deepEqual(ler(...tudo.split('')), esperado, 'um código por bloco');
  }
});

test('outros OSC são ignorados, mesmo enormes ou com um título dentro do texto', () => {
  assert.deepEqual(ler('\x1b]8;;https://x/0;y\x07link\x1b]8;;\x07', '\x1b]1;icone\x07', '\x1b]10;?\x07', '\x1b]20;x\x07', '\x1b]02;x\x07', '\x1b]0\x07', '\x1b]\x07'), []);
  assert.deepEqual(ler(`\x1b]52;c;${'A'.repeat(300_000)}`, 'A'.repeat(300_000), '\x07\x1b]0;depois\x07'), ['depois']);
});

test('título que nunca termina: passa do limite, é descartado e o seguinte é lido', () => {
  const l = new LeitorTitulo();
  assert.deepEqual(l.ler('\x1b]0;sem fim '), []);
  for (let i = 0; i < 2000; i++) assert.deepEqual(l.ler('texto comum '.repeat(50)), []);
  assert.deepEqual(l.ler('\x07'), []);
  assert.deepEqual(l.ler('\x1b]0;novo\x07'), ['novo']);
  // num bloco só, e no limite exato
  assert.deepEqual(ler(`\x1b]0;${'x'.repeat(LIMITE_TITULO + 1)}\x07\x1b]0;b\x07`), ['b']);
  assert.deepEqual(ler(`\x1b]0;${'x'.repeat(LIMITE_TITULO)}\x07`), ['x'.repeat(LIMITE_TITULO)]);
});

test('ESC que não é fim, CAN e SUB cancelam a sequência, e a que começa ali é lida', () => {
  assert.deepEqual(ler('\x1b]0;cortado\x1b[31mvermelho\x07'), []);
  assert.deepEqual(ler('\x1b]0;cortado\x1b]0;inteiro\x07'), ['inteiro']);
  assert.deepEqual(ler('\x1b]0;cortado\x1b', ']0;inteiro\x07'), ['inteiro']);
  assert.deepEqual(ler('\x1b]0;cortado\x1b\x1b]0;inteiro\x07'), ['inteiro']);
  assert.deepEqual(ler('\x1b]0;a\x18b\x07', '\x1b]0;a\x1ab\x07'), []);
  assert.deepEqual(ler('\x1b', '\x1b', ']0;x\x07'), ['x']);
  assert.deepEqual(ler('\x1b', '[0m]0;nada\x07'), []);
});

test('bloco vazio não perde o que estava pela metade', () => {
  assert.deepEqual(ler('\x1b', '', ']0;a', '', 'b\x1b', '', '\\'), ['ab']);
});
