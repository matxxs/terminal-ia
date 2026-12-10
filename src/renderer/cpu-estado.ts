// Consumo de CPU e RAM: a opção gravada, a última medida e se a medição funciona. Um só para a página, porque "indisponível"
// chega uma vez e a tela de terminais é remontada a cada projeto. Uma falha aqui nunca chega a um terminal.
import type { Api, ComputadorMedido, MedidaCpu } from '../shared/api.ts';
import type { ConsumoMedido } from './componentes/medidor-logica.ts';
import type { EstadoCpu } from './telas/cpu-logica.ts';
import { aceitaEntrada } from './telas/terminais-logica.ts';

export const CHAVE_CPU = 'cpu.mostrar';
/** Sem medida nova por este tempo (nada avisa que elas pararam), a última não vale mais. Elas vêm a cada 3 s, e uma leitura leva até 5 s. */
export const VALIDADE_MS = 10_000;
const FALHA_SALVAR = 'Não foi possível salvar a opção do consumo de CPU. Ela vale só até fechar o app.';

interface Opcoes {
  /** `aoEvento`: para tirar da pasta, na hora, o terminal que terminou. */
  api: () => { config: Pick<Api['config'], 'obter' | 'salvar'>; cpu: Api['cpu']; aoEvento?: Api['aoEvento'] };
  /** Devolve como cancelar. */
  agendar: (fn: () => void, ms: number) => () => void;
}

export interface Cpu {
  /** O que o rodapé usa. */
  estado(): EstadoCpu;
  /** O que o menu usa: o mesmo, mais a RAM, a pasta de cada terminal vivo e o computador. */
  consumo(): ConsumoMedido;
  aoMudar(cb: () => void): () => void;
  /** Uma vez a cada carga da página: recarregar desliga a medição no main. */
  iniciar(): Promise<void>;
  /** Liga ou desliga e grava; devolve o aviso se não gravou. */
  definir(ligada: boolean): Promise<string | null>;
  /** Os valores ficaram velhos (a janela foi escondida). */
  esquecer(): void;
}

interface Extras { ram: Record<string, number>; computador: ComputadorMedido | null }
const SEM_EXTRAS: Extras = { ram: {}, computador: null };
const numero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const filtrar = (o: Record<string, number> | undefined, ok: (v: number) => boolean): Record<string, number> =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => numero(v) && ok(v)));

function extrasDe(m: Extract<MedidaCpu, { disponivel: true }>): Extras {
  const k = m.computador;
  const computador: ComputadorMedido = {};
  if (numero(k?.cpu) && k.cpu >= 0) computador.cpu = k.cpu;
  if (numero(k?.ramUsada) && k.ramUsada >= 0) computador.ramUsada = k.ramUsada;
  if (numero(k?.ramTotal) && k.ramTotal > 0) computador.ramTotal = k.ramTotal;
  return { ram: filtrar(m.ramPorTerminal, (v) => v >= 0), computador: Object.keys(computador).length > 0 ? computador : null };
}

export function criarCpu({ api, agendar }: Opcoes): Cpu {
  let estado: EstadoCpu = { ligada: false, indisponivel: false, porTerminal: {} };
  let extras: Extras = SEM_EXTRAS;
  /** Pasta de cada terminal vivo, pela última medida: fica quando os números envelhecem e sai ao desligar. */
  let projetoDe: Record<string, number> = {};
  /** Terminais que terminaram: uma medida atrasada não os traz de volta (o id nunca é reaproveitado). */
  const encerrados = new Set<string>();
  let cancelar = (): void => {};
  let pedido = 0;
  const ouvintes = new Set<() => void>();

  const avisar = (): void => { for (const cb of [...ouvintes]) { try { cb(); } catch (e) { reportError(e); } } };
  const mudar = (novo: Partial<EstadoCpu>, novosExtras: Extras = SEM_EXTRAS): void => {
    cancelar();
    cancelar = () => {};
    estado = { ...estado, porTerminal: {}, ...novo };
    extras = novosExtras;
    avisar();
  };
  const ligar = async (ligada: boolean): Promise<void> => {
    const este = ++pedido;
    projetoDe = {};
    mudar({ ligada, indisponivel: false });
    let ok = false;
    try { ok = (await api().cpu.ligar(ligada)).ok; } catch { /* o main não respondeu */ }
    if (!ok && ligada && este === pedido) mudar({ indisponivel: true });
  };

  return {
    estado: () => estado,
    consumo: () => ({ ligada: estado.ligada, indisponivel: estado.indisponivel, cpu: estado.porTerminal, ram: extras.ram, projetoDe, computador: extras.computador }),
    aoMudar(cb) { ouvintes.add(cb); return () => { ouvintes.delete(cb); }; },
    async iniciar() {
      try {
        api().cpu.aoMedir((m) => {
          if (!estado.ligada) return; // já estava a caminho quando desligou
          if (!m.disponivel) { projetoDe = {}; mudar({ indisponivel: true }); return; }
          projetoDe = filtrar(m.projetoPorTerminal, Number.isInteger);
          for (const id of encerrados) delete projetoDe[id];
          mudar({ indisponivel: false, porTerminal: m.porTerminal }, extrasDe(m));
          cancelar = agendar(() => { mudar({}); }, VALIDADE_MS);
        });
        api().aoEvento?.((e) => {
          if (e.tipo !== 'terminal.estado' || aceitaEntrada(e.estado)) return;
          encerrados.add(e.terminalId);
          if (!Object.hasOwn(projetoDe, e.terminalId)) return;
          const { [e.terminalId]: _saiu, ...resto } = projetoDe;
          projetoDe = resto;
          avisar();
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
