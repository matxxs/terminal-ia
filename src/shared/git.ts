// Git no app (painel Commit, menu do ramo e junção): o que passa entre o main e a tela. Desenho em
// docs/superpowers/specs/2026-12-11-terminal-ia-v2-git-design.md. Caminhos com "/", a partir da pasta do projeto.
import type { TerminalReg } from '../main/db.ts';
import type { Resp } from './api.ts';
import type { IaChat } from './chat.ts';

/** M alterado, A novo, D apagado: em relação ao último commit. */
export type MarcaMudanca = 'M' | 'A' | 'D';
/**
 * Mudança que o painel mostra mas não manda no commit (resolve-se pelo terminal): `repositorio`, outro repositório dentro da
 * pasta (uma worktree, um clone); `tirado`, arquivo tirado do git (git rm --cached), que continua na pasta.
 */
export type MudancaFixa = 'repositorio' | 'tirado';
/** `parcial`: parte dele já está no índice (git add de um pedaço); o commit leva o arquivo inteiro, como está na pasta. */
export interface Mudanca { caminho: string; marca: MarcaMudanca; parcial?: true; fixo?: MudancaFixa }

/**
 * Conflito que não é de texto com marcas. `binario` (o git não junta) e `semMarcas` (sem marcas e sem `git add`; o app foi
 * aberto depois que alguém as tirou): escolha um lado, ou o arquivo como está. `apagado`: mudado de um lado e apagado do outro;
 * manter ou apagar. `submodulo` e `outro` (os dois apagaram, ou um só criou: renomeações): pelo terminal.
 */
export type TipoConflito = 'binario' | 'semMarcas' | 'apagado' | 'submodulo' | 'outro';
/** `seu`/`chega`: a versão do ramo atual ou a do que chega (binário); `manter`: o arquivo como está na pasta; `apagar`. */
export type EscolhaConflito = 'seu' | 'chega' | 'manter' | 'apagar';
export const ESCOLHAS_CONFLITO: readonly EscolhaConflito[] = ['seu', 'chega', 'manter', 'apagar'];
/** O que cada tipo aceita (submódulo e outro: nada pelo app). */
export const ESCOLHAS_DO_TIPO: Readonly<Record<TipoConflito, readonly EscolhaConflito[]>> = {
  binario: ['seu', 'chega', 'manter'], semMarcas: ['seu', 'chega', 'manter'], apagado: ['manter', 'apagar'], submodulo: [], outro: [],
};

/**
 * Arquivo da junção. De texto (sem `tipo`): `pronto` quando não tem mais marcas de conflito (ainda pode estar sem `git add`;
 * concluir faz isso). Com `tipo`: `pronto` só quando o git já não o tem como em conflito (a escolha foi feita).
 * `apagou`: no tipo apagado, que lado apagou (`seu`, o ramo atual; `chega`, o que chega).
 * `fora`: está no repositório, fora da pasta do projeto; `caminho` é então a partir da raiz do repositório.
 */
export interface ArquivoConflito { caminho: string; pronto: boolean; tipo?: TipoConflito; apagou?: 'seu' | 'chega'; fora?: true }

export interface Juncao {
  /** O ramo que chega ("feature/desconto"), como o git anotou ao começar a junção. */
  chega: string;
  conflitos: ArquivoConflito[];
}

export interface EstadoGit {
  repositorio: true;
  /** null: fora de um ramo (destacado). */
  ramo: string | null;
  /** O par no servidor ("origin/main"); null: o ramo ainda não foi publicado. */
  servidor: string | null;
  /** O projeto tem algum servidor (remote). */
  temRemoto: boolean;
  /** Os nomes dos servidores (git remote), em ordem. */
  remotos: string[];
  /** Commits do servidor que faltam aqui e daqui que faltam lá (desde a última busca). */
  puxar: number;
  enviar: number;
  mudancas: Mudanca[];
  /** Mais mudanças do que as mostradas (MAX_MUDANCAS). */
  cortado: boolean;
  /**
   * Arquivos com nome que o Windows não aceita (caractere de controle, nome reservado), no repositório inteiro: os do HEAD e os
   * mudados na pasta do projeto. Ficam de fora da lista, e o commit pelo painel é recusado (textoNomesInvalidos): o commit com
   * caminhos refaz o índice a partir do HEAD, e o git do Windows grava esses arquivos como apagados.
   */
  recusados: number;
  /**
   * Os nomes do HEAD não puderam ser conferidos (git ls-tree falhou: clone parcial, tempo esgotado). O painel mostra tudo, mas o
   * commit pelo painel é recusado (TEXTO_NOMES_NAO_CONFERIDOS): desconhecido nunca vale como "sem nomes inválidos".
   */
  nomesNaoConferidos?: true;
  juncao: Juncao | null;
}
export type EstadoRepo = EstadoGit | { repositorio: false };

