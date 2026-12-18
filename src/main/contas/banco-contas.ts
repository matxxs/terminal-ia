// As contas de cada IA, a escolhida em cada pasta e a do Chat, no banco local. Nada de login, e-mail ou plano entra aqui.
import type { DatabaseSync } from 'node:sqlite';
import { ehEsforco, ehExtraDoClaude, ehPrincipal, IAS_DA_TELA, ID_CONTA_EXTRA, lerNomeDeConta, MAX_CONTAS, modeloValido, TAM_NOME_CONTA, temContas } from '../../shared/contas.ts';
import type { Conta, ContaDaPasta, ContasDoChat, Esforco, IaComConta, IaDaTela } from '../../shared/contas.ts';
import { emTransacao } from '../transacao.ts';

/** Pode rodar de novo sobre uma migração interrompida. As colunas terminais.conta e contas.compartilha_claude entram em migracao.ts. */
export const SCHEMA_CONTAS = `
  CREATE TABLE IF NOT EXISTS contas(
    id TEXT PRIMARY KEY,
    ia TEXT NOT NULL,
    nome TEXT NOT NULL,
    modelo TEXT,
    esforco TEXT,
    ordem INTEGER NOT NULL);
  INSERT OR IGNORE INTO contas(id, ia, nome, modelo, ordem) VALUES
    ('claude', 'claude', 'Principal', NULL, 0), ('codex', 'codex', 'Principal', NULL, 0),
    ('gemini', 'gemini', 'Principal', NULL, 0), ('opencode', 'opencode', 'Principal', NULL, 0);`;

/**
 * A conta de cada pasta em cada IA; sem linha, a Principal. A pasta ou a conta que sai do app leva a escolha junto: a pasta volta à
 * Principal. Pode rodar de novo sobre uma migração interrompida.
 */
export const SCHEMA_CONTA_DA_PASTA = `
  CREATE TABLE IF NOT EXISTS projeto_contas(
    projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
    ia TEXT NOT NULL,
    conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
    PRIMARY KEY(projeto_id, ia));`;

/** A conta do Chat em cada IA; sem linha, a Principal. A conta que sai do app leva a escolha junto. Pode rodar de novo. */
export const SCHEMA_CONTA_DO_CHAT = `
  CREATE TABLE IF NOT EXISTS chat_contas(
    ia TEXT PRIMARY KEY,
    conta_id TEXT NOT NULL REFERENCES contas(id) ON DELETE CASCADE);`;

/** Pedido recusado: esta mensagem pode ir para a tela; a de um erro do banco, não. */
export class ContaRecusada extends Error {}
export const SO_EXTRA_DO_CLAUDE = 'Esta opção é só das contas extras do Claude.';

interface Linha { id: string; ia: IaDaTela; nome: string; modelo: unknown; esforco: unknown }
/** Modelo ou esforço gravado por fora do app e fora do formato vale como nenhum: eles vão como argumentos da CLI. */
const contaDaLinha = (l: Linha): Conta =>
  ({ id: l.id, ia: l.ia, nome: l.nome, modelo: modeloValido(l.modelo) ? l.modelo : null, esforco: ehEsforco(l.esforco) ? l.esforco : null });
const igualar = (nome: string): string => nome.toLocaleLowerCase('pt-BR');

function nomeOuRecusa(bruto: unknown): string {
  const nome = lerNomeDeConta(bruto);
  if (nome === null) throw new ContaRecusada(`Use um nome de 1 a ${TAM_NOME_CONTA} caracteres.`);
  return nome;
}

export class BancoContas {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private recusarRepetido(ia: IaDaTela, nome: string, menosId: string): void {
    if (this.listar().some((c) => c.ia === ia && c.id !== menosId && igualar(c.nome) === igualar(nome))) {
      throw new ContaRecusada('Já existe uma conta com esse nome.');
    }
  }

