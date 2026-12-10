import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco, VERSAO_SCHEMA } from '../src/main/db.ts';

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
    assert.equal(VERSAO_SCHEMA, 1);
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
