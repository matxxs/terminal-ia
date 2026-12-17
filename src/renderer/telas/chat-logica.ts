// Lógica pura (sem DOM) do Chat: testada em test/chat-logica.test.ts. O estado das conversas está em chat-estado.ts.
import type { Resp } from '../../shared/api.ts';
import { MAX_PERGUNTA, MAX_TITULO_CONVERSA, NOME_IA, iaDaMensagem } from '../../shared/chat.ts';
import type { AtividadeChat, IaChat, MensagemChat } from '../../shared/chat.ts';
import { temTextoVisivel } from '../../shared/nome.ts';
import { limparNome } from '../../shared/nome-terminal.ts';

/** Faz um pedido ao main. Se a chamada nem chegou a responder, é uma recusa como as outras, com `falha` no lugar do motivo. */
export async function pedir<T>(fn: () => Promise<Resp<T>>, falha: string): Promise<Resp<T>> {
  try { return await fn(); } catch { return { ok: false, erro: falha }; }
}

export interface GrupoHistorico<T> { nome: string; conversas: T[] }

/** Número do dia no calendário da pessoa: a diferença não muda com o horário de verão. */
function diaDoCalendario(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
}

/** Da mais recente para a mais antiga, nos grupos que têm alguma conversa. */
export function agruparPorDia<T extends { atualizadaEm: number }>(conversas: readonly T[], agora: number): GrupoHistorico<T>[] {
  const hoje = diaDoCalendario(agora);
  const grupos: (GrupoHistorico<T> & { ate: number })[] = [
    { nome: 'Hoje', ate: 0, conversas: [] }, { nome: 'Ontem', ate: 1, conversas: [] },
    { nome: 'Últimos 7 dias', ate: 7, conversas: [] }, { nome: 'Mais antigas', ate: Infinity, conversas: [] },
  ];
  for (const c of [...conversas].sort((a, b) => b.atualizadaEm - a.atualizadaEm)) {
    const atras = hoje - diaDoCalendario(c.atualizadaEm);
    grupos.find((g) => atras <= g.ate)!.conversas.push(c);
  }
  return grupos.filter((g) => g.conversas.length > 0).map(({ nome, conversas: c }) => ({ nome, conversas: c }));
}

export const TITULO_VAZIO = 'Nova conversa';

/** Até `maximo` caracteres, com reticências, sem partir emoji nem letra com acento separado. */
function cortar(texto: string, maximo: number): string {
  if (Array.from(texto.slice(0, maximo * 2 + 1)).length <= maximo) return texto;
  let saida = '';
  let total = 1; // as reticências
  for (const { segment } of new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(texto.slice(0, maximo * 12))) {
    total += Array.from(segment).length;
    if (total > maximo) break;
    saida += segment;
  }
  return saida.trimEnd() + '…';
}

/** Nome à vista enquanto o main não responde com o dele: a primeira linha com texto da pergunta. */
export function tituloDaPergunta(texto: string): string {
  for (const linha of texto.split('\n')) {
    const limpa = limparNome(linha.slice(0, 2000));
    if (limpa !== null) return cortar(limpa, MAX_TITULO_CONVERSA);
  }
  return TITULO_VAZIO;
}

export function validarTitulo(bruto: string): { ok: true; titulo: string } | { ok: false; erro: string } {
  const titulo = limparNome(bruto);
  if (titulo === null) return { ok: false, erro: 'Digite um nome para a conversa.' };
  if (Array.from(titulo).length > MAX_TITULO_CONVERSA) return { ok: false, erro: `O nome pode ter no máximo ${MAX_TITULO_CONVERSA} caracteres.` };
  return { ok: true, titulo };
}

/** O que vai ao Claude: sem as linhas vazias do começo nem os espaços do fim. O recuo da primeira linha fica. */
export function prepararPergunta(texto: string): string {
  const semFim = texto.trimEnd();
  const primeiro = semFim.search(/\S/);
  return primeiro < 0 ? '' : semFim.slice(semFim.lastIndexOf('\n', primeiro) + 1);
}

export type SituacaoEnvio = 'pode' | 'vazia' | 'longa' | 'respondendo' | 'carregando' | 'indisponivel';

export function situacaoDoEnvio(p: { texto: string; ocupada: boolean; disponivel: boolean; /** As mensagens já estão na tela. */ pronta: boolean }): SituacaoEnvio {
  if (!p.disponivel) return 'indisponivel';
  const pergunta = prepararPergunta(p.texto);
  if (!temTextoVisivel(pergunta)) return 'vazia';
  if (pergunta.length > MAX_PERGUNTA) return 'longa';
  if (!p.pronta) return 'carregando';
  return p.ocupada ? 'respondendo' : 'pode';
}

