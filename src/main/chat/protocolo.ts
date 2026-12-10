// Formato de mensagens do Claude Code (--input-format e --output-format stream-json). Só o que o Chat usa: linha, campo
// ou tipo desconhecido é ignorado, e nada depende da ordem das chaves.
import { limparNome } from '../../shared/nome-terminal.ts';

export type TipoBloco = 'texto' | 'pensamento' | 'pesquisa' | 'outro';
export interface BlocoClaude { tipo: TipoBloco; texto: string; termo: string | null }

export type ItemClaude =
  /** Começou uma resposta da API. Uma pergunta pode ter várias: antes e depois de cada pesquisa, ou uma tentativa refeita. */
  | { tipo: 'resposta'; id: string | null }
  | { tipo: 'bloco'; indice: number; bloco: BlocoClaude }
  | { tipo: 'texto'; indice: number; texto: string }
  | { tipo: 'entrada'; indice: number; json: string }
  | { tipo: 'fim-bloco'; indice: number }
  /** `cortada`: pelo tamanho máximo; a resposta seguinte continua do mesmo ponto. */
  | { tipo: 'fim-resposta'; cortada: boolean }
  /** A API está viva (ping, raciocínio), sem nada para mostrar. */
  | { tipo: 'sinal' }
  /** O pedido falhou e o Claude Code vai repeti-lo. */
  | { tipo: 'tentativa'; categoria: string | null; status: number | null }
  /** Um ou mais blocos completos, que também podem ter vindo aos pedaços. */
  | { tipo: 'completa'; id: string | null; uuid: string | null; substitui: string[]; blocos: BlocoClaude[] }
  /** Texto do próprio Claude Code, e não do modelo: falta de login, limite do plano, falha da API. */
  | { tipo: 'aviso'; categoria: string | null; texto: string }
  | { tipo: 'resultado-pesquisa' }
  | { tipo: 'limite'; renovaEm: number | null }
  /** Fim da pergunta: o processo espera a próxima. */
  | { tipo: 'fim'; ok: boolean; texto: string; status: number | null; recusada: boolean };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const txt = (v: unknown): string => (typeof v === 'string' ? v : '');
const txtOuNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const MAX_TERMO = 200;
export function termoDaPesquisa(entrada: unknown): string | null {
  const termo = limparNome(txt(obj(entrada)?.query).slice(0, 2 * MAX_TERMO));
  return termo === null ? null : Array.from(termo).slice(0, MAX_TERMO).join('');
}

function bloco(v: unknown): BlocoClaude {
  const b = obj(v) ?? {};
  switch (b.type) {
    case 'text': return { tipo: 'texto', texto: txt(b.text), termo: null };
    case 'thinking': case 'redacted_thinking': return { tipo: 'pensamento', texto: '', termo: null };
    // WebSearch é a ferramenta do Claude Code; web_search, a da API.
    case 'tool_use': case 'server_tool_use':
      if (b.name === 'WebSearch' || b.name === 'web_search') return { tipo: 'pesquisa', texto: '', termo: termoDaPesquisa(b.input) };
      return { tipo: 'outro', texto: '', termo: null };
    default: return { tipo: 'outro', texto: '', termo: null };
  }
}

function doEvento(e: Obj): ItemClaude[] {
  const indice = num(e.index) ?? 0;
  if (e.type === 'message_start') return [{ tipo: 'resposta', id: txtOuNull(obj(e.message)?.id) }];
  if (e.type === 'content_block_start') return [{ tipo: 'bloco', indice, bloco: bloco(e.content_block) }];
  if (e.type === 'content_block_stop') return [{ tipo: 'fim-bloco', indice }];
  if (e.type === 'ping') return [{ tipo: 'sinal' }];
  // O motivo vem no message_delta, e o message_stop vem mesmo quando a conexão cai: cada um fecha a resposta.
  if (e.type === 'message_delta') return [{ tipo: 'fim-resposta', cortada: obj(e.delta)?.stop_reason === 'max_tokens' }];
  if (e.type === 'message_stop') return [{ tipo: 'fim-resposta', cortada: false }];
  if (e.type !== 'content_block_delta') return [];
  const d = obj(e.delta);
  if (d?.type === 'text_delta' && txt(d.text) !== '') return [{ tipo: 'texto', indice, texto: txt(d.text) }];
  if (d?.type === 'input_json_delta') return [{ tipo: 'entrada', indice, json: txt(d.partial_json) }];
  return [{ tipo: 'sinal' }];
}

