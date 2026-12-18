import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco, VERSAO_SCHEMA } from '../src/main/db.ts';
import { SCHEMA_CHAT } from '../src/main/chat/historico.ts';

test('config usa padrão e persiste JSON', () => {
  const b = new Banco(':memory:');
  assert.equal(b.obterConfig('usuario.nome', ''), '');
  b.salvarConfig('usuario.nome', 'Ana Souza');
  assert.equal(b.obterConfig('usuario.nome', ''), 'Ana Souza');
  b.salvarConfig('tema', { id: 'grafite' });
  assert.deepEqual(b.obterConfig('tema', null), { id: 'grafite' });
});
test('projetos: upsert por caminho, nome da pasta, ordem por uso', () => {
  const b = new Banco(':memory:');
  const a = b.adicionarProjeto('C:\\dev\\api-pedidos', 100);
  b.adicionarProjeto('/home/x/app-mobile', 200);
  assert.equal(a.nome, 'api-pedidos');
  b.adicionarProjeto('C:\\dev\\api-pedidos', 300);
  const l = b.listarProjetos();
  assert.equal(l.length, 2);
  assert.equal(l[0]!.nome, 'api-pedidos');
  assert.equal(l[1]!.nome, 'app-mobile');
});
test('terminais e remoção em cascata', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' });
  assert.equal(b.listarTerminais(p.id).length, 1);
  b.gravarEvento({ tipo: 'terminal.estado', terminalId: 't1', estado: 'ocupado', ts: 5 });
  assert.equal(b.listarEventos('t1').length, 1);
  b.removerProjeto(p.id);
  assert.equal(b.listarTerminais(p.id).length, 0);
});
test('eventos voltam validados e na ordem', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'comum', titulo: 't' });
  b.gravarEvento({ tipo: 'agente.tokens', terminalId: 't1', entrada: 1, saida: 2, ts: 1 });
  b.gravarEvento({ tipo: 'agente.tokens', terminalId: 't1', entrada: 3, saida: 4, ts: 2 });
  const ev = b.listarEventos('t1');
  assert.deepEqual(ev.map((e) => e.ts), [1, 2]);
});
test('upsert de projeto mantém o id e atualiza o último uso', () => {
  const b = new Banco(':memory:');
  const a = b.adicionarProjeto('C:\\dev\\x', 100);
  const deNovo = b.adicionarProjeto('C:\\dev\\x', 500);
  assert.equal(deNovo.id, a.id);
  assert.equal(deNovo.ultimoUso, 500);
  assert.deepEqual(b.listarProjetos().map((p) => [p.id, p.ultimoUso]), [[a.id, 500]]);
});

test('remover projeto apaga em cascata terminais e eventos', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' });
  b.gravarEvento({ tipo: 'terminal.estado', terminalId: 't1', estado: 'ocupado', ts: 5 });
  b.removerProjeto(p.id);
  assert.deepEqual(b.listarEventos('t1'), []);
  // sem o projeto, um evento órfão é recusado pela chave estrangeira
  assert.throws(() => b.gravarEvento({ tipo: 'terminal.estado', terminalId: 't1', estado: 'ocioso', ts: 6 }));
});

test('config com JSON inválido devolve o padrão; evento corrompido é descartado', () => {
  const { arq, limpar } = arquivoTemp();
  try {
    const b = new Banco(arq);
    const p = b.adicionarProjeto('/x/p');
    b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'comum', titulo: 't' });
    b.gravarEvento({ tipo: 'terminal.estado', terminalId: 't1', estado: 'ocioso', ts: 1 });
    b.fechar();
    const cru = new DatabaseSync(arq);
    cru.exec(`INSERT INTO config(chave, valor) VALUES('tema', '{quebrado');
      INSERT INTO eventos(ts, terminal_id, tipo, payload_json) VALUES(2, 't1', 'terminal.estado', 'nao-json');
      INSERT INTO eventos(ts, terminal_id, tipo, payload_json) VALUES(3, 't1', 'terminal.estado', '{"estado":"zumbi"}');`);
    cru.close();
    const c = new Banco(arq);
    assert.equal(c.obterConfig('tema', 'grafite'), 'grafite');
    assert.deepEqual(c.listarEventos('t1').map((e) => e.ts), [1]);
    c.fechar();
  } finally { limpar(); }
});

// Migração em arquivo real (temporário): versão gravada, reabertura e schema parcial.
function arquivoTemp(): { arq: string; limpar: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'tia-db-'));
  // Limpeza tolerante: não esconde a falha real do teste (o handle preso é checado à parte).
  return { arq: join(dir, 'teste.db'), limpar: () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* temp */ } } };
}
function versaoDe(arq: string): number {
  const db = new DatabaseSync(arq);
  try { return Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version); }
  finally { db.close(); }
}