/**
 * Resultado de uma ação: o estado depois dela e, às vezes, um aviso ("Já estava em dia."). `atencao`: o aviso pede leitura
 * (um commit ficou para trás), e a tela o mostra numa janela, não só na linha de situação.
 */
export interface Feito { estado: EstadoRepo; aviso: string | null; atencao?: true }
/** `divergiu`: os dois lados mudaram e nada foi feito; a tela pergunta e, com o sim, chama puxar(id, true). */
export interface Puxado extends Feito { divergiu: boolean }

export interface ListaRamos {
  atual: string | null;
  /** Ramos deste computador. */
  locais: string[];
  /** Ramos do servidor ("origin/feature/x"), da última busca. */
  remotos: string[];
  /** Os remotos sem ramo daqui com o mesmo nome: trocar para um deles cria o daqui, ligado a ele. */
  soNoServidor: string[];
}

export interface Sugestao { ia: IaChat; mensagem: string }

export const MAX_MUDANCAS = 5000;
export const MAX_MENSAGEM = 20_000;
export const MAX_NOME_RAMO = 200;
/** Até quanto das mudanças marcadas vai para a IA, em caracteres. */
export const LIMITE_SUGESTAO = 24_000;

/** Nome de ramo ou de servidor (remote) que a tela pode mandar: o resto quem confere é o git (check-ref-format) ou a lista de ramos. */
export function nomeDeRefAceito(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_NOME_RAMO && !v.startsWith('-') && !/[\u0000- \u007f\\]/.test(v);
}

const plural = (n: number, um: string, varios: string): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
export const textoCommits = (n: number): string => plural(n, 'commit', 'commits');
export const textoArquivos = (n: number): string => plural(n, 'arquivo', 'arquivos');
/** A recusa do commit pelo painel (no main) e o aviso dela no painel: o mesmo texto. */
export const textoNomesInvalidos = (n: number): string => `Há ${textoArquivos(n)} com nome que o Windows não aceita neste repositório; `
  + `um commit pelo painel ${n === 1 ? 'o' : 'os'} apagaria. Faça este commit pelo terminal (git add e git commit, sem nomes de arquivo).`;
/** A recusa quando os nomes do repositório não puderam ser conferidos, e a nota dela no painel: o mesmo texto. */
export const TEXTO_NOMES_NAO_CONFERIDOS = 'Não deu para conferir os nomes dos arquivos deste repositório; faça este commit pelo terminal.';

/** O que a pessoa pode cancelar enquanto está na rede; publicar o ramo também é 'enviar'. */
export type OperacaoDeRede = 'puxar' | 'enviar';
/** `operacao` null: nada mais a cancelar (a rede acabou, ou o puxar está gravando os arquivos). */
export interface AvisoDeRede { projetoId: number; operacao: OperacaoDeRede | null }
export function avisoDeRedeValido(v: unknown): v is AvisoDeRede {
  const a = v as AvisoDeRede | null;
  return typeof a === 'object' && a !== null && Number.isSafeInteger(a.projetoId) && (a.operacao === null || a.operacao === 'puxar' || a.operacao === 'enviar');
}

