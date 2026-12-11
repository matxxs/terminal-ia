// O que muda de uma IA para outra no Chat: o programa, a linha de comando, o processo, a leitura da resposta e os textos de
// erro. O serviço (servico.ts) e o histórico são um só para todas.
import type { IaChat } from '../../shared/chat.ts';
import { ARGUMENTOS, ARGUMENTOS_AVULSOS, acharClaude, ambienteDoChat, lerVersao, montarComando, versaoServe } from './comando.ts';
import type { Ambiente, Comando } from './comando.ts';
import { ARGUMENTOS_AVULSOS_CODEX, ARGUMENTOS_CODEX, acharCodex, ambienteDoCodex, montarComandoCodex, versaoServeCodex } from './comando-codex.ts';
import { ERRO_GENERICO, ERRO_SEM_CLAUDE, ERRO_VERSAO_ANTIGA, ERRO_VERSAO_ILEGIVEL, explicarErro } from './erros.ts';
import { ERRO_SEM_CODEX, ERRO_VERSAO_ANTIGA_CODEX, ERRO_VERSAO_ILEGIVEL_CODEX, erroDaSaidaCodex, explicarErroCodex } from './erros-codex.ts';
import { Montador } from './montador.ts';
import type { FimResposta, Mudanca } from './montador.ts';
import { MontadorCodex } from './montador-codex.ts';
import { ProcessoClaude } from './processo.ts';
import type { FimProcesso, OpcoesProcesso, ProcessoDoChat } from './processo.ts';
import { ProcessoCodex } from './processo-codex.ts';
import type { OpcoesProcessoCodex } from './processo-codex.ts';
import type { ItemClaude } from './protocolo.ts';
import type { ItemCodex } from './protocolo-codex.ts';
import type { AtividadeChat } from '../../shared/chat.ts';

export type ItemDoChat = ItemClaude | ItemCodex;

/** Monta a resposta a partir dos itens do processo da mesma IA. */
export interface MontadorDoChat {
  readonly texto: string;
  readonly atividade: AtividadeChat | null;
  readonly fim: FimResposta | null;
  /** Quando a IA deu o último sinal de vida (no começo, quando a pergunta foi feita). */
  ultimoSinal: number;
  /** Espera uma resposta inteira, calada: vale o limite maior (servico.ts). */
  readonly semStream: boolean;
  receber(i: ItemDoChat): Mudanca[];
  desistir(): FimResposta;
}

export interface AbrirProcesso {
  comando: Comando;
  pasta: string;
  prazoFechar: number;
  aoItem: (i: ItemDoChat) => void;
  aoFim: (f: FimProcesso) => void;
}

export interface Motor {
  readonly ia: IaChat;
  /** O processo sai depois de cada resposta: a próxima pergunta abre outro, com a conversa como contexto. */
  readonly umaPorProcesso: boolean;
  readonly env: Ambiente;
  readonly argumentos: readonly string[];
  /** Os da pergunta avulsa (a mensagem do commit): sem ferramentas e sem pesquisa na internet. */
  readonly argumentosAvulsos: readonly string[];
  /** Pastas que o processo usa além da de trabalho; criadas antes de abri-lo. */
  readonly pastas: readonly string[];
  readonly erros: { readonly semPrograma: string; readonly versaoAntiga: string; readonly versaoIlegivel: string };
  achar(env: Ambiente): string | null;
  comando(caminho: string, args: readonly string[], env: Ambiente): Comando;
  lerVersao: typeof lerVersao;
  versaoServe(versao: string): boolean;
  criarProcesso(o: AbrirProcesso): ProcessoDoChat;
  novoMontador(): MontadorDoChat;
  /** Como a resposta terminou, em português. */
  explicar(f: FimResposta): string;
  /** O processo saiu sem dizer como a resposta terminou. */
  erroDaSaida(f: FimProcesso): string;
}

/** O que os testes trocam. */
export interface TrocasClaude {
  acharClaude?: (env: Ambiente) => string | null;
  comando?: typeof montarComando;
  lerVersao?: typeof lerVersao;
  criarProcesso?: (o: OpcoesProcesso) => ProcessoDoChat;
}
export interface TrocasCodex {
  achar?: (env: Ambiente) => string | null;
  comando?: (caminho: string, args: readonly string[], env: Ambiente) => Comando;
  lerVersao?: typeof lerVersao;
  criarProcesso?: (o: OpcoesProcessoCodex) => ProcessoDoChat;
}

export function motorClaude(env: Ambiente, t: TrocasClaude = {}): Motor {
  return {
    ia: 'claude', umaPorProcesso: false, env: ambienteDoChat(env), argumentos: ARGUMENTOS, argumentosAvulsos: ARGUMENTOS_AVULSOS, pastas: [],
    erros: { semPrograma: ERRO_SEM_CLAUDE, versaoAntiga: ERRO_VERSAO_ANTIGA, versaoIlegivel: ERRO_VERSAO_ILEGIVEL },
    achar: t.acharClaude ?? acharClaude,
    comando: (caminho, args, e) => (t.comando ?? montarComando)(caminho, args, e),
    lerVersao: t.lerVersao ?? lerVersao,
    versaoServe,
    criarProcesso: t.criarProcesso ?? ((o) => new ProcessoClaude(o)),
    novoMontador: () => new Montador(),
    explicar: (f) => explicarErro(f),
    erroDaSaida: (f) => (f.opcaoDesconhecida ? ERRO_VERSAO_ANTIGA : ERRO_GENERICO),
  };
}

/** `dados`: pasta do app para os bancos do Codex (CODEX_SQLITE_HOME). */
export function motorCodex(env: Ambiente, dados: string, t: TrocasCodex = {}): Motor {
  return {
    ia: 'codex', umaPorProcesso: true, env: ambienteDoCodex(env, dados), argumentos: ARGUMENTOS_CODEX, argumentosAvulsos: ARGUMENTOS_AVULSOS_CODEX,
    pastas: [dados],
    erros: { semPrograma: ERRO_SEM_CODEX, versaoAntiga: ERRO_VERSAO_ANTIGA_CODEX, versaoIlegivel: ERRO_VERSAO_ILEGIVEL_CODEX },
    achar: t.achar ?? acharCodex,
    comando: t.comando ?? montarComandoCodex,
    lerVersao: t.lerVersao ?? lerVersao,
    versaoServe: versaoServeCodex,
    criarProcesso: t.criarProcesso ?? ((o) => new ProcessoCodex(o)),
    novoMontador: () => new MontadorCodex(),
    explicar: explicarErroCodex,
    erroDaSaida: (f) => erroDaSaidaCodex(f.opcaoDesconhecida, f.aviso ?? null),
  };
}
