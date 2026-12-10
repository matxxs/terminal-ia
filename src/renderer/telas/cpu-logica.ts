// Textos do consumo no rodapé da tela de terminais (o computador e a CPU por IA do projeto). Lógica pura.
import { TIPOS_CLI } from '../../shared/eventos.ts';
import { ROTULO_CLI } from '../../shared/nome-terminal.ts';
import type { Aba } from './abas-logica.ts';
import { aceitaEntrada } from './terminais-logica.ts';

export interface EstadoCpu {
  ligada: boolean;
  /** A medição não funciona neste computador. */
  indisponivel: boolean;
  /** Última medida, 0 a 100; sem o terminal que ainda não foi medido. */
  porTerminal: Readonly<Record<string, number>>;
}

export interface TextoCpu {
  /** "Computador: CPU 71% · RAM 84%"; sem o computador na medida, por CLI: "CPU: Claude Code 8% · Codex 4%". */
  completa: string;
  /** Para o rodapé estreito: "CPU 71% · RAM 84%"; sem o computador, a soma do projeto: "CPU 12%". */
  soma: string;
  /** Com o computador: a CPU do projeto, por CLI, e cada terminal; sem ele, cada terminal, pelo nome. */
  dica: string;
  leitor: string;
  /** A CPU por IA está só na dica: o texto precisa receber o foco do teclado para mostrá-la. */
  foco: boolean;
}

/** CPU e RAM do computador inteiro, como vêm na medida (cpu-estado.ts já tirou o que não é número). */
export interface Computador { cpu?: number; ramUsada?: number; ramTotal?: number }

const MEDINDO = 'medindo…';
const INDISPONIVEL = 'CPU indisponível';
const COMO_TENTAR = 'Para tentar de novo, desmarque e marque uma das opções de consumo em Configurações.';

/**
 * O lugar de um algarismo. Vai antes do texto, que fica encostado à direita, um para cada valor de um algarismo só: de 8%
 * para 12%, o espaço que a CPU ocupa no rodapé não muda.
 */
export const LUGAR = '\u2007';
const inteiro = (v: number): string => `${Math.round(v)}%`;
const comLugares = (texto: string): string => LUGAR.repeat(texto.match(/ \d%/g)?.length ?? 0) + texto;
const exato = (v: number): string => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/**
 * Soma de percentuais de CPU, até 100. Em décimos inteiros (os valores chegam com uma casa): o resultado não depende da ordem,
 * e a pasta no menu (componentes/medidor-logica.ts) mostra o mesmo número que este rodapé.
 */
export const somarCpu = (valores: readonly number[]): number =>
  Math.min(100, valores.reduce((a, v) => a + Math.round(v * 10), 0) / 10);

const valido = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const MB = 1024 * 1024;
const umaCasa = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });

/** "620 MB" (até 999 MB), "3,4 GB", "128 GB" (a partir de 100 GB). Unidades de 1024, como no Gerenciador de Tarefas. */
export function textoRam(bytes: number): string {
  if (!valido(bytes)) return '…';
  const mb = Math.round(bytes / MB);
  if (mb < 1000) return `${mb} MB`;
  const gb = bytes / (1024 * MB);
  return Math.round(gb * 10) / 10 < 100 ? `${umaCasa.format(gb)} GB` : `${Math.round(gb)} GB`;
}

/**
 * null: nada a mostrar (desligada, ou nenhum terminal rodando no projeto). Com `computador`, à direita fica o computador
 * inteiro e a CPU por IA do projeto vai para a dica; vazio (`{}`) é o computador ainda sendo medido, com reticências. Só com
 * `computador` null (a medida não o traz) a CPU por IA fica à vista, como antes.
 */
export function textoCpu(
  terminais: readonly Pick<Aba, 'id' | 'tipo' | 'titulo' | 'estado'>[], e: EstadoCpu, computador: Computador | null = null,
): TextoCpu | null {
  if (!e.ligada) return null;
  if (e.indisponivel) return { completa: INDISPONIVEL, soma: INDISPONIVEL, dica: COMO_TENTAR, leitor: `${INDISPONIVEL}. ${COMO_TENTAR}`, foco: false };
  const vivos = terminais.filter((t) => aceitaEntrada(t.estado));
  if (vivos.length === 0) return null;
  /** undefined: nenhum deles foi medido ainda, o que não é 0%. */
  const somar = (ts: typeof vivos): number | undefined => {
    const valores = ts.map((t) => e.porTerminal[t.id]).filter((v) => v !== undefined);
    return valores.length === 0 ? undefined : somarCpu(valores);
  };
  const cada = vivos.map((t) => { const v = e.porTerminal[t.id]; return `${t.titulo}: ${v === undefined ? MEDINDO : exato(v)}`; });
  const total = somar(vivos);
  const porCli = total === undefined ? [] : TIPOS_CLI.flatMap((tipo) => {
    const dela = vivos.filter((t) => t.tipo === tipo);
    if (dela.length === 0) return [];
    const v = somar(dela);
    return [`${ROTULO_CLI[tipo]} ${v === undefined ? MEDINDO : inteiro(v)}`];
  });
  const k = computador;
  const temRam = valido(k?.ramUsada) && valido(k?.ramTotal) && k.ramTotal > 0;
  if (k) {
    const cpu = valido(k.cpu) ? inteiro(k.cpu) : undefined;
    const ram = temRam ? inteiro((100 * k.ramUsada!) / k.ramTotal!) : undefined;
    const memoria = temRam ? `${textoRam(k.ramUsada!)} de ${textoRam(k.ramTotal!)}` : undefined;
    const doProjeto = total === undefined ? MEDINDO : `${inteiro(total)} (${porCli.join(' · ')})`;
    return {
      completa: comLugares(`Computador: CPU ${cpu ?? '…'} · RAM ${ram ?? '…'}`),
      soma: comLugares(`CPU ${cpu ?? '…'} · RAM ${ram ?? '…'}`),
      dica: [
        `Computador inteiro: CPU ${cpu ?? MEDINDO} · memória ${memoria === undefined ? MEDINDO : `em uso ${memoria}`}`,
        `CPU neste projeto: ${doProjeto}`, ...cada,
      ].join('\n'),
      leitor: `Computador inteiro: CPU ${cpu ?? MEDINDO}, RAM ${ram === undefined ? MEDINDO : `${ram}, ${memoria}`}. `
        + `CPU neste projeto: ${total === undefined ? MEDINDO : inteiro(total)}; ${cada.join('; ')}`,
      foco: true,
    };
  }
  const detalhe = { dica: cada.join('\n'), leitor: `CPU: ${cada.join('; ')}`, foco: false };
  if (total === undefined) return { completa: `CPU: ${MEDINDO}`, soma: `CPU: ${MEDINDO}`, ...detalhe };
  return { completa: comLugares(`CPU: ${porCli.join(' · ')}`), soma: comLugares(`CPU ${inteiro(total)}`), ...detalhe };
}
