import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco, VERSAO_SCHEMA } from '../src/main/db.ts';
import { tituloDaPergunta } from '../src/main/chat/historico.ts';
import type { MensagemChat } from '../src/shared/chat.ts';

function arquivoTemp(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'tia-chat-db-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return join(dir, 'teste.db');
}
const msg = (id: string, conversaId: string, papel: 'pessoa' | 'claude', texto: string, criadaEm: number, resto: Partial<MensagemChat> = {}): MensagemChat =>
  ({ id, conversaId, papel, texto, estado: 'completa', erro: null, criadaEm, ...resto });
function conversar(b: Banco, id: string, titulo: string, pergunta: string, resposta: string, agora: number): void {
  if (!b.chat.obter(id)) b.chat.criar({ id, titulo, criadaEm: agora, atualizadaEm: agora }, msg(`${id}-p${agora}`, id, 'pessoa', pergunta, agora), msg(`${id}-r${agora}`, id, 'claude', resposta, agora));
  else b.chat.acrescentar(msg(`${id}-p${agora}`, id, 'pessoa', pergunta, agora), msg(`${id}-r${agora}`, id, 'claude', resposta, agora));
}

const SCHEMA_V1 = `
  CREATE TABLE config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
  CREATE TABLE projetos(id INTEGER PRIMARY KEY AUTOINCREMENT, caminho TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, ultimo_uso INTEGER NOT NULL);
  CREATE TABLE terminais(id TEXT PRIMARY KEY, projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE, tipo TEXT NOT NULL, titulo TEXT NOT NULL, criado_em INTEGER NOT NULL);
  CREATE TABLE eventos(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, terminal_id TEXT NOT NULL REFERENCES terminais(id) ON DELETE CASCADE, tipo TEXT NOT NULL, payload_json TEXT NOT NULL);
  CREATE INDEX idx_eventos_terminal_ts ON eventos(terminal_id, ts);
  INSERT INTO config(chave, valor) VALUES('usuario.nome', '"Ana"');
  INSERT INTO projetos(id, caminho, nome, ultimo_uso) VALUES(1, 'C:\\dev\\x', 'x', 10);
  INSERT INTO terminais(id, projeto_id, tipo, titulo, criado_em) VALUES('t1', 1, 'claude', '1 · Claude Code', 5);
  INSERT INTO eventos(ts, terminal_id, tipo, payload_json) VALUES(6, 't1', 'terminal.estado', '{"estado":"ocioso"}');`;

