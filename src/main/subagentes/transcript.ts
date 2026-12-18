import path from 'node:path';
import { ID_AGENTE, ID_SESSAO } from '../../shared/eventos.ts';

// Onde fica e como se mostra o transcript de um subagente do Claude Code. Funções puras.
// Fato do spike (Claude 2.1.341): <pasta do projeto>/<session_id>/subagents/agent-<agent_id>.jsonl,
// com <pasta do projeto> = dirname(transcript_path da sessão pai).

/**
 * A .claude da pessoa, a pasta que a conta Principal usa: CLAUDE_CONFIG_DIR, como caminho completo (o relativo vale a partir de onde o
 * app roda), ou ~/.claude. `home` só é chamada sem CLAUDE_CONFIG_DIR (o homedir() lança se o sistema não diz qual é a pasta da pessoa).
 */
export function pastaClaudeDoUsuario(env: NodeJS.ProcessEnv, home: () => string): string {
  const cfg = env.CLAUDE_CONFIG_DIR?.trim();
  return cfg ? path.resolve(cfg) : path.join(home(), '.claude');
}

/** Onde o Claude guarda as conversas: na pasta da conta extra do terminal; sem ela (a Principal), na .claude da pessoa. */
export function raizProjetosClaude(env: NodeJS.ProcessEnv, home: string, pastaConta: string | null = null): string {
  return path.join(pastaConta || pastaClaudeDoUsuario(env, () => home), 'projects');
}

export function pastaProjetoClaude(raiz: string, cwd: string): string {
  return path.join(raiz, cwd.replace(/[^A-Za-z0-9]/g, '-'));
}

/** O validador do evento não limita o tamanho do caminho; aqui limita (o Windows aceita bem menos que isso). */
const MAX_CAMINHO = 1024;
const CONTROLE_CAMINHO = /[\u0000-\u001f\u007f-\u009f]/;
const DISPOSITIVO_WIN = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\..*)?$/i;

/** Absoluto "puro": no Windows exige unidade (X:\ ou X:/), sem UNC, prefixo de dispositivo, fluxo alternativo ou curinga. */
function caminhoAbsolutoSimples(s: unknown, plataforma: NodeJS.Platform): s is string {
  if (typeof s !== 'string' || s.length === 0 || s.length > MAX_CAMINHO || CONTROLE_CAMINHO.test(s)) return false;
  if (s.split(/[\\/]/).includes('..')) return false;
  if (plataforma === 'win32') return /^[A-Za-z]:[\\/]/.test(s) && !/[<>"|?*:]/.test(s.slice(2));
  return s.startsWith('/');
}

export function caminhoTranscriptSubagente(
  transcriptPath: string, sessionId: string, agentId: string, raiz: string, plataforma: NodeJS.Platform,
): string | null {
  if (!ID_SESSAO.test(sessionId) || !ID_AGENTE.test(agentId)) return null;
  if (plataforma === 'win32' && DISPOSITIVO_WIN.test(sessionId)) return null; // vira CON.jsonl, NUL.jsonl…
  if (!caminhoAbsolutoSimples(transcriptPath, plataforma) || !caminhoAbsolutoSimples(raiz, plataforma)) return null;
  const p = plataforma === 'win32' ? path.win32 : path.posix;
  const arquivo = p.normalize(transcriptPath);
  if (p.basename(arquivo) !== `${sessionId}.jsonl`) return null;
  const pastaProjeto = p.dirname(arquivo);
  const igual = (a: string, b: string) => (plataforma === 'win32' ? a.toLowerCase() === b.toLowerCase() && a.toUpperCase() === b.toUpperCase() : a === b);
  const semBarraFinal = (s: string) => s.replace(/[\\/]+$/, '');
  if (!igual(semBarraFinal(p.dirname(pastaProjeto)), semBarraFinal(p.normalize(raiz)))) return null;
  const nomePasta = p.basename(pastaProjeto);
  if (!nomePasta) return null;
  // O Windows apaga ponto e espaço no fim do nome e trata CON, NUL… como dispositivo.
  if (plataforma === 'win32' && (DISPOSITIVO_WIN.test(nomePasta) || /[. ]$/.test(nomePasta))) return null;
  return p.join(pastaProjeto, sessionId, 'subagents', `agent-${agentId}.jsonl`);
}

/** Falso: a raiz é relativa, de rede ou vazia, e todo sinal com ela seria descartado. */
export const raizServe = (raiz: string, plataforma: NodeJS.Platform): boolean =>
  caminhoTranscriptSubagente(path.join(raiz, 'p', 's.jsonl'), 's', 'a', raiz, plataforma) !== null;

export const SGR = {
  negrito: '\x1b[1m', fimNegrito: '\x1b[22m', ciano: '\x1b[36m', cinza: '\x1b[90m', vermelho: '\x1b[31m', fimCor: '\x1b[39m',
} as const;
export const MAX_LINHA_TEXTO = 4096;
export const MAX_RESULTADO = 600;
export const MAX_RESUMO = 120;

/** Primeiros `max` caracteres sem partir um par substituto (emoji). */
function prefixo(s: string, max: number): string {
  if (s.length <= max) return s;
  let n = max;
  const c = s.charCodeAt(n - 1);
  if (c >= 0xd800 && c <= 0xdbff) n--;
  return s.slice(0, n);
}
const cortar = (s: string, max: number) => (s.length > max ? prefixo(s, max) + '…' : s);
/** Um resultado de ferramenta pode ter megabytes: só o começo importa e é só ele que se limpa. */
const MAX_BRUTO_RESULTADO = 64 * 1024;

/** Texto vindo do transcript pronto para o xterm: sem sequências de escape nem controles, quebras \r\n. */
export function textoSeguro(s: string, max = MAX_LINHA_TEXTO): string {
  const limpo = s
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07\x1b\r\n]*(\x07|\x1b\\)?/g, '')
    .replace(/\r\n?/g, '\n')
    // controles C0 (menos \t e \n), DEL e C1 (CSI 0x9b, OSC 0x9d…), e marcas de direção que disfarçam texto
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, '');
  return limpo.split('\n').map((l) => cortar(l, max)).join('\r\n');
}

