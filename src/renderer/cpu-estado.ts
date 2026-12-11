// Consumo de CPU e RAM: a opção gravada, a última medida e se a medição funciona. Um só para a página, porque "indisponível"
// chega uma vez e a tela de terminais é remontada a cada projeto. Uma falha aqui nunca chega a um terminal.
import type { Api, ComputadorMedido, MedidaCpu } from '../shared/api.ts';
import type { ConsumoMedido } from './componentes/medidor-logica.ts';
import type { EstadoCpu } from './telas/cpu-logica.ts';
import { aceitaEntrada } from './telas/terminais-logica.ts';

/** A caixa da barra de baixo (a única que existia antes). */
export const CHAVE_CPU = 'cpu.mostrar';
/** A caixa das pastas do menu; sem valor gravado, vale a de cima. */
export const CHAVE_PASTAS = 'cpu.pastas';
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
  /** O que a barra de baixo usa (`ligada`: a caixa dela). */
  estado(): EstadoCpu;
  /** O que o menu usa (`ligada`: a caixa das pastas): o mesmo, mais a RAM, a pasta de cada terminal vivo e o computador. */
  consumo(): ConsumoMedido;
  aoMudar(cb: () => void): () => void;
  /** Uma vez a cada carga da página: recarregar desliga a medição no main. */
  iniciar(): Promise<void>;
  /** A caixa da barra de baixo (a de antes): marca ou desmarca e grava; devolve o aviso se não gravou. */
  definir(ligada: boolean): Promise<string | null>;
  /** A caixa das pastas do menu, do mesmo jeito. */
  definirPastas(ligada: boolean): Promise<string | null>;
  /** Os valores ficaram velhos (a janela foi escondida). */
  esquecer(): void;
  /** Terminais que acabaram sem evento (a pasta deles saiu do app): saem da pasta na hora, como os que terminam. */
  esquecerTerminais(ids: readonly string[]): void;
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
  /** As duas caixas. `estado.ligada` é a da barra de baixo; mede-se com qualquer uma marcada. */
  let opcoes = { pastas: false, rodape: false };
  /** false: a das pastas veio da caixa de antes e ainda não foi gravada (grava ao mexer em qualquer uma). */
  let pastasGravada = true;
  let estado: EstadoCpu = { ligada: false, indisponivel: false, porTerminal: {} };
  let extras: Extras = SEM_EXTRAS;
  /** Pasta de cada terminal vivo, pela última medida: fica quando os números envelhecem e sai ao desligar. */
  let projetoDe: Record<string, number> = {};
  /**
   * A última medida trazia o computador (o main de hoje sempre traz). Sem números dele (ao abrir, ao ligar, com os velhos), a
   * barra de baixo fica na forma do Computador, com reticências; só uma medida sem ele a leva de volta à CPU por IA.
   */
  let comComputador = true;
  /** Terminais que terminaram: uma medida atrasada não os traz de volta (o id nunca é reaproveitado). */
  const encerrados = new Set<string>();
  let cancelar = (): void => {};
  let pedido = 0;
  const ouvintes = new Set<() => void>();
  const medindo = (): boolean => opcoes.pastas || opcoes.rodape;

  const avisar = (): void => { for (const cb of [...ouvintes]) { try { cb(); } catch (e) { reportError(e); } } };
  /** Terminais que acabaram: saem da pasta na hora, sem esperar a próxima medida. */
  const acabaram = (ids: readonly string[]): void => {
    for (const id of ids) encerrados.add(id);
    const resto = Object.fromEntries(Object.entries(projetoDe).filter(([id]) => !ids.includes(id)));
    if (Object.keys(resto).length === Object.keys(projetoDe).length) return;
    projetoDe = resto;
    avisar();
  };
  const mudar = (novo: Partial<EstadoCpu>, novosExtras: Extras = SEM_EXTRAS): void => {
    cancelar();
    cancelar = () => {};
    estado = { ...estado, porTerminal: {}, ...novo };
    extras = novosExtras;
    avisar();
  };
  /** Pede ao main para medir ou parar, conforme as caixas, e começa do zero. */
  const ligar = async (): Promise<void> => {
    const ligada = medindo();
    const este = ++pedido;
    projetoDe = {};
    mudar({ ligada: opcoes.rodape, indisponivel: false });
    let ok = false;
    try { ok = (await api().cpu.ligar(ligada)).ok; } catch { /* o main não respondeu */ }
    if (!ok && ligada && este === pedido) mudar({ indisponivel: true });
  };
  /**
   * Uma caixa mudou. A medição só recomeça quando liga ou para (nenhuma marcada), ou se estava indisponível: é o "desmarque e
   * marque para tentar de novo". Com a outra medindo, segue, e os números de agora não somem até a próxima medida.
   */
  const trocar = (qual: 'pastas' | 'rodape', marcada: boolean): void => {
    const antes = medindo();
    opcoes = { ...opcoes, [qual]: marcada };
    if (antes !== medindo() || estado.indisponivel) { void ligar(); return; }
    estado = { ...estado, ligada: opcoes.rodape };
    avisar();
  };
  const salvar = async (chave: string, valor: boolean): Promise<boolean> => {
    try { return (await api().config.salvar(chave, valor)).ok; } catch { return false; }
  };
  const gravar = async (chave: string, valor: boolean): Promise<string | null> => {
    let ok = await salvar(chave, valor);
    if (!pastasGravada) { pastasGravada = true; ok = (await salvar(CHAVE_PASTAS, opcoes.pastas)) && ok; }
    return ok ? null : FALHA_SALVAR;
  };

  return {
    estado: () => estado,
    consumo: () => ({
      ligada: opcoes.pastas, indisponivel: estado.indisponivel, cpu: estado.porTerminal, ram: extras.ram, projetoDe,
      computador: extras.computador ?? (medindo() && comComputador && !estado.indisponivel ? {} : null),
    }),
    aoMudar(cb) { ouvintes.add(cb); return () => { ouvintes.delete(cb); }; },
    async iniciar() {
      try {
        api().cpu.aoMedir((m) => {
          if (!medindo()) return; // já estava a caminho quando desligou
          if (!m.disponivel) { projetoDe = {}; mudar({ indisponivel: true }); return; }
          projetoDe = filtrar(m.projetoPorTerminal, Number.isInteger);
          for (const id of encerrados) delete projetoDe[id];
          const novos = extrasDe(m);
          comComputador = novos.computador !== null;
          mudar({ indisponivel: false, porTerminal: m.porTerminal }, novos);
          cancelar = agendar(() => { mudar({}); }, VALIDADE_MS);
        });
        api().aoEvento?.((e) => {
          if (e.tipo === 'terminal.estado' && !aceitaEntrada(e.estado)) acabaram([e.terminalId]);
        });
        const rodape = (await api().config.obter<unknown>(CHAVE_CPU, false)) === true;
        // Antes havia uma caixa só: quem a tinha marcada começa com as duas marcadas.
        const pastas = await api().config.obter<unknown>(CHAVE_PASTAS, null);
        pastasGravada = typeof pastas === 'boolean';
        opcoes = { rodape, pastas: typeof pastas === 'boolean' ? pastas : rodape };
        if (medindo()) void ligar();
      } catch (e) { reportError(e); }
    },
    async definir(ligada) {
      trocar('rodape', ligada);
      return gravar(CHAVE_CPU, ligada);
    },
    async definirPastas(ligada) {
      trocar('pastas', ligada);
      pastasGravada = true;
      return gravar(CHAVE_PASTAS, ligada);
    },
    esquecer() { if (medindo()) mudar({}); },
    esquecerTerminais: acabaram,
  };
}

export const cpu = criarCpu({
  api: () => window.api,
  agendar: (fn, ms) => { const t = setTimeout(fn, ms); return () => { clearTimeout(t); }; },
});
