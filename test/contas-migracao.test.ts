// Banco na versão 6: as contas entram num arquivo de qualquer versão anterior sem perder nada, com uma cópia de segurança antes.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco, VERSAO_SCHEMA } from '../src/main/db.ts';
import { SCHEMA_CHAT } from '../src/main/chat/historico.ts';

const K1 = '11111111-1111-4111-8111-111111111111';
// O que cada versão acrescentou ao arquivo da anterior, com dados.
const PASSOS = [
  `CREATE TABLE config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
  CREATE TABLE projetos(id INTEGER PRIMARY KEY AUTOINCREMENT, caminho TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, ultimo_uso INTEGER NOT NULL);
  CREATE TABLE terminais(id TEXT PRIMARY KEY, projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE, tipo TEXT NOT NULL, titulo TEXT NOT NULL, criado_em INTEGER NOT NULL);
  CREATE TABLE eventos(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, terminal_id TEXT NOT NULL REFERENCES terminais(id) ON DELETE CASCADE, tipo TEXT NOT NULL, payload_json TEXT NOT NULL);
  CREATE INDEX idx_eventos_terminal_ts ON eventos(terminal_id, ts);
  INSERT INTO config(chave, valor) VALUES('usuario.nome', '"Ana"');
  INSERT INTO projetos(id, caminho, nome, ultimo_uso) VALUES(1, 'C:\\dev\\x', 'x', 10);
  INSERT INTO terminais(id, projeto_id, tipo, titulo, criado_em) VALUES('t1', 1, 'claude', '1 · Claude Code', 5), ('t2', 1, 'codex', '2 · Codex', 6);
  INSERT INTO eventos(ts, terminal_id, tipo, payload_json) VALUES(6, 't1', 'terminal.estado', '{"estado":"ocioso"}');`,
  "ALTER TABLE terminais ADD COLUMN nome TEXT; UPDATE terminais SET nome = 'api' WHERE id = 't1';",
  `${SCHEMA_CHAT}
  INSERT INTO chat_conversas VALUES('a', 'Antiga', 1, 2);
  INSERT INTO chat_mensagens(id, conversa_id, papel, texto, estado, erro, criada_em) VALUES('r1', 'a', 'claude', 'olá', 'completa', NULL, 2);`,
  "ALTER TABLE chat_mensagens ADD COLUMN ia TEXT; UPDATE chat_mensagens SET ia = 'codex';",
  `ALTER TABLE terminais ADD COLUMN conversa TEXT; UPDATE terminais SET conversa = '${K1}' WHERE id = 't1';`,
];
const PRINCIPAIS = ['claude', 'codex', 'gemini', 'opencode'].map((ia) => ({ id: ia, ia, nome: 'Principal', modelo: null }));

function arquivo(t: TestContext, sql = ''): { arq: string; copia: string } {
  const dir = mkdtempSync(join(tmpdir(), 'contas banco '));
  t.after(() => { rmSync(dir, { recursive: true, force: true }); });
  const arq = join(dir, 'terminal-ia.db');
  if (sql) {
    const cru = new DatabaseSync(arq);
    cru.exec(sql);
    cru.close();
  }
  return { arq, copia: `${arq}.antes-da-v6.bak` };
}
const daVersao = (n: number): string => `${PASSOS.slice(0, n).join('\n')} PRAGMA user_version = ${n};`;
/** A versão e as linhas de cada tabela. */
function conteudo(arq: string): { versao: number; linhas: Record<string, Record<string, unknown>[]> } {
  const db = new DatabaseSync(arq);
  try {
    const { user_version: versao } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    const tabelas = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((m) => m.name);
    return { versao, linhas: Object.fromEntries(tabelas.map((n) => [n, db.prepare(`SELECT * FROM "${n}"`).all().map((l) => ({ ...l }))])) };
  } finally { db.close(); }
}
/** Nenhuma linha de antes sumiu nem mudou; as colunas novas vêm nulas. */
function conferirNadaPerdido(antes: ReturnType<typeof conteudo>, arq: string): void {
  const depois = conteudo(arq);
  assert.equal(depois.versao, VERSAO_SCHEMA);
  for (const [tabela, linhas] of Object.entries(antes.linhas)) {
    const novas = depois.linhas[tabela]!;
    assert.equal(novas.length, linhas.length, tabela);
    linhas.forEach((l, i) => {
      for (const [coluna, valor] of Object.entries(novas[i]!)) assert.deepEqual(valor, coluna in l ? l[coluna] : null, `${tabela}.${coluna}`);
    });
  }
}

test('arquivo novo: versão 6, as 4 Principais e nenhuma cópia', (t) => {
  const { arq, copia } = arquivo(t);
  const b = new Banco(arq);
  assert.equal(VERSAO_SCHEMA, 6);
  assert.deepEqual(b.contas.listar(), PRINCIPAIS);
  b.fechar();
  assert.equal(conteudo(arq).versao, 6);
  assert.equal(existsSync(copia), false);
});

