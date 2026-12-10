import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parteNova } from '../src/shared/texto-subagente.ts';

test('trecho novo: entra inteiro', () => {
  assert.deepEqual(parteNova(0, { inicio: 0, texto: 'abc' }), { texto: 'abc', jaTem: 3, falta: 0 });
  assert.deepEqual(parteNova(3, { inicio: 3, texto: 'de' }), { texto: 'de', jaTem: 5, falta: 0 });
});

test('trecho repetido: nada entra e a posição não volta', () => {
  assert.deepEqual(parteNova(5, { inicio: 3, texto: 'de' }), { texto: '', jaTem: 5, falta: 0 });
  assert.deepEqual(parteNova(5, { inicio: 0, texto: 'abc' }), { texto: '', jaTem: 5, falta: 0 });
});

test('trecho em parte repetido: entra só o fim', () => {
  assert.deepEqual(parteNova(4, { inicio: 2, texto: 'cdef' }), { texto: 'ef', jaTem: 6, falta: 0 });
});

test('lacuna: o trecho entra inteiro e diz quantos caracteres faltaram antes dele', () => {
  assert.deepEqual(parteNova(3, { inicio: 10, texto: 'xyz' }), { texto: 'xyz', jaTem: 13, falta: 7 });
});

test('resposta de estado() em qualquer ponto entre as mensagens: o texto final sai uma vez só', () => {
  const trechos = ['olá ', '🚀 mundo\r\n', 'fim'];
  const todo = trechos.join('');
  let posicao = 0;
  const mensagens = trechos.map((texto) => { const d = { inicio: posicao, texto }; posicao += texto.length; return d; });
  for (let cobertos = 0; cobertos <= trechos.length; cobertos++) {
    const texto = trechos.slice(0, cobertos).join('');
    let [tela, jaTem] = [texto, texto.length];
    for (const d of mensagens) { const p = parteNova(jaTem, d); tela += p.texto; jaTem = p.jaTem; assert.equal(p.falta, 0); }
    assert.deepEqual([tela, jaTem], [todo, todo.length], `${cobertos} trechos na resposta`);
  }
});
