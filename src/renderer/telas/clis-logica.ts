// Textos e escolhas da tela "CLIs e modelos", sem DOM: testável.
import type { CliInfo } from '../../shared/api.ts';
import type { EstadoTerminal, TipoCli } from '../../shared/eventos.ts';
import {
  contaExtra, ehPrincipal, ESFORCOS, lerNomeDeConta, MAX_CONTAS, modeloValido, TAM_NOME_CONTA, temContas, type AtalhoDaClaude, type Conta, type Esforco, type IaComConta,
  type IaDaTela, type ModeloIa, type SituacaoConta,
} from '../../shared/contas.ts';
import { NOME_DA_CLI } from '../../shared/nome-terminal.ts';
import { SEM_RESPOSTA } from './boas-vindas-modelo.ts';
import { aceitaEntrada } from './terminais-logica.ts';

const PADRAO = 'Padrão da IA';
const CONFERINDO = 'Conferindo…';
const SEM_SABER = 'Não deu para conferir';
const NAO_INSTALADO = 'Não instalado';
const maiuscula = (t: string): string => t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1);

/** O que a tela sabe de uma conta agora. */
export interface DadosDaConta {
  conta: Conta;
  /** A IA tem duas ou mais contas. */
  varias: boolean;
  /** null: ainda procurando as IAs no computador. */
  cli: CliInfo | null;
  /** undefined: lendo; null: a IA não disse. */
  versao: string | null | undefined;
  /** null: lendo. */
  situacao: SituacaoConta | null;
  modelos: readonly ModeloIa[];
  /** A aba do login está abrindo, ou a saída da conta está em andamento. */
  andamento: 'abrindo' | 'saindo' | null;
  /** O Chat usa esta conta nesta IA (sem escolha, a Principal); null: não deu para ler, e a caixa não aparece. */
  noChat: boolean | null;
}
export type Tom = 'ok' | 'atencao' | 'neutro';
export interface CartaoVisto {
  ia: string;
  /** " · Trabalho"; vazio com uma conta só. */
  conta: string;
  selo: { texto: string; tom: Tom };
  caminho: string;
  quem: string;
  /** Vem logo depois de `quem`, e não é cortado com ele. */
  plano: string;
  mesma: string;
  botao: 'Gerenciar' | 'Como instalar';
  /** A caixa "Usar no chat", marcada ou não; null: sem ela (IA sem contas, ou com uma só). */
  chat: boolean | null;
}

export type Procura = 'procurando' | 'achada' | 'ausente' | 'em duvida';
export function procura(cli: CliInfo | null): Procura {
  if (cli === null) return 'procurando';
  if (cli.caminho !== null) return 'achada';
  return cli.emDuvida ? 'em duvida' : 'ausente';
}

function seloDe(d: DadosDaConta): CartaoVisto['selo'] {
  const p = procura(d.cli);
  if (d.andamento === 'saindo') return { texto: 'Saindo…', tom: 'neutro' };
  if (p === 'ausente') return { texto: NAO_INSTALADO, tom: 'neutro' };
  if (p === 'em duvida') return { texto: SEM_SABER, tom: 'neutro' };
  if (p === 'achada' && !temContas(d.conta.ia)) return { texto: 'Instalado', tom: 'ok' };
  if (p === 'procurando' || d.situacao === null) return { texto: CONFERINDO, tom: 'neutro' };
  if (d.situacao.conexao === 'conectada') return { texto: 'Conectado', tom: 'ok' };
  return d.situacao.conexao === 'falta-entrar' ? { texto: 'Falta entrar', tom: 'atencao' } : { texto: SEM_SABER, tom: 'neutro' };
}

/** Quem está conectado ou, sem isso, o que fazer. Só o Claude diz o e-mail e o plano. */
function quemEsta(d: DadosDaConta): [quem: string, plano: string] {
  const p = procura(d.cli);
  const { ia, nome } = d.conta;
  const DE_NOVO = 'Use "Atualizar" para tentar de novo.';
  if (d.andamento === 'saindo' || p === 'procurando') return ['', ''];
  if (p === 'ausente') return ['Instale para usar neste app', ''];
  if (p === 'em duvida') return [DE_NOVO, ''];
  if (!temContas(ia)) return [`Usa a conta do próprio ${NOME_DA_CLI[ia]}`, ''];
  if (d.situacao === null) return ['', ''];
  if (d.situacao.conexao === 'falta-entrar') return ['Use "Gerenciar" para entrar.', ''];
  if (d.situacao.conexao === 'desconhecida') return [DE_NOVO, ''];
  const { email, plano } = d.situacao;
  const doPlano = plano === null ? null : maiuscula(plano.replace(/[_-]+/g, ' '));
  if (email === null) return [doPlano === null ? nome : `Plano ${doPlano}`, ''];
  return [email, doPlano === null ? '' : ` · plano ${doPlano}`];
}