for (const [versao, extra] of [[1, ''], [2, "ALTER TABLE terminais ADD COLUMN nome TEXT; UPDATE terminais SET nome = 'revisor';"]] as const) {
  test(`banco na versão ${versao}, com dados, ganha o Chat e não perde nada`, (t) => {
    const arq = arquivoTemp(t);
    const cru = new DatabaseSync(arq);
    cru.exec(`${SCHEMA_V1} ${extra} PRAGMA user_version = ${versao};`);
    cru.close();
    const b = new Banco(arq);
    assert.equal(b.obterConfig('usuario.nome', ''), 'Ana');
    assert.deepEqual(b.listarProjetos().map((p) => p.caminho), ['C:\\dev\\x']);
    assert.deepEqual(b.listarTerminais(1).map((x) => [x.id, x.nome]), [['t1', versao === 2 ? 'revisor' : null]]);
    assert.equal(b.listarEventos('t1').length, 1);
    assert.deepEqual(b.chat.listar(), []);
    conversar(b, 'c1', 'Oi', 'oi', 'olá', 1);
    b.fechar();
    const c = new Banco(arq); // reabrir não migra de novo
    assert.deepEqual(c.chat.mensagens('c1').map((m) => m.texto), ['oi', 'olá']);
    assert.equal(c.listarTerminais(1).length, 1);
    c.fechar();
    const v = new DatabaseSync(arq);
    assert.equal((v.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, VERSAO_SCHEMA);
    v.close();
  });
}

test('falha no meio da migração do Chat desfaz as tabelas novas e mantém a versão 2', (t) => {
  const arq = arquivoTemp(t);
  const cru = new DatabaseSync(arq);
  cru.exec(`${SCHEMA_V1} ALTER TABLE terminais ADD COLUMN nome TEXT; PRAGMA user_version = 2;`);
  cru.close();
  const original = DatabaseSync.prototype.exec;
  const falso = t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) {
    if (sql.startsWith('PRAGMA user_version =')) throw new Error('disco cheio');
    original.call(this, sql);
  });
  assert.throws(() => new Banco(arq), /disco cheio/);
  falso.mock.restore();
  const v = new DatabaseSync(arq);
  assert.equal((v.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, 2);
  assert.deepEqual(v.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%chat%'").all(), []);
  v.close();
  const b = new Banco(arq);
  assert.equal(b.listarEventos('t1').length, 1);
  assert.deepEqual(b.chat.listar(), []);
  b.fechar();
});

test('conversas da mais recente para a mais antiga; mensagens na ordem em que foram escritas, mesmo com o relógio voltando', () => {
  const b = new Banco(':memory:');
  conversar(b, 'a', 'A', 'a1', 'r1', 100);
  conversar(b, 'b', 'B', 'b1', 'r1', 200);
  assert.deepEqual(b.chat.listar().map((c) => c.id), ['b', 'a']);
  conversar(b, 'a', 'A', 'a2', 'r2', 300);
  assert.deepEqual(b.chat.listar().map((c) => [c.id, c.criadaEm, c.atualizadaEm]), [['a', 100, 300], ['b', 200, 200]]);
  conversar(b, 'a', 'A', 'a3', 'r3', 50);
  assert.deepEqual(b.chat.mensagens('a').map((m) => m.texto), ['a1', 'r1', 'a2', 'r2', 'a3', 'r3']);
  assert.deepEqual(b.chat.mensagens('a')[0], msg('a-p100', 'a', 'pessoa', 'a1', 100));
  assert.equal(b.chat.obter('nao-existe'), null);
  assert.deepEqual(b.chat.mensagens('nao-existe'), []);
});

test('criar e acrescentar são tudo ou nada', () => {
  const b = new Banco(':memory:');
  const repetida = msg('x', 'a', 'pessoa', 'oi', 1);
  assert.throws(() => b.chat.criar({ id: 'a', titulo: 'A', criadaEm: 1, atualizadaEm: 1 }, repetida, { ...repetida, papel: 'claude' }));
  assert.equal(b.chat.obter('a'), null);
  conversar(b, 'a', 'A', 'a1', 'r1', 1);
  assert.throws(() => b.chat.acrescentar(msg('y', 'a', 'pessoa', 'dois', 9), msg('y', 'a', 'claude', '', 9)));
  assert.equal(b.chat.mensagens('a').length, 2);
  assert.equal(b.chat.obter('a')!.atualizadaEm, 1);
  assert.throws(() => b.chat.acrescentar(msg('z1', 'sumiu', 'pessoa', 'x', 9), msg('z2', 'sumiu', 'claude', '', 9)));
  conversar(b, 'b', 'B', 'depois da falha', 'ok', 2); // a transação que falhou não ficou aberta
  assert.equal(b.chat.listar().length, 2);
});

test('gravarResposta muda texto, estado e erro; mensagem apagada não volta', () => {
  const b = new Banco(':memory:');
  b.chat.criar({ id: 'a', titulo: 'A', criadaEm: 1, atualizadaEm: 1 }, msg('p', 'a', 'pessoa', 'oi', 1), msg('r', 'a', 'claude', '', 1, { estado: 'escrevendo' }));
  b.chat.gravarResposta(msg('r', 'a', 'claude', 'parte', 1, { estado: 'erro', erro: 'Não foi possível responder.' }));
  assert.deepEqual(b.chat.mensagens('a')[1], msg('r', 'a', 'claude', 'parte', 1, { estado: 'erro', erro: 'Não foi possível responder.' }));
  b.chat.refazer(msg('r', 'a', 'claude', '', 50, { estado: 'escrevendo' }));
  assert.deepEqual(b.chat.mensagens('a')[1], msg('r', 'a', 'claude', '', 50, { estado: 'escrevendo' }));
  assert.equal(b.chat.obter('a')!.atualizadaEm, 50);
  b.chat.apagar('a');
  b.chat.gravarResposta(msg('r', 'a', 'claude', 'fantasma', 1));
  assert.deepEqual(b.chat.mensagens('a'), []);
});

test('app fechado no meio: resposta "escrevendo" vira "parada" com o texto que já veio', () => {
  const b = new Banco(':memory:');
  b.chat.criar({ id: 'a', titulo: 'A', criadaEm: 1, atualizadaEm: 1 }, msg('p', 'a', 'pessoa', 'oi', 1), msg('r', 'a', 'claude', 'pela met', 1, { estado: 'escrevendo' }));
  conversar(b, 'b', 'B', 'x', 'y', 2);
  b.chat.pararInterrompidas();
  assert.deepEqual(b.chat.mensagens('a').map((m) => [m.estado, m.texto]), [['completa', 'oi'], ['parada', 'pela met']]);
  assert.deepEqual(b.chat.mensagens('b').map((m) => m.estado), ['completa', 'completa']);
});

test('busca no nome e nas mensagens, sem diferença de acento nem de maiúscula, e com % e _ literais', async () => {
  const b = new Banco(':memory:');
  conversar(b, 'a', 'Desfazer commit', 'como desfaço?', 'A OPERAÇÃO mantém os arquivos', 1);
  conversar(b, 'b', 'Regex de e-mail', 'desconto de 100%', 'use a_b, não aXb', 2);
  conversar(b, 'c', 'Emoji 👩‍💻', 'c', 'aXb e 100 por cento', 3);
  const ids = async (t: string) => (await b.chat.buscar(t, () => true))!.map((c) => c.id);
  assert.deepEqual(await ids('operação'), ['a']);
  assert.deepEqual(await ids('operacao'), ['a']);
  assert.deepEqual(await ids('OPERAC\u0327A\u0303O'), ['a'], 'acento separado da letra (NFD)');
  assert.deepEqual(await ids('DESFAZER'), ['a']);
  assert.deepEqual(await ids('100%'), ['b']);
  assert.deepEqual(await ids('%'), ['b']);
  assert.deepEqual(await ids('a_b'), ['b']);
  assert.deepEqual(await ids('_'), ['b']);
  assert.deepEqual(await ids("' OR 1=1 --"), []);
  assert.deepEqual(await ids('👩‍💻'), ['c']);
  assert.deepEqual(await ids('  commit  '), ['a'], 'espaços em volta não contam');
  assert.deepEqual(await ids('\u0301'), [], 'só um acento solto não é busca vazia');
});

test('apagar não deixa o texto em tabela nenhuma nem nos bytes do arquivo e do WAL', (t) => {
  const arq = arquivoTemp(t);
  const b = new Banco(arq);
  const p = b.adicionarProjeto('C:\\dev\\fica');
  conversar(b, 'fica', 'Fica', 'OUTRACONVERSA', 'x', 1);
  b.chat.criar({ id: 'a', titulo: 'SEGREDOTITULO', criadaEm: 1, atualizadaEm: 1 }, msg('p', 'a', 'pessoa', 'SEGREDOPERGUNTA', 1), msg('r', 'a', 'claude', '', 1, { estado: 'escrevendo' }));
  for (let i = 1; i < 12; i++) b.chat.gravarResposta(msg('r', 'a', 'claude', 'SEGREDORESPOSTA '.repeat(i * 200), 1)); // cresce, como durante a escrita
  b.chat.renomear('a', 'SEGREDOTITULO2');
  b.chat.apagar('a');
  const bytes = () => [arq, `${arq}-wal`].filter((f) => existsSync(f)).map((f) => readFileSync(f).includes('SEGREDO'));
  assert.ok(!bytes().includes(true), 'com o app aberto');
  const leitor = new DatabaseSync(arq, { readOnly: true });
  for (const { name } of leitor.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]) {
    assert.ok(!JSON.stringify(leitor.prepare(`SELECT * FROM "${name}"`).all()).includes('SEGREDO'), name);
  }
  leitor.close();
  assert.deepEqual(b.chat.mensagens('fica').map((m) => m.texto), ['OUTRACONVERSA', 'x']);
  assert.equal(b.listarProjetos()[0]!.id, p.id);
  b.fechar();
  assert.ok(!bytes().includes(true), 'com o app fechado');
});