function doAssistente(l: Obj): ItemClaude[] {
  const m = obj(l.message);
  if (!m || !Array.isArray(m.content)) return [];
  const blocos = m.content.map(bloco);
  const categoria = txtOuNull(l.error);
  if (categoria !== null || m.model === '<synthetic>') {
    return [{ tipo: 'aviso', categoria, texto: blocos.map((b) => b.texto).join('') }];
  }
  const substitui = Array.isArray(l.supersedes) ? l.supersedes.filter((x): x is string => typeof x === 'string') : [];
  return [{ tipo: 'completa', id: txtOuNull(m.id), uuid: txtOuNull(l.uuid), substitui, blocos }];
}

function doLimite(l: Obj): ItemClaude[] {
  const info = obj(l.rate_limit_info);
  if (info?.status !== 'rejected') return [];
  const hora = num(info.resetsAt);
  // Segundos desde 1970 (documentado); se um dia vier em milissegundos, também serve.
  return [{ tipo: 'limite', renovaEm: hora === null || hora <= 0 ? null : hora < 1e11 ? hora * 1000 : hora }];
}

export function interpretarLinha(linha: string): ItemClaude[] {
  let l: Obj | null;
  try {
    l = obj(JSON.parse(linha));
  } catch {
    return [];
  }
  if (!l) return [];
  if (l.type === 'result') {
    return [{ tipo: 'fim', ok: l.subtype === 'success' && l.is_error !== true, texto: txt(l.result), status: num(l.api_error_status), recusada: l.stop_reason === 'refusal' }];
  }
  if (l.type === 'system' && l.subtype === 'api_retry') return [{ tipo: 'tentativa', categoria: txtOuNull(l.error), status: num(l.error_status) }];
  if (l.type === 'rate_limit_event') return doLimite(l);
  if (txtOuNull(l.parent_tool_use_id) !== null) return []; // de dentro de uma ferramenta, não da conversa
  if (l.type === 'stream_event') return doEvento(obj(l.event) ?? {});
  if (l.type === 'assistant') return doAssistente(l);
  if (l.type === 'user') {
    const c = obj(l.message)?.content;
    return Array.isArray(c) && c.some((b) => obj(b)?.type === 'tool_result') ? [{ tipo: 'resultado-pesquisa' }] : [];
  }
  return [];
}

/** Metade de um par UTF-16 vira U+FFFD: a API recusa o JSON que a tem. */
export const semEmojiPartido = (t: string): string => t.replace(/\p{Cs}/gu, '\ufffd');

/**
 * `client_composed`: o Claude entrega o texto como está. Sem isso ele trata "/x" como comando e, pior, troca "@C:/arquivo"
 * pelo conteúdo do arquivo, mesmo só com WebSearch disponível (medido no 2.1.341). Existe desde o 2.1.280: VERSAO_MINIMA.
 */
export function linhaPergunta(pergunta: string, contexto: string | null): string {
  const content = [...(contexto === null ? [] : [contexto]), pergunta].map((t) => ({ type: 'text', text: semEmojiPartido(t) }));
  return JSON.stringify({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, client_composed: true }) + '\n';
}

export function linhaInterromper(id: string): string {
  return JSON.stringify({ type: 'control_request', request_id: id, request: { subtype: 'interrupt' } }) + '\n';
}
