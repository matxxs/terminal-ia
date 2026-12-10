import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispensarSubagente, responderEstadoSubagentes } from '../src/main/subagentes/resposta.ts';

test('subagentes:estado não aceita argumentos', () => {
  const fonte = { estado: () => ({ disponivel: true, motivo: null, ativos: [] }) };
  assert.deepEqual(responderEstadoSubagentes(fonte, ['C:\\x']), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(responderEstadoSubagentes(fonte, []), { ok: true, dados: { disponivel: true, motivo: null, ativos: [] } });
});

test('sem serviço: indisponível; serviço com erro: falha sem lançar', () => {
  const r = responderEstadoSubagentes(null, []);
  assert.equal(r.ok && r.dados.disponivel, false);
  assert.deepEqual(responderEstadoSubagentes({ estado: () => { throw new Error('x'); } }, []), { ok: false, erro: 'Não foi possível ler os subagentes.' });
});

test('subagentes:dispensar só aceita os dois ids, no formato deles; sem serviço ou com erro, não lança', () => {
  const pedidos: string[] = [];
  const fonte = { dispensar: (t: string, a: string) => { pedidos.push(`${t} ${a}`); } };
  assert.deepEqual(dispensarSubagente(fonte, ['t-1', 'a_1']), { ok: true, dados: null });
  for (const args of [[], ['t-1'], ['t-1', 'a_1', 'x'], ['../x', 'a_1'], ['t-1', 'a/1'], [1, 'a_1'], ['t-1', { a: 1 }]]) {
    assert.deepEqual(dispensarSubagente(fonte, args), { ok: false, erro: 'Pedido inválido.' }, JSON.stringify(args));
  }
  assert.deepEqual(pedidos, ['t-1 a_1']);
  assert.deepEqual(dispensarSubagente(null, ['t-1', 'a_1']), { ok: true, dados: null });
  assert.equal(dispensarSubagente({ dispensar: () => { throw new Error('x'); } }, ['t-1', 'a_1']).ok, false);
});

test('cada pedido lê o estado de agora: ele muda a cada Claude aberto, nos dois sentidos', () => {
  let motivo: string | null = null;
  const fonte = { estado: () => ({ disponivel: motivo === null, motivo, ativos: [] }) };
  for (const m of [null, 'Node.js não encontrado no PATH.', null]) {
    motivo = m;
    assert.deepEqual(responderEstadoSubagentes(fonte, []), { ok: true, dados: { disponivel: m === null, motivo: m, ativos: [] } });
  }
});
