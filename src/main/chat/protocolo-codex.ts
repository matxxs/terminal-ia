// Formato do `codex exec --json` (Codex 0.175.0): uma linha JSON por evento no stdout. Só o que o Chat usa: linha, campo ou
// tipo desconhecido é ignorado. Medido contra uma API falsa; amostras em test/apoio/codex-real.
import { termoDaPesquisa } from './protocolo.ts';

export type ItemCodex =
  /** thread.started, turn.started: o Codex está vivo e trabalhando. */
  | { tipo: 'inicio-turno' }
  /** Uma mensagem inteira do modelo: o Codex não manda texto aos pedaços. */
  | { tipo: 'mensagem'; texto: string }
  | { tipo: 'raciocinio' }
  /** `fim`: a pesquisa acabou; o termo às vezes só vem nela. */
  | { tipo: 'pesquisa'; fim: boolean; termo: string | null }
  /** Outra ferramenta (as que ele oferece e recusa, como as de MCP vazias). Sem nada para mostrar. */
  | { tipo: 'ferramenta'; fim: boolean }
  /**
   * "Reconnecting…": ele vai refazer o pedido, e o texto desta tentativa não vale. `semConexao`: nem chegou ao servidor
   * (sem rede, conexão recusada); sem isso, o servidor respondeu (queda no meio, WebSocket recusado, erro dele).
   */
  | { tipo: 'reconexao'; motivo: string; semConexao: boolean }
  /** Erro que não é uma nova tentativa: costuma vir antes do turn.failed. */
  | { tipo: 'erro'; mensagem: string }
  /** Aviso do próprio Codex como item (troca de transporte, modo de código), sem nada para a pessoa. `transporte`: caiu do WebSocket para o HTTPS. */
  | { tipo: 'nota'; transporte?: boolean }
  | { tipo: 'fim'; ok: boolean; mensagem: string | null };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const txt = (v: unknown): string => (typeof v === 'string' ? v : '');

/** "Reconnecting... 2/5 (motivo)", "Reconnecting... waiting for network (motivo)". */
const RECONEXAO = /^\s*Reconnecting\b[.…\s]*(?:\d+\s*\/\s*\d+|waiting for network)?\s*(?:\(([\s\S]*)\))?\s*$/i;
/** A tentativa nem conectou (amostras erro-rede e erro-rede-limitado). Na mensagem inteira: "waiting for network" vem fora dos parênteses. */
const SEM_CONEXAO = /waiting for network|connection failed|error sending request|os error \d+/i;

function doItem(item: Obj, fim: boolean): ItemCodex[] {
  switch (item.type) {
    case 'agent_message': return fim ? [{ tipo: 'mensagem', texto: txt(item.text) }] : [];
    case 'reasoning': return [{ tipo: 'raciocinio' }];
    case 'web_search': {
      const acao = obj(item.action);
      return [{ tipo: 'pesquisa', fim, termo: termoDaPesquisa(item) ?? termoDaPesquisa(acao) }];
    }
    case 'error': return [{ tipo: 'nota', transporte: /falling back from websockets/i.test(txt(item.message)) }];
    default: return [{ tipo: 'ferramenta', fim }];
  }
}

export function interpretarLinhaCodex(linha: string): ItemCodex[] {
  let l: Obj | null;
  try {
    l = obj(JSON.parse(linha));
  } catch {
    return [];
  }
  if (!l) return [];
  switch (l.type) {
    case 'thread.started': case 'turn.started': return [{ tipo: 'inicio-turno' }];
    case 'item.started': case 'item.updated': case 'item.completed': {
      const item = obj(l.item);
      return item ? doItem(item, l.type === 'item.completed') : [];
    }
    case 'error': {
      const mensagem = txt(l.message);
      const r = RECONEXAO.exec(mensagem);
      return r ? [{ tipo: 'reconexao', motivo: r[1] ?? '', semConexao: SEM_CONEXAO.test(mensagem) }] : [{ tipo: 'erro', mensagem }];
    }
    case 'turn.completed': return [{ tipo: 'fim', ok: true, mensagem: null }];
    case 'turn.failed': {
      const m = txt(obj(l.error)?.message);
      return [{ tipo: 'fim', ok: false, mensagem: m === '' ? null : m }];
    }
    default: return [];
  }
}
