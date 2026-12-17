// Nome do terminal: o rótulo da CLI e, se houver, o nome próprio (no Claude, o que ele dá à conversa; nas outras,
// o que o usuário digitou). Usado no main (validação e títulos) e no renderer (abas da tela de terminais, avisos).
import type { TipoCli } from './eventos.ts';

/** Nome de cada CLI em todo o app: abas, menu "Novo terminal", Início e avisos. */
export const ROTULO_CLI: Record<TipoCli, string> = {
  claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', comum: 'Terminal',
};

/** Na tela "CLIs e modelos", o nome do programa: só o do Gemini é diferente. */
export const NOME_DA_CLI: Record<TipoCli, string> = { ...ROTULO_CLI, gemini: 'Gemini CLI' };

/** O nome vem da própria CLI, e não do usuário: sem renomear, na tela e no main. */
export function nomeAutomatico(tipo: TipoCli): boolean {
  return tipo === 'claude';
}

/** Nome digitado: acima disso é recusado. */
export const MAX_NOME_TERMINAL = 40;
/** Nome dado pela CLI à conversa: acima disso é cortado. */
export const MAX_NOME_CONVERSA = 80;

/** Nome só de espaços, marcas e caracteres invisíveis (ex.: U+200D, U+3164) apareceria em branco na tela. */
function semTextoVisivel(nome: string): boolean {
  return nome.replace(/[\p{DI}\p{M}\u2800\s]/gu, '') === '';
}

/** Uma linha só, sem caracteres de controle, de direção de texto ou invisíveis, aparada; null se nada aparece. */
export function limparNome(bruto: string): string | null {
  const nome = bruto
    .replace(/[\t\n\r\v\f\u0085\u2028\u2029]+/g, ' ')
    .replace(/[\p{Cc}\p{Cs}\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return semTextoVisivel(nome) ? null : nome;
}

/** Corta em `maximo` caracteres sem partir emoji (👩‍💻 são 3) nem letra com acento separado. */
export function cortarNome(nome: string, maximo: number = MAX_NOME_CONVERSA): string {
  const caracteres = Array.from(nome);
  if (caracteres.length <= maximo) return nome;
  let saida = '';
  let total = 0;
  for (const { segment } of new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(nome)) {
    total += Array.from(segment).length;
    if (total > maximo) break;
    saida += segment;
  }
  return saida.trimEnd() || caracteres.slice(0, maximo).join('');
}

export type ResultadoNomeTerminal = { ok: true; nome: string | null } | { ok: false; erro: string };

/** Nome digitado pelo usuário: limpo e com no máximo 40 caracteres. Vazio vira null: volta ao nome padrão da CLI. */
export function sanitizarNomeTerminal(bruto: unknown): ResultadoNomeTerminal {
  if (typeof bruto !== 'string') return { ok: false, erro: 'Nome inválido.' };
  const nome = limparNome(bruto);
  if (nome !== null && Array.from(nome).length > MAX_NOME_TERMINAL) {
    return { ok: false, erro: `O nome pode ter no máximo ${MAX_NOME_TERMINAL} caracteres.` };
  }
  return { ok: true, nome };
}

type ComNome = { tipo: TipoCli; nome: string | null };

/** Nome da conversa ou digitado, ou null se o terminal só tem o nome da CLI. */
export function nomeProprio(t: ComNome): string | null {
  return t.nome === null || semTextoVisivel(t.nome) ? null : t.nome.trim();
}

/** Nome próprio, se houver; senão o rótulo da CLI. */
export function nomeExibicao(t: ComNome): string {
  return nomeProprio(t) ?? ROTULO_CLI[t.tipo];
}

/** Entre a CLI e o nome próprio, em toda a tela. */
const SEPARADOR_NOME = ' - ';

/** Número do título gravado ("3 · Claude Code") e o nome próprio; sem número, o título inteiro é o nome. */
export function partesTitulo(t: ComNome & { titulo: string }): { numero: string | null; nome: string | null } {
  const numero = /^(\d+) · /.exec(t.titulo)?.[1] ?? null;
  return { numero, nome: nomeProprio(t) ?? (numero === null ? t.titulo : null) };
}

/**
 * Nome completo, dos rótulos dos botões, do leitor de tela, dos avisos e das perguntas: "Claude Code - Corrigir
 * login". `comNumero`: outro terminal tem o mesmo nome, e o número diz qual é ("Claude Code #2").
 */
export function tituloCompleto(t: ComNome & { titulo: string }, comNumero: boolean): string {
  const { numero, nome } = partesTitulo(t);
  const cli = comNumero && numero !== null ? `${ROTULO_CLI[t.tipo]} #${numero}` : ROTULO_CLI[t.tipo];
  return nome === null ? cli : cli + SEPARADOR_NOME + nome;
}

/** Texto da aba em três partes: faltando espaço, só o `nome` é cortado, com reticências. */
export interface TextoAba { inicio: string; nome: string; numero: string }

/** Mais curto que o nome completo, porque o logo já diz a CLI: "Claude - Corrigir login", "revisor de PR", "Codex #2". */
export function textoDaAba(t: ComNome & { titulo: string }, comNumero: boolean): TextoAba {
  const { numero, nome } = partesTitulo(t);
  return {
    inicio: nome !== null && t.tipo === 'claude' ? `Claude${SEPARADOR_NOME}` : '',
    nome: nome ?? ROTULO_CLI[t.tipo],
    numero: comNumero && numero !== null ? ` #${numero}` : '',
  };
}
