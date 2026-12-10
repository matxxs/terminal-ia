// Regras da faixa de consumo de cada pasta no menu (puro, sem DOM): níveis, arredondamento, formato do Brasil, soma por
// pasta e o que aparece quando um valor falta ou envelheceu. Testado em test/medidor-logica.test.ts.
import type { ComputadorMedido } from '../../shared/api.ts';
import { somarCpu, textoRam } from '../telas/cpu-logica.ts';

export { textoRam };

export type Nivel = 'normal' | 'atencao' | 'alto';

/** Percentual do computador inteiro (no número mostrado) a partir do qual a CPU de uma pasta é atenção e alto. */
export const CPU_ATENCAO = 30;
export const CPU_ALTO = 60;
/** Parte da memória do computador a partir da qual a RAM de uma pasta é atenção e alta. */
export const RAM_ATENCAO = 0.25;
export const RAM_ALTO = 0.5;

/** O que o estado da medição sabe (cpu-estado.ts). Valores velhos já saíram de `cpu`, `ram` e `computador`. */
export interface ConsumoMedido {
  ligada: boolean;
  indisponivel: boolean;
  /** CPU de cada terminal, 0 a 100, com uma casa. */
  cpu: Readonly<Record<string, number>>;
  /** Memória privada em uso de cada terminal, em bytes. */
  ram: Readonly<Record<string, number>>;
  /** A pasta de cada terminal vivo. Fica quando os valores envelhecem: a linha do menu não muda de altura à toa. */
  projetoDe: Readonly<Record<string, number>>;
  computador: ComputadorMedido | null;
}

export interface Pasta {
  ids: string[];
  /** Soma da CPU (até 100); undefined se nenhum terminal da pasta tem valor. */
  cpu: number | undefined;
  /** Soma da RAM em bytes; undefined se nenhum tem valor. */
  ram: number | undefined;
}

export interface Medidor {
  /** O número no meio da faixa: "62%", ou "…" sem valor. */
  numero: string;
  /** Quanto da faixa fica cheio, de 0 a 1 (o mesmo número, arredondado). */
  cheio: number;
  nivel: Nivel | null;
  /** O que o leitor de tela ouve depois do nome da pasta e dos terminais (a RAM só aparece aqui e no detalhe). */
  leitor: string;
  /** Detalhe (dica do mouse e do foco): o total, com a RAM, e cada terminal da pasta. */
  dica: string[];
}

const NOME_NIVEL: Record<Nivel, string> = { normal: 'normal', atencao: 'atenção', alto: 'alto' };
const MEDINDO = 'medindo…';
const numero = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export const nivelCpu = (mostrado: number): Nivel => (mostrado >= CPU_ALTO ? 'alto' : mostrado >= CPU_ATENCAO ? 'atencao' : 'normal');

export function nivelRam(bytes: number, total: number | undefined): Nivel {
  if (!numero(total) || total <= 0) return 'normal';
  const parte = bytes / total;
  return parte >= RAM_ALTO ? 'alto' : parte >= RAM_ATENCAO ? 'atencao' : 'normal';
}

const pct = (v: number): string => `${Math.round(v)}%`;

/** Cada pasta com terminal vivo, na ordem em que os terminais aparecem na medida. */
export function pastasComConsumo(c: ConsumoMedido): Map<number, Pasta> {
  const ids = new Map<number, string[]>();
  for (const [id, projeto] of Object.entries(c.projetoDe)) {
    const lista = ids.get(projeto);
    if (lista) lista.push(id); else ids.set(projeto, [id]);
  }
  const pastas = new Map<number, Pasta>();
  for (const [projeto, lista] of ids) {
    const cpus = lista.map((id) => c.cpu[id]).filter(numero);
    const rams = lista.map((id) => c.ram[id]).filter(numero);
    pastas.set(projeto, {
      ids: lista,
      cpu: cpus.length === 0 ? undefined : somarCpu(cpus),
      ram: rams.length === 0 ? undefined : rams.reduce((a, b) => a + b, 0),
    });
  }
  return pastas;
}

/**
 * O medidor de uma pasta; null se ela não tem terminal vivo (a linha fica como hoje). `titulos`: nome de cada terminal, na ordem
 * das abas; quem não está lá (acabou de abrir) entra no fim como "Terminal".
 */
export function medidorDaPasta(c: ConsumoMedido, projeto: number, titulos: ReadonlyMap<string, string>): Medidor | null {
  const p = c.ligada && !c.indisponivel ? pastasComConsumo(c).get(projeto) : undefined;
  if (!p) return null;
  const total = c.computador?.ramTotal;
  const mostrado = p.cpu === undefined ? undefined : Math.round(p.cpu);
  const nivel = mostrado === undefined ? null : nivelCpu(mostrado);
  const nivelR = p.ram === undefined ? null : nivelRam(p.ram, total);
  const comNivelRam = (separador: (n: string) => string): string =>
    (nivelR && nivelR !== 'normal' ? separador(NOME_NIVEL[nivelR]) : '');
  const leitorCpu = mostrado === undefined || !nivel ? 'CPU medindo' : `CPU ${mostrado}%, ${NOME_NIVEL[nivel]}`;
  const leitorRam = p.ram === undefined ? 'RAM medindo' : `RAM ${textoRam(p.ram)}${comNivelRam((n) => `, ${n}`)}`;
  const ordem = [...[...titulos.keys()].filter((id) => p.ids.includes(id)), ...p.ids.filter((id) => !titulos.has(id))];
  const cada = ordem.map((id) => {
    const cpu = c.cpu[id];
    const r = c.ram[id];
    const valores = numero(cpu) ? `${pct(cpu)}${numero(r) ? ` · ${textoRam(r)}` : ''}` : MEDINDO;
    return `${titulos.get(id) ?? 'Terminal'}: ${valores}`;
  });
  const resumo = mostrado === undefined || !nivel
    ? 'Medindo o consumo…'
    : `CPU ${mostrado}% (${NOME_NIVEL[nivel]}) · ${p.ram === undefined ? `RAM ${MEDINDO}` : `RAM ${textoRam(p.ram)}${comNivelRam((n) => ` (${n})`)}`}`;
  return {
    numero: mostrado === undefined ? '…' : `${mostrado}%`,
    cheio: mostrado === undefined ? 0 : Math.min(100, mostrado) / 100,
    nivel, leitor: `${leitorCpu}. ${leitorRam}`, dica: [resumo, ...cada],
  };
}
