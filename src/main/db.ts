import { DatabaseSync } from 'node:sqlite';
import type { Evento, TipoCli } from '../shared/eventos.ts';
import { eventoValido } from '../shared/eventos.ts';
import { conversaValida, podeRetomar } from '../shared/retomada.ts';
import { HistoricoChat, SCHEMA_CHAT } from './chat/historico.ts';

export interface Projeto { id: number; caminho: string; nome: string; ultimoUso: number }
/** `titulo` guarda o número ("3 · Claude Code"); `nome` é o da conversa do Claude ou o digitado (null: o da CLI). */
export interface TerminalReg { id: string; projetoId: number; tipo: TipoCli; titulo: string; criadoEm: number; nome: string | null }

export const VERSAO_SCHEMA = 5;

function nomeDaPasta(caminho: string): string {
  const partes = caminho.split(/[\\/]/).filter((p) => p.length > 0);
  return partes[partes.length - 1] ?? caminho;
}

const COLUNAS_TERMINAL = 'id, projeto_id AS projetoId, tipo, titulo, criado_em AS criadoEm, nome';
function terminalDaLinha(r: TerminalReg): TerminalReg {
  return {
    id: r.id, projetoId: Number(r.projetoId), tipo: r.tipo, titulo: r.titulo, criadoEm: Number(r.criadoEm), nome: r.nome ?? null,
  };
}

export class Banco {
  private db: DatabaseSync;
  readonly chat: HistoricoChat;

  constructor(caminho: string) {
    this.db = new DatabaseSync(caminho);
    try {
      // WAL + synchronous NORMAL: seguro contra corrupção, sem fsync a cada evento gravado.
      this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
      this.db.exec('PRAGMA secure_delete = ON'); // conversa apagada do Chat não fica nos bytes livres do arquivo
      this.migrar();
      this.chat = new HistoricoChat(this.db);
    } catch (e) {
      try { this.db.close(); } catch { /* já fechado */ }
      throw e;
    }
  }

