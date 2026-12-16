// Contas das IAs (mais de um login do Claude e do Codex): o que o main e a tela usam. Nada de login, e-mail ou plano passa por aqui.
import type { TipoCli } from './eventos.ts';
import { limparNome } from './nome-terminal.ts';

export type IaDaTela = Exclude<TipoCli, 'comum'>;
export const IAS_DA_TELA: readonly IaDaTela[] = ['claude', 'codex', 'gemini', 'opencode'];
export type IaComConta = 'claude' | 'codex';
/** Por IA, contando a Principal. */
export const MAX_CONTAS = 4;
export const TAM_NOME_CONTA = 30;
export const NOME_PRINCIPAL = 'Principal';
/** Conta extra: UUID v4 minúsculo. Só ele vira nome de pasta. */
export const ID_CONTA_EXTRA = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MODELO = /^[A-Za-z0-9._:/[\]][A-Za-z0-9._:/[\]-]{0,99}$/;

/** O id da Principal é o nome da IA ('claude'). */
export interface Conta { id: string; ia: IaDaTela; nome: string; modelo: string | null }

export const temContas = (ia: string): ia is IaComConta => ia === 'claude' || ia === 'codex';
export const ehPrincipal = (c: Pick<Conta, 'id' | 'ia'>): boolean => c.id === c.ia;

/** Sem espaços nas pontas e com espaços internos juntos; null: vazio, longo demais ou com caractere de controle. */
export function lerNomeDeConta(bruto: unknown): string | null {
  if (typeof bruto !== 'string' || /\p{Cc}/u.test(bruto)) return null;
  const nome = limparNome(bruto)?.normalize('NFC') ?? null;
  return nome === null || Array.from(nome).length > TAM_NOME_CONTA ? null : nome;
}

/** 1 a 100 de letras, números e . _ : / [ ] -, sem começar por '-': vai como argumento da CLI. */
export function modeloValido(v: unknown): v is string {
  return typeof v === 'string' && MODELO.test(v);
}
