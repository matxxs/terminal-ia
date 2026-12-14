// "Corrigir com agente": o comando do parâmetro (Configurações → Parâmetros) vai na frente do pedido de hoje. Regras puras,
// usadas pelo main (salvar e montar o pedido) e pela tela (aviso ao digitar e a dica embaixo do botão).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAVE_COMANDO_AGENTE, comandoDoAgente, dicaDoAgente, erroDoComandoAgente, MAX_COMANDO_AGENTE, pedidoAoAgente, seguroNoComando,
} from '../src/shared/git.ts';

test('a chave e o limite do parâmetro', () => {
  assert.equal(CHAVE_COMANDO_AGENTE, 'conflito.comandoAgente');
  assert.equal(MAX_COMANDO_AGENTE, 80);
});

test('erroDoComandoAgente: aceita vazio, o comando com argumentos e 80 caracteres; recusa o resto com o motivo', () => {
  for (const bom of ['', '/altis-git-merge', '/altis-git-merge resolver conflito', '  /x  ', 'x'.repeat(80)]) {
    assert.equal(erroDoComandoAgente(bom), null, JSON.stringify(bom));
  }
  assert.equal(erroDoComandoAgente('x'.repeat(81)), 'Use até 80 caracteres.');
  assert.equal(erroDoComandoAgente('/a\n/b'), 'Use uma linha só.');
  assert.equal(erroDoComandoAgente('/a\r/b'), 'Use uma linha só.');
  for (const q of ['\u0085', '\u2028', '\u2029']) assert.equal(erroDoComandoAgente(`/a${q}/b`), 'Use uma linha só.', JSON.stringify(q));
  for (const ruim of ['-p', '--allowedTools=Bash', '  -x']) assert.equal(erroDoComandoAgente(ruim), 'Comece pelo comando (ex.: /altis-git-merge).', JSON.stringify(ruim));
  assert.equal(comandoDoAgente('--x'), '');
  for (const ruim of ['/a "b"', '/a %PATH%', '/a !x', '/a\tb', '/a\u0000']) {
    assert.equal(erroDoComandoAgente(ruim), 'Sem aspas, % nem !.', JSON.stringify(ruim));
  }
  for (const ruim of [null, undefined, 7, ['/x'], { c: '/x' }]) {
    assert.equal(erroDoComandoAgente(ruim), 'Comando inválido.', JSON.stringify(ruim));
  }
});

test('comandoDoAgente: o guardado sem espaços nas pontas; vazio quando falta ou não serve', () => {
  assert.equal(comandoDoAgente('  /altis-git-merge  '), '/altis-git-merge');
  assert.equal(comandoDoAgente(''), '');
  assert.equal(comandoDoAgente('   '), '');
  for (const ruim of [undefined, null, 3, '/a "b"', 'x'.repeat(81), '/a\nb']) assert.equal(comandoDoAgente(ruim), '', JSON.stringify(ruim));
});

test('pedidoAoAgente: com comando, ele na frente do pedido; sem comando, o pedido de hoje', () => {
  assert.equal(pedidoAoAgente('/altis-git-merge', 'Resolva os conflitos.'), '/altis-git-merge Resolva os conflitos.');
  assert.equal(pedidoAoAgente('', 'Resolva os conflitos.'), 'Resolva os conflitos.');
  assert.ok(seguroNoComando(pedidoAoAgente('/altis-git-merge', 'Resolva os conflitos.')));
});

test('dicaDoAgente: diz a IA do Chat e o comando, ou o pedido padrão', () => {
  assert.equal(dicaDoAgente('Claude', '/altis-git-merge'), 'Abre o Claude com /altis-git-merge');
  assert.equal(dicaDoAgente('Codex', ''), 'Abre o Codex com o pedido padrão');
});

test('seguroNoComando: a mesma regra do pedido (sem aspas, %, ! nem controle)', () => {
  assert.equal(seguroNoComando('Resolva os conflitos de a.ts.'), true);
  for (const ruim of ['"', '%', '!', '\n', '\u007f']) assert.equal(seguroNoComando(`a${ruim}b`), false, JSON.stringify(ruim));
});
