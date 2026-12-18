// Banco nas versões 6 a 9: as contas, depois a de cada pasta, a do Chat e a opção da .claude da pessoa, entram num arquivo de qualquer
// versão anterior sem perder nada, com uma cópia de segurança antes da 6.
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
const PRINCIPAIS = ['claude', 'codex', 'gemini', 'opencode'].map((ia) => ({ id: ia, ia, nome: 'Principal', modelo: null, esforco: null }));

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
/** O valor das colunas novas que não vêm nulas. */
const PADRAO_DAS_NOVAS: Readonly<Record<string, unknown>> = { 'contas.compartilha_claude': 0 };
/** Nenhuma linha de antes sumiu nem mudou; as colunas novas vêm nulas, ou com o padrão delas. */
function conferirNadaPerdido(antes: ReturnType<typeof conteudo>, arq: string): void {
  const depois = conteudo(arq);
  assert.equal(depois.versao, VERSAO_SCHEMA);
  for (const [tabela, linhas] of Object.entries(antes.linhas)) {
    const novas = depois.linhas[tabela]!;
    assert.equal(novas.length, linhas.length, tabela);
    linhas.forEach((l, i) => {
      for (const [coluna, valor] of Object.entries(novas[i]!)) {
        assert.deepEqual(valor, coluna in l ? l[coluna] : PADRAO_DAS_NOVAS[`${tabela}.${coluna}`] ?? null, `${tabela}.${coluna}`);
      }
    });
  }
}

