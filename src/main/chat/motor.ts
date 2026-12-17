// O que muda de uma IA para outra no Chat: o programa, a linha de comando, o processo, a leitura da resposta e os textos de
// erro. O serviço (servico.ts) e o histórico são um só para todas.
import type { IaChat } from '../../shared/chat.ts';
import { modeloValido, type Esforco } from '../../shared/contas.ts';
import { OPCAO_DE_ESFORCO } from '../contas/comandos.ts';
import { ambienteDaConta } from '../contas/pasta.ts';
import { NOME_DA_CLI } from '../../shared/nome-terminal.ts';
import { ARGUMENTOS, ARGUMENTOS_AVULSOS, acharClaude, ambienteDoChat, lerVersao, montarComando, versaoServe } from './comando.ts';
import type { Ambiente, Comando } from './comando.ts';
import { ARGUMENTOS_AVULSOS_CODEX, ARGUMENTOS_CODEX, acharCodex, ambienteDoCodex, montarComandoCodex, versaoServeCodex } from './comando-codex.ts';
import { ERRO_GENERICO, ERRO_LOGIN, ERRO_SEM_CLAUDE, ERRO_VERSAO_ANTIGA, ERRO_VERSAO_ILEGIVEL, explicarErro } from './erros.ts';
import { ERRO_LOGIN_CODEX, ERRO_SEM_CODEX, ERRO_VERSAO_ANTIGA_CODEX, ERRO_VERSAO_ILEGIVEL_CODEX, erroDaSaidaCodex, explicarErroCodex } from './erros-codex.ts';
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

/** A conta em que o Chat abre (CLIs e modelos). `pasta` null: a Principal; `modelo` e `esforco` null: o padrão da IA. */
export interface ContaDoChat { pasta: string | null; nome: string; modelo: string | null; esforco: Esforco | null }
export const NA_PRINCIPAL: ContaDoChat = Object.freeze({ pasta: null, nome: 'Principal', modelo: null, esforco: null });

export interface Motor {
  readonly ia: IaChat;
  /** Por que este não abre processo nenhum: a conta do Chat que não deu para ler. Ela nunca vira a Principal. */
  readonly recusa?: string;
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
  /** O mesmo motor na conta `c`: o ambiente que leva à pasta dela, e o modelo e o esforço dela na linha de comando. */
  naConta(c: ContaDoChat): Motor;
}

/**
 * Numa conta extra, o login é pela tela "CLIs e modelos": o /login de um terminal, ou o `codex login`, entraria na Principal ou na
 * conta da pasta, e o Chat continuaria sem login.
 */
function comLoginDaConta(m: Motor, c: ContaDoChat): Motor {
  if (c.pasta === null) return m;
  const login = m.ia === 'claude' ? ERRO_LOGIN : ERRO_LOGIN_CODEX;
  const texto = `Entre na conta ${c.nome} do ${NOME_DA_CLI[m.ia]}: em "CLIs e modelos", abra "Gerenciar" no cartão dela e use "Entrar".`;
  const trocar = (t: string): string => (t === login ? texto : t);
  return { ...m, explicar: (f) => trocar(m.explicar(f)), erroDaSaida: (f) => trocar(m.erroDaSaida(f)) };
}

/** Como no terminal (pty-manager.ts e contas/comandos.ts): --model e o esforço de cada IA. */
function opcoesDaConta(ia: IaChat, c: ContaDoChat): string[] {
  return [...(modeloValido(c.modelo) ? ['--model', c.modelo] : []), ...(c.esforco === null ? [] : OPCAO_DE_ESFORCO[ia](c.esforco))];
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

/** `c`: a conta; a pasta dela é criada antes de abrir o processo (sem login, a IA responde que falta entrar). */
export function motorClaude(env: Ambiente, t: TrocasClaude = {}, c: ContaDoChat = NA_PRINCIPAL): Motor {
  const opcoes = opcoesDaConta('claude', c);
  return comLoginDaConta({
    ia: 'claude', umaPorProcesso: false, env: ambienteDoChat(ambienteDaConta(env, 'claude', c.pasta)),
    argumentos: [...ARGUMENTOS, ...opcoes], argumentosAvulsos: [...ARGUMENTOS_AVULSOS, ...opcoes], pastas: c.pasta === null ? [] : [c.pasta],
    erros: { semPrograma: ERRO_SEM_CLAUDE, versaoAntiga: ERRO_VERSAO_ANTIGA, versaoIlegivel: ERRO_VERSAO_ILEGIVEL },
    achar: t.acharClaude ?? acharClaude,
    comando: (caminho, args, e) => (t.comando ?? montarComando)(caminho, args, e),
    lerVersao: t.lerVersao ?? lerVersao,
    versaoServe,
    criarProcesso: t.criarProcesso ?? ((o) => new ProcessoClaude(o)),
    novoMontador: () => new Montador(),
    explicar: (f) => explicarErro(f),
    erroDaSaida: (f) => (f.opcaoDesconhecida ? ERRO_VERSAO_ANTIGA : ERRO_GENERICO),
    naConta: (outra) => motorClaude(env, t, outra),
  }, c);
}

/** Antes do "-" final, que diz que a pergunta vem pela entrada. */
function antesDoTraco(args: readonly string[], opcoes: readonly string[]): string[] {
  const i = args.lastIndexOf('-');
  return [...args.slice(0, i), ...opcoes, ...args.slice(i)];
}

/**
 * `dados`: pasta do app para os bancos do Codex (CODEX_SQLITE_HOME). `c`: a conta. --ignore-user-config deixa de fora o config.toml da
 * pasta dela (contas/pasta.ts), e com ele a ordem de ler o login do arquivo: na conta extra, ela vai na linha de comando.
 */
export function motorCodex(env: Ambiente, dados: string, t: TrocasCodex = {}, c: ContaDoChat = NA_PRINCIPAL): Motor {
  const opcoes = [...(c.pasta === null ? [] : ['-c', 'cli_auth_credentials_store=file']), ...opcoesDaConta('codex', c)];
  return comLoginDaConta({
    ia: 'codex', umaPorProcesso: true, env: ambienteDoCodex(ambienteDaConta(env, 'codex', c.pasta), dados),
    argumentos: antesDoTraco(ARGUMENTOS_CODEX, opcoes), argumentosAvulsos: antesDoTraco(ARGUMENTOS_AVULSOS_CODEX, opcoes),
    pastas: c.pasta === null ? [dados] : [dados, c.pasta],
    erros: { semPrograma: ERRO_SEM_CODEX, versaoAntiga: ERRO_VERSAO_ANTIGA_CODEX, versaoIlegivel: ERRO_VERSAO_ILEGIVEL_CODEX },
    achar: t.achar ?? acharCodex,
    comando: t.comando ?? montarComandoCodex,
    lerVersao: t.lerVersao ?? lerVersao,
    versaoServe: versaoServeCodex,
    criarProcesso: t.criarProcesso ?? ((o) => new ProcessoCodex(o)),
    novoMontador: () => new MontadorCodex(),
    explicar: explicarErroCodex,
    erroDaSaida: (f) => erroDaSaidaCodex(f.opcaoDesconhecida, f.aviso ?? null),
    naConta: (outra) => motorCodex(env, dados, t, outra),
  }, c);
}