test('renomear devolve a conversa nova sem mudar a hora; inexistente devolve null', () => {
  const b = new Banco(':memory:');
  conversar(b, 'a', 'A', 'x', 'y', 7);
  assert.deepEqual(b.chat.renomear('a', 'Outro nome'), { id: 'a', titulo: 'Outro nome', criadaEm: 7, atualizadaEm: 7 });
  assert.equal(b.chat.renomear('nao', 'x'), null);
});

test('nome da conversa: primeira linha com texto, até 60 caracteres, sem partir emoji', () => {
  assert.equal(tituloDaPergunta('como desfaço o último commit?\nobrigado'), 'como desfaço o último commit?');
  assert.equal(tituloDaPergunta('\r\n \u200b\n\t por que\to teste   falha?'), 'por que o teste falha?');
  assert.equal(Array.from(tituloDaPergunta('a'.repeat(200))).length, 60);
  assert.equal(tituloDaPergunta('a'.repeat(59) + '👩‍💻 fim'), 'a'.repeat(59));
  assert.equal(tituloDaPergunta('texto \u202einvertido'), 'texto invertido');
  assert.equal(tituloDaPergunta('\u200b'), 'Conversa');
});

test('refazer é tudo ou nada', () => {
  const b = new Banco(':memory:');
  conversar(b, 'a', 'A', 'a1', 'resposta de antes', 1);
  const antes = b.chat.mensagens('a');
  const marcar = Object.getPrototypeOf(b.chat).marcarHora as unknown;
  Object.assign(b.chat, { marcarHora: () => { throw new Error('disco cheio'); } });
  assert.throws(() => b.chat.refazer({ ...antes[1]!, texto: '', estado: 'escrevendo', criadaEm: 9 }));
  assert.deepEqual(b.chat.mensagens('a'), antes, 'a resposta anterior continua');
  Object.assign(b.chat, { marcarHora: marcar });
  b.chat.refazer({ ...antes[1]!, texto: '', estado: 'escrevendo', criadaEm: 9 });
  assert.equal(b.chat.obter('a')!.atualizadaEm, 9);
});

test('busca em fatias: apagada e renomeada no meio saem certas, e quem desiste não lê o resto', async () => {
  const b = new Banco(':memory:');
  for (const id of ['a', 'b', 'c']) conversar(b, id, id, 'alvo', 'x', 1);
  const busca = b.chat.buscar('alvo', () => true, 0);
  b.chat.apagar('a');
  b.chat.renomear('b', 'novo nome');
  assert.deepEqual((await busca)!.map((c) => [c.id, c.titulo]), [['c', 'c'], ['b', 'novo nome']]);
  let vezes = 0;
  assert.equal(await b.chat.buscar('nada', () => ++vezes < 2, 0), null);
  assert.equal(vezes, 2);
});
