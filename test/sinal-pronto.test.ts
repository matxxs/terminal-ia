import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as sinal from '../src/main/sinal-pronto.ts';
import { pidVivo, semConversa, SILENCIO_PRONTO_MS, SinalPronto, TETO_PRONTO_MS, temTexto, ultimaLinha } from '../src/main/sinal-pronto.ts';
import { relogioFalso } from './apoio/relogio-falso.ts';

function montar(vivo: () => boolean = () => true) {
  const r = relogioFalso();
  const fatos: string[] = [];
  const s = new SinalPronto({
    relogio: r.relogio, processoVivo: vivo,
    aoPronto: () => { fatos.push(`pronto ${r.agora()}`); }, aoFalhou: () => { fatos.push(`falhou ${r.agora()}`); },
  });
  return { s, r, fatos };
}

test('tempos da spec; não há janela de falha à parte: ela vai até o pronto (no máximo o teto)', () => {
  assert.deepEqual([SILENCIO_PRONTO_MS, TETO_PRONTO_MS], [500, 15_000]);
  assert.equal('JANELA_FALHA_MS' in sinal, false);
});

test('temTexto: as sequências do ConPTY ao abrir não contam como a CLI escrevendo', () => {
  assert.equal(temTexto('\x1b[?9001h\x1b[?1004h'), false);
  assert.equal(temTexto('\x1b]0;C:\\WINDOWS\\system32\\cmd.exe\x07\x1b[?25l\x1b[2J\x1b[m\x1b[H'), false);
  assert.equal(temTexto('\r\n  \t'), false);
  assert.equal(temTexto('\x1b[32mmensagem\x1b[0m'), true);
});

test('ultimaLinha: a última linha com texto, sem cores, cursor nem título; null sem texto; no máximo 300 caracteres', () => {
  assert.equal(ultimaLinha('\x1b[?25l\x1b[2J\x1b[m\x1b[HNo conversation found with session ID: abc\r\n\x1b[?25h'), 'No conversation found with session ID: abc');
  assert.equal(ultimaLinha('um\r\ndois\r\n\r\n   \r\n'), 'dois');
  assert.equal(ultimaLinha('\x1b]0;título\x07\x1b[31mvermelho\x1b[0m'), 'vermelho');
  assert.equal(ultimaLinha('\x1b[1;1Hprimeira\x1b[2;1Hsegunda'), 'segunda', 'o ConPTY muda de linha movendo o cursor');
  assert.equal(ultimaLinha('a\x1b[3Cb'), 'a   b', 'e troca espaços por "anda N colunas"');
  assert.equal(ultimaLinha('a\x07b\x00c'), 'abc');
  assert.equal(ultimaLinha('\x1b[?9001h\x1b[?1004h'), null);
  assert.equal(ultimaLinha(''), null);
  assert.equal(ultimaLinha('x'.repeat(500))?.length, 300);
  assert.equal(ultimaLinha(`${'x'.repeat(299)}😀y`), 'x'.repeat(299), 'o corte não deixa meio emoji');
  assert.equal(ultimaLinha(`${'x'.repeat(298)}😀y`), `${'x'.repeat(298)}😀`);
});

test('semConversa: o código da conversa retomada e qualquer UUID saem da linha, no lugar deles "…" (a tela nunca mostra o código)', () => {
  const K = '2b1f0c7e-1111-4222-8333-944445555666';
  assert.equal(semConversa(`No conversation found with session ID: ${K}`, K), 'No conversation found with session ID: …');
  assert.equal(semConversa(`id ${K.toUpperCase()}.`, K), 'id ….', 'maiúsculas ou minúsculas');
  assert.equal(semConversa('outra 0f8fad5b-d9cb-469f-a165-70867728950e aqui', K), 'outra … aqui', 'qualquer UUID, mesmo sem saber o código');
  assert.equal(semConversa('outra 0F8FAD5B-D9CB-469F-A165-70867728950E', null), 'outra …');
  assert.equal(semConversa('8333-944445555666 não existe', K), '… não existe', 'o pedaço do código que a quebra de linha deixou nesta');
  assert.equal(semConversa('codigo-do-codex fim', 'codigo-do-codex'), '… fim', 'código em outro formato');
  assert.equal(semConversa('nada a esconder: abcdef 12345678 cafe', K), 'nada a esconder: abcdef 12345678 cafe');
});

test('ultimaLinha: sem o código da conversa, antes do corte de 300 caracteres', () => {
  const K = '2b1f0c7e-1111-4222-8333-944445555666';
  assert.equal(ultimaLinha(`\x1b[HNo conversation found with session ID: ${K}\r\n`, K), 'No conversation found with session ID: …');
  assert.equal(ultimaLinha(`${'x'.repeat(280)} ${K}`, K), `${'x'.repeat(280)} …`, 'cortado depois: nem um pedaço do código fica');
  assert.equal(ultimaLinha(`fim ${K}`), 'fim …', 'sem o código à mão, o formato de UUID basta');
});

