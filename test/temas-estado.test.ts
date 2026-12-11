import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAVE_INSTALADOS, acaoDoTema, aplicar, baixar, carregarTemas, guardarPessoal, lerInstalados, podeRemover, remover,
  temaAtivo, temasInstalados, todosOsTemas, type EstadoTemas,
} from '../src/renderer/telas/temas-estado.ts';
import { TEMAS } from '../src/shared/temas.ts';
import type { Tema } from '../src/shared/temas.ts';

const grafite = TEMAS.find((t) => t.id === 'grafite')!;
const pessoal = (id: string, extra: Partial<Tema> = {}): Tema => ({ ...grafite, id, nome: id, autor: 'Ana', ...extra });
const estado = (extra: Partial<EstadoTemas> = {}): EstadoTemas => ({ ativoId: 'classico', instalados: ['classico', 'grafite', 'claro'], pessoais: [], ...extra });

/** Config falsa em memória; `falha` diz quais chaves não gravam. */
function config(inicial: Record<string, unknown> = {}, falha: string[] = []) {
  const dados = { ...inicial };
  const chamadas: string[] = [];
  return {
    dados, chamadas,
    obter: async (k: string, padrao: unknown): Promise<unknown> => (k in dados ? dados[k] : padrao),
    salvar: async (k: string, v: unknown): Promise<boolean> => {
      chamadas.push(k);
      if (falha.includes(k)) return false;
      dados[k] = structuredClone(v);
      return true;
    },
  };
}

test('instalados: primeiro uso começa com Clássico, Grafite e Claro', () => {
  assert.equal(CHAVE_INSTALADOS, 'temas.instalados');
  assert.deepEqual(lerInstalados(null, 'classico'), ['classico', 'grafite', 'claro']);
  assert.deepEqual(lerInstalados(null, 'grafite'), ['classico', 'grafite', 'claro']);
  assert.deepEqual(lerInstalados(null, 'claro'), ['classico', 'grafite', 'claro']);
});

test('instalados: quem já usava o app também tem o tema em uso', () => {
  assert.deepEqual(lerInstalados(null, 'dracula'), ['classico', 'grafite', 'claro', 'dracula']);
  assert.deepEqual(lerInstalados(null, 'meu-importado'), ['classico', 'grafite', 'claro']); // importado não entra nesta lista
});

test('instalados: valor guardado é conferido; Clássico, Grafite e Claro nunca faltam', () => {
  assert.deepEqual(lerInstalados(['nord', 'nord', 'sumiu', 7, null, 'claro'], 'grafite'), ['classico', 'grafite', 'claro', 'nord']);
  for (const ruim of ['nord', 3, {}, true]) assert.deepEqual(lerInstalados(ruim, 'grafite'), ['classico', 'grafite', 'claro'], JSON.stringify(ruim));
  assert.deepEqual(lerInstalados([], 'nord'), ['classico', 'grafite', 'claro', 'nord']); // o tema em uso conta sempre
  // Lista gravada antes do Clássico existir: ele entra, primeiro, sem tirar nada.
  assert.deepEqual(lerInstalados(['grafite', 'claro', 'dracula'], 'dracula'), ['classico', 'grafite', 'claro', 'dracula']);
});

test('carregar: usuário da versão anterior mantém tema, importados e ganha a lista gravada', async () => {
  const c = config({ tema: 'dracula', 'temas.importados': [pessoal('meu-verde')], 'usuario.nome': 'Ana Souza' });
  const r = await carregarTemas(c.obter, c.salvar);
  assert.equal(r.estado.ativoId, 'dracula');
  assert.deepEqual(r.estado.pessoais.map((t) => t.id), ['meu-verde']);
  assert.deepEqual(temasInstalados(r.estado).map((t) => t.id), ['classico', 'grafite', 'claro', 'dracula', 'meu-verde']);
  assert.equal(r.descartados, 0);
  // Gravada já: senão, ao trocar de tema e reabrir, o Dracula deixaria de contar como instalado.
  assert.deepEqual(c.dados['temas.instalados'], ['classico', 'grafite', 'claro', 'dracula']);
  assert.deepEqual(c.chamadas, ['temas.instalados']);
  c.chamadas.length = 0;
  await aplicar(r.estado, 'claro', c.salvar);
  const depois = await carregarTemas(c.obter, c.salvar);
  assert.ok(depois.estado.instalados.includes('dracula'));
  assert.deepEqual(c.chamadas, ['tema']); // nada mudou: não regrava a lista
});

