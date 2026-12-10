// Nome do terminal: o rótulo da CLI ou o nome que o usuário deu. Usado no main (validação e títulos)
// e no renderer (cabeçalho do cartão, barra lateral, avisos).
import type { TipoCli } from './eventos.ts';

/** Nome de cada CLI em todo o app: cartões, barra lateral, seletor "Novo terminal", Início e avisos. */
export const ROTULO_CLI: Record<TipoCli, string> = {
  claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', comum: 'Terminal',
};

export const MAX_NOME_TERMINAL = 40;

/** Nome só de espaços, marcas e caracteres invisíveis (ex.: U+200D, U+3164) apareceria em branco na tela. */
function semTextoVisivel(nome: string): boolean {
  return nome.replace(/[\p{DI}\p{M}\u2800\s]/gu, '') === '';
}

export type ResultadoNomeTerminal = { ok: true; nome: string | null } | { ok: false; erro: string };

/**
 * Nome digitado pelo usuário: uma linha só, sem caracteres de controle, de direção de texto ou
 * invisíveis, aparado e com no máximo 40 caracteres. Vazio vira null: volta ao nome padrão da CLI.
 */
export function sanitizarNomeTerminal(bruto: unknown): ResultadoNomeTerminal {
  if (typeof bruto !== 'string') return { ok: false, erro: 'Nome inválido.' };
  const nome = bruto
    .replace(/[\t\n\r\v\f\u0085\u2028\u2029]+/g, ' ')
    .replace(/[\p{Cc}\p{Cs}\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (semTextoVisivel(nome)) return { ok: true, nome: null };
  if (Array.from(nome).length > MAX_NOME_TERMINAL) {
    return { ok: false, erro: `O nome pode ter no máximo ${MAX_NOME_TERMINAL} caracteres.` };
  }
  return { ok: true, nome };
}

type ComNome = { tipo: TipoCli; nome: string | null };

/** Nome dado pelo usuário, ou null se o terminal usa o nome da CLI. */
export function nomeProprio(t: ComNome): string | null {
  return t.nome === null || semTextoVisivel(t.nome) ? null : t.nome.trim();
}

/** Nome mostrado: o personalizado, se houver; senão o rótulo da CLI. */
export function nomeExibicao(t: ComNome): string {
  return nomeProprio(t) ?? ROTULO_CLI[t.tipo];
}

/** Número do título gravado ("3 · Claude Code") e o nome de exibição; sem número, o título inteiro é o nome. */
export function partesTitulo(t: ComNome & { titulo: string }): { numero: string | null; nome: string } {
  const numero = /^(\d+) · /.exec(t.titulo)?.[1] ?? null;
  return { numero, nome: numero === null ? nomeProprio(t) ?? t.titulo : nomeExibicao(t) };
}

/** "3 · revisor": texto dos rótulos dos botões, do leitor de tela e dos avisos (na tela vira "#3 · revisor"). */
export function tituloExibicao(t: ComNome & { titulo: string }): string {
  const { numero, nome } = partesTitulo(t);
  return numero === null ? nome : `${numero} · ${nome}`;
}
