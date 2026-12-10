import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aoMudarTela, guardarSaida, irPara, podeSair } from '../src/renderer/roteador.ts';

(globalThis as { document?: unknown }).document = { getElementById: () => null };
const vistas: string[] = [];
aoMudarTela((t) => vistas.push(t));
const zerar = (): void => { vistas.length = 0; guardarSaida(null); };
const esperar = (): Promise<void> => new Promise((r) => { setImmediate(r); });

test('sem guarda, a troca de tela é na hora', () => {
  zerar();
  irPara('inicio');
  assert.deepEqual(vistas, ['inicio']);
});

test('com guarda, só troca se a resposta for sair; a guarda acaba com a saída', async () => {
  zerar();
  let perguntas = 0;
  let resposta = false;
  guardarSaida(async () => { perguntas++; return resposta; });
  irPara('terminais');
  await esperar();
  assert.deepEqual([vistas, perguntas], [[], 1]); // ficou
  resposta = true;
  irPara('terminais');
  await esperar();
  assert.deepEqual([vistas, perguntas], [['terminais'], 2]);
  irPara('inicio');
  assert.deepEqual([vistas, perguntas], [['terminais', 'inicio'], 2]);
});

test('podeSair: quem muda estado antes de navegar pergunta uma vez só', async () => {
  zerar();
  assert.equal(await podeSair(), true);
  let perguntas = 0;
  guardarSaida(async () => { perguntas++; return true; });
  assert.equal(await podeSair(), true);
  irPara('terminais');
  assert.deepEqual([vistas, perguntas], [['terminais'], 1]);
});

test('clique repetido com a pergunta aberta não abre outra nem navega duas vezes', async () => {
  zerar();
  let responder: (v: boolean) => void = () => {};
  let perguntas = 0;
  guardarSaida(() => { perguntas++; return new Promise((r) => { responder = r; }); });
  irPara('inicio');
  irPara('terminais');
  assert.equal(perguntas, 1);
  responder(true);
  await esperar();
  assert.deepEqual(vistas, ['inicio']);
});
