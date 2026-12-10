import { MAX_NOME_CONVERSA } from './nome-terminal.ts';

export type TipoCli = 'claude' | 'codex' | 'gemini' | 'opencode' | 'comum';
export type EstadoTerminal = 'ocupado' | 'ocioso' | 'pergunta' | 'encerrado' | 'indisponivel';
export type Evento =
  | { tipo: 'terminal.estado'; terminalId: string; estado: EstadoTerminal; ts: number }
  /** O Claude deu outro nome à conversa (null: conversa nova, sem nome ainda). */
  | { tipo: 'terminal.nome'; terminalId: string; nome: string | null; ts: number }
  | { tipo: 'agente.iniciou'; terminalId: string; agenteId: string; descricao: string; ts: number }
  | { tipo: 'agente.terminou'; terminalId: string; agenteId: string; ts: number }
  | { tipo: 'agente.tokens'; terminalId: string; entrada: number; saida: number; ts: number }
  | { tipo: 'arquivo.alterado'; terminalId: string; caminho: string; ts: number };

export const TIPOS_CLI: TipoCli[] = ['claude', 'codex', 'gemini', 'opencode', 'comum'];

const ESTADOS = ['ocupado', 'ocioso', 'pergunta', 'encerrado', 'indisponivel'];
const str = (v: unknown) => typeof v === 'string' && v.length > 0;
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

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
    default: return false;
  }
}