test('arquivo novo: versão 9, as 4 Principais, nenhuma pasta nem o Chat fora da Principal e nenhuma cópia', (t) => {
  const { arq, copia } = arquivo(t);
  const b = new Banco(arq);
  assert.equal(VERSAO_SCHEMA, 9);
  assert.deepEqual([b.contas.listar(), b.contas.dasPastas(), b.contas.dosChats()], [PRINCIPAIS, [], { claude: 'claude', codex: 'codex' }]);
  assert.equal(b.contas.usaClaudeDoUsuario('claude'), false);
  b.fechar();
  const { versao, linhas } = conteudo(arq);
  assert.equal(versao, 9);
  assert.deepEqual(linhas.contas!.map((l) => l.compartilha_claude), [0, 0, 0, 0]);
  assert.deepEqual(Object.keys(linhas).filter((n) => n.includes('conta')), ['chat_contas', 'contas', 'projeto_contas']);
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
const CONTAS = 'CREATE TABLE contas(id TEXT PRIMARY KEY, ia TEXT NOT NULL, nome TEXT NOT NULL, modelo TEXT, esforco TEXT, ordem INTEGER NOT NULL);';
const EXTRA = '3f2b8c1a-5d4e-4f6a-9b7c-0123456789ab';
const INTERROMPIDAS: [string, string][] = [
  ['só a tabela de contas', CONTAS],
  ['parte das Principais', `${CONTAS} INSERT INTO contas VALUES('claude', 'claude', 'Pessoal', 'opus', 'high', 0);`],
  ['a coluna, sem as tabelas', 'ALTER TABLE terminais ADD COLUMN conta TEXT;'],
  ['tudo menos o número da versão', `${CONTAS} INSERT INTO contas VALUES('claude', 'claude', 'Pessoal', 'opus', 'high', 0), ('${EXTRA}', 'claude', 'Trabalho', NULL, NULL, 1);
    ALTER TABLE terminais ADD COLUMN conta TEXT; UPDATE terminais SET conta = '${EXTRA}' WHERE id = 't1';`],
];
for (const [parou, sql] of INTERROMPIDAS) {
  test(`versão 6 interrompida no meio (${parou}): a abertura seguinte completa, sem perder o que já estava`, (t) => {
    const { arq } = arquivo(t, `${daVersao(5)} ${sql}`);
    const antes = conteudo(arq);
    const b = new Banco(arq);
    assert.deepEqual(b.contas.listar().filter((c) => c.id === c.ia).map((c) => c.id), ['claude', 'codex', 'gemini', 'opencode']);
    const inteira = parou.startsWith('tudo');
    assert.deepEqual(b.listarTerminais(1).map((x) => x.conta), [inteira ? EXTRA : null, null]);
    assert.equal(b.contas.obter(EXTRA)?.nome, inteira ? 'Trabalho' : undefined);
    const daPessoa = sql.includes('Pessoal');
    assert.deepEqual([b.contas.obter('claude')?.nome, b.contas.obter('claude')?.esforco], daPessoa ? ['Pessoal', 'high'] : ['Principal', null]);
    b.fechar();
    const depois = conteudo(arq);
    assert.equal(depois.versao, VERSAO_SCHEMA);
    assert.deepEqual(depois.linhas.terminais!.map((l) => l.id), antes.linhas.terminais!.map((l) => l.id));
  });
}

test('banco que chegou à versão 6 antes do esforço: ganha a coluna, as contas continuam e o esforço grava', (t) => {
  const SEM_ESFORCO = 'CREATE TABLE contas(id TEXT PRIMARY KEY, ia TEXT NOT NULL, nome TEXT NOT NULL, modelo TEXT, ordem INTEGER NOT NULL);';
  const { arq } = arquivo(t, `${daVersao(5)} ${SEM_ESFORCO}
    INSERT INTO contas VALUES('claude', 'claude', 'Pessoal', 'opus', 0), ('codex', 'codex', 'Principal', NULL, 0), ('gemini', 'gemini', 'Principal', NULL, 0),
      ('opencode', 'opencode', 'Principal', NULL, 0), ('${EXTRA}', 'claude', 'Trabalho', NULL, 1);
    ALTER TABLE terminais ADD COLUMN conta TEXT; UPDATE terminais SET conta = '${EXTRA}' WHERE id = 't1'; PRAGMA user_version = 6;`);
  const antes = conteudo(arq);
  const b = new Banco(arq);
  assert.deepEqual(b.contas.listar().map((c) => [c.id, c.nome, c.modelo, c.esforco]), [
    ['claude', 'Pessoal', 'opus', null], [EXTRA, 'Trabalho', null, null], ['codex', 'Principal', null, null], ['gemini', 'Principal', null, null], ['opencode', 'Principal', null, null],
  ]);
  assert.equal(b.contas.definirEsforco(EXTRA, 'high')?.esforco, 'high');
  assert.deepEqual(b.listarTerminais(1).map((x) => x.conta), [EXTRA, null]);
  b.fechar();
  const b2 = new Banco(arq);
  assert.equal(b2.contas.obter(EXTRA)?.esforco, 'high', 'a abertura seguinte não mexe na coluna que já existe');
  b2.fechar();
  assert.deepEqual(conteudo(arq).linhas.terminais, antes.linhas.terminais);
});

test('banco da 0.2.8 (versão 6): ganha a conta de cada pasta sem perder nada nem fazer cópia; a escolha grava e fica', (t) => {
  const { arq, copia } = arquivo(t, `${daVersao(5)} ${CONTAS}
    INSERT INTO contas VALUES('claude', 'claude', 'Casa', 'opus', 'high', 0), ('codex', 'codex', 'Principal', NULL, NULL, 0), ('gemini', 'gemini', 'Principal', NULL, NULL, 0),
      ('opencode', 'opencode', 'Principal', NULL, NULL, 0), ('${EXTRA}', 'claude', 'Trabalho', 'sonnet', 'low', 1);
    ALTER TABLE terminais ADD COLUMN conta TEXT; UPDATE terminais SET conta = '${EXTRA}' WHERE id = 't1'; PRAGMA user_version = 6;`);
  const antes = conteudo(arq);
  const b = new Banco(arq);
  assert.deepEqual(b.contas.obter(EXTRA), { id: EXTRA, ia: 'claude', nome: 'Trabalho', modelo: 'sonnet', esforco: 'low' });
  assert.deepEqual([b.contas.dasPastas(), b.contas.doProjeto(1, 'claude')], [[], 'claude'], 'a pasta continua na Principal');
  assert.equal(b.contas.definirDoProjeto(1, 'claude', EXTRA), true);
  b.fechar();
  assert.equal(existsSync(copia), false);
  conferirNadaPerdido(antes, arq);
  const b2 = new Banco(arq);
  assert.equal(b2.contas.doProjeto(1, 'claude'), EXTRA, 'a escolha fica para a abertura seguinte');
  b2.fechar();
});

test('versão 6 para 7: tudo ou nada; e escolhas de um banco de desenvolvimento anterior à 0.2.8 não voltam', (t) => {
  const { arq } = arquivo(t, `${daVersao(5)} ${CONTAS}
    INSERT INTO contas VALUES('claude', 'claude', 'Principal', NULL, NULL, 0), ('codex', 'codex', 'Principal', NULL, NULL, 0), ('gemini', 'gemini', 'Principal', NULL, NULL, 0),
      ('opencode', 'opencode', 'Principal', NULL, NULL, 0), ('${EXTRA}', 'claude', 'Trabalho', NULL, NULL, 1);
    ALTER TABLE terminais ADD COLUMN conta TEXT;
    CREATE TABLE projeto_contas(projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE, ia TEXT NOT NULL,
      conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE, PRIMARY KEY(projeto_id, ia));
    INSERT INTO projeto_contas VALUES(1, 'claude', '${EXTRA}'); PRAGMA user_version = 6;`);
  const antes = conteudo(arq);
  const { exec } = DatabaseSync.prototype;
  t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) {
    if (sql.includes('DELETE FROM projeto_contas')) throw new Error('disco cheio');
    exec.call(this, sql);
  });
  assert.throws(() => new Banco(arq), /disco cheio/);
  assert.deepEqual(conteudo(arq), antes, 'a falha no último comando deixa o arquivo como estava');
  t.mock.restoreAll();
  const b = new Banco(arq);
  assert.deepEqual([b.contas.dasPastas(), b.contas.doProjeto(1, 'claude')], [[], 'claude']);
  b.fechar();
  assert.equal(conteudo(arq).versao, VERSAO_SCHEMA);
});

