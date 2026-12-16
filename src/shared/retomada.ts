// Conversas das IAs que voltam ao reabrir o app (docs/superpowers/specs/2026-12-11-terminal-ia-v2-sessao-design.md).
// O código da conversa só vem dos ganchos da CLI (SessionStart) e só o main o conhece: a tela pede para retomar pelo id da aba.
import type { TerminalReg } from '../main/db.ts';
import type { TipoCli } from './eventos.ts';

/** Configuração com o id da aba ativa (string) ou null; o main a valida em config:salvar. */
export const CHAVE_TERMINAL_ATIVO = 'terminais.ativo';
/** O session_id do Claude Code: um UUID. */
export const CONVERSA_VALIDA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Quem guarda e retoma conversa. O Codex 0.175.0 aceita ganchos (SessionStart, também por -c), mas só os roda depois que a
 * pessoa os aprova numa tela dele ("Hooks need review"), com a aprovação gravada em ~/.codex. O app não grava em ~/.codex
 * nem pula essa aprovação: as abas do Codex não guardam conversa e não voltam.
 */
export const TIPOS_COM_CONVERSA: readonly TipoCli[] = ['claude'];
/** Teto da última linha que a CLI escreveu, mostrada quando a conversa não volta. */
export const MAX_ULTIMA_LINHA = 300;

/**
 * Terceiro argumento de terminal:criar: retomar a aba pausada, começar uma conversa nova no lugar da que não voltou (as duas na conta
 * da aba), abrir um terminal novo nesta conta (o id de shared/contas.ts) ou uma aba só para entrar nela (o login da própria IA).
 */
export type OpcaoCriar = { retomar: string } | { substituir: string } | { conta: string } | { entrar: string };
/**
 * Aba listada pelo main. `temConversa`: aba de IA com conversa guardada; `pausada`: e sem processo nesta execução do app. O código
 * da conversa não vem.
 */
export type TerminalLista = TerminalReg & { pausada: boolean; temConversa: boolean };

export function conversaValida(c: unknown): c is string {
  return typeof c === 'string' && CONVERSA_VALIDA.test(c);
}

export function podeRetomar(tipo: string): boolean {
  return (TIPOS_COM_CONVERSA as readonly string[]).includes(tipo);
}

/** Argumentos que retomam a conversa, antes dos de sempre; null: este tipo não retoma, ou o código não tem o formato. */
export function argumentosDeRetomada(tipo: TipoCli, conversa: string): string[] | null {
  if (!podeRetomar(tipo) || !conversaValida(conversa)) return null;
  return ['--resume', conversa];
}
