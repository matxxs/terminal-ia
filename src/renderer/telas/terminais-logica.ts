// Lógica pura (sem DOM) da tela de terminais: testada em test/terminais-logica.test.ts.
import type { CliInfo, Resp } from '../../shared/api.ts';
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
  if (e === 'encerrado') {
    return 'Este terminal foi encerrado: o processo terminou ou o app foi fechado. Abra um novo terminal para continuar.';
  }
  return null;
}

export function precisaConfirmarFechar(e: EstadoTerminal | null): boolean {
  return e !== 'encerrado' && e !== 'indisponivel';
}

export const ATRASO_ENTER_MS = 40;

/**
 * Caixa "Enviar mensagem": o texto vai numa escrita e o Enter ('\r') em outra, ATRASO_ENTER_MS depois.
 * Texto e '\r' na mesma escrita chegam à CLI como um bloco só, que TUIs (Claude Code, Codex) tratam como
 * colagem: o texto aparece mas não é enviado. Vazio não envia; Enter durante o intervalo é ignorado.
 */
export function criarEnvioMensagem(
  escrever: (dados: string) => void,
  agendar: (fn: () => void, ms: number) => unknown = (fn, ms) => setTimeout(fn, ms),
) {
  let pendente = false;
  return {
    enviar(texto: string): boolean {
      if (pendente || texto.trim() === '') return false;
      pendente = true;
      escrever(texto);
      agendar(() => {
        pendente = false;
        escrever('\r');
      }, ATRASO_ENTER_MS);
      return true;
    },
    ocupado: (): boolean => pendente,
  };
}

export interface TeclaInfo { type: string; key: string; code: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }

/**
 * Ctrl+Shift+C / Ctrl+Shift+V no xterm são do app (copiar a seleção / colar); Ctrl+C e Ctrl+V seguem
 * para a CLI (interromper etc.). Vale a tecla física (code) ou a letra, para layouts diferentes.
 */
export function atalhoAreaTransferencia(ev: TeclaInfo): 'copiar' | 'colar' | null {
  if (!ev.ctrlKey || !ev.shiftKey || ev.altKey || ev.metaKey) return null;
  const letra = ev.key.toLowerCase();
  if (ev.code === 'KeyC' || letra === 'c') return 'copiar';
  if (ev.code === 'KeyV' || letra === 'v') return 'colar';
  return null;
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

/** Estado ao montar o cartão: o instantâneo de `reproduzir` (lido no main junto com os dados) vence. */
export function estadoAoMontar(atual: EstadoTerminal | null, instantaneo: EstadoTerminal | null): EstadoTerminal | null {
  return instantaneo ?? atual;
}

/** Texto do ramo git no cabeçalho do projeto; qualquer falha (canal, leitura) vira "sem git", sem aviso. */
export function textoRamo(r: Resp<string | null> | null): string {
  return r && r.ok && r.dados ? `ramo ${r.dados}` : 'sem git';
}

export function rotuloRecolher(titulo: string, recolhido: boolean): string {
  return `${recolhido ? 'Expandir' : 'Recolher'} ${titulo}`;
}

// Respostas que o próprio xterm gera ao processar perguntas na saída: posição do cursor (CSI…R),
// atributos do dispositivo (CSI ?…c / CSI >…c), status (CSI…n), modos (CSI ?…$y), teclado (CSI ?…u),
// cores e afins (OSC … BEL/ST).
const RESPOSTA = /(?:\x1b\[[\d;]*R|\x1b\[[?>][\d;]*c|\x1b\[\d*n|\x1b\[\?[\d;]*\$y|\x1b\[\?[\d;]*u|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))/y;

/** true se `d` é só uma (ou mais) respostas automáticas do terminal, sem nada digitado junto. */
export function ehRespostaAutomatica(d: string): boolean {
  if (d === '') return false;
  RESPOSTA.lastIndex = 0;
  let i = 0;
  while (i < d.length) {
    RESPOSTA.lastIndex = i;
    const m = RESPOSTA.exec(d);
    if (!m || m[0].length === 0) return false;
    i += m[0].length;
  }
  return true;
}

// F6 / Shift+F6: saída do xterm (que fica com Tab) e caminho entre os cartões.
export type LocalFoco = { tipo: 'pagina' } | { tipo: 'fora' } | { tipo: 'cab' | 'xterm' | 'msg'; id: string };
export type AlvoF6 = { tipo: 'pagina' } | { tipo: 'cab' | 'msg'; id: string };

/**
 * Paradas em ordem: cabeçalho da página, e para cada cartão visível o cabeçalho e (se aberto) a caixa
 * de mensagem. Do xterm, F6 vai à mensagem do mesmo cartão e Shift+F6 ao cabeçalho dele. Circular.
 */
export function destinoF6(cartoes: { id: string; recolhido: boolean }[], atual: LocalFoco, voltando: boolean): AlvoF6 {
  const paradas: AlvoF6[] = [{ tipo: 'pagina' }];
  for (const c of cartoes) {
    paradas.push({ tipo: 'cab', id: c.id });
    if (!c.recolhido) paradas.push({ tipo: 'msg', id: c.id });
  }
  const conhecido = atual.tipo === 'pagina' || (atual.tipo !== 'fora' && cartoes.some((c) => c.id === atual.id));
  if (!conhecido) return paradas[voltando ? paradas.length - 1 : Math.min(1, paradas.length - 1)]!;
  if (atual.tipo === 'xterm') {
    const c = cartoes.find((x) => x.id === atual.id)!;
    return voltando || c.recolhido ? { tipo: 'cab', id: c.id } : { tipo: 'msg', id: c.id };
  }
  const chave = (p: LocalFoco): string => (p.tipo === 'pagina' || p.tipo === 'fora' ? p.tipo : `${p.tipo}:${p.id}`);
  let i = paradas.findIndex((p) => chave(p) === chave(atual));
  if (i === -1 && atual.tipo === 'msg') i = paradas.findIndex((p) => chave(p) === `cab:${atual.id}`); // recolhido
  const n = paradas.length;
  return paradas[voltando ? (i - 1 + n) % n : (i + 1) % n]!;
}