test('versão 7 para 8: ganha a conta do Chat, na Principal, sem perder a conta das pastas nem nada mais; a escolha grava e fica', (t) => {
  const { arq, copia } = arquivo(t, `${daVersao(5)} ${CONTAS}
    INSERT INTO contas VALUES('claude', 'claude', 'Principal', NULL, NULL, 0), ('codex', 'codex', 'Principal', NULL, NULL, 0), ('gemini', 'gemini', 'Principal', NULL, NULL, 0),
      ('opencode', 'opencode', 'Principal', NULL, NULL, 0), ('${EXTRA}', 'claude', 'Trabalho', 'haiku', 'low', 1);
    ALTER TABLE terminais ADD COLUMN conta TEXT; UPDATE terminais SET conta = '${EXTRA}' WHERE id = 't1';
    CREATE TABLE projeto_contas(projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE, ia TEXT NOT NULL,
      conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE, PRIMARY KEY(projeto_id, ia));
    INSERT INTO projeto_contas VALUES(1, 'claude', '${EXTRA}'); PRAGMA user_version = 7;`);
  const antes = conteudo(arq);
  const b = new Banco(arq);
  assert.deepEqual([b.contas.doProjeto(1, 'claude'), b.contas.dosChats()], [EXTRA, { claude: 'claude', codex: 'codex' }], 'a escolha da pasta fica');
  assert.equal(b.contas.definirDoChat('claude', EXTRA), true);
  b.fechar();
  assert.equal(existsSync(copia), false);
  conferirNadaPerdido(antes, arq);
  const b2 = new Banco(arq);
  assert.equal(b2.contas.doChat('claude'), EXTRA, 'a escolha fica para a abertura seguinte');
  b2.fechar();
});

/** Um banco da 0.2.9 (versão 8), com uma conta extra do Claude escolhida na pasta e no Chat. `extra`: SQL antes do número da versão. */
const daVersao8 = (extra = ''): string => `${daVersao(5)} ${CONTAS}
    INSERT INTO contas VALUES('claude', 'claude', 'Principal', NULL, NULL, 0), ('codex', 'codex', 'Principal', NULL, NULL, 0), ('gemini', 'gemini', 'Principal', NULL, NULL, 0),
      ('opencode', 'opencode', 'Principal', NULL, NULL, 0), ('${EXTRA}', 'claude', 'Trabalho', 'haiku', 'low', 1);
    ALTER TABLE terminais ADD COLUMN conta TEXT; UPDATE terminais SET conta = '${EXTRA}' WHERE id = 't1';
    CREATE TABLE projeto_contas(projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE, ia TEXT NOT NULL,
      conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE, PRIMARY KEY(projeto_id, ia));
    INSERT INTO projeto_contas VALUES(1, 'claude', '${EXTRA}');
    CREATE TABLE chat_contas(ia TEXT PRIMARY KEY, conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE);
    INSERT INTO chat_contas VALUES('claude', '${EXTRA}'); ${extra} PRAGMA user_version = 8;`;

