import { ipcMain } from 'electron';
import type { BrowserWindow, WebContents } from 'electron';
import os from 'node:os';
import type { GerenciadorPty } from '../pty-manager.ts';
import type { MedidaCpu, Resp } from '../../shared/api.ts';
import { criarLeitorProcessos } from './leitor-processos.ts';
import { ServicoCpu } from './servico.ts';

/**
 * Canais: `cpu:ligar` (invoke, boolean) liga/desliga a medição da janela; `cpu:medida` (evento main -> renderer) traz uma
 * MedidaCpu. Fechar ou recarregar a janela desliga, então o renderer precisa pedir de novo depois de recarregar.
 */
export function registrarCpu(gerenciador: GerenciadorPty, janela: () => BrowserWindow | null): { parar(): void } {
  let dono: WebContents | null = null;
  const ouvidos = new WeakSet<WebContents>();

  const servico = new ServicoCpu({
    criarLeitor: () => criarLeitorProcessos(),
    terminais: () => gerenciador.processos(),
    janelaVisivel: () => {
      const j = janela();
      return !!j && !j.isDestroyed() && j.isVisible() && !j.isMinimized();
    },
    aoMedir: (m: MedidaCpu) => {
      if (dono && !dono.isDestroyed()) dono.send('cpu:medida', m);
    },
    nucleos: os.availableParallelism(),
    agendar: (fn, ms) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    },
  });

  const desligar = (wc: WebContents) => {
    if (dono !== wc) return;
    dono = null;
    servico.ligar(false);
  };

  ipcMain.handle('cpu:ligar', (e, ligar: unknown): Resp<null> => {
    try {
      if (typeof ligar !== 'boolean') return { ok: false, erro: 'Valor inválido.' };
      const wc = e.sender;
      const j = janela();
      if (!j || j.isDestroyed() || j.webContents !== wc) return { ok: false, erro: 'Janela inválida.' };
      if (!ouvidos.has(wc)) {
        ouvidos.add(wc);
        wc.on('destroyed', () => desligar(wc));
        wc.on('render-process-gone', () => desligar(wc));
        // Recarregar ou navegar a página principal desliga: o renderer novo liga de novo se a opção estiver marcada.
        wc.on('did-start-navigation', (detalhes) => { if (detalhes.isMainFrame && !detalhes.isSameDocument) desligar(wc); });
      }
      if (ligar) {
        dono = wc;
        servico.ligar(true);
      } else {
        desligar(wc);
      }
      return { ok: true, dados: null };
    } catch {
      return { ok: false, erro: 'Não foi possível alterar a medição de CPU.' };
    }
  });

  return { parar: () => { dono = null; servico.parar(); } };
}
