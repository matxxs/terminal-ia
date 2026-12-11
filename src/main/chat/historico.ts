// Histórico do Chat no banco local: a única cópia das conversas (o Claude roda sem guardar a sessão).
import type { DatabaseSync } from 'node:sqlite';
import { MAX_TITULO_CONVERSA } from '../../shared/chat.ts';
import type { ConversaChat, MensagemChat } from '../../shared/chat.ts';
import { cortarNome, limparNome } from '../../shared/nome-terminal.ts';

/** Conversa como está no banco: se ela está respondendo, só o serviço sabe. */
export type ConversaReg = Omit<ConversaChat, 'respondendo'>;

export const SCHEMA_CHAT = `
  CREATE TABLE IF NOT EXISTS chat_conversas(
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    criada_em INTEGER NOT NULL,
    atualizada_em INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS chat_mensagens(
    ordem INTEGER PRIMARY KEY,
    id TEXT UNIQUE NOT NULL,
    conversa_id TEXT NOT NULL REFERENCES chat_conversas(id) ON DELETE CASCADE,
    papel TEXT NOT NULL,
    texto TEXT NOT NULL,
    estado TEXT NOT NULL,
    erro TEXT,
    criada_em INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_chat_mensagens_conversa ON chat_mensagens(conversa_id, ordem);`;

const COLUNAS_CONVERSA = 'c.id, c.titulo, c.criada_em AS criadaEm, c.atualizada_em AS atualizadaEm';
const conversaDaLinha = (r: ConversaReg): ConversaReg =>
  ({ id: r.id, titulo: r.titulo, criadaEm: Number(r.criadaEm), atualizadaEm: Number(r.atualizadaEm) });

/** Em milissegundos. */
const FATIA_BUSCA = 8;

/** Para comparar na busca: sem acento e sem diferença de maiúscula. */
function dobrar(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]+/g, '');
}

/** Primeira linha com algo visível, até 60 caracteres. */
export function tituloDaPergunta(pergunta: string): string {
  for (const linha of pergunta.split(/[\n\r\u0085\u2028\u2029]/)) {
    const nome = limparNome(linha);
    if (nome !== null) return cortarNome(nome, MAX_TITULO_CONVERSA);
  }
  return 'Conversa';
}

