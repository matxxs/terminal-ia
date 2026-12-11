// A opção "Salvar sozinho os arquivos editados" (Configurações › Parâmetros › Arquivos). Desmarcada por padrão: marcada, o
// arquivo é gravado um segundo depois que a pessoa para de digitar e ao trocar de aba, e a pergunta ao fechar não aparece.
import type { Api } from '../../shared/api.ts';

export const CHAVE_SALVAR_SOZINHO = 'arquivos.salvarSozinho';
/** Quanto esperar depois da última tecla. */
export const ESPERA_SALVAR_MS = 1000;
const FALHA = 'Não foi possível salvar a opção de salvar sozinho.';

export interface OpcaoSalvar {
  ligada(): boolean;
  /** Uma vez a cada carga da página. */
  iniciar(): Promise<void>;
  /** Grava; devolve o aviso se não gravou, e aí nada mudou. */
  definir(nova: boolean): Promise<string | null>;
}

export function criarOpcaoSalvar(config: () => Pick<Api['config'], 'obter' | 'salvar'>): OpcaoSalvar {
  let ligada = false;
  return {
    ligada: () => ligada,
    async iniciar() {
      try { ligada = (await config().obter<unknown>(CHAVE_SALVAR_SOZINHO, false)) === true; } catch { /* fica desmarcada */ }
    },
    async definir(nova) {
      try { if (!(await config().salvar(CHAVE_SALVAR_SOZINHO, nova)).ok) return FALHA; } catch { return FALHA; }
      ligada = nova;
      return null;
    },
  };
}

export const opcaoSalvar = criarOpcaoSalvar(() => window.api.config);
