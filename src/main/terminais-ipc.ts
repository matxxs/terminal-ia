// terminal:criar e terminal:listar: abrir um terminal novo, retomar a conversa de uma aba pausada ou começar uma nova no lugar
// da que não voltou. O código da conversa nunca vem da tela nem vai para ela: o main o lê do banco.
import { randomUUID } from 'node:crypto';
import type { Banco, TerminalReg } from './db.ts';
import type { GerenciadorPty, OpcoesCriar } from './pty-manager.ts';
import type { NomesDoClaude } from './nome-claude.ts';
import type { Lancamento, ServicoContas } from './contas/servico.ts';
import { verificarPastaProjeto, verificarPastaSemTravar } from './pasta-projeto.ts';
import type { JanelaRemover } from './remover-projeto.ts';
import type { Resp } from '../shared/api.ts';
import { ID_TERMINAL, TIPOS_CLI, type TipoCli } from '../shared/eventos.ts';
import { contaExtra, ehIdDeConta, PREFIXO_DO_LOGIN, temContas } from '../shared/contas.ts';
import { ROTULO_CLI } from '../shared/nome-terminal.ts';
import { CHAVE_TERMINAL_ATIVO, podeRetomar, type OpcaoCriar, type TerminalLista } from '../shared/retomada.ts';
import { tituloNovoTerminal } from './titulo-terminal.ts';
import { CHAVE_COMANDO_AGENTE, erroDoComandoAgente } from '../shared/git.ts';
import { CHAVE_HISTORICO, erroDoHistorico } from '../shared/opcao-historico.ts';
import { CHAVE_GRADE, erroDaGrade } from '../shared/opcao-grade.ts';

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
/** A checagem de remetente de sempre: só a página da janela do app pode pedir. */
export const janelaInvalida = (janela: JanelaRemover | null, remetente: unknown): boolean =>
  !janela || janela.isDestroyed() || janela.webContents !== remetente;

/** Como uma conversa nova abre na conta. */
const naConta = ({ pasta, ...escolhas }: Lancamento): Pick<OpcoesCriar, 'pastaConta' | 'modelo' | 'esforco'> => ({ pastaConta: pasta, ...escolhas });

/**
 * Registro e PTY de um terminal novo no projeto. `pedido`: o primeiro pedido à IA (o "Corrigir com agente" do painel Commit).
 * `conta`: o id da conta; sem ele, a da pasta (sem escolha, a Principal). `entrar`: a aba é só o login nessa conta. Com a pasta do projeto fora do ar ou a
 * conta apagada, nada é criado, e quem pediu fica sabendo.
 */
export async function criarTerminal(
  banco: Banco, gerenciador: GerenciadorPty, contas: ServicoContas, projetoId: number, tipo: TipoCli, opcoes: { pedido?: string; conta?: string; entrar?: true } = {},
): Promise<Resp<TerminalReg>> {
  const achar = () => banco.listarProjetos().find((p) => p.id === projetoId);
  // A pergunta ao Codex sobre a tela cheia corre junto com a conferência da pasta. O login não abre a conversa: não depende dela.
  const codex = tipo === 'codex' && !opcoes.entrar ? gerenciador.prepararCodex() : null;
  const [pasta] = await Promise.all([verificarPastaSemTravar(achar()?.caminho), codex]);
  const projeto = achar(); // depois da espera: a pasta pode ter saído do app enquanto o disco não respondia
  if (!projeto) return falha('Projeto não encontrado.');
  if (!pasta.ok) return pasta.codigo === 'inexistente' ? { ...pasta, erro: 'Pasta não encontrada.' } : pasta;
  const { pedido } = opcoes;
  const conta = contaExtra(tipo, opcoes.conta ?? (temContas(tipo) ? banco.contas.doProjeto(projetoId, tipo) : null));
  const l = contas.lancamento(tipo, conta);
  if (!l.ok) return l;
  const titulo = tituloNovoTerminal(banco.listarTerminais(projetoId).map((x) => x.titulo), ROTULO_CLI[tipo]);
  const reg = banco.criarTerminal({ id: randomUUID(), projetoId, tipo, titulo, conta });
  if (opcoes.entrar) {
    const comNome = banco.renomearTerminal(reg.id, `${PREFIXO_DO_LOGIN}${banco.contas.obter(conta ?? tipo)?.nome ?? ''}`) ?? reg;
    gerenciador.criar({ id: reg.id, tipo, cwd: projeto.caminho, cols: 80, rows: 24, entrar: true, pastaConta: l.dados.pasta });
    return ok(comNome);
  }
  gerenciador.criar({ id: reg.id, tipo, cwd: projeto.caminho, cols: 80, rows: 24, ...(pedido === undefined ? {} : { pedido }), ...naConta(l.dados) });
  return ok(reg);
}

/** Terceiro argumento de terminal:criar. undefined: terminal novo; null: pedido inválido. */
export function lerOpcao(bruto: unknown): OpcaoCriar | undefined | null {
  if (bruto === undefined) return undefined;
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return null;
  const chaves = Object.keys(bruto);
  if (chaves.length !== 1) return null;
  const chave = chaves[0]!;
  const valor = (bruto as Record<string, unknown>)[chave];
  if (chave === 'conta') return ehIdDeConta(valor) ? { conta: valor } : null;
  if (chave === 'entrar') return ehIdDeConta(valor) ? { entrar: valor } : null;
  if ((chave !== 'retomar' && chave !== 'substituir') || typeof valor !== 'string' || !ID_TERMINAL.test(valor)) return null;
  return chave === 'retomar' ? { retomar: valor } : { substituir: valor };
}