export class HistoricoChat {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private tudoOuNada(fn: () => void): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      fn();
      this.db.exec('COMMIT');
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* transação já desfeita */ }
      throw e;
    }
  }

  private inserir(m: MensagemChat): void {
    this.db
      .prepare('INSERT INTO chat_mensagens(id, conversa_id, papel, texto, estado, erro, criada_em, ia) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
      .run(m.id, m.conversaId, m.papel, m.texto, m.estado, m.erro, m.criadaEm, m.ia ?? null);
  }

  private marcarHora(conversaId: string, hora: number): void {
    this.db.prepare('UPDATE chat_conversas SET atualizada_em = ? WHERE id = ?').run(hora, conversaId);
  }

  /** Conversa nova com a primeira pergunta e a resposta, ainda vazia. */
  criar(c: ConversaReg, pergunta: MensagemChat, resposta: MensagemChat): void {
    this.tudoOuNada(() => {
      this.db
        .prepare('INSERT INTO chat_conversas(id, titulo, criada_em, atualizada_em) VALUES(?, ?, ?, ?)')
        .run(c.id, c.titulo, c.criadaEm, c.atualizadaEm);
      this.inserir(pergunta);
      this.inserir(resposta);
    });
  }

  acrescentar(pergunta: MensagemChat, resposta: MensagemChat): void {
    this.tudoOuNada(() => {
      this.inserir(pergunta);
      this.inserir(resposta);
      this.marcarHora(pergunta.conversaId, pergunta.criadaEm);
    });
  }

  /** A mesma resposta, de novo do começo. */
  refazer(resposta: MensagemChat): void {
    this.tudoOuNada(() => {
      this.gravarResposta(resposta);
      this.marcarHora(resposta.conversaId, resposta.criadaEm);
    });
  }

  /** Só atualiza: resposta de conversa apagada não volta. */
  gravarResposta(m: MensagemChat): void {
    this.db
      .prepare('UPDATE chat_mensagens SET texto = ?, estado = ?, erro = ?, criada_em = ?, ia = ? WHERE id = ?')
      .run(m.texto, m.estado, m.erro, m.criadaEm, m.ia ?? null, m.id);
  }

  listar(): ConversaReg[] {
    return (this.db.prepare(`SELECT ${COLUNAS_CONVERSA} FROM chat_conversas c ORDER BY c.atualizada_em DESC, c.rowid DESC`)
      .all() as unknown as ConversaReg[]).map(conversaDaLinha);
  }

  /**
   * Conversas com o texto no nome ou nas mensagens. Lê uma mensagem por vez e, a cada `fatia` ms, devolve a vez aos terminais e
   * à janela, que rodam neste mesmo processo; null quando `vale` diz que ninguém mais espera o resultado.
   * A comparação é aqui e não com LIKE, que só ignora maiúscula em ASCII, não ignora acento e trata % e _ como curinga.
   */
  async buscar(busca: string, vale: () => boolean, fatia: number = FATIA_BUSCA): Promise<ConversaReg[] | null> {
    const alvo = dobrar(busca.trim());
    if (alvo === '') return [];
    const achadas = new Set<string>();
    const proxima = this.db.prepare('SELECT ordem, texto FROM chat_mensagens WHERE conversa_id = ? AND ordem > ? ORDER BY ordem LIMIT 1');
    let parar = performance.now() + fatia;
    for (const c of this.listar()) {
      let achou = dobrar(c.titulo).includes(alvo);
      let ordem = -1;
      while (!achou) {
        const m = proxima.get(c.id, ordem) as { ordem: number; texto: string } | undefined;
        if (!m) break;
        ordem = m.ordem;
        achou = dobrar(m.texto).includes(alvo);
        if (performance.now() < parar) continue;
        await new Promise((r) => { setImmediate(r); });
        if (!vale()) return null;
        parar = performance.now() + fatia;
      }
      if (achou) achadas.add(c.id);
    }
    return this.listar().filter((c) => achadas.has(c.id)); // de novo: no meio pode ter mudado o nome, a ordem ou sumido alguma
  }

  obter(id: string): ConversaReg | null {
    const r = this.db.prepare(`SELECT ${COLUNAS_CONVERSA} FROM chat_conversas c WHERE c.id = ?`).get(id) as unknown as ConversaReg | undefined;
    return r ? conversaDaLinha(r) : null;
  }

  mensagens(conversaId: string): MensagemChat[] {
    const linhas = this.db
      .prepare(`SELECT id, conversa_id AS conversaId, papel, texto, estado, erro, criada_em AS criadaEm, ia
        FROM chat_mensagens WHERE conversa_id = ? ORDER BY ordem`)
      .all(conversaId) as unknown as (Omit<MensagemChat, 'ia'> & { ia: string | null })[];
    return linhas.map((m) => ({
      id: m.id, conversaId: m.conversaId, papel: m.papel, texto: m.texto, estado: m.estado, erro: m.erro, criadaEm: Number(m.criadaEm),
      // Nulo (o Claude, ou gravado pela versão 3) e o que esta versão não conhece ficam sem `ia`: valem o Claude.
      ...(m.papel === 'claude' && m.ia === 'codex' && { ia: m.ia }),
    }));
  }

  renomear(id: string, titulo: string): ConversaReg | null {
    this.db.prepare('UPDATE chat_conversas SET titulo = ? WHERE id = ?').run(titulo, id);
    return this.obter(id);
  }

  /** As mensagens saem junto (ON DELETE CASCADE). */
  apagar(id: string): void {
    this.db.prepare('DELETE FROM chat_conversas WHERE id = ?').run(id);
    // Com secure_delete (db.ts) o texto é zerado no arquivo; falta tirar do WAL as páginas antigas, que ainda o têm.
    try { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* sai no próximo checkpoint ou ao fechar o app */ }
  }

  /** Ao abrir o app: resposta que ficou no meio (app fechado à força, queda de energia) vira parada. */
  pararInterrompidas(): void {
    this.db.prepare("UPDATE chat_mensagens SET estado = 'parada' WHERE estado = 'escrevendo'").run();
  }
}
