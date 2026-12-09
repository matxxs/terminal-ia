// Lógica pura (sem DOM) da tela de terminais: testada em test/terminais-logica.test.ts.
import type { CliInfo } from '../../shared/api.ts';
import type { EstadoTerminal, Evento, TipoCli } from '../../shared/eventos.ts';
import { eventoValido } from '../../shared/eventos.ts';
import { modeloClis } from './boas-vindas-modelo.ts';

export const NOME_CLI: Record<TipoCli, string> = {
  claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', opencode: 'OpenCode', comum: 'Terminal comum',
};

export interface Transicao { id: string; anterior: EstadoTerminal | null; novo: EstadoTerminal }

/**
 * Último estado conhecido de cada terminal. Guarda também ids que ainda não têm cartão
 * (o evento pode chegar antes da resposta de terminal:criar ou antes de a tela montar).
 */
export function criarRegistroEstados() {
  const mapa = new Map<string, EstadoTerminal>();
  return {
    aplicar(e: Evento): Transicao | null {
      if (!eventoValido(e) || e.tipo !== 'terminal.estado') return null;
      const anterior = mapa.get(e.terminalId) ?? null;
      if (anterior === e.estado) return null;
      mapa.set(e.terminalId, e.estado);
      return { id: e.terminalId, anterior, novo: e.estado };
    },
    obter(id: string): EstadoTerminal | null { return mapa.get(id) ?? null; },
    esquecer(id: string): void { mapa.delete(id); },
  };
}
export type RegistroEstados = ReturnType<typeof criarRegistroEstados>;

/**
 * Pedaços de saída que chegaram enquanto `reproduzir` estava pendente. O main manda os dados e a
 * resposta pelo mesmo canal, em ordem: o que chegou antes da resposta já está no fim da reprodução.
 * Descarta o maior prefixo dos pendentes cuja concatenação é sufixo da reprodução e devolve o resto,
 * em ordem (se a ordem não valer, nada se perde).
 */
export function aposReproducao(reproducao: string, pendentes: string[]): string[] {
  for (let k = pendentes.length; k > 0; k--) {
    if (reproducao.endsWith(pendentes.slice(0, k).join(''))) return pendentes.slice(k);
  }
  return pendentes.slice();
}

export function contarEmExecucao(estados: (EstadoTerminal | null)[]): number {
  return estados.filter((e) => e === 'ocupado' || e === 'pergunta').length;
}

export function textoRodape(c: { total: number; emExecucao: number; recolhidos: number; projeto: string }): string {
  if (c.total === 0) return `Nenhum terminal em ${c.projeto}`;
  const terminais = `${c.total} ${c.total === 1 ? 'terminal' : 'terminais'} em ${c.projeto}`;
  const recolhidos = `${c.recolhidos} ${c.recolhidos === 1 ? 'recolhido' : 'recolhidos'}`;
  return `${terminais} · ${c.emExecucao} em execução · ${recolhidos}`;
}

/** Aviso falado (região polite) quando um terminal passa a pedir resposta ou não consegue iniciar. */
export function anuncioDeTransicao(titulo: string, anterior: EstadoTerminal | null, novo: EstadoTerminal): string | null {
  if (anterior === novo) return null;
  if (novo === 'pergunta') return `${titulo} precisa da sua resposta`;
  if (novo === 'indisponivel') return `Não foi possível iniciar ${titulo}.`;
  return null;
}

/** Explicação mostrada no cartão quando o terminal não roda mais (o xterm ficaria em branco ou parado). */
export function notaDoEstado(e: EstadoTerminal | null): string | null {
  if (e === 'indisponivel') {
    return 'Não foi possível iniciar este terminal. Confira se a CLI está instalada e se a pasta do projeto existe; depois feche este cartão e crie outro.';
  }
  if (e === 'encerrado') return 'O processo terminou. Feche este cartão ou crie um novo terminal.';
  return null;
}

export function precisaConfirmarFechar(e: EstadoTerminal | null): boolean {
  return e !== 'encerrado' && e !== 'indisponivel';
}

export function rotuloMensagem(tipo: TipoCli): string {
  return tipo === 'comum' ? 'Enviar comando para o terminal' : `Enviar mensagem para ${NOME_CLI[tipo]}`;
}

export interface OpcaoTerminal {
  tipo: TipoCli; nome: string; logo: string | null; mono: boolean;
  disponivel: boolean; situacao: 'não encontrada' | null;
}

export function opcoesNovoTerminal(detectadas: CliInfo[]): OpcaoTerminal[] {
  const clis: OpcaoTerminal[] = modeloClis(detectadas).map((c) => ({
    tipo: c.tipo, nome: c.nome, logo: c.logo, mono: c.mono, disponivel: c.encontrada,
    situacao: c.encontrada ? null : 'não encontrada',
  }));
  return [...clis, { tipo: 'comum', nome: NOME_CLI.comum, logo: null, mono: false, disponivel: true, situacao: null }];
}

export interface Tamanho { cols: number; rows: number }

export function deveRedimensionar(anterior: Tamanho | null, novo: Tamanho): boolean {
  const valido = (n: number) => Number.isFinite(n) && n >= 1;
  if (!valido(novo.cols) || !valido(novo.rows)) return false;
  return !anterior || anterior.cols !== novo.cols || anterior.rows !== novo.rows;
}

/** Índice onde inserir um item de `ordem` numa lista já ordenada (mantém a ordem de criação). */
export function posicaoDeInsercao(ordens: number[], ordem: number): number {
  const i = ordens.findIndex((o) => o > ordem);
  return i === -1 ? ordens.length : i;
}

/** Depois de fechar `removido`, o foco vai para o cartão seguinte, senão o anterior. */
export function proximoFoco(ids: string[], removido: string): string | null {
  const i = ids.indexOf(removido);
  if (i === -1) return null;
  return ids[i + 1] ?? ids[i - 1] ?? null;
}
