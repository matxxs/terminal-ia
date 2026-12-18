// O esquema do banco local e o caminho de um arquivo de qualquer versão até a atual.
import { rmSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { SCHEMA_CHAT } from './chat/historico.ts';
import { SCHEMA_CONTA_DA_PASTA, SCHEMA_CONTA_DO_CHAT, SCHEMA_CONTAS } from './contas/banco-contas.ts';
import { emTransacao } from './transacao.ts';

export const VERSAO_SCHEMA = 9;

const COLUNAS_TERMINAIS = 'PRAGMA table_info(terminais)';
const COLUNAS_MENSAGENS = 'PRAGMA table_info(chat_mensagens)';
const COLUNAS_CONTAS = 'PRAGMA table_info(contas)';
function temColuna(db: DatabaseSync, colunas: typeof COLUNAS_TERMINAIS | typeof COLUNAS_MENSAGENS | typeof COLUNAS_CONTAS, nome: string): boolean {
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

/** As contas das IAs e a de cada aba (null: a Principal). Sem chave estrangeira: apagar a conta não pode passar a aba dela para a Principal. */
function acrescentarContas(db: DatabaseSync): void {
  db.exec(SCHEMA_CONTAS);
  if (!temColuna(db, COLUNAS_TERMINAIS, 'conta')) db.exec('ALTER TABLE terminais ADD COLUMN conta TEXT');
}

/**
 * O esforço entrou na versão 6 depois que ela já existia no ramo de desenvolvimento: um banco que chegou à 6 sem ele ganha a coluna
 * na versão 7. Sem ela, nenhuma leitura de contas funcionaria e nenhum terminal de IA abriria.
 */
function acrescentarEsforco(db: DatabaseSync): void {
  const colunas = (db.prepare(COLUNAS_CONTAS).all() as { name: string }[]).map((c) => c.name);
  if (colunas.length > 0 && !colunas.includes('esforco')) db.exec('ALTER TABLE contas ADD COLUMN esforco TEXT');
}

/**
 * A conta de cada pasta (a 0.2.8 tinha só a de cada aba). Um banco de uma versão de desenvolvimento anterior à 0.2.8 pode já ter a
 * tabela, com escolhas que ninguém vê há tempos: elas não voltam.
 */
function acrescentarContaDaPasta(db: DatabaseSync): void {
  acrescentarEsforco(db);
  db.exec(`${SCHEMA_CONTA_DA_PASTA} DELETE FROM projeto_contas;`);
}

/** Se a conta extra do Claude usa as pastas da .claude da pessoa (contas/atalhos.ts). As que já existem ficam sem: 0. */
function acrescentarClaudeDoUsuario(db: DatabaseSync): void {
  if (!temColuna(db, COLUNAS_CONTAS, 'compartilha_claude')) db.exec('ALTER TABLE contas ADD COLUMN compartilha_claude INTEGER NOT NULL DEFAULT 0');
}

const copiaAntesDaV6 = (arquivo: string): string => `${arquivo}.antes-da-v6.bak`;
function apagarCopia(arquivo: string): void {
  try { rmSync(copiaAntesDaV6(arquivo), { force: true }); } catch { /* presa por outro programa: tenta na próxima abertura */ }
}

/** Verdadeiro se a cópia ficou pronta. Sem espaço para ela, a migração segue: ela só acrescenta, e numa transação só. */
function copiarAntesDaV6(db: DatabaseSync, arquivo: string): boolean {
  apagarCopia(arquivo); // de uma migração que não terminou: o banco pode ter mudado desde então
  try {
    db.prepare('VACUUM INTO ?').run(copiaAntesDaV6(arquivo));
    return true;
  } catch {
    apagarCopia(arquivo); // pela metade, passaria por boa
    return false;
  }
}

const SQLITE_FULL = 13;
const faltouEspaco = (e: unknown): boolean => (e as { errcode?: unknown } | null)?.errcode === SQLITE_FULL;

/**
 * Uma transação para todas as migrações pendentes: ou tudo (incluindo o user_version) ou nada. Cada
 * passo pode rodar de novo sobre um schema parcial (ex.: criado por uma versão sem transação e
 * interrompido): CREATE com IF NOT EXISTS e coluna nova só se ainda não existir.
 */
function migrarDesde(db: DatabaseSync, versao: number): void {
  emTransacao(db, () => {
    if (versao < 1) criarTabelas(db);
    if (versao < 2) acrescentarNome(db);
    if (versao < 3) db.exec(SCHEMA_CHAT);
    if (versao < 4) acrescentarIa(db);
    if (versao < 5) acrescentarConversa(db);
    if (versao < 6) acrescentarContas(db);
    if (versao < 7) acrescentarContaDaPasta(db);
    if (versao < 8) db.exec(SCHEMA_CONTA_DO_CHAT);
    if (versao < 9) acrescentarClaudeDoUsuario(db);
    db.exec(`PRAGMA user_version = ${VERSAO_SCHEMA}`);
  });
}

/**
 * Antes de ir para a versão 6, o banco é copiado ao lado de `arquivo`. A abertura seguinte apaga a cópia: com ela, uma conversa
 * do Chat apagada pela pessoa continuaria no disco. Se a cópia tomou o espaço que faltou à migração, ela sai, e a migração tenta
 * mais uma vez: desfeita, o banco está como antes, e a cópia não faz falta.
 */
export function migrar(db: DatabaseSync, arquivo: string): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  const versao = Number(row.user_version);
  if (versao >= 6) apagarCopia(arquivo);
  if (versao >= VERSAO_SCHEMA) return;
  const copiou = versao >= 1 && versao < 6 && copiarAntesDaV6(db, arquivo);
  try {
    migrarDesde(db, versao);
  } catch (e) {
    if (!copiou || !faltouEspaco(e) || db.isTransaction) throw e;
    apagarCopia(arquivo);
    migrarDesde(db, versao);
  }
}