test('conexão em arquivo: WAL, synchronous NORMAL e chaves estrangeiras ligadas', () => {
  const { arq, limpar } = arquivoTemp();
  try {
    const b = new Banco(arq);
    assert.deepEqual(b.pragmas(), { journalMode: 'wal', synchronous: 1, foreignKeys: 1 });
    b.fechar();
  } finally { limpar(); }
});

test('migração grava user_version = VERSAO_SCHEMA no arquivo', () => {
  const { arq, limpar } = arquivoTemp();
  try {
    new Banco(arq).fechar();
    assert.equal(VERSAO_SCHEMA, 9);
    assert.equal(versaoDe(arq), VERSAO_SCHEMA);
  } finally { limpar(); }
});

test('reabrir um arquivo existente preserva os dados (migração não roda de novo)', () => {
  const { arq, limpar } = arquivoTemp();
  try {
    const a = new Banco(arq);
    a.salvarConfig('usuario.nome', 'Ana');
    const p = a.adicionarProjeto('C:\\dev\\x', 10);
    a.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'comum', titulo: '1 · Terminal' });
    a.fechar();
    const b = new Banco(arq);
    assert.equal(b.obterConfig('usuario.nome', ''), 'Ana');
    assert.deepEqual(b.listarProjetos().map((x) => x.caminho), ['C:\\dev\\x']);
    assert.equal(b.listarTerminais(p.id).length, 1);
    b.fechar();
    assert.equal(versaoDe(arq), VERSAO_SCHEMA);
  } finally { limpar(); }
});

test('schema parcial (tabelas criadas, user_version 0) migra sem erro', () => {
  const { arq, limpar } = arquivoTemp();
  try {
    const cru = new DatabaseSync(arq);
    cru.exec(`CREATE TABLE config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
      CREATE TABLE projetos(id INTEGER PRIMARY KEY AUTOINCREMENT, caminho TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, ultimo_uso INTEGER NOT NULL);
      INSERT INTO config(chave, valor) VALUES('usuario.nome', '"Bia"');`);
    cru.close();
    const b = new Banco(arq);
    assert.equal(b.obterConfig('usuario.nome', ''), 'Bia');
    const p = b.adicionarProjeto('/x/p');
    b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'comum', titulo: 't' });
    b.gravarEvento({ tipo: 'terminal.estado', terminalId: 't1', estado: 'ocioso', ts: 1 });
    assert.equal(b.listarEventos('t1').length, 1);
    b.fechar();
    assert.equal(versaoDe(arq), VERSAO_SCHEMA);
  } finally { limpar(); }
});

test('erro no meio da migração desfaz tudo (nenhuma tabela nova, user_version continua 0)', () => {
  const { arq, limpar } = arquivoTemp();
  try {
    const cru = new DatabaseSync(arq);
    // "eventos" sem a coluna ts: o CREATE INDEX da migração falha depois de criar as outras tabelas.
    cru.exec('CREATE TABLE eventos(id INTEGER PRIMARY KEY, terminal_id TEXT)');
    cru.close();
    assert.throws(() => new Banco(arq));
    const db = new DatabaseSync(arq);
    const tabelas = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
      .map((t) => t.name);
    db.close();
    assert.deepEqual(tabelas, ['eventos']);
    assert.equal(versaoDe(arq), 0);
    rmSync(arq); // o construtor que falhou fechou o arquivo (no Windows, handle aberto daria EPERM)
  } finally { limpar(); }
});

// Schema da versão 1 (antes da coluna nome), como o app 0.2.0 gravava.
const SCHEMA_V1 = `
  CREATE TABLE config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
  CREATE TABLE projetos(id INTEGER PRIMARY KEY AUTOINCREMENT, caminho TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, ultimo_uso INTEGER NOT NULL);
  CREATE TABLE terminais(id TEXT PRIMARY KEY, projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE, tipo TEXT NOT NULL, titulo TEXT NOT NULL, criado_em INTEGER NOT NULL);
  CREATE TABLE eventos(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, terminal_id TEXT NOT NULL REFERENCES terminais(id) ON DELETE CASCADE, tipo TEXT NOT NULL, payload_json TEXT NOT NULL);
  CREATE INDEX idx_eventos_terminal_ts ON eventos(terminal_id, ts);`;
