// terminal:criar com contas: terminal novo na conta pedida ou na da pasta (sem escolha, a Principal); retomar e "Começar uma nova", sempre na da aba. Banco e
// pastas de verdade (temporárias) e um gerenciador que anota.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import type { OpcoesCriar } from '../src/main/pty-manager.ts';
import { criarServicoContas } from '../src/main/contas/servico.ts';
import { criarTerminal, lerOpcao, tratarCriarTerminal } from '../src/main/terminais-ipc.ts';
import { ESFORCOS } from '../src/shared/contas.ts';

const K1 = '11111111-1111-4111-8111-111111111111';
const SUMIU = { ok: false, erro: 'Esta conta não existe mais.' };
const pagina = {};
const janela = { isDestroyed: () => false, webContents: pagina };

function montar(t: TestContext) {
  const pasta = mkdtempSync(path.join(tmpdir(), 'contas terminais '));
  const raiz = mkdtempSync(path.join(tmpdir(), 'contas dados '));
  const b = new Banco(':memory:');
  t.after(() => { b.fechar(); for (const d of [pasta, raiz]) rmSync(d, { recursive: true, force: true }); });
  const p = b.adicionarProjeto(pasta, 1).id;
  const criados: OpcoesCriar[] = [];
  const fechados: string[] = [];
  const g = { criar: (o: OpcoesCriar) => { criados.push(o); }, fechar: (id: string) => { fechados.push(id); }, existe: () => false, estaVivo: () => false, prepararCodex: async () => {} };
  const contas = criarServicoContas(b, raiz);
  const nova = (ia: 'claude' | 'codex', nome: string): string => b.contas.criar({ id: randomUUID(), ia, nome }).id;
  const daConta = (ia: string, id: string): string => path.join(raiz, 'contas', `${ia}-${id}`);
  const criar = (...args: unknown[]) => tratarCriarTerminal(b, g as never, contas, janela, pagina, args);
  /** Como o último terminal abriu, e a conta gravada nele. */
  const ultimo = () => { const c = criados.at(-1)!; return { pasta: c.pastaConta, modelo: c.modelo, esforco: c.esforco, conta: b.obterTerminal(c.id)?.conta }; };
  const aba = (id: string, conta: string | null): void => {
    b.criarTerminal({ id, projetoId: p, tipo: 'claude', titulo: '1 · Claude Code', conta }, 1);
    b.gravarConversa(id, K1);
  };
  return { b, g, contas, p, pasta, raiz, criados, fechados, nova, daConta, criar, ultimo, aba };
}

test('lerOpcao: conta é um id de conta extra ou o da Principal; qualquer outro é pedido inválido', () => {
  const id = randomUUID();
  assert.deepEqual(lerOpcao({ conta: id }), { conta: id });
  assert.deepEqual(lerOpcao({ conta: 'claude' }), { conta: 'claude' });
  for (const ruim of ['', '..', '../x', 'a/b', 'a\\b', 'comum', 't1', id.toUpperCase(), `${id}/..`, 7, null]) assert.equal(lerOpcao({ conta: ruim }), null, JSON.stringify(ruim));
  assert.equal(lerOpcao({ conta: id, retomar: 't1' }), null);
});

test('lerOpcao: entrar segue a mesma regra da conta', () => {
  const id = randomUUID();
  assert.deepEqual([lerOpcao({ entrar: id }), lerOpcao({ entrar: 'codex' })], [{ entrar: id }, { entrar: 'codex' }]);
  for (const ruim of ['', '../x', 'comum', 't1', 7, null, true]) assert.equal(lerOpcao({ entrar: ruim }), null, JSON.stringify(ruim));
  assert.equal(lerOpcao({ entrar: id, conta: id }), null);
});

test('entrar: uma aba no projeto só para o login daquela conta, com o nome dela, sem modelo', async (t) => {
  const m = montar(t);
  const [a, x] = [m.nova('claude', 'Trabalho'), m.nova('codex', 'Pessoal com um nome de trinta')];
  for (const id of [a, 'claude']) { m.b.contas.definirModelo(id, 'opus', ESFORCOS); m.b.contas.definirEsforco(id, 'high'); }
  m.b.contas.renomear('claude', 'Casa');
  for (const [tipo, id, conta, pasta, nome] of [
    ['claude', a, a, m.daConta('claude', a), 'Entrar · Trabalho'], ['claude', 'claude', null, null, 'Entrar · Casa'],
    ['codex', x, x, m.daConta('codex', x), 'Entrar · Pessoal com um nome de trinta'], ['codex', 'codex', null, null, 'Entrar · Principal'],
  ] as const) {
    const r = await m.criar(m.p, tipo, { entrar: id });
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual([r.dados.nome, r.dados.conta], [nome, conta]);
    assert.deepEqual(m.b.obterTerminal(r.dados.id), r.dados, 'a aba guardada é a mesma que a tela recebe');
    assert.deepEqual(m.criados.at(-1), { id: r.dados.id, tipo, cwd: m.pasta, cols: 80, rows: 24, entrar: true, pastaConta: pasta });
  }
});

