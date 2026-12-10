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
export const ERRO_DEMORA = 'O Claude demorou demais para responder. Confira a internet e tente de novo.';
export const ERRO_OCUPADO = 'O Claude está com pedidos demais agora. Espere um pouco e tente de novo.';
export const ERRO_SALDO = 'A sua conta do Claude está sem saldo. Confira o pagamento da conta e tente de novo.';
export const ERRO_MODELO = 'O modelo padrão do seu Claude Code não está disponível na sua conta. Abra um terminal do Claude Code, escolha outro com /model e tente de novo.';
export const ERRO_RECUSA = 'O Claude não respondeu por causa das regras de uso dele. Escreva a pergunta de outra forma.';
const ERRO_LIMITE = 'O limite de uso do seu plano do Claude foi atingido.';
const ERRO_CONTA = 'A sua conta do Claude precisa de atenção. Abra um terminal do Claude Code para ver o motivo e tente de novo.';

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
  if (f.recusada) return ERRO_RECUSA;
  if (f.categoria === 'model_not_found') return ERRO_MODELO;
  if (/^credit balance is too low/i.test(aviso)) return ERRO_SALDO;
  // 429 e 529 sem ser o limite do plano, que tem texto próprio ("You've hit your...").
  if (!limite && (f.status === 529 || f.categoria === 'overloaded' || (f.categoria === 'rate_limit' && (f.demorou || /^API Error/i.test(aviso))))) return ERRO_OCUPADO;
  if (!limite && !DA_CONTA.includes(f.categoria ?? '')) return f.demorou ? ERRO_DEMORA : ERRO_GENERICO;
  // "API Error" é o texto técnico da resposta da API, com JSON: nunca aparece.
  const proprio = limite || f.categoria === 'rate_limit' ? ERRO_LIMITE : f.categoria === 'billing_error' ? ERRO_SALDO : ERRO_CONTA;
  const texto = /^API Error/i.test(aviso) ? proprio : Array.from(aviso).slice(0, MAX_AVISO).join('') || proprio;
  return f.renovaEm === null || /\breset/i.test(texto) ? texto : `${texto} (renova ${quando(f.renovaEm, agora)})`;
}
