// O que é preciso para abrir um terminal numa conta: junta o banco e a pasta dela. Conta que não existe mais nunca vira a Principal.
import type { Resp } from '../../shared/api.ts';
import { contaExtra, type Esforco } from '../../shared/contas.ts';
import type { TipoCli } from '../../shared/eventos.ts';
import type { Banco } from '../db.ts';
import { garantirPasta, pastaDaConta } from './pasta.ts';

/** `pasta` null: a Principal, que abre como sempre. `modelo` e `esforco` null: o padrão da IA. */
export interface Lancamento { pasta: string | null; modelo: string | null; esforco: Esforco | null }
export interface ServicoContas {
  /** `contaId` null: a Principal. */
  lancamento(tipo: TipoCli, contaId: string | null): Resp<Lancamento>;
  /** A pasta da conta em que este terminal abriu; null: a Principal. Lança se a conta gravada não vale. */
  pastaDoTerminal(terminalId: string): string | null;
}

/** `raiz`: a pasta de dados do app. */
export function criarServicoContas(banco: Pick<Banco, 'contas' | 'obterTerminal'>, raiz: string): ServicoContas {
  return {
    lancamento(tipo, contaId) {
      const extra = contaExtra(tipo, contaId);
      const conta = banco.contas.obter(extra ?? tipo); // o terminal comum não tem linha na tabela: abre sem nada
      if (extra === null) return { ok: true, dados: { pasta: null, modelo: conta?.modelo ?? null, esforco: conta?.esforco ?? null } };
      if (!conta || conta.ia !== tipo) return { ok: false, erro: 'Esta conta não existe mais.' };
      try {
        return { ok: true, dados: { pasta: garantirPasta(raiz, conta), modelo: conta.modelo, esforco: conta.esforco } };
      } catch {
        return { ok: false, erro: 'Não foi possível preparar a pasta desta conta.' };
      }
    },
    pastaDoTerminal(terminalId) {
      const t = banco.obterTerminal(terminalId);
      if (!t || t.tipo === 'comum') return null;
      const extra = contaExtra(t.tipo, t.conta);
      return extra === null ? null : pastaDaConta(raiz, { id: extra, ia: t.tipo });
    },
  };
}