test('entrar em conta que não existe, de outra IA, ou numa IA sem contas: recusado, sem aba e sem pasta', async (t) => {
  const m = montar(t);
  const a = m.nova('claude', 'Trabalho');
  for (const [tipo, id] of [['claude', randomUUID()], ['codex', a], ['claude', 'codex']]) assert.deepEqual(await m.criar(m.p, tipo, { entrar: id }), SUMIU, `${tipo} ${id}`);
  for (const tipo of ['gemini', 'opencode', 'comum']) assert.deepEqual(await m.criar(m.p, tipo, { entrar: 'gemini' }), { ok: false, erro: 'Pedido inválido.' }, tipo);
  assert.deepEqual([m.criados, m.b.listarTerminais(m.p), readdirSync(m.raiz)], [[], [], []]);
});

test('terminal novo: sem conta pedida, na Principal, mesmo com outras contas; com uma pedida, nela, com o modelo e o esforço dela', async (t) => {
  const m = montar(t);
  const [a, d, x] = [m.nova('claude', 'Trabalho'), m.nova('claude', 'Pessoal'), m.nova('codex', 'Trabalho')];
  const principal = { pasta: null, modelo: null, esforco: null, conta: null };
  for (const tipo of ['claude', 'codex', 'gemini', 'comum']) {
    assert.ok((await m.criar(m.p, tipo)).ok);
    assert.deepEqual(m.ultimo(), principal, tipo);
  }
  m.b.contas.definirModelo(a, 'opus', ESFORCOS);
  m.b.contas.definirEsforco(a, 'xhigh');
  const r = await m.criar(m.p, 'claude', { conta: a });
  assert.equal(r.ok && r.dados.conta, a, 'a tela recebe a conta');
  assert.deepEqual(m.ultimo(), { pasta: m.daConta('claude', a), modelo: 'opus', esforco: 'xhigh', conta: a });
  await m.criar(m.p, 'claude', { conta: d });
  assert.deepEqual(m.ultimo(), { pasta: m.daConta('claude', d), modelo: null, esforco: null, conta: d });
  await m.criar(m.p, 'claude', { conta: 'claude' });
  assert.deepEqual(m.ultimo(), principal);
  await m.criar(m.p, 'claude');
  assert.deepEqual(m.ultimo(), principal, 'a pedida num terminal não vale para o seguinte');
  await m.criar(m.p, 'codex', { conta: x });
  assert.deepEqual(m.ultimo(), { pasta: m.daConta('codex', x), modelo: null, esforco: null, conta: x });
});

test('"Corrigir com agente" abre na Principal, com o modelo e o esforço dela, mesmo com outras contas', async (t) => {
  const m = montar(t);
  m.b.contas.definirModelo(m.nova('claude', 'Trabalho'), 'opus', ESFORCOS);
  m.b.contas.definirModelo('claude', 'haiku', ESFORCOS);
  m.b.contas.definirEsforco('claude', 'low');
  const r = await criarTerminal(m.b, m.g as never, m.contas, m.p, 'claude', { pedido: 'corrija o conflito' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(m.criados, [{ id: r.dados.id, tipo: 'claude', cwd: m.pasta, cols: 80, rows: 24, pedido: 'corrija o conflito', pastaConta: null, modelo: 'haiku', esforco: 'low' }]);
});

test('terminal novo sem conta pedida: na da pasta, em cada IA a sua; a pedida vale mais, até a Principal; "Corrigir com agente" também na da pasta', async (t) => {
  const m = montar(t);
  const [a, d, x] = [m.nova('claude', 'Trabalho'), m.nova('claude', 'Pessoal'), m.nova('codex', 'Trabalho')];
  m.b.contas.definirModelo(a, 'opus', ESFORCOS);
  m.b.contas.definirEsforco(a, 'high');
  const dir = mkdtempSync(path.join(tmpdir(), 'contas outra pasta '));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); });
  const outra = m.b.adicionarProjeto(dir, 2).id;
  m.b.contas.definirDoProjeto(m.p, 'claude', a);
  m.b.contas.definirDoProjeto(outra, 'claude', d);
  const principal = { pasta: null, modelo: null, esforco: null, conta: null };
  const naTrabalho = { pasta: m.daConta('claude', a), modelo: 'opus', esforco: 'high', conta: a };
  const r = await m.criar(m.p, 'claude');
  assert.equal(r.ok && r.dados.conta, a, 'a tela recebe a conta');
  assert.deepEqual(m.ultimo(), naTrabalho);
  await m.criar(outra, 'claude');
  assert.deepEqual(m.ultimo(), { pasta: m.daConta('claude', d), modelo: null, esforco: null, conta: d }, 'cada pasta, a sua');
  await m.criar(m.p, 'codex');
  assert.deepEqual(m.ultimo(), principal, 'a escolha do Claude não vale para o Codex');
  await m.criar(m.p, 'claude', { conta: d });
  assert.deepEqual(m.ultimo(), { pasta: m.daConta('claude', d), modelo: null, esforco: null, conta: d });
  await m.criar(m.p, 'claude', { conta: 'claude' });
  assert.deepEqual(m.ultimo(), principal);
  for (const tipo of ['gemini', 'comum']) { await m.criar(m.p, tipo); assert.deepEqual(m.ultimo(), principal, tipo); }
  m.b.contas.definirDoProjeto(m.p, 'codex', x);
  await m.criar(m.p, 'codex');
  assert.deepEqual(m.ultimo(), { pasta: m.daConta('codex', x), modelo: null, esforco: null, conta: x });
  const c = await criarTerminal(m.b, m.g as never, m.contas, m.p, 'claude', { pedido: 'corrija o conflito' });
  assert.ok(c.ok, JSON.stringify(c));
  assert.deepEqual([m.criados.at(-1)?.pedido, m.ultimo()], ['corrija o conflito', naTrabalho]);
});

