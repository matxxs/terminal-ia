import type { Resp } from './api.ts';

// Contrato do Chat entre o main (processo do Claude e banco) e a tela. Desenho em
// docs/superpowers/specs/2026-12-10-terminal-ia-v2-chat-design.md.

export const MAX_PERGUNTA = 50_000;
export const MAX_TITULO_CONVERSA = 60;

export type PapelChat = 'pessoa' | 'claude';
/** 'parada': interrompida pela pessoa, ou o app fechou no meio. O texto que já veio continua na mensagem. */
export type EstadoMensagem = 'escrevendo' | 'completa' | 'parada' | 'erro';

export interface ConversaChat {
  id: string;
  titulo: string;
  criadaEm: number;
  /** Hora da última mensagem: ordena e agrupa o histórico. */
  atualizadaEm: number;
  respondendo: boolean;
}

export interface MensagemChat {
  id: string;
  conversaId: string;
  papel: PapelChat;
  /** Markdown na resposta; texto puro na pergunta. Não confiável nos dois casos. */
  texto: string;
  estado: EstadoMensagem;
  /** Explicação em português quando o estado é 'erro'; null nos outros. */
  erro: string | null;
  criadaEm: number;
}

/** O que o Claude faz antes de escrever, ou entre dois trechos. null: está escrevendo ou terminou. */
export type AtividadeChat = { tipo: 'pensando' } | { tipo: 'pesquisando'; termo: string | null };

/**
 * Eventos do main para a tela, em ordem entre si, mas não em relação às respostas das chamadas. Por isso 'texto'
 * traz `inicio`: quantos caracteres da mensagem (unidades UTF-16) vêm antes deste pedaço. `inicio` dentro do texto já
 * recebido: a resposta foi refeita a partir dali (a conexão caiu), e o pedaço substitui tudo o que vinha depois.
 */
export type EventoChat =
  | { tipo: 'texto'; conversaId: string; mensagemId: string; inicio: number; texto: string }
  | { tipo: 'atividade'; conversaId: string; mensagemId: string; atividade: AtividadeChat | null }
  /** Estado final da resposta, com o texto inteiro: vale mais do que os pedaços recebidos. */
  | { tipo: 'mensagem'; mensagem: MensagemChat; salva: boolean }
  /** Conversa criada, renomeada, com mensagem nova, ou que começou ou parou de responder. */
  | { tipo: 'conversa'; conversa: ConversaChat }
  | { tipo: 'apagada'; conversaId: string };

export interface EnvioChat { conversa: ConversaChat; pergunta: MensagemChat; resposta: MensagemChat }

export interface ApiChat {
  /** motivo em português quando não dá para usar (ex.: Claude Code não instalado). */
  disponivel(): Promise<Resp<{ disponivel: boolean; motivo: string | null }>>;
  /** Da mais recente para a mais antiga. Com texto, só as que têm o texto no nome ou nas mensagens. */
  listar(busca?: string): Promise<Resp<ConversaChat[]>>;
  abrir(conversaId: string): Promise<Resp<{ conversa: ConversaChat; mensagens: MensagemChat[] }>>;
  /** null cria a conversa. A resposta volta vazia, em 'escrevendo', e o texto chega pelos eventos. */
  enviar(conversaId: string | null, texto: string): Promise<Resp<EnvioChat>>;
  /** Refaz a última resposta que deu erro ou foi parada, sem repetir a pergunta. */
  tentarDeNovo(conversaId: string): Promise<Resp<EnvioChat>>;
  parar(conversaId: string): Promise<Resp<null>>;
  renomear(conversaId: string, titulo: string): Promise<Resp<ConversaChat>>;
  apagar(conversaId: string): Promise<Resp<null>>;
  /** Só http e https; abre no navegador do computador. */
  abrirLink(url: string): Promise<Resp<null>>;
  aoEvento(cb: (e: EventoChat) => void): () => void;
}