test('carregar: quem nunca escolheu um tema abre no Clássico; quem escolheu o Grafite continua com ele', async () => {
  const novo = config();
  const r = await carregarTemas(novo.obter, novo.salvar);
  assert.equal(r.estado.ativoId, 'classico');
  assert.equal(temaAtivo(r.estado).id, 'classico');
  assert.deepEqual(r.estado.instalados, ['classico', 'grafite', 'claro']);
  assert.equal('tema' in novo.dados, false); // não grava a escolha pela pessoa
  const antigo = config({ tema: 'grafite', 'temas.instalados': ['grafite', 'claro'] });
  const g = await carregarTemas(antigo.obter, antigo.salvar);
  assert.equal(g.estado.ativoId, 'grafite');
  assert.deepEqual(antigo.dados['temas.instalados'], ['classico', 'grafite', 'claro']);
  assert.equal(antigo.dados.tema, 'grafite');
});

test('carregar: falha ao gravar não impede a abertura', async () => {
  const c = config({ tema: 'dracula' }, ['temas.instalados']);
  assert.deepEqual((await carregarTemas(c.obter, c.salvar)).estado.instalados, ['classico', 'grafite', 'claro', 'dracula']);
});

test('carregar: lista com tema inválido é limpa do disco e contada', async () => {
  const c = config({ 'temas.importados': [pessoal('bom'), { id: 'x' }], 'temas.instalados': ['grafite', 'claro'] });
  const r = await carregarTemas(c.obter, c.salvar);
  assert.equal(r.descartados, 1);
  assert.deepEqual((c.dados['temas.importados'] as Tema[]).map((t) => t.id), ['bom']);
});

test('carregar: importado em uso com id que virou embutido continua em uso, com o id novo gravado', async () => {
  const meu = pessoal('solarized-dark', { fundo: '#101114' });
  const c = config({ tema: 'solarized-dark', 'temas.importados': [meu] });
  const r = await carregarTemas(c.obter, c.salvar);
  assert.equal(r.estado.ativoId, 'solarized-dark-2');
  assert.equal(temaAtivo(r.estado).fundo, '#101114');
  assert.equal(c.dados.tema, 'solarized-dark-2');
  assert.deepEqual(r.estado.instalados, ['classico', 'grafite', 'claro']);
  // O tema em uso é gravado antes da lista; se ele falhar, a lista fica como estava e a próxima abertura repete.
  const f = config({ tema: 'solarized-dark', 'temas.importados': [meu] }, ['tema']);
  await carregarTemas(f.obter, f.salvar);
  assert.equal((f.dados['temas.importados'] as Tema[])[0]!.id, 'solarized-dark');
  assert.equal((await carregarTemas(f.obter, f.salvar)).estado.ativoId, 'solarized-dark-2');
});

test('botão do cartão: em uso, aplicar ou baixar', () => {
  const e = estado({ ativoId: 'nord', instalados: ['classico', 'grafite', 'claro', 'nord'], pessoais: [pessoal('meu')] });
  assert.equal(acaoDoTema(e, 'nord'), 'em-uso');
  assert.equal(acaoDoTema(e, 'claro'), 'aplicar');
  assert.equal(acaoDoTema(e, 'meu'), 'aplicar'); // importado ou criado já está no app
  assert.equal(acaoDoTema(e, 'dracula'), 'baixar');
});

test('listas: a biblioteca na ordem do desenho; instalados são os embutidos e depois os pessoais', () => {
  const e = estado({ instalados: ['grafite', 'claro', 'one-dark', 'classico', 'dracula'], pessoais: [pessoal('meu')] });
  assert.deepEqual(temasInstalados(e).map((t) => t.id), ['classico', 'grafite', 'claro', 'dracula', 'one-dark', 'meu']);
  assert.equal(todosOsTemas(e).length, 14);
});

test('baixar: entra em instalados; se não gravar, nada muda', async () => {
  const c = config();
  const r = await baixar(estado(), 'nord', c.salvar);
  assert.equal(r.ok, true);
  assert.deepEqual(r.estado.instalados, ['classico', 'grafite', 'claro', 'nord']);
  assert.deepEqual(c.dados[CHAVE_INSTALADOS], ['classico', 'grafite', 'claro', 'nord']);
  assert.equal(r.estado.ativoId, 'classico'); // baixar não aplica
  const e = estado();
  assert.deepEqual(await baixar(e, 'nord', config({}, [CHAVE_INSTALADOS]).salvar), { ok: false, estado: e });
});

