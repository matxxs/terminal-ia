// As contas de cada IA, no banco local. Nada de login, e-mail ou plano entra aqui.
import type { DatabaseSync } from 'node:sqlite';
import { ehEsforco, IAS_DA_TELA, ID_CONTA_EXTRA, lerNomeDeConta, MAX_CONTAS, modeloValido, TAM_NOME_CONTA, temContas } from '../../shared/contas.ts';
import type { Conta, Esforco, IaComConta, IaDaTela } from '../../shared/contas.ts';
import { emTransacao } from '../transacao.ts';

/** Pode rodar de novo sobre uma migração interrompida. A coluna terminais.conta entra em migracao.ts. */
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

/** Pedido recusado: esta mensagem pode ir para a tela; a de um erro do banco, não. */
export class ContaRecusada extends Error {}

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

  /** Verdadeiro se saiu. A Principal nunca sai. As abas da conta que saiu não passam para a Principal (terminais.conta). */
  remover(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM contas WHERE id = ? AND id <> ia').run(id).changes) > 0;
  }
}
