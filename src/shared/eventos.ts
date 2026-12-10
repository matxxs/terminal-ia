import { MAX_NOME_CONVERSA } from './nome-terminal.ts';

export type TipoCli = 'claude' | 'codex' | 'gemini' | 'opencode' | 'comum';
export type EstadoTerminal = 'ocupado' | 'ocioso' | 'pergunta' | 'encerrado' | 'indisponivel';
/** Por que o painel de um subagente fechou: fim do subagente, fim da sessão do Claude ou terminal encerrado. */
export type MotivoFimSubagente = 'fim' | 'sessao' | 'terminal';
export type Evento =
  | { tipo: 'terminal.estado'; terminalId: string; estado: EstadoTerminal; ts: number }
  /** O Claude deu outro nome à conversa (null: conversa nova, sem nome ainda). */
  | { tipo: 'terminal.nome'; terminalId: string; nome: string | null; ts: number }
  | { tipo: 'agente.iniciou'; terminalId: string; agenteId: string; descricao: string; ts: number }
  | { tipo: 'agente.terminou'; terminalId: string; agenteId: string; ts: number }
  | { tipo: 'agente.tokens'; terminalId: string; entrada: number; saida: number; ts: number }
  | { tipo: 'arquivo.alterado'; terminalId: string; caminho: string; ts: number }
  | { tipo: 'subagente.iniciado'; terminalId: string; sessionId: string; agentId: string; agentType: string; transcriptPath: string; ts: number }
  | { tipo: 'subagente.encerrado'; terminalId: string; agentId: string; motivo: MotivoFimSubagente; ts: number };

/**
 * Texto já formatado (ANSI simples) do transcript de um subagente. Não é Evento: não vai para o banco.
 * `inicio`: quantos caracteres (`length`) deste subagente foram entregues antes deste trecho.
 */
export interface DadosSubagente { terminalId: string; agentId: string; texto: string; inicio: number }
/**
 * Subagente em andamento, para repor o painel depois de recarregar a tela. `texto` é o começo do que já foi entregue,
 * cortado num limite; `entregues` conta tudo, também o que o corte deixou de fora. Esta resposta não tem ordem em relação
 * aos DadosSubagente, que podem chegar antes ou depois dela: parteNova (texto-subagente.ts) descarta os repetidos.
 */
export interface SubagenteAtivo {
  terminalId: string; sessionId: string; agentId: string; agentType: string; texto: string; entregues: number; iniciadoEm: number;
}
/** Estado dos painéis no main; `motivo` diz por que estão indisponíveis (null quando disponíveis). */
export interface EstadoSubagentes { disponivel: boolean; motivo: string | null; ativos: SubagenteAtivo[] }

export const TIPOS_CLI: TipoCli[] = ['claude', 'codex', 'gemini', 'opencode', 'comum'];

/** Id de terminal (randomUUID). O mesmo padrão está repetido em src/main/subagentes/hook.cjs. */
export const ID_TERMINAL = /^[A-Za-z0-9-]{1,64}$/;
export const ID_SESSAO = /^[A-Za-z0-9-]{1,64}$/;
/** Vira parte de um nome de arquivo (agent-<id>.jsonl): sem barra, ponto ou espaço. */
export const ID_AGENTE = /^[A-Za-z0-9_-]{1,128}$/;

const ESTADOS = ['ocupado', 'ocioso', 'pergunta', 'encerrado', 'indisponivel'];
const MOTIVOS = ['fim', 'sessao', 'terminal'];
const CONTROLE = /[\u0000-\u001f\u007f-\u009f]/;
const str = (v: unknown) => typeof v === 'string' && v.length > 0;
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const contagem = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const casa = (re: RegExp, v: unknown): boolean => typeof v === 'string' && re.test(v);

export function tipoDeAgenteValido(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= 100 && !CONTROLE.test(v);
}

export function eventoValido(x: unknown): x is Evento {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  if (!str(e.terminalId) || !num(e.ts)) return false;
  switch (e.tipo) {
    case 'terminal.estado': return typeof e.estado === 'string' && ESTADOS.includes(e.estado);
    case 'terminal.nome': return e.nome === null || (str(e.nome) && Array.from(e.nome as string).length <= MAX_NOME_CONVERSA);
    case 'agente.iniciou': return str(e.agenteId) && typeof e.descricao === 'string';
    case 'agente.terminou': return str(e.agenteId);
    case 'agente.tokens': return num(e.entrada) && num(e.saida);
    case 'arquivo.alterado': return str(e.caminho);
    case 'subagente.iniciado':
      return casa(ID_TERMINAL, e.terminalId) && casa(ID_SESSAO, e.sessionId) && casa(ID_AGENTE, e.agentId)
        && tipoDeAgenteValido(e.agentType) && str(e.transcriptPath);
    case 'subagente.encerrado':
      return casa(ID_TERMINAL, e.terminalId) && casa(ID_AGENTE, e.agentId) && typeof e.motivo === 'string' && MOTIVOS.includes(e.motivo);
    default: return false;
  }
}

export function dadosSubagenteValidos(x: unknown): x is DadosSubagente {
  if (typeof x !== 'object' || x === null) return false;
  const d = x as Record<string, unknown>;
  return casa(ID_TERMINAL, d.terminalId) && casa(ID_AGENTE, d.agentId) && typeof d.texto === 'string' && d.texto.length > 0
    && contagem(d.inicio);
}

export function subagenteAtivoValido(x: unknown): x is SubagenteAtivo {
  if (typeof x !== 'object' || x === null) return false;
  const a = x as Record<string, unknown>;
  return casa(ID_TERMINAL, a.terminalId) && casa(ID_SESSAO, a.sessionId) && casa(ID_AGENTE, a.agentId)
    && tipoDeAgenteValido(a.agentType) && typeof a.texto === 'string' && contagem(a.entregues) && a.entregues >= a.texto.length
    && num(a.iniciadoEm);
}