  /** As IAs na ordem da tela; em cada uma, a Principal primeiro. */
  listar(): Conta[] {
    const linhas = this.db.prepare('SELECT id, ia, nome, modelo, esforco FROM contas ORDER BY id <> ia, ordem, rowid').all() as unknown as Linha[];
    return IAS_DA_TELA.flatMap((ia) => linhas.filter((l) => l.ia === ia).map(contaDaLinha));
  }

  obter(id: string): Conta | null {
    const l = this.db.prepare('SELECT id, ia, nome, modelo, esforco FROM contas WHERE id = ?').get(id) as unknown as Linha | undefined;
    return l ? contaDaLinha(l) : null;
  }

  /** Lança ContaRecusada: id ou IA que não valem, nome inválido ou repetido, ou a IA já com MAX_CONTAS. */
  criar(r: { id: string; ia: IaComConta; nome: string }): Conta {
    if (!temContas(r.ia) || !ID_CONTA_EXTRA.test(r.id)) throw new ContaRecusada('Conta inválida.');
    const nome = nomeOuRecusa(r.nome);
    return emTransacao(this.db, () => {
      if (this.listar().filter((c) => c.ia === r.ia).length >= MAX_CONTAS) throw new ContaRecusada(`Cada IA pode ter até ${MAX_CONTAS} contas.`);
      this.recusarRepetido(r.ia, nome, r.id);
      this.db
        .prepare('INSERT INTO contas(id, ia, nome, modelo, ordem) VALUES(?, ?, ?, NULL, (SELECT COALESCE(MAX(ordem), 0) + 1 FROM contas WHERE ia = ?))')
        .run(r.id, r.ia, nome, r.ia);
      return { id: r.id, ia: r.ia, nome, modelo: null, esforco: null };
    });
  }

  /** Null: a conta não existe. Nome inválido ou repetido: lança ContaRecusada. */
  renomear(id: string, bruto: string): Conta | null {
    const nome = nomeOuRecusa(bruto);
    return emTransacao(this.db, () => {
      const conta = this.obter(id);
      if (!conta) return null;
      this.recusarRepetido(conta.ia, nome, id);
      this.db.prepare('UPDATE contas SET nome = ? WHERE id = ?').run(nome, id);
      return { ...conta, nome };
    });
  }

  /**
   * `modelo` null: o padrão da IA. `aceitos`: os níveis de esforço dele; o da conta que não está entre eles volta ao padrão da IA.
   * Null: a conta não existe. Fora do formato: lança ContaRecusada.
   */
  definirModelo(id: string, modelo: string | null, aceitos: readonly Esforco[]): Conta | null {
    if (modelo !== null && !modeloValido(modelo)) throw new ContaRecusada('Modelo inválido.');
    return emTransacao(this.db, () => {
      const conta = this.obter(id);
      if (!conta) return null;
      const esforco = conta.esforco !== null && aceitos.includes(conta.esforco) ? conta.esforco : null;
      this.db.prepare('UPDATE contas SET modelo = ?, esforco = ? WHERE id = ?').run(modelo, esforco, id);
      return { ...conta, modelo, esforco };
    });
  }

  /** `esforco` null: o padrão da IA. Null: a conta não existe. Não é um nível: lança ContaRecusada. */
  definirEsforco(id: string, esforco: Esforco | null): Conta | null {
    if (esforco !== null && !ehEsforco(esforco)) throw new ContaRecusada('Nível de esforço inválido.');
    this.db.prepare('UPDATE contas SET esforco = ? WHERE id = ?').run(esforco, id);
    return this.obter(id);
  }

  /** Se esta conta usa as pastas agents, skills e commands da .claude da pessoa. Só a conta extra do Claude pode; as outras, não. */
  usaClaudeDoUsuario(id: string): boolean {
    const l = this.db.prepare('SELECT id, ia, compartilha_claude AS usa FROM contas WHERE id = ?').get(id) as { id: string; ia: IaDaTela; usa: unknown } | undefined;
    return l !== undefined && ehExtraDoClaude(l) && Number(l.usa) === 1;
  }

