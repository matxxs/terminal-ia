// A opção "Codex sem histórico no terminal" na página. Quem a aplica é o main, que lê do banco a cada Codex aberto: por isso só
// vale o que foi gravado.
import type { Api } from '../shared/api.ts';
import { CHAVE_CODEX_TELA_CHEIA, CODEX_TELA_CHEIA_PADRAO, telaCheiaDe } from '../shared/opcao-codex.ts';

const FALHA_SALVAR = 'Não foi possível salvar a opção “Codex sem histórico no terminal”.';

export interface OpcaoCodex {
  /** O que está gravado. */
  telaCheia(): boolean;
  /** Uma vez a cada carga da página. */
  iniciar(): Promise<void>;
  /** Grava; devolve o aviso se não gravou, e aí nada mudou. */
  definir(nova: boolean): Promise<string | null>;
}

export function criarOpcaoCodex(config: () => Pick<Api['config'], 'obter' | 'salvar'>): OpcaoCodex {
  let cheia = CODEX_TELA_CHEIA_PADRAO;
  return {
    telaCheia: () => cheia,
    async iniciar() {
      try { cheia = telaCheiaDe(await config().obter<unknown>(CHAVE_CODEX_TELA_CHEIA, CODEX_TELA_CHEIA_PADRAO)); } catch { /* fica desligada, como no main */ }
    },
    async definir(nova) {
      try { if (!(await config().salvar(CHAVE_CODEX_TELA_CHEIA, nova)).ok) return FALHA_SALVAR; } catch { return FALHA_SALVAR; }
      cheia = nova;
      return null;
    },
  };
}

export const opcaoCodex = criarOpcaoCodex(() => window.api.config);