export const nomeDoCartao = (d: Pick<DadosDaConta, 'conta' | 'varias'>): string => NOME_DA_CLI[d.conta.ia] + (d.varias ? ` · ${d.conta.nome}` : '');

export function verCartao(d: DadosDaConta): CartaoVisto {
  const p = procura(d.cli);
  const [quem, plano] = quemEsta(d);
  const mesma = p === 'achada' && d.andamento !== 'saindo' ? d.situacao?.mesmaQue ?? null : null;
  return {
    ia: NOME_DA_CLI[d.conta.ia], conta: d.varias ? ` · ${d.conta.nome}` : '', selo: seloDe(d), quem, plano,
    caminho: d.cli?.caminho ?? { procurando: 'Procurando…', achada: '', ausente: 'Não encontrado no PATH', 'em duvida': SEM_RESPOSTA }[p],
    mesma: mesma === null ? '' : `Esta é a mesma conta da ${mesma}.`,
    botao: p === 'ausente' ? 'Como instalar' : 'Gerenciar',
    chat: temContas(d.conta.ia) && d.varias ? d.noChat : null, // null também sem ler
  };
}

export function textoDaVersao(d: DadosDaConta): string {
  const p = procura(d.cli);
  if (p === 'ausente') return NAO_INSTALADO;
  if (p === 'em duvida' || d.versao === null) return SEM_SABER;
  return d.versao ?? CONFERINDO;
}

/** A pasta e o nome do programa, com a barra: sem espaço, só a pasta é cortada. */
export function partirCaminho(caminho: string): [pasta: string, programa: string] {
  const i = caminho.lastIndexOf('\\');
  return i < 1 ? [caminho, ''] : [caminho.slice(0, i), caminho.slice(i)];
}

/** Os modelos do Claude têm nome curto (opus); os das outras IAs aparecem como elas os escrevem. */
export function rotuloDoModelo(ia: IaDaTela, modelo: string | null): string {
  if (modelo === null) return PADRAO;
  return ia === 'claude' && /^[a-z]+$/.test(modelo) ? maiuscula(modelo) : modelo;
}
/** [valor, rótulo] de cada opção, com '' no padrão; o que vale agora entra no fim se não estiver na lista. "Outro…" é da tela. */
export function opcoesDeModelo(ia: IaDaTela, lista: readonly string[], atual: string | null): [string, string][] {
  const todos = atual === null || lista.includes(atual) ? lista : [...lista, atual];
  return [['', PADRAO], ...todos.map((m): [string, string] => [m, rotuloDoModelo(ia, m)])];
}
export function erroDoModelo(digitado: string): string | null {
  const m = digitado.trim();
  if (m === '') return 'Escreva o nome do modelo.';
  return modeloValido(m) ? null : 'Escreva o nome como a IA usa, sem espaço nem acento (ex.: gpt-5.1-codex).';
}
/** O erro do campo do nome da conta; o nome repetido quem diz é o main. */
export const erroDoNome = (v: string): string | null => (lerNomeDeConta(v) === null ? `Use um nome de 1 a ${TAM_NOME_CONTA} caracteres.` : null);

const ROTULO_ESFORCO: Record<Esforco, string> = { low: 'Baixo', medium: 'Médio', high: 'Alto', xhigh: 'Muito alto', max: 'Máximo' };
/** Como opcoesDeModelo. O que vale agora entra mesmo fora de `aceitos`: a lista do Codex pode não ter chegado. */
export function opcoesDeEsforco(aceitos: readonly Esforco[], atual: Esforco | null): [string, string][] {
  return [['', PADRAO], ...ESFORCOS.filter((e) => e === atual || aceitos.includes(e)).map((e): [string, string] => [e, ROTULO_ESFORCO[e]])];
}
/** `escolheu`: foi a pessoa que mexeu no esforço. */
export function textoDoGravado(antes: Conta, depois: Conta, escolheu: boolean): string {
  if (escolheu || antes.esforco === null || depois.esforco !== null) return 'Salvo. Vale para os próximos terminais.';
  return `Salvo. O esforço "${ROTULO_ESFORCO[antes.esforco]}" não vale para este modelo e voltou para "${PADRAO}".`;
}