  /**
   * Uma transação para todas as migrações pendentes: ou tudo (incluindo o user_version) ou nada. Cada
   * passo pode rodar de novo sobre um schema parcial (ex.: criado por uma versão sem transação e
   * interrompido): CREATE com IF NOT EXISTS e coluna nova só se ainda não existir.
   */
  private migrar(): void {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    const versao = Number(row.user_version);
    if (versao >= VERSAO_SCHEMA) return;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (versao < 1) {
        this.db.exec(`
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
      if (versao < 2) {
        // Nome dado pelo usuário a cada terminal (null: o nome da CLI).
        const colunas = this.db.prepare('PRAGMA table_info(terminais)').all() as { name: string }[];
        if (!colunas.some((c) => c.name === 'nome')) this.db.exec('ALTER TABLE terminais ADD COLUMN nome TEXT');
      }
      if (versao < 3) this.db.exec(SCHEMA_CHAT);
      if (versao < 4) {
        // Quem respondeu no Chat (null: o Claude). Só coluna nova: o código da versão 3 não sabe dela e continua lendo e gravando.
        const colunas = this.db.prepare('PRAGMA table_info(chat_mensagens)').all() as { name: string }[];
        if (!colunas.some((c) => c.name === 'ia')) this.db.exec('ALTER TABLE chat_mensagens ADD COLUMN ia TEXT');
      }
      if (versao < 5) {
        // Código da conversa da IA de cada aba (src/shared/retomada.ts). Null: a aba não volta ao reabrir o app.
        const colunas = this.db.prepare('PRAGMA table_info(terminais)').all() as { name: string }[];
        if (!colunas.some((c) => c.name === 'conversa')) this.db.exec('ALTER TABLE terminais ADD COLUMN conversa TEXT');
      }
      this.db.exec(`PRAGMA user_version = ${VERSAO_SCHEMA}`);
      this.db.exec('COMMIT');
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* transação já desfeita */ }
      throw e;
    }
  }

  obterConfig<T>(chave: string, padrao: T): T {
    const r = this.db.prepare('SELECT valor FROM config WHERE chave = ?').get(chave) as { valor: string } | undefined;
    if (!r) return padrao;
    try {
      return JSON.parse(r.valor) as T;
    } catch {
      return padrao;
    }
  }

  salvarConfig(chave: string, valor: unknown): void {
    this.db
      .prepare('INSERT INTO config(chave, valor) VALUES(?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
      .run(chave, JSON.stringify(valor));
  }

  adicionarProjeto(caminho: string, agora: number = Date.now()): Projeto {
    this.db
      .prepare(
        'INSERT INTO projetos(caminho, nome, ultimo_uso) VALUES(?, ?, ?) ON CONFLICT(caminho) DO UPDATE SET ultimo_uso = excluded.ultimo_uso',
      )
      .run(caminho, nomeDaPasta(caminho), agora);
    const r = this.db
      .prepare('SELECT id, caminho, nome, ultimo_uso AS ultimoUso FROM projetos WHERE caminho = ?')
      .get(caminho) as unknown as Projeto;
    return { id: Number(r.id), caminho: r.caminho, nome: r.nome, ultimoUso: Number(r.ultimoUso) };
  }

  /** Pasta com nome e último uso dados (a importação do 0.1); a que já existe fica como está. Verdadeiro se entrou. */
  inserirProjetoSeNovo(caminho: string, nome: string, ultimoUso: number): boolean {
    const r = this.db
      .prepare('INSERT INTO projetos(caminho, nome, ultimo_uso) VALUES(?, ?, ?) ON CONFLICT(caminho) DO NOTHING')
      .run(caminho, nome, ultimoUso);
    return Number(r.changes) > 0;
  }

  /** Tudo o que `fn` grava, ou nada se ela lançar. */
  emTransacao<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* transação já desfeita */ }
      throw e;
    }
  }

  listarProjetos(): Projeto[] {
    const rows = this.db
      .prepare('SELECT id, caminho, nome, ultimo_uso AS ultimoUso FROM projetos ORDER BY ultimo_uso DESC, id DESC')
      .all() as unknown as Projeto[];
    return rows.map((r) => ({ id: Number(r.id), caminho: r.caminho, nome: r.nome, ultimoUso: Number(r.ultimoUso) }));
  }

  removerProjeto(id: number): void {
    this.db.prepare('DELETE FROM projetos WHERE id = ?').run(id);
  }

  criarTerminal(
    r: { id: string; projetoId: number; tipo: TipoCli; titulo: string },
    agora: number = Date.now(),
  ): TerminalReg {
    this.db
      .prepare('INSERT INTO terminais(id, projeto_id, tipo, titulo, criado_em) VALUES(?, ?, ?, ?, ?)')
      .run(r.id, r.projetoId, r.tipo, r.titulo, agora);
    return { id: r.id, projetoId: r.projetoId, tipo: r.tipo, titulo: r.titulo, criadoEm: agora, nome: null };
  }

  listarTerminais(projetoId: number): TerminalReg[] {
    const rows = this.db
      .prepare(`SELECT ${COLUNAS_TERMINAL} FROM terminais WHERE projeto_id = ? ORDER BY criado_em, rowid`)
      .all(projetoId) as unknown as TerminalReg[];
    return rows.map(terminalDaLinha);
  }

  /** Nome do terminal (null volta ao nome da CLI); devolve o registro atualizado ou null se ele não existe. */
  renomearTerminal(id: string, nome: string | null): TerminalReg | null {
    this.db.prepare('UPDATE terminais SET nome = ? WHERE id = ?').run(nome, id);
    return this.obterTerminal(id);
  }

  obterTerminal(id: string): TerminalReg | null {
    const r = this.db.prepare(`SELECT ${COLUNAS_TERMINAL} FROM terminais WHERE id = ?`).get(id) as unknown as TerminalReg | undefined;
    return r ? terminalDaLinha(r) : null;
  }

  removerTerminal(id: string): void {
    this.db.prepare('DELETE FROM terminais WHERE id = ?').run(id);
  }

  /** Código da conversa da IA desta aba; null apaga. Fora do formato, não grava. Verdadeiro se a aba existe e foi gravada. */
  gravarConversa(id: string, conversa: string | null): boolean {
    if (conversa !== null && !conversaValida(conversa)) return false;
    const r = this.db.prepare('UPDATE terminais SET conversa = ? WHERE id = ?').run(conversa, id);
    return Number(r.changes) > 0;
  }

  /** Só o main lê: nunca vai para a tela. Valor fora do formato (gravado por fora do app) vale como nenhum. */
  obterConversa(id: string): string | null {
    const r = this.db.prepare('SELECT conversa FROM terminais WHERE id = ?').get(id) as { conversa: unknown } | undefined;
    return r !== undefined && conversaValida(r.conversa) ? r.conversa : null;
  }

  /**
   * Ao abrir o app, antes de a tela listar as abas: só ficam as de IA que retomam conversa (TIPOS_COM_CONVERSA) e têm uma
   * guardada. Terminais comuns, Codex, as outras CLIs e abas sem conversa saem, com os eventos delas. Devolve quantas saíram.
   */
  limparAoAbrir(): number {
    return this.emTransacao(() => {
      const linhas = this.db.prepare('SELECT id, tipo, conversa FROM terminais').all() as { id: string; tipo: string; conversa: unknown }[];
      const apagar = this.db.prepare('DELETE FROM terminais WHERE id = ?');
      let n = 0;
      for (const l of linhas) {
        if (podeRetomar(l.tipo) && conversaValida(l.conversa)) continue;
        apagar.run(l.id);
        n++;
      }
      return n;
    });
  }

  /**
   * "Começar uma nova": a aba ganha outro id, no mesmo lugar (mesmo rowid, desempate de criado_em; projeto, tipo, título e
   * criado_em iguais), sem conversa e sem nome: o nome vem da conversa do Claude (nome-claude.ts) e a nova não herda o da
   * velha. O id novo deixa para trás o processo antigo e a fila de ganchos dele. Null se a antiga não existe.
   */
  substituirTerminal(antigo: string, novo: string): TerminalReg | null {
    return this.emTransacao(() => {
      const t = this.obterTerminal(antigo);
      if (!t) return null;
      const { rowid } = this.db.prepare('SELECT rowid FROM terminais WHERE id = ?').get(antigo) as { rowid: number | bigint };
      this.db.prepare('DELETE FROM terminais WHERE id = ?').run(antigo);
      this.db
        .prepare('INSERT INTO terminais(rowid, id, projeto_id, tipo, titulo, criado_em) VALUES(?, ?, ?, ?, ?, ?)')
        .run(rowid, novo, t.projetoId, t.tipo, t.titulo, t.criadoEm);
      return { ...t, id: novo, nome: null };
    });
  }

  gravarEvento(e: Evento): void {
    const { tipo, terminalId, ts, ...resto } = e;
    this.db
      .prepare('INSERT INTO eventos(ts, terminal_id, tipo, payload_json) VALUES(?, ?, ?, ?)')
      .run(ts, terminalId, tipo, JSON.stringify(resto));
  }

  listarEventos(terminalId: string, limite: number = 500): Evento[] {
    const rows = this.db
      .prepare(
        'SELECT ts, terminal_id AS terminalId, tipo, payload_json AS payload FROM eventos WHERE terminal_id = ? ORDER BY ts, id LIMIT ?',
      )
      .all(terminalId, limite) as unknown as { ts: number; terminalId: string; tipo: string; payload: string }[];
    const saida: Evento[] = [];
    for (const r of rows) {
      try {
        const e: unknown = { ...JSON.parse(r.payload), tipo: r.tipo, terminalId: r.terminalId, ts: Number(r.ts) };
        if (eventoValido(e)) saida.push(e);
      } catch {
        // linha corrompida: descarta
      }
    }
    return saida;
  }

  /** Configuração efetiva desta conexão (diagnóstico e testes). */
  pragmas(): { journalMode: string; synchronous: number; foreignKeys: number } {
    const ler = (p: string): unknown => Object.values(this.db.prepare(`PRAGMA ${p}`).get() as Record<string, unknown>)[0];
    return { journalMode: String(ler('journal_mode')), synchronous: Number(ler('synchronous')), foreignKeys: Number(ler('foreign_keys')) };
  }

  fechar(): void {
    this.db.close();
  }
}
