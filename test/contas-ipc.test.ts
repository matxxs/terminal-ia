// Canais da tela "CLIs e modelos": só a página da janela do app é atendida, o que vem da tela é conferido no main e nenhum erro leva
// o e-mail, o plano ou o texto da IA.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Banco } from '../src/main/db.ts';
import { registrarIpcContas } from '../src/main/contas/contas-ipc.ts';
import { criarLeitorDeIas, type LeitorDeIas } from '../src/main/contas/situacao.ts';
import { ESFORCOS, type CartaoIa, type Conta, type ModeloIa, type SituacaoConta } from '../src/shared/contas.ts';
import type { Resp } from '../src/shared/api.ts';
import { conectada, montarIas } from './apoio/contas.ts';

type Handler = (e: { sender: unknown }, ...args: unknown[]) => unknown;
const CANAIS = ['listar', 'versao', 'situacao', 'criar', 'renomear', 'modelo', 'esforco', 'modelos', 'sair'];

function montar(t: TestContext, trocar: (l: LeitorDeIas) => Partial<LeitorDeIas> = () => ({})) {
  const ias = montarIas(t, 'exe');
  const banco = new Banco(':memory:');
  const leitor = criarLeitorDeIas(banco.contas, { raiz: ias.raiz, ambiente: () => ias.env, montar: ias.montar });
  t.after(() => { leitor.parar(); banco.fechar(); });
  const canais = new Map<string, Handler>();
  const pagina = {};
  registrarIpcContas({ handle: (c, f) => { assert.ok(!canais.has(c)); canais.set(c, f); } }, banco.contas, { ...leitor, ...trocar(leitor) },
    () => ({ isDestroyed: () => false, webContents: pagina }));
  const pedir = <T = unknown>(canal: string, ...args: unknown[]): Promise<Resp<T>> => Promise.resolve(canais.get(`contas:${canal}`)!({ sender: pagina }, ...args) as Resp<T>);
  return { ias, banco, canais, pedir };
}
const dados = <T>(r: Resp<T>): T => { assert.ok(r.ok, JSON.stringify(r)); return r.dados; };
const erro = (r: Resp<unknown>): string => { assert.ok(!r.ok, JSON.stringify(r)); return r.erro; };

test('os canais da tela, e nenhum atende outra página', async (t) => {
  const { canais, ias } = montar(t);
  assert.deepEqual([...canais.keys()].sort(), CANAIS.map((c) => `contas:${c}`).sort());
  for (const c of CANAIS) assert.deepEqual(await canais.get(`contas:${c}`)!({ sender: {} }, 'claude'), { ok: false, erro: 'Janela inválida.' }, c);
  assert.deepEqual(ias.chamadas(), []);
});

test('criar, renomear, escolher o modelo e listar; a recusa do banco chega com o texto dela', async (t) => {
  const { pedir } = montar(t);
  const nova = dados(await pedir<Conta>('criar', { ia: 'claude', nome: '  Trabalho ' }));
  assert.deepEqual({ ...nova, id: '' }, { id: '', ia: 'claude', nome: 'Trabalho', modelo: null, esforco: null });
  assert.equal(dados(await pedir<Conta>('renomear', nova.id, 'Empresa')).nome, 'Empresa');
  assert.equal(dados(await pedir<Conta>('renomear', 'claude', 'Casa')).nome, 'Casa');
  assert.equal(dados(await pedir<Conta>('modelo', nova.id, 'opus')).modelo, 'opus');
  assert.equal(dados(await pedir<Conta>('modelo', nova.id, null)).modelo, null);
  assert.equal(dados(await pedir<Conta>('modelo', 'gemini', 'gemini-x')).modelo, 'gemini-x');
  assert.deepEqual(dados(await pedir<CartaoIa[]>('listar')).map((c) => [c.ia, c.instalada, c.contas.map((k) => [k.nome, k.modelo])]), [
    ['claude', true, [['Casa', null], ['Empresa', null]]], ['codex', true, [['Principal', null]]],
    ['gemini', false, [['Principal', 'gemini-x']]], ['opencode', false, [['Principal', null]]],
  ]);
  assert.equal(erro(await pedir('criar', { ia: 'claude', nome: 'CASA' })), 'Já existe uma conta com esse nome.');
  assert.equal(erro(await pedir('renomear', nova.id, '  ')), 'Use um nome de 1 a 30 caracteres.');
  assert.equal(erro(await pedir('modelo', nova.id, '--yolo')), 'Modelo inválido.');
  for (const [canal, ...resto] of [['renomear', 'X'], ['modelo', null], ['esforco', 'low'], ['esforco', null], ['situacao'], ['sair']] as [string, ...unknown[]][]) {
    assert.equal(erro(await pedir(canal, randomUUID(), ...resto)), 'Esta conta não existe mais.', canal);
  }
  for (const nome of ['Um', 'Dois']) dados(await pedir('criar', { ia: 'claude', nome }));
  assert.equal(erro(await pedir('criar', { ia: 'claude', nome: 'Três' })), 'Cada IA pode ter até 4 contas.');
});