  /** Devolve a escolha gravada. Null: a conta não existe. A Principal e as outras IAs: lança ContaRecusada. */
  definirClaudeDoUsuario(id: string, usar: boolean): boolean | null {
    const conta = this.obter(id);
    if (!conta) return null;
    if (!ehExtraDoClaude(conta)) throw new ContaRecusada(SO_EXTRA_DO_CLAUDE);
    this.db.prepare('UPDATE contas SET compartilha_claude = ? WHERE id = ?').run(usar ? 1 : 0, id);
    return usar;
  }

  /**
   * Verdadeiro se saiu. A Principal nunca sai. As pastas e o Chat que a usavam voltam à Principal (projeto_contas, chat_contas); as
   * abas dela, não (terminais.conta).
   */
  remover(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM contas WHERE id = ? AND id <> ia').run(id).changes) > 0;
  }

  /** As pastas que não usam a Principal. Uma linha gravada por fora, numa IA sem contas, não conta. */
  dasPastas(): ContaDaPasta[] {
    const linhas = this.db.prepare('SELECT projeto_id AS projetoId, ia, conta_id AS conta FROM projeto_contas ORDER BY projeto_id, ia').all() as unknown as ContaDaPasta[];
    return linhas.filter((l) => temContas(l.ia)).map((l) => ({ projetoId: Number(l.projetoId), ia: l.ia, conta: l.conta }));
  }

  /** O id da conta em que os terminais novos da pasta abrem nesta IA; sem escolha, o da Principal. */
  doProjeto(projetoId: number, ia: IaComConta): string {
    const l = this.db.prepare('SELECT conta_id AS conta FROM projeto_contas WHERE projeto_id = ? AND ia = ?').get(projetoId, ia) as { conta: string } | undefined;
    return l?.conta ?? ia;
  }

  /** Escolher a Principal apaga a escolha. Falso, sem mudar nada: conta que não existe ou de outra IA, ou pasta que não existe. */
  definirDoProjeto(projetoId: number, ia: IaComConta, contaId: string): boolean {
    return emTransacao(this.db, () => {
      const conta = this.obter(contaId);
      if (!conta || conta.ia !== ia || !this.db.prepare('SELECT 1 FROM projetos WHERE id = ?').get(projetoId)) return false;
      if (ehPrincipal(conta)) {
        this.db.prepare('DELETE FROM projeto_contas WHERE projeto_id = ? AND ia = ?').run(projetoId, ia);
        return true;
      }
      this.db
        .prepare('INSERT INTO projeto_contas(projeto_id, ia, conta_id) VALUES(?, ?, ?) ON CONFLICT(projeto_id, ia) DO UPDATE SET conta_id = excluded.conta_id')
        .run(projetoId, ia, contaId);
      return true;
    });
  }

  /** O id da conta em que o Chat abre nesta IA; sem escolha, o da Principal. */
  doChat(ia: IaComConta): string {
    const l = this.db.prepare('SELECT conta_id AS conta FROM chat_contas WHERE ia = ?').get(ia) as { conta: string } | undefined;
    return l?.conta ?? ia;
  }

  dosChats(): ContasDoChat {
    return { claude: this.doChat('claude'), codex: this.doChat('codex') };
  }

  /** Escolher a Principal apaga a escolha. Falso, sem mudar nada: conta que não existe ou de outra IA. */
  definirDoChat(ia: IaComConta, contaId: string): boolean {
    return emTransacao(this.db, () => {
      const conta = this.obter(contaId);
      if (!conta || conta.ia !== ia) return false;
      if (ehPrincipal(conta)) this.db.prepare('DELETE FROM chat_contas WHERE ia = ?').run(ia);
      else this.db.prepare('INSERT INTO chat_contas(ia, conta_id) VALUES(?, ?) ON CONFLICT(ia) DO UPDATE SET conta_id = excluded.conta_id').run(ia, contaId);
      return true;
    });
  }
}