test('versão 8 para 9: as contas ganham a opção da .claude da pessoa, desligada (0), sem perder nada; ligada, grava e fica', (t) => {
  const { arq, copia } = arquivo(t, daVersao8());
  const antes = conteudo(arq);
  assert.equal('compartilha_claude' in antes.linhas.contas![0]!, false);
  const b = new Banco(arq);
  assert.deepEqual([b.contas.doProjeto(1, 'claude'), b.contas.doChat('claude'), b.contas.obter(EXTRA)?.modelo], [EXTRA, EXTRA, 'haiku']);
  assert.deepEqual(b.contas.listar().map((c) => b.contas.usaClaudeDoUsuario(c.id)), [false, false, false, false, false]);
  assert.equal(b.contas.definirClaudeDoUsuario(EXTRA, true), true);
  b.fechar();
  assert.equal(existsSync(copia), false);
  assert.deepEqual(conteudo(arq).linhas.contas!.map((l) => [l.id, l.compartilha_claude]), [['claude', 0], ['codex', 0], ['gemini', 0], ['opencode', 0], [EXTRA, 1]]);
  const b2 = new Banco(arq);
  assert.equal(b2.contas.usaClaudeDoUsuario(EXTRA), true, 'a abertura seguinte não mexe na coluna');
  b2.fechar();
});

test('versão 9 interrompida depois da coluna: a abertura seguinte não quebra nem perde a opção já gravada', (t) => {
  const { arq } = arquivo(t, daVersao8(`ALTER TABLE contas ADD COLUMN compartilha_claude INTEGER NOT NULL DEFAULT 0;
    UPDATE contas SET compartilha_claude = 1 WHERE id = '${EXTRA}';`));
  const b = new Banco(arq);
  assert.equal(b.contas.usaClaudeDoUsuario(EXTRA), true);
  b.fechar();
  assert.equal(conteudo(arq).versao, VERSAO_SCHEMA);
});

test('versão 8 para 9: tudo ou nada', (t) => {
  const { arq } = arquivo(t, daVersao8());
  const antes = conteudo(arq);
  const { exec } = DatabaseSync.prototype;
  t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) {
    if (sql.startsWith('PRAGMA user_version =')) throw new Error('parou no meio');
    exec.call(this, sql);
  });
  assert.throws(() => new Banco(arq), /parou no meio/);
  assert.deepEqual(conteudo(arq), antes, 'sem a coluna nova');
  t.mock.restoreAll();
  new Banco(arq).fechar();
  conferirNadaPerdido(antes, arq);
});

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
    if (sql.startsWith('PRAGMA user_version =')) throw new Error('parou no meio');
    exec.call(this, sql);
  });
  assert.throws(() => new Banco(arq), /parou no meio/);
  t.mock.restoreAll();
  assert.equal(conteudo(copia).versao, 5);
  const cru = new DatabaseSync(arq); // o app de antes usado entre uma tentativa e outra
  cru.exec("INSERT INTO config(chave, valor) VALUES('tema', '\"grafite\"')");
  cru.close();
  const antes = conteudo(arq);
  new Banco(arq).fechar();
  assert.deepEqual(conteudo(copia), antes);
});

/** O erro que o node:sqlite lança com este código do SQLite. */
const erroDoSqlite = (errcode: number, texto: string): Error => Object.assign(new Error(texto), { code: 'ERR_SQLITE_ERROR', errcode });
/**
 * Uma abertura do arquivo com defeito. `cheio`: em cada tentativa, diz se o disco está sem espaço; o erro é o do próprio SQLite,
 * que não pode crescer o arquivo. `antesDe`: chamada antes de cada comando; pode lançar no lugar dele.
 * Devolve o erro, se houve, e os passos da transação, cada um com a cópia no disco ou não.
 */