const DADOS_V1 = `
  INSERT INTO config(chave, valor) VALUES('usuario.nome', '"Ana"');
  INSERT INTO projetos(id, caminho, nome, ultimo_uso) VALUES(1, 'C:\\dev\\x', 'x', 10);
  INSERT INTO terminais(id, projeto_id, tipo, titulo, criado_em) VALUES('t1', 1, 'claude', '1 · Claude Code', 5);
  INSERT INTO eventos(ts, terminal_id, tipo, payload_json) VALUES(6, 't1', 'terminal.estado', '{"estado":"ocioso"}');`;
function colunas(arq: string, tabela: string): string[] {
  const db = new DatabaseSync(arq);
  try { return (db.prepare(`PRAGMA table_info(${tabela})`).all() as { name: string }[]).map((c) => c.name); }
  finally { db.close(); }
}

test('arquivo na versão 1 sobe para a atual com a coluna nome, sem perder dados', () => {
  const { arq, limpar } = arquivoTemp();
  try {
    const cru = new DatabaseSync(arq);
    cru.exec(`${SCHEMA_V1}${DADOS_V1} PRAGMA user_version = 1;`);
    cru.close();
    const b = new Banco(arq);
    assert.equal(b.obterConfig('usuario.nome', ''), 'Ana');
    assert.deepEqual(b.listarTerminais(1), [{ id: 't1', projetoId: 1, tipo: 'claude', titulo: '1 · Claude Code', criadoEm: 5, nome: null, conta: null }]);
    assert.equal(b.listarEventos('t1').length, 1);
    assert.equal(b.renomearTerminal('t1', 'revisor')?.nome, 'revisor');
    b.fechar();
    assert.equal(versaoDe(arq), VERSAO_SCHEMA);
    assert.deepEqual(colunas(arq, 'terminais'), ['id', 'projeto_id', 'tipo', 'titulo', 'criado_em', 'nome', 'conversa', 'conta']);
    const c = new Banco(arq); // reabrir não migra de novo
    assert.equal(c.listarTerminais(1)[0]!.nome, 'revisor');
    c.fechar();
  } finally { limpar(); }
});

test('migração 2 pode rodar de novo: coluna nome já criada com user_version 1 não dá erro', () => {
  const { arq, limpar } = arquivoTemp();
  try {
    const cru = new DatabaseSync(arq);
    cru.exec(`${SCHEMA_V1}${DADOS_V1} ALTER TABLE terminais ADD COLUMN nome TEXT; UPDATE terminais SET nome = 'api'; PRAGMA user_version = 1;`);
    cru.close();
    const b = new Banco(arq);
    assert.equal(b.listarTerminais(1)[0]!.nome, 'api');
    b.fechar();
    assert.equal(versaoDe(arq), VERSAO_SCHEMA);
  } finally { limpar(); }
});

test('falha na migração 2 depois do ALTER e antes do COMMIT desfaz a coluna e mantém a versão 1', (t) => {
  const { arq, limpar } = arquivoTemp();
  try {
    const cru = new DatabaseSync(arq);
    cru.exec(`${SCHEMA_V1}${DADOS_V1} PRAGMA user_version = 1;`);
    cru.close();
    const original = DatabaseSync.prototype.exec;
    const feitos: string[] = [];
    const falso = t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) {
      if (sql.startsWith('PRAGMA user_version =')) throw new Error('disco cheio');
      original.call(this, sql);
      feitos.push(sql);
    });
    assert.throws(() => new Banco(arq), /disco cheio/);
    falso.mock.restore();
    assert.ok(feitos.some((s) => s.startsWith('ALTER TABLE terminais ADD COLUMN nome')), 'o ALTER rodou antes da falha');
    assert.ok(!feitos.includes('COMMIT'));
    assert.equal(versaoDe(arq), 1);
    assert.deepEqual(colunas(arq, 'terminais'), ['id', 'projeto_id', 'tipo', 'titulo', 'criado_em']);
    const b = new Banco(arq); // na próxima abertura a migração completa, com os dados
    assert.deepEqual(b.listarTerminais(1).map((x) => [x.id, x.nome]), [['t1', null]]);
    assert.equal(b.listarEventos('t1').length, 1);
    b.fechar();
    assert.equal(versaoDe(arq), VERSAO_SCHEMA);
  } finally { limpar(); }
});

