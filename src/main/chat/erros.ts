// O que a pessoa lê quando o Chat não responde. O texto técnico do Claude só aparece no limite do plano e na conta,
// em que ele diz o que fazer.
import { limparNome } from '../../shared/nome-terminal.ts';
import { VERSAO_MINIMA } from './comando.ts';
import type { FimResposta } from './montador.ts';

export const ERRO_GENERICO = 'Não foi possível responder.';
export const ERRO_LOGIN = 'Entre na sua conta do Claude: abra um terminal do Claude Code, digite /login e tente de novo.';
export const ERRO_SEM_CLAUDE = 'O Chat usa o Claude Code, que não foi encontrado neste computador.';
export const ERRO_VERSAO_ANTIGA = `O Chat precisa do Claude Code ${VERSAO_MINIMA} ou mais novo. Atualize com o comando claude update e tente de novo.`;
export const ERRO_VERSAO_ILEGIVEL = 'Não foi possível conferir a versão do Claude Code. Veja se ele abre em um terminal e tente de novo.';
const ERRO_LIMITE = 'O limite de uso do seu plano do Claude foi atingido.';

/** Categorias da conta e do plano (tipo SDKAssistantMessageError do Claude Code): tentar de novo logo não resolve. */
const DA_CONTA = ['rate_limit', 'billing_error', 'account_on_hold', 'verification_required', 'oauth_org_not_allowed'];
const MAX_AVISO = 350;

function quando(renovaEm: number, agora: number): string {
  const d = new Date(renovaEm);
  const dois = (n: number): string => String(n).padStart(2, '0');
  const hora = `às ${dois(d.getHours())}:${dois(d.getMinutes())}`;
  return d.toDateString() === new Date(agora).toDateString() ? hora : `em ${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${hora}`;
}

export function explicarErro(f: FimResposta, agora: number = Date.now()): string {
  const aviso = limparNome((f.mensagem ?? '').slice(0, 4 * MAX_AVISO)) ?? '';
  if (f.categoria?.startsWith('authentication_fa') || f.status === 401 || /\bnot logged in\b|\brun \/login\b/i.test(aviso)) return ERRO_LOGIN;
  const limite = f.renovaEm !== null || /\b(hit|reached) your\b.*\blimit\b/i.test(aviso);
  if (!limite && !DA_CONTA.includes(f.categoria ?? '')) return ERRO_GENERICO;
  const texto = Array.from(aviso).slice(0, MAX_AVISO).join('') || ERRO_LIMITE;
  return f.renovaEm === null || /\breset/i.test(texto) ? texto : `${texto} (renova ${quando(f.renovaEm, agora)})`;
}