/** O que a tela usa do git. Todas as respostas de erro trazem o resumo em `erro` e o texto do git em `detalhe`. */
export interface ApiGit {
  estado(projetoId: number): Promise<Resp<EstadoRepo>>;
  /** Busca no servidor (fetch) e devolve o estado com as contas novas. */
  buscar(projetoId: number): Promise<Resp<EstadoRepo>>;
  /** Só avança; com `juntar`, junta os dois lados (a pessoa respondeu que sim). */
  puxar(projetoId: number, juntar: boolean): Promise<Resp<Puxado>>;
  enviar(projetoId: number): Promise<Resp<Feito>>;
  /** Publica o ramo atual no servidor `remoto` (um de EstadoGit.remotos). */
  publicar(projetoId: number, remoto: string): Promise<Resp<Feito>>;
  /** Para o puxar, o enviar ou o publicar que está na rede: ele responde com `codigo: 'cancelado'`. Fora dela, não faz nada. */
  cancelar(projetoId: number): Promise<Resp<null>>;
  /** Puxar ou enviar entrou na rede (dá para cancelar) ou saiu dela. */
  aoMudarRede(cb: (a: AvisoDeRede) => void): () => void;
  commit(projetoId: number, mensagem: string, caminhos: string[]): Promise<Resp<Feito>>;
  /** A mensagem sugerida pela IA do Chat, a partir só das mudanças marcadas. Nada vai para o commit. */
  sugerir(projetoId: number, caminhos: string[]): Promise<Resp<Sugestao>>;
  /** Para a sugestão em andamento: sugerir responde com `codigo: 'cancelado'`. */
  cancelarSugestao(projetoId: number): Promise<Resp<null>>;
  /** No conflito que não é de texto: fica com um lado, com o arquivo como está, ou o apaga (ESCOLHAS_DO_TIPO). */
  escolher(projetoId: number, caminho: string, escolha: EscolhaConflito): Promise<Resp<Feito>>;
  ramos(projetoId: number): Promise<Resp<ListaRamos>>;
  trocar(projetoId: number, ramo: string): Promise<Resp<Feito>>;
  criarRamo(projetoId: number, ramo: string): Promise<Resp<Feito>>;
  juntar(projetoId: number, ramo: string): Promise<Resp<Feito>>;
  desfazerJuncao(projetoId: number): Promise<Resp<Feito>>;
  concluirJuncao(projetoId: number): Promise<Resp<Feito>>;
  /** Abre um terminal da IA do Chat no projeto, já com o pedido de resolver os conflitos sem commit. */
  resolverComIa(projetoId: number): Promise<Resp<TerminalReg>>;
}

/** Configurações → Parâmetros: o comando que vai na frente do pedido de "Corrigir com agente" (ex.: /altis-git-merge). */
export const CHAVE_COMANDO_AGENTE = 'conflito.comandoAgente';
export const MAX_COMANDO_AGENTE = 80;

/** Texto seguro como argumento de uma CLI aberta por .cmd (prepararArgumentos, pty-manager.ts): sem aspas, %, ! nem controle. */
export const seguroNoComando = (t: string): boolean => !/["%!\u0000-\u001f\u007f]/.test(t);

/** Por que o comando do agente não serve (null: serve). Vazio serve: vale o pedido padrão. */
export function erroDoComandoAgente(v: unknown): string | null {
  if (typeof v !== 'string') return 'Comando inválido.';
  if (/[\r\n\u0085\u2028\u2029]/.test(v)) return 'Use uma linha só.';
  if (v.length > MAX_COMANDO_AGENTE) return `Use até ${MAX_COMANDO_AGENTE} caracteres.`;
  if (!seguroNoComando(v)) return 'Sem aspas, % nem !.';
  if (v.trim().startsWith('-')) return 'Comece pelo comando (ex.: /altis-git-merge).'; // viraria uma opção da CLI
  return null;
}

/** O comando guardado, pronto para usar: sem espaços nas pontas; '' quando falta ou não serve (vale o pedido padrão). */
export function comandoDoAgente(v: unknown): string {
  return typeof v === 'string' && erroDoComandoAgente(v) === null ? v.trim() : '';
}

/** O pedido que vai para a IA, num argumento só: o comando na frente do pedido de hoje; sem comando, o pedido de hoje. */
export function pedidoAoAgente(comando: string, pedido: string): string {
  return comando ? `${comando} ${pedido}` : pedido;
}

/** O que "Corrigir com agente" vai fazer, na linha embaixo do botão. */
export function dicaDoAgente(nomeIa: string, comando: string): string {
  return comando ? `Abre o ${nomeIa} com ${comando}` : `Abre o ${nomeIa} com o pedido padrão`;
}