export interface OndeAdicionar { ia: IaComConta; rotulo: string; /** null: pode. */ motivo: string | null }
export function ondeAdicionar(contas: readonly Conta[], clis: readonly CliInfo[] | null): OndeAdicionar[] {
  return (['claude', 'codex'] as const).map((ia) => {
    const cheia = contas.filter((c) => c.ia === ia).length >= MAX_CONTAS;
    const ausente = procura(clis?.find((c) => c.tipo === ia) ?? null) === 'ausente';
    return { ia, rotulo: NOME_DA_CLI[ia], motivo: cheia ? `já tem ${MAX_CONTAS} contas` : ausente ? 'não instalado' : null };
  });
}
/** null: há uma IA que pode receber mais uma conta. */
export function porQueNaoAdicionar(onde: readonly OndeAdicionar[]): string | null {
  return onde.some((o) => o.motivo === null) ? null : `${onde.map((o) => `${o.rotulo}: ${o.motivo}`).join('. ')}.`;
}

/** Os comandos para o Windows e as páginas, conferidos na documentação oficial em 16/12/2026. `node`: precisa do Node.js. */
export const INSTALAR: Readonly<Record<IaDaTela, { comando: string; node: boolean; pagina: string }>> = {
  claude: { comando: 'irm https://claude.ai/install.ps1 | iex', node: false, pagina: 'https://code.claude.com/docs/pt/setup' },
  codex: { comando: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"', node: false, pagina: 'https://developers.openai.com/codex/cli' },
  gemini: { comando: 'npm install -g @google/gemini-cli', node: true, pagina: 'https://geminicli.com/docs/get-started/installation/' },
  opencode: { comando: 'npm install -g opencode-ai', node: true, pagina: 'https://opencode.ai/docs/' },
};

/** Quantos destes terminais estão abertos na conta. `estado` null: abriu agora. */
export function abertosNaConta(
  conta: Pick<Conta, 'ia' | 'id'>, terminais: readonly { tipo: TipoCli; conta: string | null; estado: EstadoTerminal | null }[],
): number {
  return terminais.filter((t) => t.tipo === conta.ia && contaExtra(t.tipo, t.conta) === contaExtra(conta.ia, conta.id)
    && aceitaEntrada(t.estado)).length;
}

/** `terminais` null: não deu para conferir, e a pergunta diz isso. */
export function perguntaSair(conta: Conta, terminais: number | null): { titulo: string; texto: string[] } {
  const texto = ['Para usar esta conta de novo, será preciso entrar outra vez.'];
  if (ehPrincipal(conta)) texto.unshift(`Isso vale também fora do app: o ${NOME_DA_CLI[conta.ia]} deste computador sai desta conta.`);
  if (terminais === null) texto.push('Não foi possível conferir se há terminais abertos nesta conta.');
  else if (terminais === 1) texto.push('Há 1 terminal aberto nesta conta, que pode parar de responder.');
  else if (terminais > 1) texto.push(`Há ${terminais} terminais abertos nesta conta, que podem parar de responder.`);
  return { titulo: `Sair da conta "${conta.nome}"?`, texto };
}

export const AVISO_DO_NAVEGADOR = 'O navegador pode entrar direto na conta que já está aberta nele. Para usar outra, saia dela no site ou copie o endereço para uma janela anônima.';

/** A caixa da .claude da pessoa: só na conta extra do Claude (ehExtraDoClaude). */
export const ROTULO_CLAUDE_DO_USUARIO = 'Usar meus agentes, skills e comandos da .claude';
/** `origem`: a .claude da pessoa, como o main a encontrou. */
export const ajudaDoClaudeDoUsuario = (origem: string): string =>
  `Os terminais novos desta conta passam a ver as pastas agents, skills e commands de ${origem}. O login e as conversas continuam separados. `
  + 'O que esta conta mudar nessas pastas muda também na sua .claude.';
/**
 * Uma linha por pasta que a conta já tinha e que não foi trocada (ao marcar), e por atalho para outro lugar que não foi tirado (ao
 * desmarcar). A que falta na .claude da pessoa não precisa de aviso.
 */
export const avisosDosAtalhos = (feitos: readonly AtalhoDaClaude[]): string[] => feitos.flatMap((f) => {
  if (f.resultado === 'conflito') return [`A conta já tem a pasta ${f.item} própria; ela não foi trocada.`];
  if (f.resultado === 'outro-lugar') return [`A pasta ${f.item} aponta para outro lugar e não foi tirada.`];
  return [];
});
