// Regras do medidor de consumo de cada pasta no menu e da linha "Computador" (puro, sem DOM): níveis, arredondamento, formato
// do Brasil, soma por pasta e o que aparece quando um valor falta ou envelheceu. Testado em test/medidor-logica.test.ts.
import type { ComputadorMedido } from '../../shared/api.ts';
import { somarCpu } from '../telas/cpu-logica.ts';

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
  /** O número no meio do medidor: "62%", ou "…" sem valor. */
  numero: string;
  /** Quanto do medidor fica cheio, de 0 a 1 (o mesmo número, arredondado). */
  cheio: number;
  nivel: Nivel | null;
  /** Embaixo do nome: "RAM 3,4 GB". */
  ram: string;
  nivelRam: Nivel | null;
  /** O que o leitor de tela ouve depois do nome da pasta e dos terminais. */
  leitor: string;
  /** Detalhe (dica do mouse e do foco): o total e cada terminal da pasta. */
  dica: string[];
}

const NOME_CPU: Record<Nivel, string> = { normal: 'normal', atencao: 'atenção', alto: 'alto' };
const NOME_RAM: Record<Nivel, string> = { normal: 'normal', atencao: 'atenção', alto: 'alta' };
const MEDINDO = 'medindo…';
const MB = 1024 * 1024;
const GB = 1024 * MB;
const numero = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const umaCasa = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });

export const nivelCpu = (mostrado: number): Nivel => (mostrado >= CPU_ALTO ? 'alto' : mostrado >= CPU_ATENCAO ? 'atencao' : 'normal');

export function nivelRam(bytes: number, total: number | undefined): Nivel {
  if (!numero(total) || total <= 0) return 'normal';
  const parte = bytes / total;
  return parte >= RAM_ALTO ? 'alto' : parte >= RAM_ATENCAO ? 'atencao' : 'normal';
}

const pct = (v: number): string => `${Math.round(v)}%`;

/** "620 MB" (até 999 MB), "3,4 GB", "128 GB" (a partir de 100 GB). Unidades de 1024, como no Gerenciador de Tarefas. */
export function textoRam(bytes: number): string {
  if (!numero(bytes) || bytes < 0) return '…';
  const mb = Math.round(bytes / MB);
  if (mb < 1000) return `${mb} MB`;
  const gb = bytes / GB;
  return Math.round(gb * 10) / 10 < 100 ? `${umaCasa.format(gb)} GB` : `${Math.round(gb)} GB`;
}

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
  const ram = p.ram === undefined ? `RAM ${MEDINDO}` : `RAM ${textoRam(p.ram)}`;
  const comNivelRam = (separador: (n: string) => string): string =>
    (nivelR && nivelR !== 'normal' ? separador(NOME_RAM[nivelR]) : '');
  const leitorCpu = mostrado === undefined || !nivel ? 'CPU medindo' : `CPU ${mostrado}%, ${NOME_CPU[nivel]}`;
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
    : `CPU ${mostrado}% (${NOME_CPU[nivel]}) · ${p.ram === undefined ? `RAM ${MEDINDO}` : `RAM ${textoRam(p.ram)}${comNivelRam((n) => ` (${n})`)}`}`;
  return {
    numero: mostrado === undefined ? '…' : `${mostrado}%`,
    cheio: mostrado === undefined ? 0 : Math.min(100, mostrado) / 100,
    nivel, ram, nivelRam: nivelR, leitor: `${leitorCpu}. ${leitorRam}`, dica: [resumo, ...cada],
  };
}

/** Em duas linhas (rótulo em cima, valor embaixo): "Computador: CPU 100% · RAM 100%" não cabe numa só na barra aberta. */
export interface LinhaComputador { rotulo: string; valor: string; leitor: string; dica: string }

/**
 * A linha do fim da lista de pastas. null: não aparece (opção desligada, nenhum terminal vivo, ou medição indisponível:
 * esta o rodapé já avisa, com o jeito de tentar de novo, e o menu fica como o de hoje).
 */
export function linhaComputador(c: ConsumoMedido): LinhaComputador | null {
  if (!c.ligada || c.indisponivel) return null;
  if (Object.keys(c.projetoDe).length === 0) return null;
  const k = c.computador;
  const cpu = numero(k?.cpu) ? pct(k.cpu) : undefined;
  const temRam = numero(k?.ramUsada) && numero(k?.ramTotal) && k.ramTotal > 0;
  const ram = temRam ? pct((100 * k!.ramUsada!) / k!.ramTotal!) : undefined;
  const dica = 'Todos os programas do computador.' + (temRam ? ` Memória em uso: ${textoRam(k!.ramUsada!)} de ${textoRam(k!.ramTotal!)}` : '');
  if (cpu === undefined && ram === undefined) return { rotulo: 'Computador', valor: MEDINDO, leitor: 'Computador inteiro: medindo', dica };
  return {
    rotulo: 'Computador',
    valor: `CPU ${cpu ?? '…'} · RAM ${ram ?? '…'}`,
    leitor: `Computador inteiro: CPU ${cpu ?? 'medindo'}, RAM ${ram ?? 'medindo'}`,
    dica,
  };
}
