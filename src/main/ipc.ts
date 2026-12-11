import { dialog, ipcMain } from 'electron';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import type { Banco, Projeto, TerminalReg } from './db.ts';
import type { GerenciadorPty } from './pty-manager.ts';
import type { NomesDoClaude } from './nome-claude.ts';
import type { CliInfo, Reproducao, Resp } from '../shared/api.ts';
import { dadosSubagenteValidos, TIPOS_CLI } from '../shared/eventos.ts';
import type { DadosSubagente, Evento, TipoCli } from '../shared/eventos.ts';
import type { EventoChat } from '../shared/chat.ts';
import { detectarClis } from './clis.ts';
import { tratarColar } from './colar.ts';
import { lerRamoGit } from './git.ts';
import { verificarPastaProjeto } from './pasta-projeto.ts';
import { tituloNovoTerminal } from './titulo-terminal.ts';
import { limitarTamanho } from '../shared/tamanho.ts';
import { ROTULO_CLI } from '../shared/nome-terminal.ts';
import { tratarRenomear } from './renomear-terminal.ts';
import { tratarRemoverProjeto } from './remover-projeto.ts';
import { dispensarSubagente, responderEstadoSubagentes, type FonteDispensar, type FonteEstado } from './subagentes/resposta.ts';

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });

/** Registro e PTY de um terminal novo no projeto. `pedido`: o primeiro pedido à IA (o "Resolver com a IA" do painel Commit). */
export function criarTerminal(banco: Banco, gerenciador: GerenciadorPty, projetoId: number, tipo: TipoCli, pedido?: string): Resp<TerminalReg> {
  const projeto = banco.listarProjetos().find((p) => p.id === projetoId);
  if (!projeto) return falha('Projeto não encontrado.');
  const titulo = tituloNovoTerminal(banco.listarTerminais(projetoId).map((x) => x.titulo), ROTULO_CLI[tipo]);
  const reg = banco.criarTerminal({ id: randomUUID(), projetoId, tipo, titulo });
  gerenciador.criar({ id: reg.id, tipo, cwd: projeto.caminho, cols: 80, rows: 24, ...(pedido === undefined ? {} : { pedido }) });
  return ok(reg);
}

export function registrarIpc(
  banco: Banco, gerenciador: GerenciadorPty, nomes: NomesDoClaude, janela: () => BrowserWindow | null,
  subagentes: (FonteEstado & FonteDispensar) | null,
  /** Depois que um projeto saiu do app (ex.: as vigias do painel Arquivos param). */
  aoRemoverProjeto: (id: number) => void = () => {},
): void {
  const proteger = <A extends unknown[], R>(msg: string, fn: (...a: A) => Resp<R>) => (...a: A): Resp<R> => {
    try {
      return fn(...a);
    } catch {
      return falha(msg);
    }
  };
  const lista = <A extends unknown[], R>(fn: (...a: A) => R[]) => (...a: A): R[] => {
    try {
      return fn(...a);
    } catch {
      return [];
    }
  };

  ipcMain.handle('config:obter', (_e, chave: unknown, padrao: unknown) => {
    try {
      return typeof chave === 'string' ? banco.obterConfig(chave, padrao) : padrao;
    } catch {
      return padrao;
    }
  });
  ipcMain.handle('config:salvar', proteger('Não foi possível salvar a configuração.', (_e: unknown, chave: unknown, valor: unknown) => {
    if (typeof chave !== 'string' || !chave) return falha('Chave de configuração inválida.');
    banco.salvarConfig(chave, valor);
    return ok(null);
  }));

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
  ipcMain.handle('projeto:listar', lista(() => banco.listarProjetos()));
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
  ipcMain.handle('cli:detectar', (): CliInfo[] => {
    try {
      return detectarClis();
    } catch {
      return [];
    }
  });

  ipcMain.handle('terminal:criar', proteger('Não foi possível criar o terminal.', (_e: unknown, projetoId: unknown, tipo: unknown) => {
    if (typeof projetoId !== 'number') return falha('Projeto inválido.');
    if (typeof tipo !== 'string' || !TIPOS_CLI.includes(tipo as TipoCli)) return falha('Tipo de terminal inválido.');
    return criarTerminal(banco, gerenciador, projetoId, tipo as TipoCli);
  }));
  ipcMain.handle('terminal:listar', lista((_e: unknown, projetoId: unknown) =>
    typeof projetoId === 'number' ? banco.listarTerminais(projetoId).map((t) => nomes.atualizado(t)) : []));
  ipcMain.handle('terminal:fechar', proteger('Não foi possível fechar o terminal.', (_e: unknown, id: unknown) => {
    if (typeof id !== 'string') return falha('Terminal inválido.');
    gerenciador.fechar(id);
    banco.removerTerminal(id);
    return ok(null);
  }));
  ipcMain.handle('terminal:renomear', proteger('Não foi possível renomear o terminal.',
    (_e: unknown, id: unknown, nome: unknown) => tratarRenomear(banco, id, nome)));
  ipcMain.handle('terminal:colar', proteger('Não foi possível colar no terminal.',
    (e: IpcMainInvokeEvent, ...argumentos: unknown[]) => tratarColar(janela(), e.sender, argumentos)));
  ipcMain.handle('terminal:reproduzir', (_e, id: unknown): Reproducao => {
    try {
      return typeof id === 'string' ? gerenciador.reproduzir(id) : { dados: '', estado: 'encerrado' };
    } catch {
      return { dados: '', estado: null };
    }
  });
  ipcMain.on('terminal:escrever', (_e, id: unknown, dados: unknown) => {
    if (typeof id === 'string' && typeof dados === 'string') gerenciador.escrever(id, dados);
  });
  ipcMain.on('terminal:redimensionar', (_e, id: unknown, cols: unknown, rows: unknown) => {
    const t = limitarTamanho(cols, rows);
    if (typeof id === 'string' && t) gerenciador.redimensionar(id, t.cols, t.rows);
  });

  ipcMain.handle('subagentes:estado', (_e, ...args: unknown[]) => responderEstadoSubagentes(subagentes, args));
  ipcMain.handle('subagentes:dispensar', (_e, ...args: unknown[]) => dispensarSubagente(subagentes, args));
}

export function criarCallbacks(banco: Banco, janela: () => BrowserWindow | null) {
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
  };
}
