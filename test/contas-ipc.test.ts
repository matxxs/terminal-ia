// Canais da tela "CLIs e modelos": só a página da janela do app é atendida, o que vem da tela é conferido no main e nenhum erro leva
// o e-mail, o plano ou o texto da IA.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs, { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { registrarIpcContas } from '../src/main/contas/contas-ipc.ts';
import { criarLeitorDeIas, type LeitorDeIas } from '../src/main/contas/situacao.ts';
import { ESFORCOS, type AtalhoDaClaude, type ClaudeDoUsuario, type Conta, type ModeloIa, type SituacaoConta } from '../src/shared/contas.ts';
import type { Resp } from '../src/shared/api.ts';
import { conectada, montarIas } from './apoio/contas.ts';

type Handler = (e: { sender: unknown }, ...args: unknown[]) => unknown;
const CANAIS = ['listar', 'versao', 'situacao', 'criar', 'renomear', 'modelo', 'esforco', 'modelos', 'sair', 'dasPastas', 'definirDaPasta', 'doChat', 'definirDoChat',
  'claudeDoUsuario', 'usarClaudeDoUsuario'];

/** `origem`: a .claude da pessoa, de mentira (numa pasta temporária, com agents/a.md, skills e commands); pode lançar. */
function montar(t: TestContext, trocar: (l: LeitorDeIas) => Partial<LeitorDeIas> = () => ({}), origem?: () => string) {
  const ias = montarIas(t, 'exe');
  const daPessoa = path.join(ias.base, 'claude da pessoa');
  for (const item of ['agents', 'skills', 'commands']) mkdirSync(path.join(daPessoa, item), { recursive: true });
  writeFileSync(path.join(daPessoa, 'agents', 'a.md'), 'agente a');
  const banco = new Banco(':memory:');
  const leitor = criarLeitorDeIas(banco.contas, { raiz: ias.raiz, ambiente: () => ias.env, montar: ias.montar });
  t.after(() => { leitor.parar(); banco.fechar(); });
  const canais = new Map<string, Handler>();
  const pagina = {};
  const registro: string[] = [];
  registrarIpcContas({ handle: (c, f) => { assert.ok(!canais.has(c)); canais.set(c, f); } }, banco.contas, { ...leitor, ...trocar(leitor) },
    () => ({ isDestroyed: () => false, webContents: pagina }), { raiz: ias.raiz, origem: origem ?? (() => daPessoa), log: (m) => { registro.push(m); } });
  const pedir = <T = unknown>(canal: string, ...args: unknown[]): Promise<Resp<T>> => Promise.resolve(canais.get(`contas:${canal}`)!({ sender: pagina }, ...args) as Resp<T>);
  return { ias, banco, canais, pedir, daPessoa, registro };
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
  assert.deepEqual(dados(await pedir<Conta[]>('listar')).map((c) => [c.ia, c.nome, c.modelo]), [
    ['claude', 'Casa', null], ['claude', 'Empresa', null], ['codex', 'Principal', null], ['gemini', 'Principal', 'gemini-x'], ['opencode', 'Principal', null],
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

test('a conta de cada pasta: grava, lê e volta à Principal; pedido fora do formato, conta de outra IA ou pasta que não existe, recusados', async (t) => {
  const { banco, pedir, ias } = montar(t);
  const p = banco.adicionarProjeto('C:\\dev\\x', 1).id;
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  assert.deepEqual(dados(await pedir('dasPastas')), []);
  assert.equal(dados(await pedir('definirDaPasta', p, 'claude', a)), null);
  assert.deepEqual(dados(await pedir('dasPastas')), [{ projetoId: p, ia: 'claude', conta: a }]);
  for (const [projeto, ia, id] of [[p, 'codex', a], [p, 'claude', randomUUID()], [p + 1, 'claude', a]] as const) {
    assert.equal(erro(await pedir('definirDaPasta', projeto, ia, id)), 'Esta conta ou esta pasta não existe mais.', `${projeto} ${ia} ${id}`);
  }
  for (const args of [[String(p), 'claude', a], [p + 0.5, 'claude', a], [p, 'gemini', 'gemini'], [p, 'comum', a], [p, 'claude', '../x'], [p, 'claude', a, 'mais'], [p, 'claude']]) {
    assert.equal(erro(await pedir('definirDaPasta', ...args)), 'Pedido inválido.', JSON.stringify(args));
  }
  assert.equal(erro(await pedir('dasPastas', p)), 'Pedido inválido.');
  assert.equal(dados(await pedir('definirDaPasta', p, 'claude', 'claude')), null);
  assert.deepEqual(dados(await pedir('dasPastas')), []);
  assert.deepEqual(ias.chamadas(), []);
});

test('a conta do Chat: grava, lê e volta à Principal; pedido fora do formato ou conta de outra IA, recusados', async (t) => {
  const { pedir, ias } = montar(t);
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  assert.deepEqual(dados(await pedir('doChat')), { claude: 'claude', codex: 'codex' });
  assert.equal(dados(await pedir('definirDoChat', 'claude', a)), null);
  assert.deepEqual(dados(await pedir('doChat')), { claude: a, codex: 'codex' });
  for (const [ia, id] of [['codex', a], ['claude', randomUUID()], ['claude', 'codex']]) {
    assert.equal(erro(await pedir('definirDoChat', ia, id)), 'Esta conta não existe mais.', `${ia} ${id}`);
  }
  for (const args of [['gemini', 'gemini'], ['comum', a], ['claude', '../x'], ['claude', a, 'mais'], ['claude'], [1, a]]) {
    assert.equal(erro(await pedir('definirDoChat', ...args)), 'Pedido inválido.', JSON.stringify(args));
  }
  assert.equal(erro(await pedir('doChat', 'claude')), 'Pedido inválido.');
  assert.equal(dados(await pedir('definirDoChat', 'claude', 'claude')), null);
  assert.deepEqual(dados(await pedir('doChat')), { claude: 'claude', codex: 'codex' });
  assert.deepEqual(ias.chamadas(), []);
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
  const { pedir } = montar(t, () => ({ versao: estourar, situacao: estourar, modelos: estourar, esforcos: estourar, sair: estourar }));
  for (const [canal, ...args] of [['versao', 'claude'], ['situacao', 'claude'], ['modelos', 'codex'], ['esforco', 'claude', 'low'], ['sair', 'claude']] as [string, ...unknown[]][]) {
    const m = erro(await pedir(canal, ...args));
    assert.match(m, /^Não deu para /, canal);
    assert.doesNotMatch(m, /ana|Users/i, canal);
  }
});

// ---------- a .claude da pessoa nas contas extras do Claude ----------

const SO_EXTRA = 'Esta opção é só das contas extras do Claude.';
const itens = (feitos: AtalhoDaClaude[]): string[][] => feitos.map((f) => [f.item, f.resultado]);
/** Cada arquivo e pasta de dentro de `pasta`, com o conteúdo dos arquivos. */
const retrato = (pasta: string): string[] => readdirSync(pasta, { recursive: true, withFileTypes: true })
  .map((d) => { const p = path.join(d.parentPath, d.name); return `${path.relative(pasta, p)} ${d.isFile() ? readFileSync(p, 'utf8') : ''}`; }).sort();
const ehAtalho = (p: string): boolean => lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink() === true;

test('.claude da pessoa: lê desligada e de onde vem; ligar cria os atalhos e grava; desligar tira só os atalhos e a origem fica inteira', async (t) => {
  const { pedir, banco, ias, daPessoa } = montar(t);
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  const pasta = path.join(ias.raiz, 'contas', `claude-${a}`);
  const antes = retrato(daPessoa);
  assert.deepEqual(dados(await pedir<ClaudeDoUsuario>('claudeDoUsuario', a)), { usar: false, origem: daPessoa });
  assert.equal(existsSync(pasta), false, 'ler não cria nada');
  const LIGADOS = [['agents', 'ligado'], ['skills', 'ligado'], ['commands', 'ligado']];
  assert.deepEqual(itens(dados(await pedir<AtalhoDaClaude[]>('usarClaudeDoUsuario', a, true))), LIGADOS);
  assert.deepEqual([ehAtalho(path.join(pasta, 'agents')), readFileSync(path.join(pasta, 'agents', 'a.md'), 'utf8')], [true, 'agente a']);
  assert.deepEqual(dados(await pedir<ClaudeDoUsuario>('claudeDoUsuario', a)), { usar: true, origem: daPessoa });
  assert.equal(banco.contas.usaClaudeDoUsuario(a), true);
  assert.deepEqual(itens(dados(await pedir<AtalhoDaClaude[]>('usarClaudeDoUsuario', a, true))), LIGADOS, 'de novo, nada muda');
  assert.deepEqual(itens(dados(await pedir<AtalhoDaClaude[]>('usarClaudeDoUsuario', a, false))), [['agents', 'desligado'], ['skills', 'desligado'], ['commands', 'desligado']]);
  assert.deepEqual([readdirSync(pasta), retrato(daPessoa)], [[], antes]);
  assert.deepEqual(dados(await pedir<ClaudeDoUsuario>('claudeDoUsuario', a)), { usar: false, origem: daPessoa });
  assert.deepEqual(ias.chamadas(), []);
});

test('.claude da pessoa: a pasta própria da conta dá conflito e fica; a origem sem a pasta não liga nada; a escolha grava', async (t) => {
  const { pedir, banco, ias, daPessoa } = montar(t);
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  const pasta = path.join(ias.raiz, 'contas', `claude-${a}`);
  mkdirSync(path.join(pasta, 'agents'), { recursive: true });
  writeFileSync(path.join(pasta, 'agents', 'meu.md'), 'da conta');
  fs.rmSync(path.join(daPessoa, 'commands'), { recursive: true });
  assert.deepEqual(itens(dados(await pedir<AtalhoDaClaude[]>('usarClaudeDoUsuario', a, true))), [['agents', 'conflito'], ['skills', 'ligado'], ['commands', 'sem-origem']]);
  assert.equal(banco.contas.usaClaudeDoUsuario(a), true);
  assert.deepEqual(itens(dados(await pedir<AtalhoDaClaude[]>('usarClaudeDoUsuario', a, false))), [['agents', 'intocado'], ['skills', 'desligado'], ['commands', 'intocado']]);
  assert.deepEqual(retrato(pasta), ['agents ', `agents${path.sep}meu.md da conta`]);
});

test('.claude da pessoa: a Principal, o Codex e as outras IAs são recusados sem tocar no disco; pedido fora do formato também', async (t) => {
  const { pedir, banco, ias, daPessoa } = montar(t);
  const x = dados(await pedir<Conta>('criar', { ia: 'codex', nome: 'Trabalho' })).id;
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  const antes = [retrato(ias.raiz), retrato(daPessoa)];
  for (const id of ['claude', 'codex', x, 'gemini', 'opencode']) {
    assert.equal(erro(await pedir('claudeDoUsuario', id)), SO_EXTRA, id);
    for (const usar of [true, false]) assert.equal(erro(await pedir('usarClaudeDoUsuario', id, usar)), SO_EXTRA, `${id} ${usar}`);
  }
  assert.equal(erro(await pedir('claudeDoUsuario', randomUUID())), 'Esta conta não existe mais.');
  assert.equal(erro(await pedir('usarClaudeDoUsuario', randomUUID(), true)), 'Esta conta não existe mais.');
  for (const [canal, ...args] of [['claudeDoUsuario'], ['claudeDoUsuario', '../x'], ['claudeDoUsuario', a, 1], ['usarClaudeDoUsuario', a], ['usarClaudeDoUsuario', a, 1],
    ['usarClaudeDoUsuario', a, 'true'], ['usarClaudeDoUsuario', a, true, 1], ['usarClaudeDoUsuario', '../x', true]] as [string, ...unknown[]][]) {
    assert.equal(erro(await pedir(canal, ...args)), 'Pedido inválido.', `${canal} ${JSON.stringify(args)}`);
  }
  assert.deepEqual([retrato(ias.raiz), retrato(daPessoa)], antes);
  assert.deepEqual(['claude', 'codex', x, a].map((id) => banco.contas.usaClaudeDoUsuario(id)), [false, false, false, false]);
});

/**
 * O fs.<nome> de verdade, menos no item `item`, em que lança como o Node: o código (`codigo`; null: sem código) e o caminho, em inglês.
 * Devolve o texto lançado.
 */
function falharNo(t: TestContext, nome: 'symlinkSync' | 'unlinkSync', item: string, codigo: string | null): string {
  const deVerdade = fs[nome] as (...a: unknown[]) => unknown;
  const mensagem = `${codigo ?? 'Unknown'}: something went wrong, ${nome === 'symlinkSync' ? 'symlink' : 'unlink'} 'C:\\Users\\Ana\\${item}'`;
  t.mock.method(fs, nome, (...args: unknown[]) => {
    if (String(args[nome === 'symlinkSync' ? 1 : 0]).endsWith(item)) throw Object.assign(new Error(mensagem), codigo === null ? {} : { code: codigo });
    return deVerdade(...args);
  });
  syncBuiltinESMExports(); // o import { symlinkSync } de atalhos.ts passa a ver a troca
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  return mensagem;
}
const voltarFs = (t: TestContext): void => { t.mock.restoreAll(); syncBuiltinESMExports(); };

test('.claude da pessoa: o atalho que não pôde ser criado volta tudo como estava e diz qual; o que não pôde ser tirado deixa a opção ligada', async (t) => {
  const { pedir, banco, ias, daPessoa, registro } = montar(t);
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  const pasta = path.join(ias.raiz, 'contas', `claude-${a}`);
  const antes = retrato(daPessoa);
  const cru = falharNo(t, 'symlinkSync', 'skills', 'EPERM');
  assert.equal(erro(await pedir('usarClaudeDoUsuario', a, true)), 'Não deu para ligar skills: o Windows não deixou criar o atalho.');
  assert.deepEqual([readdirSync(pasta), banco.contas.usaClaudeDoUsuario(a), retrato(daPessoa)], [[], false, antes], 'o agents que tinha ligado saiu de novo');
  assert.deepEqual(registro, [`não deu para ligar skills na conta ${a}: ${cru}`], 'o texto do sistema vai só para o registro');
  voltarFs(t);
  dados(await pedir('usarClaudeDoUsuario', a, true));
  falharNo(t, 'symlinkSync', 'skills', 'EPERM');
  fs.unlinkSync(path.join(pasta, 'skills'));
  assert.equal(erro(await pedir('usarClaudeDoUsuario', a, true)), 'Não deu para ligar skills: o Windows não deixou criar o atalho.');
  assert.deepEqual([readdirSync(pasta).sort(), banco.contas.usaClaudeDoUsuario(a)], [['agents', 'commands'], true], 'já ligada: os atalhos que estavam ficam');
  voltarFs(t);
  falharNo(t, 'unlinkSync', 'commands', 'EBUSY');
  assert.equal(erro(await pedir('usarClaudeDoUsuario', a, false)), 'Não deu para desligar commands: erro inesperado.');
  assert.deepEqual([readdirSync(pasta), banco.contas.usaClaudeDoUsuario(a), retrato(daPessoa)], [['commands'], true, antes]);
});

test('.claude da pessoa: a falha chega à tela pelo código, em português e sem caminho; o texto do sistema fica no registro', async (t) => {
  const { pedir, banco, ias, registro } = montar(t);
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  const pasta = path.join(ias.raiz, 'contas', `claude-${a}`);
  const LIGAR: [string | null, string][] = [['EPERM', 'o Windows não deixou criar o atalho'], ['EACCES', 'o Windows não deixou criar o atalho'],
    ['ENOENT', 'a pasta não foi encontrada'], ['EBUSY', 'erro inesperado'], [null, 'erro inesperado']];
  for (const [codigo, motivo] of LIGAR) {
    registro.length = 0;
    const cru = falharNo(t, 'symlinkSync', 'agents', codigo);
    assert.equal(erro(await pedir('usarClaudeDoUsuario', a, true)), `Não deu para ligar agents: ${motivo}.`, String(codigo));
    assert.deepEqual(registro, [`não deu para ligar agents na conta ${a}: ${cru}`], String(codigo));
    voltarFs(t);
  }
  dados(await pedir('usarClaudeDoUsuario', a, true));
  for (const [codigo, motivo] of [['EPERM', 'o Windows não deixou tirar o atalho'], ['ENOENT', 'a pasta não foi encontrada'], ['EBUSY', 'erro inesperado']] as const) {
    falharNo(t, 'unlinkSync', 'skills', codigo);
    assert.equal(erro(await pedir('usarClaudeDoUsuario', a, false)), `Não deu para desligar skills: ${motivo}.`, codigo);
    voltarFs(t);
    assert.equal(banco.contas.usaClaudeDoUsuario(a), true);
  }
  assert.deepEqual(readdirSync(pasta).sort(), ['skills'], 'só o que não pôde ser tirado ficou');
});

test('.claude da pessoa: ligada com uma .claude e desligada com outra, os atalhos antigos ficam, a escolha grava e a resposta diz quais', async (t) => {
  let origem = '';
  const { pedir, banco, ias, daPessoa } = montar(t, undefined, () => origem);
  origem = daPessoa;
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  const pasta = path.join(ias.raiz, 'contas', `claude-${a}`);
  dados(await pedir('usarClaudeDoUsuario', a, true));
  origem = path.join(ias.base, 'outra .claude'); // a pessoa passou a usar CLAUDE_CONFIG_DIR
  for (const item of ['agents', 'skills']) mkdirSync(path.join(origem, item), { recursive: true });
  const antes = [retrato(pasta), retrato(daPessoa)];
  assert.deepEqual(itens(dados(await pedir<AtalhoDaClaude[]>('usarClaudeDoUsuario', a, false))), [['agents', 'outro-lugar'], ['skills', 'outro-lugar'], ['commands', 'outro-lugar']]);
  assert.deepEqual([retrato(pasta), retrato(daPessoa), banco.contas.usaClaudeDoUsuario(a)], [...antes, false]);
});

test('.claude da pessoa: o banco falha depois de criar os atalhos e eles saem de novo; o que não sair fica no registro', async (t) => {
  const { pedir, banco, ias, daPessoa, registro } = montar(t);
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  const pasta = path.join(ias.raiz, 'contas', `claude-${a}`);
  const antes = retrato(daPessoa);
  const definir = banco.contas.definirClaudeDoUsuario.bind(banco.contas);
  t.mock.method(banco.contas, 'definirClaudeDoUsuario', () => { throw new Error('SQLITE_BUSY: database is locked'); });
  assert.equal(erro(await pedir('usarClaudeDoUsuario', a, true)), 'Não deu para gravar esta opção.');
  assert.deepEqual([readdirSync(pasta), banco.contas.usaClaudeDoUsuario(a), retrato(daPessoa)], [[], false, antes]);
  // O desfazer que não consegue tirar um atalho segue com os outros e conta no registro.
  const cru = falharNo(t, 'unlinkSync', 'skills', 'EBUSY'); // o banco continua falhando
  assert.equal(erro(await pedir('usarClaudeDoUsuario', a, true)), 'Não deu para gravar esta opção.');
  assert.deepEqual(readdirSync(pasta), ['skills']);
  assert.deepEqual(registro, [`não deu para desfazer skills na conta ${a}: ${cru}`]);
  voltarFs(t);
  fs.unlinkSync(path.join(pasta, 'skills'));
  // Já ligada no banco, nada sai: o banco continua dizendo ligada, e o próximo terminal criaria os atalhos de novo.
  definir(a, true);
  fs.symlinkSync(path.join(daPessoa, 'agents'), path.join(pasta, 'agents'), 'junction');
  t.mock.method(banco.contas, 'definirClaudeDoUsuario', () => { throw new Error('SQLITE_BUSY: database is locked'); });
  assert.equal(erro(await pedir('usarClaudeDoUsuario', a, true)), 'Não deu para gravar esta opção.');
  assert.deepEqual(readdirSync(pasta).sort(), ['agents', 'commands', 'skills']);
  assert.deepEqual(retrato(daPessoa), antes);
});

test('.claude da pessoa: sem saber onde fica a .claude, os canais dão o texto deles, sem detalhe, e nada muda', async (t) => {
  const { pedir, banco, ias } = montar(t, undefined, () => { throw new Error('C:\\Users\\Ana sem pasta'); });
  const a = dados(await pedir<Conta>('criar', { ia: 'claude', nome: 'Trabalho' })).id;
  assert.equal(erro(await pedir('claudeDoUsuario', a)), 'Não deu para ler esta opção.');
  assert.equal(erro(await pedir('usarClaudeDoUsuario', a, true)), 'Não deu para gravar esta opção.');
  assert.equal(banco.contas.usaClaudeDoUsuario(a), false);
  assert.equal(existsSync(path.join(ias.raiz, 'contas', `claude-${a}`)), false);
});
