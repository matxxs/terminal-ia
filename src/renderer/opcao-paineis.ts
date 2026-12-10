// A opção "Abrir painéis dos subagentes do Claude" na página. Quem a aplica é o main, que lê do banco a cada Claude aberto: por
// isso só vale o que foi gravado.
import type { Api } from '../shared/api.ts';
import { CHAVE_PAINEIS, paineisLigados } from '../shared/opcao-paineis.ts';

const FALHA_SALVAR = 'Não foi possível salvar a opção dos painéis de subagente.';

export interface OpcaoPaineis {
  /** O que está gravado. */
  ligada(): boolean;
  /** Uma vez a cada carga da página. */
  iniciar(): Promise<void>;
  /** Grava; devolve o aviso se não gravou, e aí nada mudou. */
  definir(nova: boolean): Promise<string | null>;
}

export function criarOpcaoPaineis(config: () => Pick<Api['config'], 'obter' | 'salvar'>): OpcaoPaineis {
  let ligada = true;
  return {
    ligada: () => ligada,
    async iniciar() {
      try { ligada = paineisLigados(await config().obter<unknown>(CHAVE_PAINEIS, true)); } catch { /* fica ligada, como no main */ }
    },
    async definir(nova) {
      try { if (!(await config().salvar(CHAVE_PAINEIS, nova)).ok) return FALHA_SALVAR; } catch { return FALHA_SALVAR; }
      ligada = nova;
      return null;
    },
  };
}

export const opcaoPaineis = criarOpcaoPaineis(() => window.api.config);