for (const versao of [0, 1, 2, 3, 4, 5]) {
  test(`banco da versão ${versao}: terminais na Principal, as 4 Principais, nada perdido; a cópia fica até a abertura seguinte`, (t) => {
    // Versão 0 com tabelas: criadas por uma versão sem transação e interrompida antes de gravar o número.
    const { arq, copia } = arquivo(t, versao === 0 ? PASSOS[0]! : daVersao(versao));
    const antes = conteudo(arq);
    const b = new Banco(arq);
    assert.deepEqual(b.contas.listar(), PRINCIPAIS);
    assert.deepEqual(b.listarTerminais(1).map((x) => [x.id, x.conta]), [['t1', null], ['t2', null]]);
    assert.equal(b.contas.doProjeto(1, 'claude'), 'claude');
    assert.equal(b.obterConversa('t1'), versao === 5 ? K1 : null);
    b.fechar();
    conferirNadaPerdido(antes, arq);
    if (versao === 0) { assert.equal(existsSync(copia), false); return; }
    assert.deepEqual(conteudo(copia), antes, 'a cópia é o banco de antes, inteiro');
    new Banco(arq).fechar();
    assert.equal(existsSync(copia), false, 'a abertura que já encontra a versão 6 apaga a cópia');
    conferirNadaPerdido(antes, arq);
  });
}

// Cada ponto em que a versão 6 pode ter parado sem transação (ex.: um arquivo mexido por fora): as tabelas, só parte das Principais, a coluna.
const CONTAS = 'CREATE TABLE contas(id TEXT PRIMARY KEY, ia TEXT NOT NULL, nome TEXT NOT NULL, modelo TEXT, ordem INTEGER NOT NULL);';
const DE_PROJETOS = `CREATE TABLE projeto_contas(projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE, ia TEXT NOT NULL,
  conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE, PRIMARY KEY(projeto_id, ia));`;
const EXTRA = '3f2b8c1a-5d4e-4f6a-9b7c-0123456789ab';
const INTERROMPIDAS: [string, string][] = [
  ['só a tabela de contas', CONTAS],
  ['parte das Principais', `${CONTAS}${DE_PROJETOS} INSERT INTO contas VALUES('claude', 'claude', 'Pessoal', 'opus', 0);`],
  ['a coluna, sem as tabelas', 'ALTER TABLE terminais ADD COLUMN conta TEXT;'],
  ['tudo menos o número da versão', `${CONTAS}${DE_PROJETOS} INSERT INTO contas VALUES('claude', 'claude', 'Pessoal', 'opus', 0), ('${EXTRA}', 'claude', 'Trabalho', NULL, 1);
    INSERT INTO projeto_contas VALUES(1, 'claude', '${EXTRA}'); ALTER TABLE terminais ADD COLUMN conta TEXT; UPDATE terminais SET conta = '${EXTRA}' WHERE id = 't1';`],
];
for (const [parou, sql] of INTERROMPIDAS) {
  test(`versão 6 interrompida no meio (${parou}): a abertura seguinte completa, sem perder o que já estava`, (t) => {
    const { arq } = arquivo(t, `${daVersao(5)} ${sql}`);
    const antes = conteudo(arq);
    const b = new Banco(arq);
    assert.deepEqual(b.contas.listar().filter((c) => c.id === c.ia).map((c) => c.id), ['claude', 'codex', 'gemini', 'opencode']);
    const inteira = parou.startsWith('tudo');
    assert.deepEqual(b.listarTerminais(1).map((x) => x.conta), [inteira ? EXTRA : null, null]);
    assert.equal(b.contas.doProjeto(1, 'claude'), inteira ? EXTRA : 'claude');
    assert.equal(b.contas.obter('claude')?.nome, sql.includes('Pessoal') ? 'Pessoal' : 'Principal');
    b.fechar();
    const depois = conteudo(arq);
    assert.equal(depois.versao, 6);
    assert.deepEqual(depois.linhas.terminais!.map((l) => l.id), antes.linhas.terminais!.map((l) => l.id));
  });
}

test('a cópia que falha não impede a migração, e a cópia pela metade não fica', (t) => {
  const { arq, copia } = arquivo(t, daVersao(5));
  const antes = conteudo(arq);
  const { prepare } = DatabaseSync.prototype;
  let tentou = 0;
  t.mock.method(DatabaseSync.prototype, 'prepare', function (this: DatabaseSync, sql: string) {
    if (!sql.startsWith('VACUUM INTO')) return prepare.call(this, sql);
    tentou++;
    writeFileSync(copia, 'metade');
    throw new Error('database or disk is full');
  });
  new Banco(arq).fechar();
  t.mock.restoreAll();
  assert.equal(tentou, 1);
  assert.equal(existsSync(copia), false);
  conferirNadaPerdido(antes, arq);
});

test('a cópia que não dá para gravar (uma pasta com o nome dela) também não impede', (t) => {
  const { arq, copia } = arquivo(t, daVersao(5));
  const antes = conteudo(arq);
  mkdirSync(join(copia, 'ocupada'), { recursive: true });
  new Banco(arq).fechar();
  conferirNadaPerdido(antes, arq);
  new Banco(arq).fechar(); // e a que não dá para apagar não impede o app de abrir
});

test('a migração que não terminou refaz a cópia: a velha não vale como a de agora', (t) => {
  const { arq, copia } = arquivo(t, daVersao(5));
  const { exec } = DatabaseSync.prototype;
  t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) {
    if (sql.startsWith('PRAGMA user_version =')) throw new Error('disco cheio');
    exec.call(this, sql);
  });
  assert.throws(() => new Banco(arq), /disco cheio/);
  t.mock.restoreAll();
  assert.equal(conteudo(copia).versao, 5);
  const cru = new DatabaseSync(arq); // o app de antes usado entre uma tentativa e outra
  cru.exec("INSERT INTO config(chave, valor) VALUES('tema', '\"grafite\"')");
  cru.close();
  const antes = conteudo(arq);
  new Banco(arq).fechar();
  assert.deepEqual(conteudo(copia), antes);
});
