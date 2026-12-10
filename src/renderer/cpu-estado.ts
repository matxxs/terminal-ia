// Consumo de CPU: a opção gravada, a última medida e se a medição funciona. Um só para a página, porque "indisponível" chega
// uma vez e a tela de terminais é remontada a cada projeto. Uma falha aqui nunca chega a um terminal.
import type { Api } from '../shared/api.ts';
import type { EstadoCpu } from './telas/cpu-logica.ts';

export const CHAVE_CPU = 'cpu.mostrar';
/** Sem medida nova por este tempo (nada avisa que elas pararam), a última não vale mais. Elas vêm a cada 3 s, e uma leitura leva até 5 s. */
export const VALIDADE_MS = 10_000;
const FALHA_SALVAR = 'Não foi possível salvar a opção do consumo de CPU. Ela vale só até fechar o app.';

interface Opcoes {
  api: () => { config: Pick<Api['config'], 'obter' | 'salvar'>; cpu: Api['cpu'] };
  /** Devolve como cancelar. */
  agendar: (fn: () => void, ms: number) => () => void;
}

export interface Cpu {
  estado(): EstadoCpu;
  aoMudar(cb: () => void): () => void;
  /** Uma vez a cada carga da página: recarregar desliga a medição no main. */
  iniciar(): Promise<void>;
  /** Liga ou desliga e grava; devolve o aviso se não gravou. */
  definir(ligada: boolean): Promise<string | null>;
  /** Os valores ficaram velhos (a janela foi escondida). */
  esquecer(): void;
}

export function criarCpu({ api, agendar }: Opcoes): Cpu {
  let estado: EstadoCpu = { ligada: false, indisponivel: false, porTerminal: {} };
  let cancelar = (): void => {};
  let pedido = 0;
  const ouvintes = new Set<() => void>();

  const mudar = (novo: Partial<EstadoCpu>): void => {
    cancelar();
    cancelar = () => {};
    estado = { ...estado, porTerminal: {}, ...novo };
    for (const cb of [...ouvintes]) { try { cb(); } catch (e) { reportError(e); } }
  };
  const ligar = async (ligada: boolean): Promise<void> => {
    const este = ++pedido;
    mudar({ ligada, indisponivel: false });
    let ok = false;
    try { ok = (await api().cpu.ligar(ligada)).ok; } catch { /* o main não respondeu */ }
    if (!ok && ligada && este === pedido) mudar({ indisponivel: true });
  };

  return {
    estado: () => estado,
    aoMudar(cb) { ouvintes.add(cb); return () => { ouvintes.delete(cb); }; },
    async iniciar() {
      try {
        api().cpu.aoMedir((m) => {
          if (!estado.ligada) return; // já estava a caminho quando desligou
          if (!m.disponivel) { mudar({ indisponivel: true }); return; }
          mudar({ indisponivel: false, porTerminal: m.porTerminal });
          cancelar = agendar(() => { mudar({}); }, VALIDADE_MS);
        });
        if ((await api().config.obter<unknown>(CHAVE_CPU, false)) === true) void ligar(true);
      } catch (e) { reportError(e); }
    },
    async definir(ligada) {
      void ligar(ligada);
      try { return (await api().config.salvar(CHAVE_CPU, ligada)).ok ? null : FALHA_SALVAR; } catch { return FALHA_SALVAR; }
    },
    esquecer() { if (estado.ligada) mudar({}); },
  };
}

export const cpu = criarCpu({
  api: () => window.api,
  agendar: (fn, ms) => { const t = setTimeout(fn, ms); return () => { clearTimeout(t); }; },
});
