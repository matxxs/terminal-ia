import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StatusTerminal, pareceUmaPergunta } from '../src/main/status-terminal.ts';

test('ocupado logo após saída e ocioso após o silêncio', async () => {
  let t = 1000;
  const s = new StatusTerminal(80, 24, () => t, 2500);
  await s.escrever('compilando...\r\n');
  assert.equal(s.estado(), 'ocupado');
  t += 2501;
  assert.equal(s.estado(), 'ocioso');
  s.liberar();
});
test('remove códigos de escape do texto', async () => {
  const s = new StatusTerminal(80, 24, () => 0);
  await s.escrever('\x1b[31mvermelho\x1b[0m ok\r\n');
  assert.ok(s.linhasVisiveis().includes('vermelho ok'));
  s.liberar();
});
test('detecta pergunta pendente', async () => {
  let t = 0;
  const s = new StatusTerminal(80, 24, () => t, 2500);
  await s.escrever('Do you want to proceed? (y/n)');
  t += 10_000;
  assert.equal(s.estado(), 'pergunta');
  s.liberar();
});
test('pareceUmaPergunta', () => {
  assert.equal(pareceUmaPergunta(['ok', 'Allow this command?']), true);
  assert.equal(pareceUmaPergunta(['tudo certo']), false);
});
test('após liberar, escrever resolve e leituras são seguras', async () => {
  const s = new StatusTerminal(80, 24, () => 0);
  s.liberar();
  await s.escrever('tarde demais\r\n');
  s.redimensionar(100, 30);
  assert.equal(s.estado(), 'ocioso');
  assert.deepEqual(s.linhasVisiveis(), []);
});
test('liberar duas vezes não lança', () => {
  const s = new StatusTerminal(80, 24, () => 0);
  s.liberar();
  assert.doesNotThrow(() => s.liberar());
});
test('terminal novo sem escritas é ocupado até o silêncio passar', () => {
  let t = 5000;
  const s = new StatusTerminal(80, 24, () => t, 2500);
  assert.equal(s.estado(), 'ocupado');
  t += 2500;
  assert.equal(s.estado(), 'ocioso');
  s.liberar();
});
// O xterm 6.0.0 falhava no meio da leitura, e o estado do terminal nunca mais mudava: xterm-pausa.ts, corrigirAlternativa.
test('com um programa em tela cheia, o terminal que encolheu e cresceu continua lido', async () => {
  const s = new StatusTerminal(80, 42, () => 0);
  s.redimensionar(80, 24);
  await s.escrever('\x1b[?1049h' + Array.from({ length: 40 }, (_v, i) => `linha ${i}`).join('\r\n') + '\x1b[H');
  s.redimensionar(80, 31);
  await s.escrever('\x1b[28;30r\x1b[30;1H\r\numa\r\nduas\x1b[r');
  await s.escrever('\x1b[H\x1b[2JDo you want to proceed? (y/n)');
  assert.deepEqual([s.linhasVisiveis(), s.estado()], [['Do you want to proceed? (y/n)'], 'pergunta']);
  s.liberar();
});