const numero = new Intl.NumberFormat('pt-BR');

/** Linha acima do campo. `tentou`: a pessoa apertou Enter com a resposta em andamento. */
export function avisoDoEnvio(s: SituacaoEnvio, texto: string, tentou: boolean): string | null {
  if (s === 'longa') {
    return `A pergunta tem ${numero.format(prepararPergunta(texto).length)} caracteres, e o limite é ${numero.format(MAX_PERGUNTA)}. Encurte o texto para enviar.`;
  }
  if (s === 'respondendo' && tentou) return 'Espere a resposta terminar, ou clique em Parar, para enviar a próxima pergunta.';
  return null;
}

/** A pergunta que não foi enviada volta ao campo, sem apagar o que a pessoa escreveu depois. */
export function juntarRascunho(pergunta: string, escritoDepois: string): string {
  if (pergunta.trim() === '') return escritoDepois;
  return escritoDepois.trim() === '' ? pergunta : `${pergunta}\n\n${escritoDepois}`;
}

export type TeclaCampo = Pick<KeyboardEvent, 'key' | 'keyCode' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'isComposing' | 'repeat'>;
/** 'engolir': a tecla não faz nada. 'acento': só o acento entra no texto, sem pular linha. 'navegador': segue normal. */
export type AcaoTecla = 'enviar' | 'engolir' | 'acento' | 'navegador';

export function acaoDaTecla(e: TeclaCampo, acentoPendente: boolean): AcaoTecla {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return 'navegador';
  if (acentoPendente) return 'acento';
  if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return 'navegador';
  return e.repeat ? 'engolir' : 'enviar';
}

/** No Windows, a tecla de acento (´ ~ ^) não abre composição: só a tecla seguinte diz o que será escrito. */
export function acentoDepoisDaTecla(pendente: boolean, key: string): boolean {
  if (key === 'Dead') return !pendente;
  return pendente && ['Shift', 'Control', 'Alt', 'AltGraph', 'CapsLock'].includes(key);
}

export interface MedidaRolagem { rolagem: number; altura: number; total: number }

const FOLGA_FIM = 48;
const faltaParaOFim = (m: MedidaRolagem): number => m.total - m.altura - m.rolagem;

export function estaNoFim(m: MedidaRolagem): boolean {
  return faltaParaOFim(m) <= FOLGA_FIM;
}

/**
 * A tela acompanha o texto que chega? Subir, mesmo pouco, para de acompanhar: senão o próximo pedaço puxaria a pessoa de
 * volta. `antes`: a rolagem na última medida. Se ela não mudou, quem mudou foi o conteúdo, que pode ter encurtado (trecho
 * refeito) e deixado no fim quem lia mais acima: isso não é pedir para acompanhar.
 */
export function seguirDepoisDeRolar(seguia: boolean, antes: number, m: MedidaRolagem): boolean {
  if (m.rolagem < antes - 0.5) return faltaParaOFim(m) <= 2;
  return seguia || (m.rolagem > antes + 0.5 && estaNoFim(m));
}

const MAX_TERMO = 120;

/** O Codex não manda a resposta aos pedaços: até ela chegar inteira, ele está escrevendo. */
export function textoDaAtividade(a: AtividadeChat, ia: IaChat = 'claude'): string {
  if (a.tipo === 'pensando') return ia === 'codex' ? 'Codex está escrevendo…' : 'Pensando…';
  const termo = a.termo === null ? null : limparNome(a.termo.slice(0, 2000));
  return termo === null ? 'Pesquisando na internet…' : `Pesquisando: ${cortar(termo, MAX_TERMO)}`;
}

/** O que se perdeu ao parar, além de "Resposta interrompida"; null: o que veio fica. */
export function textoDaParada(ia: IaChat): string | null {
  return ia === 'codex' ? 'O Codex só entrega a resposta no fim, e ela se perdeu.' : null;
}

export const ERRO_PADRAO = 'Não foi possível responder.';

/** O que o leitor de tela ouve quando a resposta da conversa aberta termina. `plano`: a resposta sem a formatação. */
export function anuncioDoFim(m: Pick<MensagemChat, 'estado' | 'erro' | 'ia'>, plano: string): string {
  if (m.estado === 'erro') return m.erro ?? ERRO_PADRAO;
  const ia = iaDaMensagem(m);
  if (m.estado === 'parada') return ['Resposta interrompida.', textoDaParada(ia)].filter((x) => x !== null).join(' ');
  return `${NOME_IA[ia]} respondeu: ${plano}`;
}