const umaLinha = (s: string, max: number) => cortar(textoSeguro(s, Number.MAX_SAFE_INTEGER).replace(/\s+/g, ' ').trim(), max);

const CAMPOS_RESUMO = ['pattern', 'file_path', 'path', 'command', 'url', 'query', 'description', 'prompt'];

export function resumoArgumentos(input: unknown): string {
  if (input === undefined || input === null) return '';
  if (typeof input === 'string') return umaLinha(input, MAX_RESUMO);
  if (typeof input === 'object' && !Array.isArray(input)) {
    const o = input as Record<string, unknown>;
    for (const c of CAMPOS_RESUMO) if (typeof o[c] === 'string' && o[c]) return umaLinha(o[c] as string, MAX_RESUMO);
  }
  return umaLinha(JSON.stringify(input) ?? '', MAX_RESUMO);
}

// Lembretes do sistema (CLAUDE.md, avisos do Claude) podem vir em qualquer texto, até dentro de um
// tool_result, e nunca aparecem no painel.
const semLembretes = (t: string) => t.replace(/<system-reminder>[\s\S]*?(?:<\/system-reminder>|$)/g, '');

function textoDoResultado(c: unknown): string {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) {
    return c.map((b) => (b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' ? String((b as { text?: unknown }).text ?? '') : '')).join(' ');
  }
  return '';
}

/** Uma linha do registro já convertida de JSON. */
export type ObjetoLinha = Record<string, unknown>;

export function objetoDaLinha(linha: string): ObjetoLinha | null {
  if (!linha.trim()) return null;
  let o: unknown;
  try { o = JSON.parse(linha); } catch { return null; }
  return o && typeof o === 'object' ? o as ObjetoLinha : null;
}

const INTERRUPCOES: readonly unknown[] = ['[Request interrupted by user]', '[Request interrupted by user for tool use]'];

/**
 * Linha que o próprio Claude escreve ao interromper o subagente. Vale pela forma, nunca por procurar o texto: um pedido, um
 * arquivo lido, um resultado ou uma resposta podem ter as mesmas palavras.
 */
export function linhaDeInterrupcao(o: ObjetoLinha): boolean {
  if (o.type !== 'user' || o.rowSource !== 'harness' || o.isMeta === true || o.origin) return false;
  const c = (o.message as { content?: unknown } | null | undefined)?.content;
  if (!Array.isArray(c) || c.length !== 1) return false;
  const b = c[0] as { type?: unknown; text?: unknown } | null;
  return b?.type === 'text' && INTERRUPCOES.includes(b.text);
}

/** Erro da API depois da última tentativa: o subagente parou. */
const linhaDeErro = (o: ObjetoLinha): boolean => o.type === 'assistant' && o.isApiErrorMessage === true;

/** Mensagem que mostra o subagente trabalhando: pedido, resultado, resposta. As linhas internas do Claude não contam. */
export function linhaDeTrabalho(o: ObjetoLinha): boolean {
  return (o.type === 'user' || o.type === 'assistant') && !linhaDeInterrupcao(o) && !linhaDeErro(o);
}

/** Estado de um transcript em leitura: só o primeiro pedido do usuário é a "Tarefa". */
export interface EstadoFormato { tarefaVista: boolean }

const titulo = (t: string) => `${SGR.negrito}${t}${SGR.fimNegrito}\r\n`;

/** Mensagem do Claude principal que só existe como anexo (fila de comandos): o resto dos anexos não aparece. */
function formatarAnexo(a: unknown): string {
  if (!a || typeof a !== 'object') return '';
  const x = a as { type?: unknown; prompt?: unknown; origin?: { kind?: unknown } | null };
  if (x.type !== 'queued_command' || x.origin?.kind !== 'coordinator' || typeof x.prompt !== 'string') return '';
  const texto = semLembretes(x.prompt).trim();
  return texto ? `${titulo('Mensagem do Claude principal')}${textoSeguro(texto)}\r\n\r\n` : '';
}

const TAREFA = 'Tarefa';
/** O título que os textos desta linha do usuário levam; null: ela não aparece. */
function tituloDoUsuario(o: ObjetoLinha, estado: EstadoFormato | null): string | null {
  // Mensagens internas do Claude (isMeta) não são do usuário: só as do Claude principal aparecem, com título próprio.
  if (o.isMeta === true) return (o.origin as { kind?: unknown } | null | undefined)?.kind === 'coordinator' ? 'Mensagem do Claude principal' : null;
  return estado && estado.tarefaVista ? 'Mensagem' : TAREFA;
}

/** Ferramenta que o subagente chamou, ou o resultado de uma. thinking e outros tipos de bloco não aparecem. */
function formatarFerramenta(bloco: Record<string, unknown>, doUsuario: boolean): string {
  if (bloco.type === 'tool_use' && !doUsuario) {
    const nome = umaLinha(typeof bloco.name === 'string' ? bloco.name : '?', 100);
    const resumo = resumoArgumentos(bloco.input);
    return `${SGR.ciano}Ferramenta ${nome}${SGR.fimCor}${resumo ? `: ${resumo}` : ''}\r\n`;
  }
  if (bloco.type !== 'tool_result') return '';
  const texto = umaLinha(semLembretes(prefixo(textoDoResultado(bloco.content), MAX_BRUTO_RESULTADO)), MAX_RESULTADO) || '(vazio)';
  return bloco.is_error === true
    ? `${SGR.vermelho}  Erro: ${texto}${SGR.fimCor}\r\n`
    : `${SGR.cinza}  Resultado: ${texto}${SGR.fimCor}\r\n`;
}

function formatar(o: ObjetoLinha | null, estado: EstadoFormato | null): string {
  if (!o) return '';
  if (linhaDeInterrupcao(o)) return `${SGR.vermelho}Interrompido${SGR.fimCor}\r\n`;
  if (o.type === 'attachment') return formatarAnexo(o.attachment);
  if (o.type !== 'user' && o.type !== 'assistant') return '';
  const doUsuario = o.type === 'user';
  const tituloUsuario = doUsuario ? tituloDoUsuario(o, estado) : '';
  if (tituloUsuario === null) return '';
  const conteudo = (o.message as { content?: unknown } | null | undefined)?.content;
  if (linhaDeErro(o)) {
    const texto = umaLinha(textoDoResultado(conteudo), MAX_RESULTADO);
    return `${SGR.vermelho}Terminou com erro${texto ? `: ${texto}` : ''}${SGR.fimCor}\r\n`;
  }
  const blocos: unknown = typeof conteudo === 'string' ? [{ type: 'text', text: conteudo }] : conteudo;
  if (!Array.isArray(blocos)) return '';
  let saida = '';
  let tituloDado = false;
  for (const b of blocos) {
    if (!b || typeof b !== 'object') continue;
    const bloco = b as Record<string, unknown>;
    if (bloco.type !== 'text' || typeof bloco.text !== 'string') { saida += formatarFerramenta(bloco, doUsuario); continue; }
    const texto = semLembretes(bloco.text).trim();
    if (!texto) continue;
    if (doUsuario && !tituloDado) { saida += titulo(tituloUsuario); tituloDado = true; }
    saida += `${textoSeguro(texto)}\r\n${doUsuario ? '\r\n' : ''}`;
  }
  if (tituloDado && tituloUsuario === TAREFA && estado) estado.tarefaVista = true; // a Tarefa só é gasta se a linha inteira sair
  return saida;
}

/** Uma linha isolada: sem memória, todo texto do usuário é tratado como a primeira (Tarefa). */
export function formatarLinhaTranscript(linha: string): string { return formatar(objetoDaLinha(linha), null); }

/** Formatador de um transcript inteiro: lembra se a Tarefa já foi mostrada (`tarefaVista`: num painel anterior). Um por leitor. */
export function criarFormatadorTranscript(tarefaVista = false): (linha: string | ObjetoLinha) => string {
  const estado: EstadoFormato = { tarefaVista };
  return (linha) => formatar(typeof linha === 'string' ? objetoDaLinha(linha) : linha, estado);
}
