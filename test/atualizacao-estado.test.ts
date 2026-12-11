// A situação da atualização na página (src/renderer/atualizacao-estado.ts), com a api falsa: assina os eventos antes de
// pedir o estado, e o botão "Procurar atualização" não roda duas vezes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarLojaAtualizacao, type FonteAtualizacao } from '../src/renderer/atualizacao-estado.ts';
import { ERRO_PROCURAR, type EstadoAtualizacao, type EventoAtualizacao, type SituacaoAtualizacao } from '../src/shared/atualizacao.ts';
import type { Resp } from '../src/shared/api.ts';

function fonteFalsa(estado: Resp<EstadoAtualizacao> | Error) {
  let ouvinte: ((e: EventoAtualizacao) => void) | null = null;
  const ordem: string[] = [];
  let responderEstado: (() => void) | null = null;
  let responderProcura: ((r: Resp<SituacaoAtualizacao> | Error) => void) | null = null;
  const fonte: FonteAtualizacao = {
    aoEvento: (cb) => { ordem.push('assinou'); ouvinte = cb; return () => { ouvinte = null; }; },
    estado: () => {
      ordem.push('estado');
      return new Promise((res, rej) => { responderEstado = () => { if (estado instanceof Error) rej(estado); else res(estado); }; });
    },
    procurar: () => {
      ordem.push('procurar');
      return new Promise((res, rej) => { responderProcura = (r) => { if (r instanceof Error) rej(r); else res(r); }; });
    },
  };
  return {
    fonte, ordem,
    emitir: (e: EventoAtualizacao) => { ouvinte?.(e); },
    responderEstado: () => { responderEstado?.(); },
    responderProcura: (r: Resp<SituacaoAtualizacao> | Error) => { responderProcura?.(r); },
  };
}
const instalado = (situacao: SituacaoAtualizacao): Resp<EstadoAtualizacao> => ({ ok: true, dados: { versao: '0.2.0', modo: 'instalado', situacao } });

test('assina antes de pedir o estado; evento que chega antes da resposta já está nela e não vale de novo', async () => {
  const f = fonteFalsa(instalado({ fase: 'baixando', versao: '0.2.1', percentual: 10 }));
  const loja = criarLojaAtualizacao(() => f.fonte);
  const mudancas: [string | null, string][] = [];
  loja.aoMudar((antes, agora) => { mudancas.push([antes?.fase ?? null, agora.fase]); });
  const pronto = loja.iniciar();
  f.emitir({ tipo: 'progresso', versao: '0.2.1', percentual: 5 });
  f.responderEstado();
  await pronto;
  assert.deepEqual(f.ordem, ['assinou', 'estado']);
  assert.deepEqual(loja.estado(), { versao: '0.2.0', modo: 'instalado', situacao: { fase: 'baixando', versao: '0.2.1', percentual: 10 } });
  f.emitir({ tipo: 'progresso', versao: '0.2.1', percentual: 60 });
  f.emitir({ tipo: 'pronta', versao: '0.2.1' });
  assert.deepEqual(loja.estado()?.situacao, { fase: 'pronta', versao: '0.2.1' });
  assert.deepEqual(mudancas, [[null, 'baixando'], ['baixando', 'baixando'], ['baixando', 'pronta']]);
});

test('sem resposta do main: a loja fica sem estado, e não lança', async () => {
  const f = fonteFalsa(new Error('No handler registered'));
  const loja = criarLojaAtualizacao(() => f.fonte);
  const pronto = loja.iniciar();
  f.responderEstado();
  await pronto;
  assert.equal(loja.estado(), null);
  await loja.procurar();
  assert.deepEqual(f.ordem, ['assinou', 'estado'], 'sem estado, não procura');
  f.emitir({ tipo: 'pronta', versao: '0.2.1' });
  assert.equal(loja.estado(), null);
});

test('procurar: uma de cada vez; falha vira a linha de erro; npm start e portátil nem pedem', async () => {
  const f = fonteFalsa(instalado({ fase: 'parada' }));
  const loja = criarLojaAtualizacao(() => f.fonte);
  const p0 = loja.iniciar();
  f.responderEstado();
  await p0;
  const p1 = loja.procurar();
  assert.equal(loja.procurando(), true);
  await loja.procurar(); // o segundo clique não pede de novo
  assert.deepEqual(f.ordem.filter((x) => x === 'procurar'), ['procurar']);
  f.responderProcura({ ok: false, erro: ERRO_PROCURAR });
  await p1;
  assert.equal(loja.procurando(), false);
  assert.deepEqual(loja.estado()?.situacao, { fase: 'erro', erro: ERRO_PROCURAR });

  const p2 = loja.procurar();
  f.responderProcura(new Error('canal fechado'));
  await p2;
  assert.deepEqual(loja.estado()?.situacao, { fase: 'erro', erro: ERRO_PROCURAR });

  const p3 = loja.procurar();
  f.responderProcura({ ok: true, dados: { fase: 'atualizado' } });
  await p3;
  assert.deepEqual(loja.estado()?.situacao, { fase: 'atualizado' });

  for (const modo of ['desenvolvimento', 'portatil'] as const) {
    const g = fonteFalsa({ ok: true, dados: { versao: '0.2.0', modo, situacao: { fase: 'parada' } } });
    const l = criarLojaAtualizacao(() => g.fonte);
    const p = l.iniciar();
    g.responderEstado();
    await p;
    await l.procurar();
    assert.deepEqual(g.ordem, ['assinou', 'estado'], modo);
  }
});

test('aoMudar devolve como parar de ouvir', async () => {
  const f = fonteFalsa(instalado({ fase: 'parada' }));
  const loja = criarLojaAtualizacao(() => f.fonte);
  const p = loja.iniciar();
  f.responderEstado();
  await p;
  let n = 0;
  const parar = loja.aoMudar(() => { n++; });
  f.emitir({ tipo: 'procurando' });
  parar();
  f.emitir({ tipo: 'atualizado' });
  assert.equal(n, 1);
});
