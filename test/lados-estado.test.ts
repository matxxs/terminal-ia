import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarLados } from '../src/renderer/lados-estado.ts';
import { CHAVE_LADO_A_LADO, CHAVE_LADOS, desligar, escolher, ligar, outroLado, type Vista } from '../src/renderer/telas/lados-logica.ts';
import type { Resp } from '../src/shared/api.ts';

const tique = (): Promise<void> => new Promise((r) => { setImmediate(r); });
const projetos = [{ id: 1 }, { id: 2 }, { id: 3 }];

function montar(salvo: Record<string, unknown> = {}) {
  const gravados: [string, unknown][] = [];
  const avisos: string[] = [];
  const resposta = { salvar: async (): Promise<Resp<null>> => ({ ok: true, dados: null }), obter: async (chave: string): Promise<unknown> => salvo[chave] ?? null };
  const lados = criarLados({
    config: () => ({ obter: (chave) => resposta.obter(chave) as never, salvar: (chave, valor) => { gravados.push([chave, valor]); return resposta.salvar(); } }),
    avisar: (t) => { avisos.push(t); },
  });
  return { lados, gravados, avisos, resposta };
}

test('desligada: abre com o primeiro projeto, troca de projeto e não grava nada', async () => {
  const { lados, gravados } = montar();
  await lados.iniciar(projetos, {});
  assert.deepEqual([lados.vista().ids, lados.vista().ligada], [[1], false]);
  lados.mudar(escolher(lados.vista(), 2));
  assert.deepEqual([lados.vista().ids, gravados], [[2], []]);
});

test('ligada: abre com o que foi gravado, e cada mudança é gravada uma vez', async () => {
  const { lados, gravados } = montar({ [CHAVE_LADO_A_LADO]: true, [CHAVE_LADOS]: { ids: [2, 3], proporcao: 0.6, emUso: 1 } });
  await lados.iniciar(projetos, {});
  assert.deepEqual(lados.vista(), { ligada: true, ids: [2, 3], emUso: 1, proporcao: 0.6 });
  lados.mudar(lados.vista());
  assert.deepEqual(gravados, [], 'nada mudou');
  lados.mudar(outroLado(lados.vista()));
  assert.deepEqual(gravados, [[CHAVE_LADOS, { ids: [2, 3], proporcao: 0.6, emUso: 0 }]]);
});

test('com a divisória na mão a vista muda sem gravar; ao soltar, grava o que ficou', async () => {
  const { lados, gravados } = montar({ [CHAVE_LADO_A_LADO]: true, [CHAVE_LADOS]: { ids: [2, 3], proporcao: 0.5, emUso: 0 } });
  await lados.iniciar(projetos, {});
  for (const proporcao of [0.51, 0.53, 0.55]) lados.mudar({ ...lados.vista(), proporcao }, false);
  assert.deepEqual([lados.vista().proporcao, gravados], [0.55, []]);
  lados.gravar();
  assert.deepEqual(gravados, [[CHAVE_LADOS, { ids: [2, 3], proporcao: 0.55, emUso: 0 }]]);
});

test('ligar grava a opção e os lados; desligar grava só a opção', async () => {
  const { lados, gravados } = montar();
  await lados.iniciar(projetos, {});
  lados.mudar(ligar(lados.vista(), projetos, { 3: 1 }));
  assert.deepEqual(gravados.splice(0), [[CHAVE_LADO_A_LADO, true], [CHAVE_LADOS, { ids: [1, 3], proporcao: 0.5, emUso: 0 }]]);
  lados.mudar(desligar(lados.vista()));
  assert.deepEqual(gravados, [[CHAVE_LADO_A_LADO, false]]);
});

test('não gravou: vale até fechar o app, com um aviso só, e não um a cada clique', async () => {
  for (const salvar of [async (): Promise<Resp<null>> => ({ ok: false, erro: 'x' }), async (): Promise<Resp<null>> => { throw new Error('ipc'); }]) {
    const { lados, avisos, resposta } = montar();
    await lados.iniciar(projetos, {});
    resposta.salvar = salvar;
    lados.mudar(ligar(lados.vista(), projetos, {}));
    await tique();
    for (let i = 0; i < 4; i++) { lados.mudar(outroLado(lados.vista())); await tique(); }
    assert.deepEqual([avisos.length, lados.vista().ligada], [1, true]);
    assert.match(avisos[0]!, /até fechar o app/);
    resposta.salvar = async () => ({ ok: true, dados: null });
    lados.mudar(outroLado(lados.vista()));
    await tique();
    resposta.salvar = salvar;
    lados.mudar(outroLado(lados.vista()));
    await tique();
    assert.equal(avisos.length, 2, 'voltou a gravar e falhou de novo');
  }
});

test('a leitura falhou: desligada, com o primeiro projeto', async () => {
  const { lados, resposta } = montar();
  resposta.obter = async () => { throw new Error('ipc'); };
  await lados.iniciar(projetos, {});
  assert.deepEqual(lados.vista() satisfies Vista, { ligada: false, ids: [1], emUso: 0, proporcao: 0.5 });
});
