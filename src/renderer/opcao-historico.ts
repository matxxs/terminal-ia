// O parâmetro "Linhas guardadas por terminal" na página. Cada terminal lê o valor ao montar e, depois, é avisado de cada mudança
// (aoMudar), também os das telas de projeto guardadas: assim o que se salva em Parâmetros vale na hora para os já abertos.
import type { Api } from '../shared/api.ts';
import { CHAVE_HISTORICO, HISTORICO_PADRAO, historicoDe } from '../shared/opcao-historico.ts';

const FALHA_SALVAR = 'Não foi possível salvar as linhas guardadas por terminal.';

export interface OpcaoHistorico {
  /** O que está gravado (10.000 até ler). */
  linhas(): number;
  /** Uma vez a cada carga da página. */
  iniciar(): Promise<void>;
  /** Grava; devolve o aviso se não gravou, e aí nada mudou. */
  definir(novas: number): Promise<string | null>;
  /** Chama `quem` a cada valor gravado; devolve a função que para de avisar. */
  aoMudar(quem: (linhas: number) => void): () => void;
}

export function criarOpcaoHistorico(config: () => Pick<Api['config'], 'obter' | 'salvar'>): OpcaoHistorico {
  let linhas = HISTORICO_PADRAO;
  const ouvintes = new Set<(linhas: number) => void>();
  return {
    linhas: () => linhas,
    async iniciar() {
      try { linhas = historicoDe(await config().obter<unknown>(CHAVE_HISTORICO, HISTORICO_PADRAO)); } catch { /* fica 10.000, como no main */ }
    },
    async definir(novas) {
      try { if (!(await config().salvar(CHAVE_HISTORICO, novas)).ok) return FALHA_SALVAR; } catch { return FALHA_SALVAR; }
      linhas = novas;
      for (const quem of [...ouvintes]) quem(novas);
      return null;
    },
    aoMudar(quem) {
      ouvintes.add(quem);
      return () => { ouvintes.delete(quem); };
    },
  };
}

export const opcaoHistorico = criarOpcaoHistorico(() => window.api.config);
