import { dialog, ipcMain } from 'electron';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import type { Banco, Projeto, TerminalReg } from './db.ts';
import type { GerenciadorPty } from './pty-manager.ts';
import type { NomesDoClaude } from './nome-claude.ts';
import type { ServicoContas } from './contas/servico.ts';
import type { CliInfo, Reproducao, Resp } from '../shared/api.ts';
import { dadosSubagenteValidos } from '../shared/eventos.ts';
import type { DadosSubagente, EstadoTerminal, Evento } from '../shared/eventos.ts';
import type { EventoChat } from '../shared/chat.ts';
import { detectarClis } from './clis.ts';
import { tratarColar } from './colar.ts';
import { lerRamoGit } from './git.ts';
import { verificarPastaProjeto } from './pasta-projeto.ts';
import { limitarTamanho } from '../shared/tamanho.ts';
import { tratarRenomear } from './renomear-terminal.ts';
import { tratarRemoverProjeto } from './remover-projeto.ts';
import { dispensarSubagente, responderEstadoSubagentes, type FonteDispensar, type FonteEstado } from './subagentes/resposta.ts';
import { configRecusada, janelaInvalida, listarTerminais, tratarCriarTerminal } from './terminais-ipc.ts';

export { criarTerminal } from './terminais-ipc.ts';

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });

const proteger = <A extends unknown[], R>(msg: string, fn: (...a: A) => Resp<R>) => (...a: A): Resp<R> => {
  try {
    return fn(...a);
  } catch {
    return falha(msg);
  }
};
// Listar: a falha chega à tela como promessa rejeitada. Uma lista vazia diria "não há nada", e a tela apagaria sem perguntar.
const lista = <A extends unknown[], R>(msg: string, fn: (...a: A) => R[]) => (...a: A): R[] => {
  try {
    return fn(...a);
  } catch (e) {
    throw new Error(msg, { cause: e });
  }
};

type Janela = () => BrowserWindow | null;

function registrarConfig(banco: Banco, janela: Janela): void {
  ipcMain.handle('config:obter', (_e, chave: unknown, padrao: unknown) => {
    try {
      return typeof chave === 'string' ? banco.obterConfig(chave, padrao) : padrao;
    } catch {
      return padrao;
    }
  });
  ipcMain.handle('config:salvar', proteger('Não foi possível salvar a configuração.', (e: IpcMainInvokeEvent, chave: unknown, valor: unknown) => {
    if (janelaInvalida(janela(), e.sender)) return falha('Janela inválida.');
    if (typeof chave !== 'string' || !chave) return falha('Chave de configuração inválida.');
    const recusa = configRecusada(chave, valor);
    if (recusa !== null) return falha(recusa);
    banco.salvarConfig(chave, valor);
    return ok(null);
  }));
}

function registrarProjetos(banco: Banco, gerenciador: GerenciadorPty, janela: Janela, aoRemoverProjeto: (id: number) => void): void {
  // Abrir pela caixa de diálogo, soltar uma pasta ou reabrir um recente: pasta que sumiu volta com codigo.
  const adicionar = (bruto: unknown): Resp<Projeto> => {
    const v = verificarPastaProjeto(bruto);
    if (!v.ok) return v;
    return ok(banco.adicionarProjeto(v.caminho));
  };
  ipcMain.handle('projeto:escolher', async (): Promise<Resp<Projeto | null>> => {
    try {
      const pai = janela();
      const opcoes = { properties: ['openDirectory' as const] };
      const r = pai && !pai.isDestroyed() ? await dialog.showOpenDialog(pai, opcoes) : await dialog.showOpenDialog(opcoes);
      if (r.canceled || !r.filePaths[0]) return ok(null);
      return adicionar(r.filePaths[0]);
    } catch {
      return falha('Não foi possível abrir o seletor de pastas.');
    }
  });
  ipcMain.handle('projeto:adicionar', proteger('Não foi possível adicionar o projeto.', (_e: unknown, c: unknown) => adicionar(c)));
  ipcMain.handle('projeto:listar', lista('Não foi possível ler os projetos.', () => banco.listarProjetos()));
  ipcMain.handle('projeto:remover', proteger('Não foi possível remover o projeto.', (e: IpcMainInvokeEvent, id: unknown) => {
    const r = tratarRemoverProjeto(banco, gerenciador, janela(), e.sender, id);
    if (r.ok) { try { aoRemoverProjeto(id as number); } catch { /* o projeto já saiu */ } }
    return r;
  }));
  // O caminho vem do banco (nunca do renderer); leitura assíncrona do .git, sem executar git.
  ipcMain.handle('projeto:ramo', async (_e, id: unknown): Promise<Resp<string | null>> => {
    try {
      if (typeof id !== 'number' || !Number.isInteger(id)) return falha('Projeto inválido.');
      const projeto = banco.listarProjetos().find((p) => p.id === id);
      if (!projeto) return falha('Projeto não encontrado.');
      return ok(await lerRamoGit(projeto.caminho));
    } catch {
      return falha('Não foi possível ler o ramo git.');
    }
  });
}

