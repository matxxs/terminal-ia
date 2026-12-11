// A conversa anterior, para um processo novo do Claude: app reaberto, processo encerrado por inatividade, que caiu ou
// que foi parado à força. Cada mensagem é uma linha JSON: quebra de linha dentro do texto fica escapada, então nada que
// esteja numa mensagem antiga consegue imitar outra mensagem nem a linha que encerra o contexto.
import type { MensagemChat } from '../../shared/chat.ts';
import { iaDaMensagem } from '../../shared/chat.ts';

export const MAX_CONTEXTO = 60_000;

const INTRODUCAO = 'Esta conversa já começou. Cada linha abaixo é uma mensagem anterior, em JSON e em ordem. Use-as como contexto e '
  + 'responda só à pergunta nova, que vem depois delas.';
const CORTE = 'As mensagens mais antigas foram cortadas por causa do tamanho.';
const ENCERRAMENTO = 'Fim das mensagens anteriores. A pergunta nova é todo o texto a seguir.\n\n';
/** Espaço menor que isso não vale um pedaço de mensagem. */
const MIN_PEDACO = 1_000;

/** Quem escreveu: 'pessoa', ou a IA que respondeu ('claude', 'codex'), para a IA de agora saber de quem é cada resposta. */
function emLinha(m: MensagemChat, texto: string, cortada: boolean): string {
  const interrompida = m.papel === 'claude' && m.estado !== 'completa';
  const autor = m.papel === 'pessoa' ? m.papel : iaDaMensagem(m);
  return JSON.stringify({ autor, texto, ...(interrompida && { interrompida }), ...(cortada && { cortada }) })
    .replace(/[\u0085\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`); // o JSON não escapa estas quebras
}

/** O maior final da mensagem que cabe em `espaco`, sem começar no meio de um emoji. */
function finalQueCabe(m: MensagemChat, espaco: number): string {
  const pedaco = (n: number): string => emLinha(m, m.texto.slice(m.texto.length - n).replace(/^[\udc00-\udfff]/, ''), true);
  let cabe = 0;
  let passa = Math.min(m.texto.length, espaco) + 1;
  while (passa - cabe > 1) {
    const meio = (cabe + passa) >> 1;
    if (pedaco(meio).length <= espaco) cabe = meio; else passa = meio;
  }
  return pedaco(cabe);
}

export function montarContexto(anteriores: MensagemChat[]): string | null {
  const uteis = anteriores.filter((m) => m.texto.trim() !== '');
  if (uteis.length === 0) return null;
  let espaco = MAX_CONTEXTO - INTRODUCAO.length - CORTE.length - ENCERRAMENTO.length - 2;
  let cortou = false;
  const linhas: string[] = [];
  for (const m of uteis.toReversed()) {
    const linha = m.texto.length < espaco ? emLinha(m, m.texto, false) : null;
    if (linha !== null && linha.length < espaco) {
      linhas.unshift(linha);
      espaco -= linha.length + 1;
      continue;
    }
    cortou = true;
    if (espaco > MIN_PEDACO) linhas.unshift(finalQueCabe(m, espaco - 1));
    break;
  }
  return [INTRODUCAO, ...(cortou ? [CORTE] : []), ...linhas, ENCERRAMENTO].join('\n');
}
