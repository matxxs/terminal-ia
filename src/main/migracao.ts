// O esquema do banco local e o caminho de um arquivo de qualquer versão até a atual.
import type { DatabaseSync } from 'node:sqlite';
import { SCHEMA_CHAT } from './chat/historico.ts';

export const VERSAO_SCHEMA = 5;

const COLUNAS_TERMINAIS = 'PRAGMA table_info(terminais)';
const COLUNAS_MENSAGENS = 'PRAGMA table_info(chat_mensagens)';
function temColuna(db: DatabaseSync, colunas: typeof COLUNAS_TERMINAIS | typeof COLUNAS_MENSAGENS, nome: string): boolean {
  return (db.prepare(colunas).all() as { name: string }[]).some((c) => c.name === nome);
}

/** O SQLite guarda o texto de cada CREATE como veio, com os espaços: o recuo daqui é o dos bancos que já existem. */
function criarTabelas(db: DatabaseSync): void {
  db.exec(`
          CREATE TABLE IF NOT EXISTS config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS projetos(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            caminho TEXT UNIQUE NOT NULL,
            nome TEXT NOT NULL,
            ultimo_uso INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS terminais(
            id TEXT PRIMARY KEY,
            projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
            tipo TEXT NOT NULL,
            titulo TEXT NOT NULL,
            criado_em INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS eventos(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts INTEGER NOT NULL,
            terminal_id TEXT NOT NULL REFERENCES terminais(id) ON DELETE CASCADE,
            tipo TEXT NOT NULL,
            payload_json TEXT NOT NULL);
          CREATE INDEX IF NOT EXISTS idx_eventos_terminal_ts ON eventos(terminal_id, ts);
        `);
}

/** Nome dado pelo usuário a cada terminal (null: o nome da CLI). */
function acrescentarNome(db: DatabaseSync): void {
  if (!temColuna(db, COLUNAS_TERMINAIS, 'nome')) db.exec('ALTER TABLE terminais ADD COLUMN nome TEXT');
}

/** Quem respondeu no Chat (null: o Claude). Só coluna nova: o código da versão 3 não sabe dela e continua lendo e gravando. */
function acrescentarIa(db: DatabaseSync): void {
  if (!temColuna(db, COLUNAS_MENSAGENS, 'ia')) db.exec('ALTER TABLE chat_mensagens ADD COLUMN ia TEXT');
}

/** Código da conversa da IA de cada aba (src/shared/retomada.ts). Null: a aba não volta ao reabrir o app. */
function acrescentarConversa(db: DatabaseSync): void {
  if (!temColuna(db, COLUNAS_TERMINAIS, 'conversa')) db.exec('ALTER TABLE terminais ADD COLUMN conversa TEXT');
}

/**
 * Uma transação para todas as migrações pendentes: ou tudo (incluindo o user_version) ou nada. Cada
 * passo pode rodar de novo sobre um schema parcial (ex.: criado por uma versão sem transação e
 * interrompido): CREATE com IF NOT EXISTS e coluna nova só se ainda não existir.
 */
export function migrar(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  const versao = Number(row.user_version);
  if (versao >= VERSAO_SCHEMA) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (versao < 1) criarTabelas(db);
    if (versao < 2) acrescentarNome(db);
    if (versao < 3) db.exec(SCHEMA_CHAT);
    if (versao < 4) acrescentarIa(db);
    if (versao < 5) acrescentarConversa(db);
    db.exec(`PRAGMA user_version = ${VERSAO_SCHEMA}`);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* transação já desfeita */ }
    throw e;
  }
}
