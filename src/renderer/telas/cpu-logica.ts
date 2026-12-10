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

/** Guarda o lugar do segundo algarismo, depois do valor, que fica junto do nome: de 8% para 12% nada anda no rodapé. */
export const LUGAR = '\u2007';
const inteiro = (v: number): string => `${Math.round(v)}%`.padEnd(3, LUGAR);
const exato = (v: number): string => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

/** null: nada a mostrar (desligada, ou nenhum terminal rodando no projeto). */
export function textoCpu(terminais: readonly Pick<Aba, 'id' | 'tipo' | 'titulo' | 'estado'>[], e: EstadoCpu): TextoCpu | null {
  if (!e.ligada) return null;
  if (e.indisponivel) return { completa: INDISPONIVEL, soma: INDISPONIVEL, dica: COMO_TENTAR, leitor: `${INDISPONIVEL}. ${COMO_TENTAR}` };
  const vivos = terminais.filter((t) => aceitaEntrada(t.estado));
  if (vivos.length === 0) return null;
  /** undefined: nenhum deles foi medido ainda, o que não é 0%. */
  const somar = (ts: typeof vivos): number | undefined => {
    const valores = ts.map((t) => e.porTerminal[t.id]).filter((v) => v !== undefined);
    return valores.length === 0 ? undefined : Math.min(100, valores.reduce((a, b) => a + b, 0));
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
  return { completa: `CPU: ${porCli.join(' · ')}`, soma: `CPU ${inteiro(total)}`, ...detalhe };
}