export async function tratarCriarTerminal(
  banco: Banco, gerenciador: GerenciadorPty, contas: ServicoContas, janela: JanelaRemover | null, remetente: unknown, args: unknown[],
): Promise<Resp<TerminalReg>> {
  if (janelaInvalida(janela, remetente)) return falha('Janela inválida.');
  if (args.length < 2 || args.length > 3) return falha('Pedido inválido.');
  const [projetoId, tipo, bruto] = args;
  if (typeof projetoId !== 'number' || !Number.isInteger(projetoId)) return falha('Projeto inválido.');
  if (typeof tipo !== 'string' || !TIPOS_CLI.includes(tipo as TipoCli)) return falha('Tipo de terminal inválido.');
  const opcao = lerOpcao(bruto);
  if (opcao === null) return falha('Pedido inválido.');
  if (opcao === undefined || 'conta' in opcao) return criarTerminal(banco, gerenciador, contas, projetoId, tipo as TipoCli, opcao);
  if ('entrar' in opcao) return temContas(tipo) ? criarTerminal(banco, gerenciador, contas, projetoId, tipo, { conta: opcao.entrar, entrar: true }) : falha('Pedido inválido.');
  const projeto = banco.listarProjetos().find((p) => p.id === projetoId);
  if (!projeto) return falha('Projeto não encontrado.');
  const id = 'retomar' in opcao ? opcao.retomar : opcao.substituir;
  const reg = banco.obterTerminal(id);
  if (!reg || reg.projetoId !== projetoId || reg.tipo !== tipo) return falha('Terminal não encontrado.');
  if (!podeRetomar(reg.tipo)) return falha('Este terminal não retoma conversas.');
  if ('retomar' in opcao) {
    // Nunca um segundo processo para o mesmo id: o órfão, ao sair, dispararia os avisos contra a aba viva.
    if (gerenciador.existe(reg.id)) return falha('Este terminal já está aberto.');
    const conversa = banco.obterConversa(reg.id);
    if (conversa === null) return falha('Esta aba não tem conversa para retomar.');
    // A conversa só existe na conta em que começou: sempre a da aba. O modelo e o esforço também continuam os dela.
    const l = contas.lancamento(reg.tipo, reg.conta);
    if (!l.ok) return l;
    gerenciador.criar({ id: reg.id, tipo: reg.tipo, cwd: projeto.caminho, cols: 80, rows: 24, retomar: conversa, pastaConta: l.dados.pasta });
    return ok(reg);
  }
  // "Começar uma nova": a conversa não voltou e o processo já terminou. Outro id deixa para trás o processo antigo e a fila
  // de ganchos dele (que o serviço de subagentes ainda limpa uns segundos depois).
  if (gerenciador.estaVivo(reg.id)) return falha('Este terminal ainda está rodando.');
  // Com a pasta fora do ar, a nova também não abriria: antes de fechar, para a conversa guardada continuar quando a pasta voltar.
  const pasta = verificarPastaProjeto(projeto.caminho);
  if (!pasta.ok) return pasta;
  const l = contas.lancamento(reg.tipo, reg.conta); // também antes de fechar
  if (!l.ok) return l;
  gerenciador.fechar(reg.id);
  const novo = banco.substituirTerminal(reg.id, randomUUID());
  if (!novo) return falha('Terminal não encontrado.');
  gerenciador.criar({ id: novo.id, tipo: novo.tipo, cwd: projeto.caminho, cols: 80, rows: 24, ...naConta(l.dados) });
  return ok(novo);
}

/**
 * As abas do projeto. `temConversa`: aba que retoma conversa, com uma guardada; `pausada`: e sem processo nesta execução do app.
 * O banco que não responde lança: quem chama (ipc.ts) leva a falha à tela.
 */
export function listarTerminais(
  banco: Banco, gerenciador: GerenciadorPty, nomes: NomesDoClaude, janela: JanelaRemover | null, remetente: unknown, projetoId: unknown,
): TerminalLista[] {
  if (janelaInvalida(janela, remetente)) return [];
  if (typeof projetoId !== 'number' || !Number.isInteger(projetoId)) return [];
  return banco.listarTerminais(projetoId).map((t) => {
    const temConversa = podeRetomar(t.tipo) && banco.obterConversa(t.id) !== null;
    return { ...nomes.atualizado(t), temConversa, pausada: temConversa && !gerenciador.existe(t.id) };
  });
}

/**
 * Valor que config:salvar recusa (null: aceita). A aba ativa precisa ser um id de terminal, ou null; o comando do agente de
 * conflito, uma linha que pode ir como argumento da CLI (erroDoComandoAgente); as linhas guardadas por terminal, uma das opções;
 * a grade de terminais, true ou false.
 */
export function configRecusada(chave: string, valor: unknown): string | null {
  if (chave === CHAVE_COMANDO_AGENTE) return erroDoComandoAgente(valor);
  if (chave === CHAVE_HISTORICO) return erroDoHistorico(valor);
  if (chave === CHAVE_GRADE) return erroDaGrade(valor);
  if (chave !== CHAVE_TERMINAL_ATIVO) return null;
  return valor === null || (typeof valor === 'string' && ID_TERMINAL.test(valor)) ? null : 'Terminal inválido.';
}
