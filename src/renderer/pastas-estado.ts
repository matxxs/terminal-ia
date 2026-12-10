// A ordem das pastas no menu e o grupo "PASTAS" aberto ou fechado: o que o app lembra. As regras estão em telas/pastas-logica.ts.
import type { Api } from '../shared/api.ts';
import { aplicarOrdem, CHAVE_GRUPO, CHAVE_ORDEM, lerGrupoAberto, lerOrdem, semPasta } from './telas/pastas-logica.ts';

const FALHA: Record<string, string> = {
  [CHAVE_ORDEM]: 'Não foi possível salvar a ordem das pastas. Ela vale só até fechar o app.',
  [CHAVE_GRUPO]: 'Não foi possível salvar se o grupo de pastas fica aberto ou fechado. Vale só até fechar o app.',
};

interface Opcoes { config: () => Pick<Api['config'], 'obter' | 'salvar'>; avisar: (texto: string) => void }
type ComId = { readonly id: number };

export interface Pastas {
  /** Uma vez a cada carga da página. */
  iniciar(): Promise<void>;
  /** A lista na ordem da pessoa; sem ordem gravada, como veio. */
  ordenar<T extends ComId>(lista: readonly T[]): T[];
  /** A lista já está na ordem nova: grava os ids dela. */
  gravarOrdem(lista: readonly ComId[]): void;
  /** Pasta removida do app: sai da ordem gravada. */
  esquecer(id: number): void;
  grupoAberto(): boolean;
  definirGrupoAberto(aberto: boolean): void;
}

export function criarPastas({ config, avisar }: Opcoes): Pastas {
  let ordem: number[] | null = null;
  let aberto = true;
  const avisou = new Set<string>(); // cada mudança grava: uma falha que continua não vira um aviso por mudança

  const salvar = async (chave: string, valor: unknown): Promise<void> => {
    let ok = false;
    try { ok = (await config().salvar(chave, valor)).ok; } catch { /* o main não respondeu */ }
    if (!ok && !avisou.has(chave)) avisar(FALHA[chave]!);
    if (ok) avisou.delete(chave); else avisou.add(chave);
  };
  const mudarOrdem = (nova: number[]): void => { ordem = nova; void salvar(CHAVE_ORDEM, nova); };

  return {
    async iniciar() {
      const ler = async (chave: string): Promise<unknown> => { try { return await config().obter<unknown>(chave, null); } catch { return null; } };
      ordem = lerOrdem(await ler(CHAVE_ORDEM));
      aberto = lerGrupoAberto(await ler(CHAVE_GRUPO));
    },
    ordenar: (lista) => aplicarOrdem(lista, ordem),
    gravarOrdem(lista) { mudarOrdem(lista.map((p) => p.id)); },
    esquecer(id) {
      const nova = semPasta(ordem, id);
      if (nova !== null && nova.length !== ordem?.length) mudarOrdem(nova);
    },
    grupoAberto: () => aberto,
    definirGrupoAberto(novo) {
      if (novo === aberto) return;
      aberto = novo;
      void salvar(CHAVE_GRUPO, novo);
    },
  };
}
