// Atualização automática: o estado que o main e a tela calculam igual (src/shared/atualizacao.ts) e os textos da tela.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicarEvento, avisoImportacao, ERRO_PROCURAR, eventoAtualizacaoValido, linhaDaSituacao, perguntaReiniciar, textoProgresso,
  type EventoAtualizacao, type SituacaoAtualizacao,
} from '../src/shared/atualizacao.ts';

const parada: SituacaoAtualizacao = { fase: 'parada' };
const aplicar = (s: SituacaoAtualizacao, ...eventos: EventoAtualizacao[]): SituacaoAtualizacao => eventos.reduce(aplicarEvento, s);

test('situação: procurar, baixar com progresso e ficar pronta', () => {
  assert.deepEqual(aplicar(parada, { tipo: 'procurando' }), { fase: 'procurando' });
  assert.deepEqual(aplicar(parada, { tipo: 'procurando' }, { tipo: 'baixando', versao: '0.2.1' }), { fase: 'baixando', versao: '0.2.1', percentual: 0 });
  assert.deepEqual(aplicar(parada, { tipo: 'baixando', versao: '0.2.1' }, { tipo: 'progresso', versao: '0.2.1', percentual: 41.6 }),
    { fase: 'baixando', versao: '0.2.1', percentual: 42 });
  assert.deepEqual(aplicar(parada, { tipo: 'progresso', versao: '0.2.1', percentual: 140 }), { fase: 'baixando', versao: '0.2.1', percentual: 100 });
  assert.deepEqual(aplicar(parada, { tipo: 'progresso', versao: '0.2.1', percentual: -3 }), { fase: 'baixando', versao: '0.2.1', percentual: 0 });
  assert.deepEqual(aplicar(parada, { tipo: 'baixando', versao: '0.2.1' }, { tipo: 'pronta', versao: '0.2.1' }), { fase: 'pronta', versao: '0.2.1' });
  assert.deepEqual(aplicar(parada, { tipo: 'procurando' }, { tipo: 'atualizado' }), { fase: 'atualizado' });
});

test('situação: erro de procura automática (null) não aparece; o da procura pedida pelo botão aparece', () => {
  assert.deepEqual(aplicar(parada, { tipo: 'procurando' }, { tipo: 'erro', erro: null }), parada);
  assert.deepEqual(aplicar(parada, { tipo: 'baixando', versao: '0.2.1' }, { tipo: 'erro', erro: null }), parada, 'o progresso some');
  assert.deepEqual(aplicar(parada, { tipo: 'procurando' }, { tipo: 'erro', erro: ERRO_PROCURAR }), { fase: 'erro', erro: ERRO_PROCURAR });
  assert.deepEqual(aplicar({ fase: 'erro', erro: ERRO_PROCURAR }, { tipo: 'procurando' }), { fase: 'procurando' });
});

test('situação: pronta não se perde por uma procura, um erro ou um "atualizado" que venham depois', () => {
  const pronta: SituacaoAtualizacao = { fase: 'pronta', versao: '0.2.1' };
  for (const e of [{ tipo: 'procurando' }, { tipo: 'atualizado' }, { tipo: 'erro', erro: null }, { tipo: 'erro', erro: ERRO_PROCURAR },
    { tipo: 'baixando', versao: '0.2.1' }, { tipo: 'progresso', versao: '0.2.1', percentual: 50 }] as EventoAtualizacao[]) {
    assert.deepEqual(aplicarEvento(pronta, e), pronta, e.tipo);
  }
  assert.deepEqual(aplicarEvento(pronta, { tipo: 'baixando', versao: '0.2.2' }), { fase: 'baixando', versao: '0.2.2', percentual: 0 }, 'outra versão');
  assert.deepEqual(aplicarEvento(pronta, { tipo: 'pronta', versao: '0.2.2' }), { fase: 'pronta', versao: '0.2.2' });
  const baixando: SituacaoAtualizacao = { fase: 'baixando', versao: '0.2.1', percentual: 30 };
  assert.deepEqual(aplicarEvento(baixando, { tipo: 'procurando' }), baixando, 'baixando não volta a "Procurando…"');
});

test('linha da situação em Sobre: cada fase com o texto da spec; npm start e portátil explicam por que o botão está desligado', () => {
  assert.equal(linhaDaSituacao('desenvolvimento', parada), 'A atualização automática só funciona no app instalado.');
  assert.equal(linhaDaSituacao('portatil', parada), 'No portátil, baixe a versão nova nas releases do GitHub.');
  assert.equal(linhaDaSituacao('instalado', parada), '');
  assert.equal(linhaDaSituacao('instalado', { fase: 'procurando' }), 'Procurando…');
  assert.equal(linhaDaSituacao('instalado', { fase: 'atualizado' }), 'Você está na versão mais recente.');
  assert.equal(linhaDaSituacao('instalado', { fase: 'baixando', versao: '0.2.1', percentual: 42 }), 'Baixando 42%');
  assert.equal(linhaDaSituacao('instalado', { fase: 'pronta', versao: '0.2.1' }), 'Atualização pronta: versão 0.2.1');
  assert.equal(linhaDaSituacao('instalado', { fase: 'erro', erro: ERRO_PROCURAR }), ERRO_PROCURAR);
  assert.equal(ERRO_PROCURAR, 'Não foi possível procurar atualização. Confira a internet e tente de novo.');
  assert.equal(textoProgresso(42), 'Baixando atualização 42%');
});

test('pergunta antes de reiniciar com terminais rodando, e o aviso das pastas trazidas do 0.1', () => {
  assert.deepEqual(perguntaReiniciar(1), {
    titulo: 'Reiniciar para atualizar?',
    texto: '1 terminal está com um programa rodando. Ao reiniciar, ele é encerrado e o que estiver rodando nele para.',
  });
  assert.equal(perguntaReiniciar(3).texto, '3 terminais estão com um programa rodando. Ao reiniciar, eles são encerrados e o que estiver rodando neles para.');
  assert.equal(avisoImportacao(4), 'Trouxemos 4 pastas do Terminal IA 0.1.');
  assert.equal(avisoImportacao(1), 'Trouxemos 1 pasta do Terminal IA 0.1.');
});

test('evento válido: só o que o main manda passa pelo preload', () => {
  const bons: unknown[] = [
    { tipo: 'procurando' }, { tipo: 'atualizado' }, { tipo: 'baixando', versao: '0.2.1' }, { tipo: 'pronta', versao: '1.0.0-beta.1' },
    { tipo: 'progresso', versao: '0.2.1', percentual: 0 }, { tipo: 'progresso', versao: '0.2.1', percentual: 100 },
    { tipo: 'erro', erro: null }, { tipo: 'erro', erro: ERRO_PROCURAR },
  ];
  for (const e of bons) assert.equal(eventoAtualizacaoValido(e), true, JSON.stringify(e));
  const ruins: unknown[] = [
    null, 'pronta', {}, { tipo: 'outro' }, { tipo: 'pronta' }, { tipo: 'pronta', versao: '' }, { tipo: 'pronta', versao: 'x'.repeat(65) },
    { tipo: 'pronta', versao: 3 }, { tipo: 'progresso', versao: '0.2.1', percentual: 101 }, { tipo: 'progresso', versao: '0.2.1', percentual: Number.NaN },
    { tipo: 'progresso', versao: '0.2.1' }, { tipo: 'erro' }, { tipo: 'erro', erro: 'x'.repeat(301) }, { tipo: 'erro', erro: 1 },
  ];
  for (const e of ruins) assert.equal(eventoAtualizacaoValido(e), false, JSON.stringify(e));
});
