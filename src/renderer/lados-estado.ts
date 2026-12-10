// Os projetos à vista nesta página e o que o app lembra deles. As regras estão em telas/lados-logica.ts.
import type { Api } from '../shared/api.ts';
import { CHAVE_LADO_A_LADO, CHAVE_LADOS, lerVista, valorLados, type Vista } from './telas/lados-logica.ts';

const FALHA_SALVAR = 'Não foi possível salvar os projetos lado a lado. Eles valem só até fechar o app.';

interface Opcoes { config: () => Pick<Api['config'], 'obter' | 'salvar'>; avisar: (texto: string) => void }

export interface Lados {
  vista(): Vista;
  /** Uma vez a cada carga da página, com a lista de projetos e a contagem de terminais já lidas. */
  iniciar(projetos: readonly { id: number }[], contagem: Readonly<Record<number, number>>): Promise<void>;
  /** `jaGravar` false: a divisória ainda está na mão; quem chama grava ao soltar. */
  mudar(nova: Vista, jaGravar?: boolean): void;
  gravar(): void;
}

export function criarLados({ config, avisar }: Opcoes): Lados {
  let vista: Vista = lerVista(false, null, [], {});
  let avisou = false; // cada clique grava: uma falha que continua não vira um aviso por clique

  const salvar = async (chave: string, valor: unknown): Promise<void> => {
    let ok = false;
    try { ok = (await config().salvar(chave, valor)).ok; } catch { /* o main não respondeu */ }
    if (!ok && !avisou) avisar(FALHA_SALVAR);
    avisou = !ok;
  };
  const gravar = (): void => { if (vista.ligada) void salvar(CHAVE_LADOS, valorLados(vista)); };

  return {
    vista: () => vista,
    async iniciar(projetos, contagem) {
      const ler = async (chave: string): Promise<unknown> => { try { return await config().obter<unknown>(chave, null); } catch { return null; } };
      vista = lerVista(await ler(CHAVE_LADO_A_LADO), await ler(CHAVE_LADOS), projetos, contagem);
    },
    mudar(nova, jaGravar = true) {
      if (nova === vista) return;
      const trocouOpcao = nova.ligada !== vista.ligada;
      vista = nova;
      if (trocouOpcao) void salvar(CHAVE_LADO_A_LADO, nova.ligada);
      if (jaGravar) gravar();
    },
    gravar,
  };
}