/** A aba: criar, listar, fechar, renomear e colar. */
function registrarAbas(banco: Banco, gerenciador: GerenciadorPty, contas: ServicoContas, nomes: NomesDoClaude, janela: Janela): void {
  // Terminal novo, retomar a conversa de uma aba pausada ou começar uma nova no lugar da que não voltou (terminais-ipc.ts).
  ipcMain.handle('terminal:criar', async (e, ...args: unknown[]): Promise<Resp<TerminalReg>> => {
    try {
      return await tratarCriarTerminal(banco, gerenciador, contas, janela(), e.sender, args);
    } catch {
      return falha('Não foi possível criar o terminal.');
    }
  });
  ipcMain.handle('terminal:listar', lista('Não foi possível listar os terminais.', (e: IpcMainInvokeEvent, projetoId: unknown) =>
    listarTerminais(banco, gerenciador, nomes, janela(), e.sender, projetoId)));
  ipcMain.handle('terminal:fechar', proteger('Não foi possível fechar o terminal.', (e: IpcMainInvokeEvent, id: unknown) => {
    if (janelaInvalida(janela(), e.sender)) return falha('Janela inválida.');
    if (typeof id !== 'string') return falha('Terminal inválido.');
    gerenciador.fechar(id);
    banco.removerTerminal(id);
    return ok(null);
  }));
  ipcMain.handle('terminal:renomear', proteger('Não foi possível renomear o terminal.', (e: IpcMainInvokeEvent, id: unknown, nome: unknown) => {
    if (janelaInvalida(janela(), e.sender)) return falha('Janela inválida.');
    return tratarRenomear(banco, id, nome);
  }));
  ipcMain.handle('terminal:colar', proteger('Não foi possível colar no terminal.',
    (e: IpcMainInvokeEvent, ...argumentos: unknown[]) => tratarColar(janela(), e.sender, argumentos)));
}

/** O processo da aba: a saída guardada, o estado, o que se digita e o tamanho. */
function registrarProcesso(gerenciador: GerenciadorPty, janela: Janela): void {
  ipcMain.handle('terminal:reproduzir', (_e, id: unknown): Reproducao => {
    try {
      return typeof id === 'string' ? gerenciador.reproduzir(id) : { dados: '', estado: 'encerrado' };
    } catch {
      return { dados: '', estado: null };
    }
  });
  // Só o estado: remover uma pasta conta os terminais trabalhando sem trazer a saída guardada de cada um.
  ipcMain.handle('terminal:estado', (_e, id: unknown): EstadoTerminal | null => {
    try {
      return typeof id === 'string' ? gerenciador.estado(id) : 'encerrado';
    } catch {
      return null;
    }
  });
  ipcMain.on('terminal:escrever', (e, id: unknown, dados: unknown) => {
    if (janelaInvalida(janela(), e.sender)) return;
    if (typeof id === 'string' && typeof dados === 'string') gerenciador.escrever(id, dados);
  });
  ipcMain.on('terminal:redimensionar', (e, id: unknown, cols: unknown, rows: unknown) => {
    if (janelaInvalida(janela(), e.sender)) return;
    const t = limitarTamanho(cols, rows);
    if (typeof id === 'string' && t) gerenciador.redimensionar(id, t.cols, t.rows);
  });
}

export function registrarIpc(
  banco: Banco, gerenciador: GerenciadorPty, contas: ServicoContas, nomes: NomesDoClaude, janela: Janela,
  subagentes: (FonteEstado & FonteDispensar) | null,
  /** Depois que um projeto saiu do app (ex.: as vigias do painel Arquivos param). */
  aoRemoverProjeto: (id: number) => void = () => {},
): void {
  registrarConfig(banco, janela);
  registrarProjetos(banco, gerenciador, janela, aoRemoverProjeto);
  ipcMain.handle('cli:detectar', async (): Promise<CliInfo[]> => {
    try {
      return await detectarClis();
    } catch {
      return [];
    }
  });
  registrarAbas(banco, gerenciador, contas, nomes, janela);
  registrarProcesso(gerenciador, janela);
  ipcMain.handle('subagentes:estado', (_e, ...args: unknown[]) => responderEstadoSubagentes(subagentes, args));
  ipcMain.handle('subagentes:dispensar', (_e, ...args: unknown[]) => dispensarSubagente(subagentes, args));
}

export function criarCallbacks(banco: Banco, janela: Janela) {
  const enviar = (canal: string, ...args: unknown[]) => {
    try {
      const j = janela();
      if (j && !j.isDestroyed()) j.webContents.send(canal, ...args);
    } catch {
      /* janela fechando */
    }
  };
  return {
    aoEvento: (e: Evento) => {
      try {
        if (e.tipo !== 'terminal.nome') banco.gravarEvento(e); // o nome já fica no registro do terminal
      } catch {
        /* falha de gravação é ignorada */
      }
      enviar('evento', e);
    },
    aoDados: (id: string, dados: string) => enviar('terminal:dados', id, dados),
    aoDadosSubagente: (d: DadosSubagente) => { if (dadosSubagenteValidos(d)) enviar('subagente:dados', d); },
    aoEventoChat: (e: EventoChat) => enviar('chat:evento', e),
    /** Terminal retomado: a CLI terminou de redesenhar a conversa (ou passaram 15 s). */
    aoPronto: (id: string) => enviar('terminal:pronto', id),
    /** A conversa não voltou; `linha`: a última que a CLI escreveu. */
    aoRetomadaFalhou: (id: string, linha: string | null) => enviar('terminal:retomada-falhou', id, linha),
  };
}
