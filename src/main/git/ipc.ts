// Canais do git (painel Commit, menu do ramo e junção). Tudo o que vem da tela é conferido aqui, só a página da janela do app é
// atendida, e todo canal responde { ok, dados | erro } (com `detalhe`, o texto do git, quando ele falhou).
import type { Resp } from '../../shared/api.ts';
import { partesDoCaminho } from '../../shared/arquivos.ts';
import type { IaChat } from '../../shared/chat.ts';
import { ESCOLHAS_CONFLITO, MAX_MENSAGEM, MAX_MUDANCAS, nomeDeRefAceito, pedidoAoAgente, type EscolhaConflito } from '../../shared/git.ts';
import type { TerminalReg } from '../db.ts';
import type { ServicoGit } from './servico.ts';

export interface ReceptorIpc { handle(canal: string, fn: (e: { sender: unknown }, ...args: unknown[]) => unknown): void }
export interface JanelaGit { isDestroyed(): boolean; webContents: unknown }
export interface DepsIpcGit {
  /** A IA escolhida para o Chat: é ela que resolve os conflitos. */
  iaDoChat: () => IaChat;
  /** O comando do agente de conflito (Configurações → Parâmetros), já conferido; '': o pedido padrão. */
  comandoAgente: () => string;
  /** Abre um terminal da IA no projeto, já com o primeiro pedido (como o "+" da barra de abas, com o pedido a mais). */
  abrirTerminal: (projetoId: number, tipo: IaChat, pedido: string) => Promise<Resp<TerminalReg>>;
}

const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const ehId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const ehCaminho = (c: unknown): c is string => typeof c === 'string' && c !== '' && partesDoCaminho(c) !== null;
const ehCaminhos = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_MUDANCAS && v.every(ehCaminho);
const ehEscolha = (v: unknown): v is EscolhaConflito => ESCOLHAS_CONFLITO.includes(v as EscolhaConflito);

export function registrarIpcGit(ipc: ReceptorIpc, servico: ServicoGit, janela: () => JanelaGit | null, deps: DepsIpcGit): void {
  /** `n`: quantos argumentos depois do projeto; `conferir`: cada um deles vale. */
  const canal = (nome: string, conferir: ((v: unknown) => boolean)[], fn: (id: number, ...args: never[]) => Promise<Resp<unknown>>): void => {
    ipc.handle(`git:${nome}`, async (e, id, ...args) => {
      try {
        const j = janela();
        if (!j || j.isDestroyed() || j.webContents !== e.sender) return falha('Janela inválida.');
        if (!ehId(id)) return falha('Projeto inválido.');
        if (args.length !== conferir.length || !conferir.every((f, i) => f(args[i]))) return falha('Pedido inválido.');
        return await (fn as (id: number, ...a: unknown[]) => Promise<Resp<unknown>>)(id, ...args);
      } catch {
        return falha('Não deu para falar com o git deste projeto.');
      }
    });
  };
  const ehMensagem = (v: unknown): boolean => typeof v === 'string' && v.length <= MAX_MENSAGEM;
  const ehBooleano = (v: unknown): boolean => typeof v === 'boolean';

  canal('estado', [], (id) => servico.estado(id));
  canal('buscar', [], (id) => servico.buscar(id));
  canal('puxar', [ehBooleano], (id, juntar: boolean) => servico.puxar(id, juntar));
  canal('enviar', [], (id) => servico.enviar(id));
  canal('publicar', [nomeDeRefAceito], (id, remoto: string) => servico.publicar(id, remoto));
  canal('cancelar', [], (id) => servico.cancelar(id));
  canal('commit', [ehMensagem, ehCaminhos], (id, mensagem: string, caminhos: string[]) => servico.commit(id, mensagem, caminhos));
  canal('sugerir', [ehCaminhos], (id, caminhos: string[]) => servico.sugerir(id, caminhos));
  canal('cancelarSugestao', [], (id) => servico.cancelarSugestao(id));
  canal('escolher', [ehCaminho, ehEscolha], (id, caminho: string, escolha: EscolhaConflito) => servico.escolher(id, caminho, escolha));
  canal('ramos', [], (id) => servico.ramos(id));
  canal('trocar', [nomeDeRefAceito], (id, ramo: string) => servico.trocar(id, ramo));
  canal('criarRamo', [nomeDeRefAceito], (id, ramo: string) => servico.criarRamo(id, ramo));
  canal('juntar', [nomeDeRefAceito], (id, ramo: string) => servico.juntar(id, ramo));
  canal('desfazerJuncao', [], (id) => servico.desfazerJuncao(id));
  canal('concluirJuncao', [], (id) => servico.concluirJuncao(id));
  canal('resolverComIa', [], async (id) => {
    const pedido = await servico.pedidoDeResolucao(id);
    if (!pedido.ok) return pedido;
    return deps.abrirTerminal(id, deps.iaDoChat(), pedidoAoAgente(deps.comandoAgente(), pedido.dados));
  });
}
