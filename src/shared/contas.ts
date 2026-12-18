// Contas das IAs (mais de um login do Claude e do Codex): o que o main e a tela usam. Nada de login passa por aqui; o e-mail e o plano
// (SituacaoConta) só vão do main para a tela, e nenhum dos dois os guarda.
import type { Resp } from './api.ts';
import type { TipoCli } from './eventos.ts';
import { limparNome } from './nome-terminal.ts';

export type IaDaTela = Exclude<TipoCli, 'comum'>;
export const IAS_DA_TELA: readonly IaDaTela[] = ['claude', 'codex', 'gemini', 'opencode'];
export type IaComConta = 'claude' | 'codex';
/** Por IA, contando a Principal. */
export const MAX_CONTAS = 4;
export const TAM_NOME_CONTA = 30;
/** Conta extra: UUID v4 minúsculo. Só ele vira nome de pasta. */
export const ID_CONTA_EXTRA = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MODELO = /^[A-Za-z0-9._:/[\]][A-Za-z0-9._:/[\]-]{0,99}$/;

/** Os níveis de esforço, do menor para o maior, escritos como as IAs escrevem. */
export const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Esforco = (typeof ESFORCOS)[number];
/** No Codex, quando não se sabe o que o modelo aceita: o padrão dele ou um modelo digitado. */
export const ESFORCOS_SEM_SABER: readonly Esforco[] = ['low', 'medium', 'high'];
/** Um modelo que dá para escolher sem digitar, com os níveis de esforço que ele aceita. */
export interface ModeloIa { nome: string; esforcos: readonly Esforco[] }

/** O id da Principal é o nome da IA ('claude'). `modelo` e `esforco` null: o padrão da IA. */
export interface Conta { id: string; ia: IaDaTela; nome: string; modelo: string | null; esforco: Esforco | null }

/** 'desconhecida': não deu para conferir (demorou, a versão da IA não tem o comando, resposta que o app não entende). */
export type Conexao = 'conectada' | 'falta-entrar' | 'desconhecida';
/**
 * `email` e `plano`: só no Claude, se ele disser. `mesmaQue`: o nome de outra conta do Claude, acima desta na lista, com o mesmo e-mail e
 * a mesma organização.
 */
export interface SituacaoConta { contaId: string; conexao: Conexao; email: string | null; plano: string | null; mesmaQue: string | null }
/** Uma pasta que não usa a Principal nesta IA. `conta`: o id da conta extra. */
export interface ContaDaPasta { projetoId: number; ia: IaComConta; conta: string }
/** O id da conta em que o Chat abre em cada IA; o da Principal ('claude') quando não há escolha. */
export type ContasDoChat = Record<IaComConta, string>;
/**
 * As pastas da .claude da pessoa que uma conta extra do Claude pode usar, por atalho de pasta logo dentro da pasta dela. O "apagar tudo"
 * do desinstalador (build/installer.nsh, un.onUninstSuccess) tira os atalhos antes do RMDir /r, que entraria neles e apagaria a .claude:
 * ele percorre toda subpasta de cada pasta de conta, então um item novo aqui já vale lá, desde que fique logo dentro da pasta da conta.
 */
export const ITENS_DA_CLAUDE = ['agents', 'skills', 'commands'] as const;
export type ItemDaClaude = (typeof ITENS_DA_CLAUDE)[number];
/**
 * Ao ligar: 'ligado' (o atalho está lá), 'sem-origem' (a .claude não tem a pasta) ou 'conflito' (a conta já tem uma pasta, ou um atalho
 * para outro lugar, com esse nome, e ela fica como está). Ao desligar: 'desligado' (o atalho saiu), 'outro-lugar' (é um atalho, mas para
 * outro lugar, e fica) ou 'intocado' (não há atalho).
 */
