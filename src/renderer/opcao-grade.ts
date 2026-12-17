// A opção "Dividir a tela entre os terminais do projeto" na página. Cada tela de projeto lê o valor ao montar e, depois, é avisada
// de cada mudança (aoMudar), também as guardadas: ir a Configurações não as desmonta (telas/lados.ts).
import type { Api } from '../shared/api.ts';
import { CHAVE_GRADE, gradeLigada } from '../shared/opcao-grade.ts';

const FALHA_SALVAR = 'Não foi possível salvar a opção de dividir a tela.';

export interface OpcaoGrade {
  /** O que está gravado (desligada até ler). */
  ligada(): boolean;
  /** Uma vez a cada carga da página. */
  iniciar(): Promise<void>;
  /** Grava; devolve o aviso se não gravou, e aí nada mudou. */
  definir(nova: boolean): Promise<string | null>;
  /** Chama `quem` a cada valor gravado; devolve a função que para de avisar. */
  aoMudar(quem: (ligada: boolean) => void): () => void;
}

export function criarOpcaoGrade(config: () => Pick<Api['config'], 'obter' | 'salvar'>): OpcaoGrade {
  let ligada = false;
  const ouvintes = new Set<(ligada: boolean) => void>();
  return {
    ligada: () => ligada,
    async iniciar() {
      try { ligada = gradeLigada(await config().obter<unknown>(CHAVE_GRADE, false)); } catch { /* fica desligada */ }
    },
    async definir(nova) {
      try { if (!(await config().salvar(CHAVE_GRADE, nova)).ok) return FALHA_SALVAR; } catch { return FALHA_SALVAR; }
      ligada = nova;
      for (const quem of [...ouvintes]) quem(nova);
      return null;
    },
    aoMudar(quem) {
      ouvintes.add(quem);
      return () => { ouvintes.delete(quem); };
    },
  };
}

export const opcaoGrade = criarOpcaoGrade(() => window.api.config);
