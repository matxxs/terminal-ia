// Textos do consumo de CPU no rodapé da tela de terminais. Lógica pura.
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
  /** Por CLI: "CPU: Claude Code 8% · Codex 4%". */
  completa: string;
  /** A soma de tudo, para o rodapé estreito: "CPU 12%". */
  soma: string;
  /** Cada terminal, pelo nome. */
  dica: string;
  leitor: string;
}

const MEDINDO = 'medindo…';
const INDISPONIVEL = 'CPU indisponível';
const COMO_TENTAR = 'Para tentar de novo, desmarque e marque a opção em Configurações.';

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

/** null: nada a mostrar (desligada, ou nenhum terminal rodando no projeto). */
export function textoCpu(terminais: readonly Pick<Aba, 'id' | 'tipo' | 'titulo' | 'estado'>[], e: EstadoCpu): TextoCpu | null {
  if (!e.ligada) return null;
  if (e.indisponivel) return { completa: INDISPONIVEL, soma: INDISPONIVEL, dica: COMO_TENTAR, leitor: `${INDISPONIVEL}. ${COMO_TENTAR}` };
  const vivos = terminais.filter((t) => aceitaEntrada(t.estado));
  if (vivos.length === 0) return null;
  /** undefined: nenhum deles foi medido ainda, o que não é 0%. */
  const somar = (ts: typeof vivos): number | undefined => {
    const valores = ts.map((t) => e.porTerminal[t.id]).filter((v) => v !== undefined);
    return valores.length === 0 ? undefined : somarCpu(valores);
  };
  const cada = vivos.map((t) => { const v = e.porTerminal[t.id]; return `${t.titulo}: ${v === undefined ? MEDINDO : exato(v)}`; });
  const detalhe = { dica: cada.join('\n'), leitor: `CPU: ${cada.join('; ')}` };
  const total = somar(vivos);
  if (total === undefined) return { completa: `CPU: ${MEDINDO}`, soma: `CPU: ${MEDINDO}`, ...detalhe };
  const porCli = TIPOS_CLI.flatMap((tipo) => {
    const dela = vivos.filter((t) => t.tipo === tipo);
    if (dela.length === 0) return [];
    const v = somar(dela);
    return [`${ROTULO_CLI[tipo]} ${v === undefined ? MEDINDO : inteiro(v)}`];
  });
  return { completa: comLugares(`CPU: ${porCli.join(' · ')}`), soma: comLugares(`CPU ${inteiro(total)}`), ...detalhe };
}
