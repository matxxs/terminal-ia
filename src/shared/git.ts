// Git no app (painel Commit, menu do ramo e junção): o que passa entre o main e a tela. Desenho em
// docs/superpowers/specs/2026-12-11-terminal-ia-v2-git-design.md. Caminhos com "/", a partir da pasta do projeto.
import type { TerminalReg } from '../main/db.ts';
import type { Resp } from './api.ts';
import type { IaChat } from './chat.ts';

/** M alterado, A novo, D apagado: em relação ao último commit. */
export type MarcaMudanca = 'M' | 'A' | 'D';
export interface Mudanca { caminho: string; marca: MarcaMudanca }

/**
 * Arquivo da junção: `pronto` quando não tem mais marcas de conflito (ainda pode estar sem `git add`; concluir faz isso).
 * `fora`: está no repositório, fora da pasta do projeto; `caminho` é então a partir da raiz do repositório.
 */
export interface ArquivoConflito { caminho: string; pronto: boolean; fora?: true }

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
  /** Commits do servidor que faltam aqui e daqui que faltam lá (desde a última busca). */
  puxar: number;
  enviar: number;
  mudancas: Mudanca[];
  /** Mais mudanças do que as mostradas (MAX_MUDANCAS). */
  cortado: boolean;
  juncao: Juncao | null;
}
export type EstadoRepo = EstadoGit | { repositorio: false };

/** Resultado de uma ação: o estado depois dela e, às vezes, um aviso ("Já estava em dia."). */
export interface Feito { estado: EstadoRepo; aviso: string | null }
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

/** Nome de ramo que a tela pode mandar: o resto quem confere é o git (check-ref-format) ou a lista de ramos. */
export function nomeDeRamoAceito(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_NOME_RAMO && !v.startsWith('-') && !/[\u0000- \u007f\\]/.test(v);
}

const plural = (n: number, um: string, varios: string): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
export const textoCommits = (n: number): string => plural(n, 'commit', 'commits');
export const textoArquivos = (n: number): string => plural(n, 'arquivo', 'arquivos');

/** O que a tela usa do git. Todas as respostas de erro trazem o resumo em `erro` e o texto do git em `detalhe`. */
export interface ApiGit {
  estado(projetoId: number): Promise<Resp<EstadoRepo>>;
  /** Busca no servidor (fetch) e devolve o estado com as contas novas. */
  buscar(projetoId: number): Promise<Resp<EstadoRepo>>;
  /** Só avança; com `juntar`, junta os dois lados (a pessoa respondeu que sim). */
  puxar(projetoId: number, juntar: boolean): Promise<Resp<Puxado>>;
  enviar(projetoId: number): Promise<Resp<Feito>>;
  publicar(projetoId: number): Promise<Resp<Feito>>;
  commit(projetoId: number, mensagem: string, caminhos: string[]): Promise<Resp<Feito>>;
  /** A mensagem sugerida pela IA do Chat, a partir só das mudanças marcadas. Nada vai para o commit. */
  sugerir(projetoId: number, caminhos: string[]): Promise<Resp<Sugestao>>;
  ramos(projetoId: number): Promise<Resp<ListaRamos>>;
  trocar(projetoId: number, ramo: string): Promise<Resp<Feito>>;
  criarRamo(projetoId: number, ramo: string): Promise<Resp<Feito>>;
  juntar(projetoId: number, ramo: string): Promise<Resp<Feito>>;
  desfazerJuncao(projetoId: number): Promise<Resp<Feito>>;
  concluirJuncao(projetoId: number): Promise<Resp<Feito>>;
  /** Abre um terminal da IA do Chat no projeto, já com o pedido de resolver os conflitos sem commit. */
  resolverComIa(projetoId: number): Promise<Resp<TerminalReg>>;
}
