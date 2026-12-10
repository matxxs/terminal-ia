import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarPastas } from '../src/renderer/pastas-estado.ts';
import { CHAVE_GRUPO, CHAVE_ORDEM } from '../src/renderer/telas/pastas-logica.ts';
import type { Resp } from '../src/shared/api.ts';

const tique = (): Promise<void> => new Promise((r) => { setImmediate(r); });
const lista = (...ids: number[]) => ids.map((id) => ({ id }));
const ids = (l: readonly { id: number }[]): number[] => l.map((x) => x.id);

function montar(salvo: Record<string, unknown> = {}) {
  const gravados: [string, unknown][] = [];
  const avisos: string[] = [];
  const resposta = { salvar: async (): Promise<Resp<null>> => ({ ok: true, dados: null }) };
  const pastas = criarPastas({
    config: () => ({
      obter: async (chave, padrao) => (chave in salvo ? salvo[chave] : padrao) as never,
      salvar: (chave, valor) => { gravados.push([chave, valor]); return resposta.salvar(); },
    }),
    avisar: (t) => { avisos.push(t); },
  });
  return { pastas, gravados, avisos, resposta };
}

test('sem nada gravado: a ordem do banco, o grupo aberto, e nada é gravado só por abrir', async () => {
  const { pastas, gravados } = montar();
  await pastas.iniciar();
  assert.deepEqual([ids(pastas.ordenar(lista(3, 1, 2))), pastas.grupoAberto(), gravados], [[3, 1, 2], true, []]);
});

test('com a ordem e o grupo gravados: a ordem da pessoa, e o grupo como ficou', async () => {
  const { pastas } = montar({ [CHAVE_ORDEM]: [2, 3, 1], [CHAVE_GRUPO]: false });
  await pastas.iniciar();
  assert.deepEqual([ids(pastas.ordenar(lista(3, 1, 2, 4))), pastas.grupoAberto()], [[2, 3, 1, 4], false]);
});

test('mudar a ordem grava os ids e vale na hora', async () => {
  const { pastas, gravados } = montar();
  await pastas.iniciar();
  pastas.gravarOrdem(lista(1, 3, 2));
  assert.deepEqual(gravados, [[CHAVE_ORDEM, [1, 3, 2]]]);
  assert.deepEqual(ids(pastas.ordenar(lista(3, 2, 1))), [1, 3, 2]);
});

test('pasta removida sai da ordem gravada; sem ordem gravada, nada é gravado', async () => {
  const { pastas, gravados } = montar({ [CHAVE_ORDEM]: [2, 3, 1] });
  await pastas.iniciar();
  pastas.esquecer(3);
  assert.deepEqual(gravados, [[CHAVE_ORDEM, [2, 1]]]);
  pastas.esquecer(3);
  assert.equal(gravados.length, 1, 'já tinha saído');
  const sem = montar();
  await sem.pastas.iniciar();
  sem.pastas.esquecer(3);
  assert.deepEqual(sem.gravados, []);
});

test('abrir e fechar o grupo grava na hora', async () => {
  const { pastas, gravados } = montar();
  await pastas.iniciar();
  pastas.definirGrupoAberto(false);
  pastas.definirGrupoAberto(false);
  pastas.definirGrupoAberto(true);
  assert.deepEqual(gravados, [[CHAVE_GRUPO, false], [CHAVE_GRUPO, true]]);
  assert.equal(pastas.grupoAberto(), true);
});

test('não gravou: vale até fechar o app, com um aviso só, e não um a cada mudança', async () => {
  for (const salvar of [async (): Promise<Resp<null>> => ({ ok: false, erro: 'x' }), async (): Promise<Resp<null>> => { throw new Error('ipc'); }]) {
    const { pastas, avisos, resposta } = montar();
    await pastas.iniciar();
    resposta.salvar = salvar;
    pastas.gravarOrdem(lista(2, 1));
    pastas.gravarOrdem(lista(1, 2));
    pastas.definirGrupoAberto(false);
    await tique(); await tique();
    assert.deepEqual([ids(pastas.ordenar(lista(2, 1))), pastas.grupoAberto()], [[1, 2], false]);
    assert.deepEqual(avisos, [
      'Não foi possível salvar a ordem das pastas. Ela vale só até fechar o app.',
      'Não foi possível salvar se o grupo de pastas fica aberto ou fechado. Vale só até fechar o app.',
    ]);
    resposta.salvar = async () => ({ ok: true, dados: null });
    pastas.gravarOrdem(lista(2, 1));
    await tique();
    resposta.salvar = salvar;
    pastas.gravarOrdem(lista(1, 2));
    await tique(); await tique();
    assert.equal(avisos.length, 3, 'depois de uma que gravou, a falha seguinte avisa de novo');
  }
});

test('ler a configuração falhou: abre com a ordem do banco e o grupo aberto', async () => {
  const pastas = criarPastas({ config: () => ({ obter: async () => { throw new Error('ipc'); }, salvar: async () => ({ ok: true, dados: null }) }), avisar: () => {} });
  await pastas.iniciar();
  assert.deepEqual([ids(pastas.ordenar(lista(3, 1))), pastas.grupoAberto()], [[3, 1], true]);
});