// O que cada versão acrescentou ao arquivo da anterior, com dados.
const PASSOS = [
  `${SCHEMA_V1}${DADOS_V1}`,
  "ALTER TABLE terminais ADD COLUMN nome TEXT; UPDATE terminais SET nome = 'api';",
  `${SCHEMA_CHAT}
  INSERT INTO chat_conversas VALUES('a', 'Antiga', 1, 2);
  INSERT INTO chat_mensagens(id, conversa_id, papel, texto, estado, erro, criada_em) VALUES('r1', 'a', 'claude', 'olá', 'completa', NULL, 2);`,
  "ALTER TABLE chat_mensagens ADD COLUMN ia TEXT; UPDATE chat_mensagens SET ia = 'codex';",
  "ALTER TABLE terminais ADD COLUMN conversa TEXT; UPDATE terminais SET conversa = '11111111-1111-4111-8111-111111111111';",
];
interface Conteudo { versao: number; esquema: Record<string, unknown>[]; linhas: Record<string, Record<string, unknown>[]> }
function conteudo(arq: string): Conteudo {
  const versao = versaoDe(arq);
  const db = new DatabaseSync(arq);
  try {
    const esquema = db.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY rowid').all();
    const tabelas = esquema.filter((m) => m.type === 'table').map((m) => String(m.name));
    return { versao, esquema, linhas: Object.fromEntries(tabelas.map((n) => [n, db.prepare(`SELECT * FROM "${n}"`).all()])) };
  } finally { db.close(); }
}

for (const versao of [1, 2, 3, 4, 5]) {
  test(`banco na versão ${versao}: falha em qualquer comando deixa o arquivo como estava, e a abertura seguinte migra sem perder nada`, (t) => {
    const { arq, limpar } = arquivoTemp();
    try {
      const cru = new DatabaseSync(arq);
      cru.exec(`${PASSOS.slice(0, versao).join('\n')} PRAGMA user_version = ${versao};`);
      cru.close();
      const antes = conteudo(arq);
      const { exec, prepare } = DatabaseSync.prototype;
      let faltam = Infinity; // comandos que ainda rodam antes da falha
      const contar = (sql: string): void => { if (sql !== 'ROLLBACK' && faltam-- <= 0) throw new Error('disco cheio'); };
      t.mock.method(DatabaseSync.prototype, 'exec', function (this: DatabaseSync, sql: string) { contar(sql); exec.call(this, sql); });
      t.mock.method(DatabaseSync.prototype, 'prepare', function (this: DatabaseSync, sql: string) { contar(sql); return prepare.call(this, sql); });
      const migrou = (n: number): boolean => {
        faltam = n;
        try {
          new Banco(arq).fechar();
          return true;
        } catch (e) {
          assert.match(String(e), /disco cheio/);
          return false;
        } finally { faltam = Infinity; }
      };
      let falhas = 0;
      while (!migrou(falhas)) assert.deepEqual(conteudo(arq), antes, `depois da falha no comando ${falhas++}`);
      // A versão 8 acrescenta um: a tabela da conta do Chat. A 9, dois: a conferência da coluna e a coluna da .claude da pessoa.
      assert.equal(falhas, [22, 20, 19, 17, 15][versao - 1]);
      const depois = conteudo(arq);
      assert.equal(depois.versao, VERSAO_SCHEMA);
      for (const [tabela, linhas] of Object.entries(antes.linhas)) {
        const novas: Record<string, null> = tabela === 'terminais' ? { nome: null, conversa: null, conta: null } : tabela === 'chat_mensagens' ? { ia: null } : {};
        assert.deepEqual(depois.linhas[tabela]!.map((l) => ({ ...l })), linhas.map((l) => ({ ...novas, ...l })), tabela);
      }
    } finally { limpar(); }
  });
}

test('renomearTerminal grava e limpa o nome; terminal inexistente devolve null', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  const t = b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' }, 7);
  assert.equal(t.nome, null);
  assert.deepEqual(b.renomearTerminal('t1', 'revisor de PR'), { ...t, nome: 'revisor de PR' });
  assert.equal(b.listarTerminais(p.id)[0]!.nome, 'revisor de PR');
  assert.equal(b.renomearTerminal('t1', null)?.nome, null);
  assert.equal(b.listarTerminais(p.id)[0]!.nome, null);
  assert.equal(b.renomearTerminal('nao-existe', 'x'), null);
  assert.deepEqual(b.obterTerminal('t1'), t);
  assert.equal(b.obterTerminal('nao-existe'), null);
});

test('eventos de subagente voltam do banco validados', () => {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' });
  b.gravarEvento({ tipo: 'subagente.iniciado', terminalId: 't1', sessionId: 's-1', agentId: 'a1', agentType: 'Explore', transcriptPath: 'C:\\x\\s-1.jsonl', ts: 1 });
  b.gravarEvento({ tipo: 'subagente.encerrado', terminalId: 't1', agentId: 'a1', motivo: 'fim', ts: 2 });
  assert.deepEqual(b.listarEventos('t1').map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado']);
  b.fechar();
});
