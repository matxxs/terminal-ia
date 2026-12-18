// O que é preciso para abrir um terminal numa conta: junta o banco e a pasta dela. Conta que não existe mais nunca vira a Principal.
import type { Resp } from '../../shared/api.ts';
import { contaExtra, ehExtraDoClaude, type Conta, type Esforco } from '../../shared/contas.ts';
import type { TipoCli } from '../../shared/eventos.ts';
import type { Banco } from '../db.ts';
import { ligarAtalhos } from './atalhos.ts';
import { garantirPasta, pastaDaConta } from './pasta.ts';

/** `pasta` null: a Principal, que abre como sempre. `modelo` e `esforco` null: o padrão da IA. */
export interface Lancamento { pasta: string | null; modelo: string | null; esforco: Esforco | null }
export interface ServicoContas {
  /** `contaId` null: a Principal. */
  lancamento(tipo: TipoCli, contaId: string | null): Resp<Lancamento>;
  /** A pasta da conta em que este terminal abriu; null: a Principal. Lança se a conta gravada não vale. */
  pastaDoTerminal(terminalId: string): string | null;
  /**
   * Na conta extra do Claude que usa a .claude da pessoa, cria os atalhos que faltam (a pasta agents da pessoa pode ter nascido depois).
   * Nunca lança: o que falhar vai para o registro, e o terminal, o Chat ou a leitura da situação abrem do mesmo jeito.
   */
  prepararClaude(conta: Pick<Conta, 'id' | 'ia'>): void;
}
/** Os atalhos das contas extras do Claude para a .claude da pessoa (atalhos.ts). */
export interface AtalhosDasContas {
  /** A .claude da pessoa, a que a Principal usa. Pode lançar (o sistema não diz qual é a pasta da pessoa). */
  origem(): string;
  log(mensagem: string): void;
}

const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** `raiz`: a pasta de dados do app. Sem `atalhos`, nenhuma conta ganha atalho. */
export function criarServicoContas(banco: Pick<Banco, 'contas' | 'obterTerminal'>, raiz: string, atalhos?: AtalhosDasContas): ServicoContas {
  function prepararClaude(conta: Pick<Conta, 'id' | 'ia'>): void {
    if (!atalhos || !ehExtraDoClaude(conta)) return;
    try {
      if (!banco.contas.usaClaudeDoUsuario(conta.id)) return;
      const pasta = garantirPasta(raiz, conta)!;
      for (const f of ligarAtalhos(atalhos.origem(), pasta)) {
        if (f.resultado === 'erro') atalhos.log(`não deu para ligar ${f.item} na conta ${conta.id}: ${f.mensagem}`);
      }
    } catch (e) {
      atalhos.log(`não deu para preparar os atalhos da conta ${conta.id}: ${mensagemDe(e)}`);
    }
  }
  return {
    lancamento(tipo, contaId) {
      const extra = contaExtra(tipo, contaId);
      const conta = banco.contas.obter(extra ?? tipo); // o terminal comum não tem linha na tabela: abre sem nada
      if (extra === null) return { ok: true, dados: { pasta: null, modelo: conta?.modelo ?? null, esforco: conta?.esforco ?? null } };
      if (!conta || conta.ia !== tipo) return { ok: false, erro: 'Esta conta não existe mais.' };
      let pasta: string | null;
      try {
        pasta = garantirPasta(raiz, conta);
      } catch {
        return { ok: false, erro: 'Não foi possível preparar a pasta desta conta.' };
      }
      prepararClaude(conta);
      return { ok: true, dados: { pasta, modelo: conta.modelo, esforco: conta.esforco } };
    },
    pastaDoTerminal(terminalId) {
      const t = banco.obterTerminal(terminalId);
      if (!t || t.tipo === 'comum') return null;
      const extra = contaExtra(t.tipo, t.conta);
      return extra === null ? null : pastaDaConta(raiz, { id: extra, ia: t.tipo });
    },
    prepararClaude,
  };
}
