// O que a pessoa lê quando o Codex não responde. Ele só manda texto livre em inglês, sem categoria: o reconhecimento é pelo
// texto, com as mensagens medidas no 0.175.0. As conhecidas viram português; as outras aparecem como "Mensagem do Codex".
import { limparNome } from '../../shared/nome-terminal.ts';
import { VERSAO_MINIMA_CODEX } from './comando-codex.ts';
import { ERRO_GENERICO } from './erros.ts';
import type { FimResposta } from './montador.ts';

export const ERRO_SEM_CODEX = 'O Chat usa o Codex, que não foi encontrado neste computador.';
export const ERRO_VERSAO_ANTIGA_CODEX = `O Chat precisa do Codex ${VERSAO_MINIMA_CODEX} ou mais novo. Atualize o Codex e tente de novo.`;
export const ERRO_VERSAO_ILEGIVEL_CODEX = 'Não foi possível conferir a versão do Codex. Veja se ele abre em um terminal e tente de novo.';
export const ERRO_LOGIN_CODEX = 'Entre na sua conta do Codex: abra um terminal, digite codex login e tente de novo.';
export const ERRO_COTA_CODEX = 'A sua conta do Codex está sem créditos. Confira o plano e o pagamento da conta e tente de novo.';
export const ERRO_LIMITE_CODEX = 'O limite de uso do seu plano do Codex foi atingido.';
export const ERRO_OCUPADO_CODEX = 'O Codex está com pedidos demais ou com problemas agora. Espere um pouco e tente de novo.';
export const ERRO_REDE_CODEX = 'O Codex não conseguiu se conectar. Confira a internet e tente de novo.';
export const ERRO_DEMORA_CODEX = 'O Codex demorou demais para responder. Confira a internet e tente de novo.';
const PREFIXO = 'Mensagem do Codex: ';
const MAX_AVISO = 350;

const LOGIN = /\b401\b|unauthori[sz]ed|not logged in|\blog ?in\b|authenticat|api key|access token|refresh token|token (has )?expired/i;
const COTA = /quota exceeded|insufficient[_ ]quota|billing details/i;
const LIMITE = /\b(hit|reached) your\b.*\b(usage )?limit\b|usage[_ ]limit[_ ]reached/i;
const OCUPADO = /high demand|overloaded|server had an error|internal server error|service unavailable|\b50[0-4]\b|\b529\b|\brate limit/i;
const REDE = /waiting for network|connection failed|error sending request|stream disconnected|transport error|network error|os error \d+|timed out|dns|could not resolve/i;

/** "try again at 6:37 PM" → "às 18:37". Outro formato fica sem a hora. */
function hora(aviso: string): string | null {
  const h = /\btry again at (\d{1,2}):(\d{2})\s*([ap])\.?\s*m\b/i.exec(aviso);
  if (!h) return null;
  const doze = Number(h[1]) % 12 + (h[3]!.toLowerCase() === 'p' ? 12 : 0);
  return Number(h[1]) > 12 || Number(h[2]) > 59 ? null : `às ${String(doze).padStart(2, '0')}:${h[2]}`;
}

export function explicarErroCodex(f: FimResposta): string {
  const aviso = limparNome((f.mensagem ?? '').slice(0, 4 * MAX_AVISO)) ?? '';
  if (aviso === '') return f.demorou ? ERRO_DEMORA_CODEX : ERRO_GENERICO;
  if (LIMITE.test(aviso)) {
    const quando = hora(aviso);
    return quando === null ? ERRO_LIMITE_CODEX : `${ERRO_LIMITE_CODEX} Tente de novo ${quando}.`;
  }
  if (COTA.test(aviso)) return ERRO_COTA_CODEX;
  if (LOGIN.test(aviso)) return ERRO_LOGIN_CODEX;
  if (OCUPADO.test(aviso)) return ERRO_OCUPADO_CODEX;
  if (REDE.test(aviso)) return ERRO_REDE_CODEX;
  if (f.demorou) return ERRO_DEMORA_CODEX;
  return PREFIXO + Array.from(aviso).slice(0, MAX_AVISO).join('');
}

/** O processo saiu sem dizer como a resposta terminou. O que ele escreveu no stderr não aparece: pode ter caminhos e detalhes. */
export function erroDaSaidaCodex(opcaoDesconhecida: boolean, aviso: string | null): string {
  if (opcaoDesconhecida) return ERRO_VERSAO_ANTIGA_CODEX;
  return aviso !== null && LOGIN.test(aviso) ? ERRO_LOGIN_CODEX : ERRO_GENERICO;
}