test('aplicar: grava o id; se não gravar, o tema em uso continua', async () => {
  const c = config();
  assert.equal((await aplicar(estado(), 'claro', c.salvar)).estado.ativoId, 'claro');
  assert.equal(c.dados.tema, 'claro');
  const e = estado();
  assert.deepEqual(await aplicar(e, 'claro', config({}, ['tema']).salvar), { ok: false, estado: e });
});

test('remoção: Clássico, Grafite e Claro não; os outros embutidos e os pessoais sim', async () => {
  assert.equal(podeRemover('classico'), false);
  assert.equal(podeRemover('grafite'), false);
  assert.equal(podeRemover('claro'), false);
  for (const id of ['dracula', 'catppuccin-latte', 'meu']) assert.equal(podeRemover(id), true, id);
  const c = config();
  const e = estado();
  assert.deepEqual(await remover(e, 'claro', c.salvar), { ok: false, estado: e });
  assert.deepEqual(c.chamadas, []);
});

test('remover embutido: sai de instalados e volta a mostrar Baixar', async () => {
  const c = config();
  const r = await remover(estado({ instalados: ['classico', 'grafite', 'claro', 'nord'] }), 'nord', c.salvar);
  assert.equal(r.ok, true);
  assert.equal(acaoDoTema(r.estado, 'nord'), 'baixar');
  assert.deepEqual(c.chamadas, [CHAVE_INSTALADOS]);
});

test('remover importado ou criado: sai da lista guardada, os outros ficam', async () => {
  const c = config();
  const r = await remover(estado({ pessoais: [pessoal('a'), pessoal('b')] }), 'a', c.salvar);
  assert.deepEqual(r.estado.pessoais.map((t) => t.id), ['b']);
  assert.deepEqual((c.dados['temas.importados'] as Tema[]).map((t) => t.id), ['b']);
  assert.deepEqual(c.chamadas, ['temas.importados']);
});

for (const [nome, id, extra, chave] of [
  ['embutido', 'dracula', { instalados: ['classico', 'grafite', 'claro', 'dracula'] }, 'temas.instalados'],
  ['pessoal', 'meu', { pessoais: [pessoal('meu')] }, 'temas.importados'],
] as const) {
  const emUso = estado({ ativoId: id, ...extra });
  test(`remover o ${nome} em uso: volta para o Clássico e depois remove`, async () => {
    const c = config();
    const r = await remover(emUso, id, c.salvar);
    assert.equal(r.ok, true);
    assert.equal(r.estado.ativoId, 'classico');
    assert.equal(todosOsTemas(r.estado).some((t) => t.id === id && acaoDoTema(r.estado, t.id) !== 'baixar'), false);
    assert.deepEqual(c.chamadas, ['tema', chave]);
  });
  test(`remover o ${nome} em uso com falha: tela e disco ficam iguais`, async () => {
    const a = config({ tema: id }, ['tema']);
    assert.deepEqual(await remover(emUso, id, a.salvar), { ok: false, estado: emUso }); // nada mudou
    assert.deepEqual(a.chamadas, ['tema']);
    const b = config({ tema: id }, [chave]);
    const r = await remover(emUso, id, b.salvar);
    assert.equal(r.ok, false);
    assert.deepEqual(r.estado, { ...emUso, ativoId: 'classico' }); // trocou o tema, mas ele continua instalado
    assert.equal(b.dados.tema, 'classico');
  });
}

test('guardar tema pessoal: inclui no fim, troca no lugar ao editar, e nada muda se não gravar', async () => {
  const c = config();
  const a = await guardarPessoal(estado({ pessoais: [pessoal('a'), pessoal('b')] }), { ...pessoal('novo'), proprio: true }, c.salvar);
  assert.deepEqual(a.estado.pessoais.map((t) => t.id), ['a', 'b', 'novo']);
  const b = await guardarPessoal(a.estado, pessoal('a', { nome: 'Outro nome' }), c.salvar);
  assert.deepEqual(b.estado.pessoais.map((t) => t.nome), ['Outro nome', 'b', 'novo']);
  assert.deepEqual(c.dados['temas.importados'], b.estado.pessoais);
  assert.deepEqual(await guardarPessoal(b.estado, pessoal('z'), config({}, ['temas.importados']).salvar), { ok: false, estado: b.estado });
});