export type ResultadoDoAtalho = 'ligado' | 'sem-origem' | 'conflito' | 'desligado' | 'outro-lugar' | 'intocado';
export interface AtalhoDaClaude { item: ItemDaClaude; resultado: ResultadoDoAtalho }
/** `usar`: a conta usa as pastas da .claude da pessoa; `origem`: essa pasta (a que a Principal usa). */
export interface ClaudeDoUsuario { usar: boolean; origem: string }
/** Canais contas:*. Nenhum abre terminal nem faz login: isso é terminais.criar com { entrar }. */
export interface ApiContas {
  /**
   * Todas, com a IA instalada ou não: na ordem da tela, a Principal primeiro em cada IA. Na hora; versao e situacao perguntam à IA, e cada
   * uma pode levar até 10 s.
   */
  listar(): Promise<Resp<Conta[]>>;
  /** null: a IA não está instalada ou não disse. */
  versao(ia: IaDaTela): Promise<Resp<string | null>>;
  situacao(id: string): Promise<Resp<SituacaoConta>>;
  criar(nova: { ia: IaComConta; nome: string }): Promise<Resp<Conta>>;
  renomear(id: string, nome: string): Promise<Resp<Conta>>;
  /** null: o padrão da IA. O esforço que o modelo novo não aceita volta junto ao padrão: está na conta devolvida. */
  modelo(id: string, modelo: string | null): Promise<Resp<Conta>>;
  /** null: o padrão da IA. Recusa o nível que o modelo da conta não aceita (esforcosAceitos). */
  esforco(id: string, esforco: Esforco | null): Promise<Resp<Conta>>;
  /** Os que dá para escolher sem digitar; vazio: não deu para saber. */
  modelos(ia: IaDaTela): Promise<Resp<ModeloIa[]>>;
  /** Sai do login desta conta com o comando da própria IA. */
  sair(id: string): Promise<Resp<null>>;
  /** As pastas que não usam a Principal; a que não aparece numa IA abre nela. */
  dasPastas(): Promise<Resp<ContaDaPasta[]>>;
  /** Os terminais novos da pasta nesta IA abrem nesta conta; a Principal desfaz a escolha. Os que já estão abertos ficam onde estão. */
  definirDaPasta(projetoId: number, ia: IaComConta, contaId: string): Promise<Resp<null>>;
  doChat(): Promise<Resp<ContasDoChat>>;
  /** Uma conta por IA: as próximas perguntas do Chat nesta IA vão para esta conta, com o modelo e o esforço dela. A Principal desfaz. */
  definirDoChat(ia: IaComConta, contaId: string): Promise<Resp<null>>;
  /** Só nas contas extras do Claude: se ela usa as pastas agents, skills e commands da .claude da pessoa, e onde fica essa .claude. */
  claudeDoUsuario(id: string): Promise<Resp<ClaudeDoUsuario>>;
  /**
   * Liga (ou desliga) os atalhos na pasta da conta e grava a escolha; o que houve com cada pasta. Vale para os terminais novos. Só nas
   * contas extras do Claude. Se um atalho não pôde ser criado ou tirado, nada é gravado.
   */
  usarClaudeDoUsuario(id: string, usar: boolean): Promise<Resp<AtalhoDaClaude[]>>;
}
/** Os nomes curtos que o Claude Code aceita em --model: cada um é sempre o modelo mais novo da família. */
export const MODELOS_DO_CLAUDE: readonly string[] = ['opus', 'sonnet', 'haiku', 'fable'];

export const temContas = (ia: string): ia is IaComConta => ia === 'claude' || ia === 'codex';
/** O começo do nome da aba que só faz o login de uma conta ("Entrar · Trabalho"): o nome da conta já está nele. */
export const PREFIXO_DO_LOGIN = 'Entrar · ';
export const nomeDaAbaDeLogin = (nomeDaConta: string): string => `${PREFIXO_DO_LOGIN}${nomeDaConta}`;
/**
 * O id da conta extra; null: a Principal. Ela tem duas formas, null na aba (terminais.conta) e o nome da IA na tabela de contas e na tela:
 * quem recebe uma conta passa por aqui. Um id que não vale fica como veio, para ser recusado, e nunca vira a Principal.
 */
export const contaExtra = (ia: TipoCli, id: string | null): string | null => (id === ia ? null : id);
export const ehIaDaTela = (v: unknown): v is IaDaTela => (IAS_DA_TELA as readonly unknown[]).includes(v);
/** O formato de um id de conta, extra ou Principal; não diz se ela existe. */
export const ehIdDeConta = (v: unknown): v is string => ehIaDaTela(v) || (typeof v === 'string' && ID_CONTA_EXTRA.test(v));
export const ehPrincipal = (c: Pick<Conta, 'id' | 'ia'>): boolean => contaExtra(c.ia, c.id) === null;
/** Só ela usa a .claude da pessoa por atalho: a Principal já usa a .claude, e as outras IAs não a leem. */
export const ehExtraDoClaude = (c: Pick<Conta, 'id' | 'ia'>): boolean => c.ia === 'claude' && !ehPrincipal(c);

export const ehEsforco = (v: unknown): v is Esforco => (ESFORCOS as readonly unknown[]).includes(v);
/** Os níveis que dá para escolher com este modelo (null: o padrão da IA). `lista`: os modelos que a IA informou. */
export function esforcosAceitos(ia: IaDaTela, modelo: string | null, lista: readonly ModeloIa[]): readonly Esforco[] {
  if (ia === 'claude') return ESFORCOS;
  return ia === 'codex' ? lista.find((m) => m.nome === modelo)?.esforcos ?? ESFORCOS_SEM_SABER : [];
}

/** Sem espaços nas pontas e com espaços internos juntos; null: vazio, longo demais ou com caractere de controle. */
export function lerNomeDeConta(bruto: unknown): string | null {
  if (typeof bruto !== 'string' || /\p{Cc}/u.test(bruto)) return null;
  const nome = limparNome(bruto)?.normalize('NFC') ?? null;
  return nome === null || Array.from(nome).length > TAM_NOME_CONTA ? null : nome;
}

/** 1 a 100 de letras, números e . _ : / [ ] -, sem começar por '-': vai como argumento da CLI. */
export function modeloValido(v: unknown): v is string {
  return typeof v === 'string' && MODELO.test(v);
}