function abrirCom(t: TestContext, arq: string, copia: string, o: { cheio?: () => boolean; antesDe?: (sql: string) => void }): { erro: unknown; passos: string[] } {
  const passos: string[] = [];
  const { exec } = DatabaseSync.prototype;
  t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) {
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) passos.push(`${sql.split(' ')[0]} ${existsSync(copia) ? 'com' : 'sem'} cópia`);
    if (sql.startsWith('BEGIN')) exec.call(this, `PRAGMA max_page_count = ${o.cheio?.() ? 1 : 1_000_000}`);
    o.antesDe?.(sql);
    exec.call(this, sql);
  });
  try {
    new Banco(arq).fechar();
    return { erro: null, passos };
  } catch (erro) {
    return { erro, passos };
  } finally { t.mock.restoreAll(); }
}
const codigo = (e: unknown): unknown => (e as { errcode?: unknown } | null)?.errcode;

test('sem espaço por causa da cópia: desfaz, apaga a cópia e migra na segunda tentativa, sem perder nada', (t) => {
  const { arq, copia } = arquivo(t, daVersao(5));
  const antes = conteudo(arq);
  const r = abrirCom(t, arq, copia, { cheio: () => existsSync(copia) });
  assert.deepEqual(r, { erro: null, passos: ['BEGIN com cópia', 'ROLLBACK com cópia', 'BEGIN sem cópia', 'COMMIT sem cópia'] });
  assert.equal(existsSync(copia), false);
  conferirNadaPerdido(antes, arq);
});

test('sem espaço nem sem a cópia: duas tentativas, o erro de sempre, e o banco como estava; com espaço de novo, migra', (t) => {
  const { arq, copia } = arquivo(t, daVersao(5));
  const antes = conteudo(arq);
  const r = abrirCom(t, arq, copia, { cheio: () => true });
  assert.equal(codigo(r.erro), 13);
  assert.deepEqual(r.passos, ['BEGIN com cópia', 'ROLLBACK com cópia', 'BEGIN sem cópia', 'ROLLBACK sem cópia']);
  assert.deepEqual(conteudo(arq), antes);
  new Banco(arq).fechar();
  assert.deepEqual(conteudo(copia), antes);
  conferirNadaPerdido(antes, arq);
});

test('erro que não é falta de espaço: uma tentativa só, e a cópia fica', (t) => {
  for (const erro of [erroDoSqlite(5, 'database is locked'), erroDoSqlite(10, 'disk I/O error'), new Error('database or disk is full')]) {
    const { arq, copia } = arquivo(t, daVersao(5));
    const antes = conteudo(arq);
    const r = abrirCom(t, arq, copia, { antesDe: (sql) => { if (sql.startsWith('PRAGMA user_version =')) throw erro; } });
    assert.equal(r.erro, erro);
    assert.deepEqual(r.passos, ['BEGIN com cópia', 'ROLLBACK com cópia'], erro.message);
    assert.deepEqual([conteudo(copia), conteudo(arq)], [antes, antes], erro.message);
  }
});

test('sem espaço, mas a migração não pôde ser desfeita: a cópia fica, e não há segunda tentativa', (t) => {
  const { arq, copia } = arquivo(t, daVersao(5));
  const antes = conteudo(arq);
  const cheio = erroDoSqlite(13, 'database or disk is full');
  const r = abrirCom(t, arq, copia, { antesDe: (sql) => { if (sql === 'COMMIT') throw cheio; if (sql === 'ROLLBACK') throw new Error('não desfez'); } });
  assert.deepEqual(r, { erro: cheio, passos: ['BEGIN com cópia', 'COMMIT com cópia', 'ROLLBACK com cópia'] });
  assert.deepEqual([conteudo(copia), conteudo(arq)], [antes, antes]);
});

test('sem espaço e sem cópia desta abertura: nada a apagar, e uma tentativa só', (t) => {
  const { arq, copia } = arquivo(t, daVersao(5));
  mkdirSync(join(copia, 'de-outro'), { recursive: true }); // no lugar da cópia há algo que esta abertura não criou
  const r = abrirCom(t, arq, copia, { cheio: () => true });
  assert.equal(codigo(r.erro), 13);
  assert.equal(r.passos.length, 2);
  assert.equal(existsSync(join(copia, 'de-outro')), true);
  const novo = arquivo(t, PASSOS[0]!); // versão 0: nunca teve cópia
  assert.equal(abrirCom(t, novo.arq, novo.copia, { cheio: () => true }).passos.length, 2);
});