test('esforço: só o nível que o modelo da conta aceita; trocar por um modelo que não o aceita volta ao padrão, e a resposta diz', async (t) => {
  const { pedir, ias } = montar(t);
  const modelo = (slug: string, ...n: string[]) => ({ slug, visibility: 'list', supported_reasoning_levels: n.map((effort) => ({ effort })) });
  ias.responder('codex', { 'debug models': { saida: JSON.stringify({ models: [modelo('gpt-a', 'low', 'max'), modelo('gpt-b', 'low', 'high')] }) } });
  const NAO_VALE = 'Este nível de esforço não vale para o modelo escolhido.';
  assert.equal(dados(await pedir<Conta>('esforco', 'claude', 'max')).esforco, 'max');
  assert.equal(dados(await pedir<Conta>('modelo', 'claude', 'haiku')).esforco, 'max', 'no Claude, todo modelo aceita os cinco');
  assert.equal(dados(await pedir<Conta>('esforco', 'claude', null)).esforco, null);
  assert.equal(erro(await pedir('esforco', 'codex', 'max')), NAO_VALE, 'no padrão da IA, só baixo, médio e alto');
  dados(await pedir('modelo', 'codex', 'gpt-a'));
  assert.equal(erro(await pedir('esforco', 'codex', 'high')), NAO_VALE);
  assert.equal(dados(await pedir<Conta>('esforco', 'codex', 'max')).esforco, 'max');
  assert.deepEqual(dados(await pedir<Conta>('modelo', 'codex', 'gpt-b')), { id: 'codex', ia: 'codex', nome: 'Principal', modelo: 'gpt-b', esforco: null });
  dados(await pedir('esforco', 'codex', 'high'));
  assert.equal(dados(await pedir<Conta>('modelo', 'codex', null)).esforco, 'high', 'o padrão da IA aceita o alto');
  assert.equal(erro(await pedir('esforco', 'gemini', 'low')), NAO_VALE);
  assert.equal(dados(await pedir<Conta>('esforco', 'gemini', null)).esforco, null);
});

test('o que vem da tela é conferido: pedido fora do formato não chega ao banco nem abre a IA', async (t) => {
  const { pedir, banco, ias } = montar(t);
  const antes = banco.contas.listar();
  const ruins: [string, ...unknown[]][] = [
    ['listar', 1], ['versao'], ['versao', 'comum'], ['versao', 7], ['modelos', 'x'], ['modelos', 'claude', 1], ['situacao'], ['situacao', '../x'], ['situacao', null], ['situacao', 'claude', 1],
    ['criar'], ['criar', 'claude'], ['criar', null], ['criar', { ia: 'gemini', nome: 'x' }], ['criar', { ia: 'claude' }], ['criar', { ia: 'claude', nome: 7 }],
    ['renomear', 'claude'], ['renomear', 'claude', 7], ['renomear', '../x', 'a'], ['modelo', 'claude'], ['modelo', 'claude', 7], ['modelo', 'x', null],
    ['esforco', 'claude'], ['esforco', 'claude', 'ultra'], ['esforco', 'claude', 7], ['esforco', 'x', null], ['esforco', 'claude', 'low', 1], ['sair'], ['sair', 'comum'],
  ];
  for (const [canal, ...args] of ruins) assert.equal(erro(await pedir(canal, ...args)), 'Pedido inválido.', `${canal} ${JSON.stringify(args)}`);
  assert.deepEqual([banco.contas.listar(), ias.chamadas()], [antes, []]);
});

test('situação, versão, modelos e sair; a IA que falha ao sair dá um texto do app, sem o dela', async (t) => {
  const { pedir, ias } = montar(t);
  ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'org-secreta'), 'auth logout': { saida: 'ana@exemplo.com', erro: 'falhou para ana@exemplo.com', codigo: 1 } });
  assert.deepEqual(dados(await pedir<SituacaoConta>('situacao', 'claude')), { contaId: 'claude', conexao: 'conectada', email: 'ana@exemplo.com', plano: 'max', mesmaQue: null });
  assert.equal(dados(await pedir('versao', 'claude')), '2.1.348');
  assert.equal(dados(await pedir('versao', 'gemini')), null);
  assert.deepEqual(dados(await pedir<ModeloIa[]>('modelos', 'claude')), ['opus', 'sonnet', 'haiku', 'fable'].map((nome) => ({ nome, esforcos: [...ESFORCOS] })));
  assert.deepEqual(dados(await pedir('modelos', 'codex')), [], 'sem o comando, a lista vem vazia');
  assert.deepEqual(await pedir('sair', 'claude'), { ok: false, erro: 'Não deu para sair desta conta. Tente de novo.' });
  assert.deepEqual(await pedir('sair', 'codex'), { ok: true, dados: null });
});

test('erro inesperado vira o texto do canal, sem detalhe', async (t) => {
  const estourar = async (): Promise<never> => { throw new Error('C:\\Users\\Ana\\x ana@exemplo.com'); };
  const { pedir } = montar(t, () => ({ cartoes: () => { throw new Error('ana@exemplo.com'); }, versao: estourar, situacao: estourar, modelos: estourar, esforcos: estourar, sair: estourar }));
  for (const [canal, ...args] of [['listar'], ['versao', 'claude'], ['situacao', 'claude'], ['modelos', 'codex'], ['esforco', 'claude', 'low'], ['sair', 'claude']] as [string, ...unknown[]][]) {
    const m = erro(await pedir(canal, ...args));
    assert.match(m, /^Não deu para /, canal);
    assert.doesNotMatch(m, /ana|Users/i, canal);
  }
});