test('retomar: abre na conta da aba, sem modelo nem esforço, mesmo com a da pasta trocada', async (t) => {
  const m = montar(t);
  const a = m.nova('claude', 'Trabalho');
  m.nova('claude', 'Pessoal');
  m.b.contas.definirModelo(a, 'opus', ESFORCOS);
  m.b.contas.definirEsforco(a, 'high');
  m.aba('da-extra', a);
  m.aba('da-principal', null);
  m.b.contas.definirDoProjeto(m.p, 'claude', m.nova('claude', 'Casa'));
  assert.deepEqual(await m.criar(m.p, 'claude', { retomar: 'da-extra' }), { ok: true, dados: m.b.obterTerminal('da-extra') });
  assert.deepEqual(m.criados.at(-1), { id: 'da-extra', tipo: 'claude', cwd: m.pasta, cols: 80, rows: 24, retomar: K1, pastaConta: m.daConta('claude', a) });
  assert.ok((await m.criar(m.p, 'claude', { retomar: 'da-principal' })).ok);
  assert.deepEqual(m.criados.at(-1), { id: 'da-principal', tipo: 'claude', cwd: m.pasta, cols: 80, rows: 24, retomar: K1, pastaConta: null });
});

test('"Começar uma nova": na conta da aba, com o modelo e o esforço dela, e a aba nova continua na mesma conta', async (t) => {
  const m = montar(t);
  const a = m.nova('claude', 'Trabalho');
  m.b.contas.definirModelo(a, 'opus', ESFORCOS);
  m.b.contas.definirEsforco(a, 'medium');
  m.aba('t1', a);
  m.b.contas.definirDoProjeto(m.p, 'claude', m.nova('claude', 'Casa'));
  const r = await m.criar(m.p, 'claude', { substituir: 't1' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(m.ultimo(), { pasta: m.daConta('claude', a), modelo: 'opus', esforco: 'medium', conta: a });
  assert.deepEqual([r.dados.conta, m.fechados], [a, ['t1']]);
});

test('conta apagada: abrir, retomar e começar uma nova falham com mensagem; a aba e a conversa guardada continuam, e nada fecha', async (t) => {
  const m = montar(t);
  const a = m.nova('claude', 'Trabalho');
  m.aba('t1', a);
  m.b.contas.remover(a);
  const antes = m.b.listarTerminais(m.p);
  for (const opcao of [{ conta: a }, { retomar: 't1' }, { substituir: 't1' }]) assert.deepEqual(await m.criar(m.p, 'claude', opcao), SUMIU, JSON.stringify(opcao));
  assert.deepEqual([m.criados, m.fechados, m.b.listarTerminais(m.p), m.b.obterConversa('t1')], [[], [], antes, K1]);
  assert.deepEqual(readdirSync(m.raiz), []);
});

test('conta de outra IA, ou conta num terminal comum: recusada, sem aba e sem pasta', async (t) => {
  const m = montar(t);
  const a = m.nova('claude', 'Trabalho');
  for (const [tipo, conta] of [['codex', a], ['gemini', a], ['comum', a], ['comum', 'claude'], ['claude', 'codex']]) assert.deepEqual(await m.criar(m.p, tipo, { conta }), SUMIU, `${tipo} ${conta}`);
  assert.deepEqual([m.criados, m.b.listarTerminais(m.p), readdirSync(m.raiz)], [[], [], []]);
});

test('pasta da conta que não dá para preparar: mensagem, sem aba nova e sem fechar a que está lá; com o disco de volta, abre', async (t) => {
  const m = montar(t);
  const a = m.nova('claude', 'Trabalho');
  m.aba('t1', a);
  writeFileSync(path.join(m.raiz, 'contas'), ''); // um arquivo no lugar da pasta
  const antes = m.b.listarTerminais(m.p);
  for (const opcao of [{ conta: a }, { retomar: 't1' }, { substituir: 't1' }]) {
    assert.deepEqual(await m.criar(m.p, 'claude', opcao), { ok: false, erro: 'Não foi possível preparar a pasta desta conta.' }, JSON.stringify(opcao));
  }
  assert.deepEqual([m.criados, m.fechados, m.b.listarTerminais(m.p), m.b.obterConversa('t1')], [[], [], antes, K1]);
  rmSync(path.join(m.raiz, 'contas'));
  assert.ok((await m.criar(m.p, 'claude', { retomar: 't1' })).ok);
  assert.ok(existsSync(m.daConta('claude', a)));
});
