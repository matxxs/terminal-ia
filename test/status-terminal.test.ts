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