test('pronto: 500 ms de silêncio depois da primeira saída com texto; cada saída recomeça a contagem; uma vez só', () => {
  const { s, r, fatos } = montar();
  r.andar(1000);
  s.saida('\x1b[?9001h\x1b[?1004h'); // o ConPTY abrindo: ainda não é a CLI
  r.andar(600);
  assert.deepEqual(fatos, []);
  s.saida('mensagem 1');
  r.andar(400);
  s.saida('mensagem 2');
  r.andar(499);
  assert.deepEqual(fatos, []);
  r.andar(1);
  assert.deepEqual(fatos, ['pronto 2500']);
  s.saida('mais');
  r.andar(1000);
  s.terminou();
  assert.deepEqual([fatos, s.resultado], [['pronto 2500'], 'pronto']);
});

test('teto: aos 15 s sem o sinal, pronto mesmo assim (sem saída nenhuma, ou com saída sem parar)', () => {
  const a = montar();
  a.r.andar(14_999);
  assert.deepEqual(a.fatos, []);
  a.r.andar(1);
  assert.deepEqual(a.fatos, ['pronto 15000']);
  const b = montar();
  for (let t = 0; t < 15_000; t += 100) { b.s.saida('x'); b.r.andar(100); }
  assert.deepEqual(b.fatos, ['pronto 15000']);
});

test('o processo que termina antes do pronto, a qualquer hora, é falha; depois do pronto (também o do teto), nada muda', () => {
  const a = montar();
  a.s.saida('No conversation found');
  a.r.andar(200);
  a.s.terminou();
  a.r.andar(20_000);
  assert.deepEqual([a.fatos, a.s.resultado], [['falhou 200'], 'falhou']);
  const b = montar();
  b.r.andar(10_000);
  b.s.terminou();
  assert.deepEqual(b.fatos, ['falhou 10000']);
  const c = montar(); // conversa longa ainda redesenhando, que cai aos 12 s
  for (let t = 0; t < 12_000; t += 100) { c.s.saida('linha'); c.r.andar(100); }
  c.s.terminou();
  assert.deepEqual([c.fatos, c.s.resultado], [['falhou 12000'], 'falhou']);
  const d = montar();
  d.r.andar(16_000);
  d.s.terminou();
  assert.deepEqual([d.fatos, d.s.resultado], [['pronto 15000'], 'pronto']);
});

test('teto com o processo já morto: não é pronto; quem decide é o "exit" (falha)', () => {
  let vivo = true;
  const { s, r, fatos } = montar(() => vivo);
  r.andar(14_500);
  vivo = false;
  r.andar(500);
  assert.deepEqual([fatos, s.resultado], [[], null]);
  r.andar(800);
  s.terminou();
  assert.deepEqual(fatos, ['falhou 15800']);
});

test('Windows: com o processo já morto no fim do silêncio, quem decide é o "exit" (que chega 1 s depois)', () => {
  let vivo = true;
  const { s, r, fatos } = montar(() => vivo);
  s.saida('No conversation found with session ID: x\r\n');
  r.andar(100);
  vivo = false;
  r.andar(400);
  assert.deepEqual(fatos, []);
  r.andar(700);
  s.terminou();
  assert.deepEqual(fatos, ['falhou 1200']);
});

test('parar(): nada mais é avisado; quem ouve e lança não derruba', () => {
  const { s, r, fatos } = montar();
  s.saida('x');
  s.parar();
  r.andar(20_000);
  s.terminou();
  assert.deepEqual([fatos, s.resultado], [[], null]);
  const t = new SinalPronto({ relogio: r.relogio, aoPronto: () => { throw new Error('x'); }, aoFalhou: () => {} });
  assert.doesNotThrow(() => { t.saida('x'); r.andar(500); });
  assert.equal(t.resultado, 'pronto');
});

test('pidVivo: só consulta; o próprio processo vive, um filho que já saiu não, e pid inválido conta como vivo', () => {
  assert.equal(pidVivo(process.pid), true);
  const filho = spawnSync(process.execPath, ['-e', '']); // nosso filho, que já terminou
  assert.equal(typeof filho.pid, 'number');
  assert.equal(pidVivo(filho.pid!), false);
  for (const p of [0, -5, 1.5, Number.NaN]) assert.equal(pidVivo(p), true, String(p));
});

test('pidVivo: só ESRCH (não existe) é morto; qualquer outro erro da consulta conta como vivo, e o sinal é sempre 0', (t) => {
  for (const [code, vivo] of [['ESRCH', false], ['EPERM', true], ['EINVAL', true], [undefined, true]] as const) {
    const kill = t.mock.method(process, 'kill', () => { throw Object.assign(new Error('x'), { code }); });
    assert.equal(pidVivo(4321), vivo, String(code));
    assert.deepEqual(kill.mock.calls.map((c) => c.arguments), [[4321, 0]]);
    kill.mock.restore();
  }
});
