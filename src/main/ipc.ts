import { dialog, ipcMain } from 'electron';
import type { BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import path from 'node:path';
import type { Banco, Projeto } from './db.ts';
import type { GerenciadorPty } from './pty-manager.ts';
import type { CliInfo, Reproducao, Resp } from '../shared/api.ts';
import { TIPOS_CLI } from '../shared/eventos.ts';
import type { Evento, TipoCli } from '../shared/eventos.ts';
import { detectarClis } from './clis.ts';
import { limitarTamanho } from '../shared/tamanho.ts';

const NOMES: Record<TipoCli, string> = {
  claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', opencode: 'OpenCode', comum: 'Terminal',
};

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });

export function registrarIpc(banco: Banco, gerenciador: GerenciadorPty, janela: () => BrowserWindow | null): void {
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

  const adicionar = (bruto: unknown): Resp<Projeto> => {
    if (typeof bruto !== 'string' || !bruto || !path.isAbsolute(bruto)) return falha('Caminho inválido.');
    if (/^[\\/]{2}/.test(bruto)) return falha('Pastas de rede (\\\\servidor\\pasta) não são aceitas. Use uma pasta local.');
    const caminho = path.resolve(bruto);
    let pasta = false;
    try {
      pasta = statSync(caminho).isDirectory();
    } catch {
      pasta = false;
    }
    if (!pasta) return falha('A pasta escolhida não existe ou não é uma pasta.');
    return ok(banco.adicionarProjeto(caminho));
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
  ipcMain.handle('projeto:remover', proteger('Não foi possível remover o projeto.', (_e: unknown, id: unknown) => {
    if (typeof id !== 'number') return falha('Projeto inválido.');
    for (const t of banco.listarTerminais(id)) gerenciador.fechar(t.id);
    banco.removerProjeto(id);
    return ok(null);
  }));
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
    const t = tipo as TipoCli;
    const projeto = banco.listarProjetos().find((p) => p.id === projetoId);
    if (!projeto) return falha('Projeto não encontrado.');
    const n = banco.listarTerminais(projetoId).length + 1;
    const reg = banco.criarTerminal({ id: randomUUID(), projetoId, tipo: t, titulo: `${n} · ${NOMES[t]}` });
    gerenciador.criar({ id: reg.id, tipo: t, cwd: projeto.caminho, cols: 80, rows: 24 });
    return ok(reg);
  }));
  ipcMain.handle('terminal:listar', lista((_e: unknown, projetoId: unknown) =>
    typeof projetoId === 'number' ? banco.listarTerminais(projetoId) : []));
  ipcMain.handle('terminal:fechar', proteger('Não foi possível fechar o terminal.', (_e: unknown, id: unknown) => {
    if (typeof id !== 'string') return falha('Terminal inválido.');
    gerenciador.fechar(id);
    banco.removerTerminal(id);
    return ok(null);
  }));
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
        banco.gravarEvento(e);
      } catch {
        /* falha de gravação é ignorada */
      }
      enviar('evento', e);
    },
    aoDados: (id: string, dados: string) => enviar('terminal:dados', id, dados),
  };
}
