import os from 'node:os';
import type { MedidaCpu, Resp } from '../../shared/api.ts';
import type { Raiz } from './calculo.ts';
import { criarLeitorProcessos } from './leitor-processos.ts';
import { ServicoCpu } from './servico.ts';
import type { DepsServico } from './servico.ts';

// Só o que este arquivo usa do Electron, para testar com objetos simples (nada de `import ... from 'electron'` aqui).
export interface WebContentsCpu {
  on(evento: string, ouvinte: (...args: never[]) => void): unknown;
  isDestroyed(): boolean;
  send(canal: string, ...args: unknown[]): void;
}
export interface JanelaCpu {
  webContents: WebContentsCpu;
  isDestroyed(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
}
export interface IpcMainCpu {
  handle(canal: string, ouvinte: (evento: { sender: unknown }, ...args: unknown[]) => unknown): void;
}
export interface ServicoLigavel { ligar(ligar: boolean): void; parar(): void }
export interface OpcoesCpu {
  ipcMain: IpcMainCpu;
  gerenciador: { processos(): Raiz[] };
  janela: () => JanelaCpu | null;
  /** Padrão: o ServicoCpu de verdade com o auxiliar PowerShell. */
  fabricarServico?: (deps: DepsServico) => ServicoLigavel;
  /** Para testes: padrão é o `node:os`. */
  os?: { cpus(): unknown[]; availableParallelism(): number };
}

/** Núcleos lógicos do computador (availableParallelism segue a afinidade do processo e pode dar menos). */
export function contarNucleos(s: { cpus(): unknown[]; availableParallelism(): number }): number {
  let n = 0;
  try { n = s.cpus().length; } catch { /* usa o outro */ }
  return n >= 1 ? n : Math.max(1, s.availableParallelism());
}

/**
 * Canais: `cpu:ligar` (invoke, boolean) liga/desliga a medição da janela; `cpu:medida` (evento main -> renderer) traz uma
 * MedidaCpu. Fechar a janela, o processo da página cair ou navegar a página principal (recarregar) desliga, então o renderer
 * precisa pedir de novo depois de recarregar. Navegação bloqueada (will-navigate cancelado) não dispara did-navigate e não desliga.
 */
export function registrarCpu(o: OpcoesCpu): { parar(): void } {
  let dono: WebContentsCpu | null = null;
  const ouvidos = new WeakSet<WebContentsCpu>();
  const fabricar = o.fabricarServico ?? ((deps: DepsServico) => new ServicoCpu(deps));

  const servico = fabricar({
    criarLeitor: () => criarLeitorProcessos(),
    terminais: () => o.gerenciador.processos(),
    janelaVisivel: () => {
      const j = o.janela();
      return !!j && !j.isDestroyed() && j.isVisible() && !j.isMinimized();
    },
    aoMedir: (m: MedidaCpu) => {
      if (dono && !dono.isDestroyed()) dono.send('cpu:medida', m);
    },
    nucleos: contarNucleos(o.os ?? os),
    agendar: (fn, ms) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    },
  });

  const desligar = (wc: WebContentsCpu) => {
    if (dono !== wc) return;
    dono = null;
    servico.ligar(false);
  };

  o.ipcMain.handle('cpu:ligar', (e, ligar: unknown): Resp<null> => {
    try {
      if (typeof ligar !== 'boolean') return { ok: false, erro: 'Valor inválido.' };
      const wc = e.sender as WebContentsCpu;
      const j = o.janela();
      if (!j || j.isDestroyed() || j.webContents !== wc) return { ok: false, erro: 'Janela inválida.' };
      if (!ouvidos.has(wc)) {
        ouvidos.add(wc);
        wc.on('destroyed', () => desligar(wc));
        wc.on('render-process-gone', () => desligar(wc));
        // did-navigate (e não did-start-navigation, que dispara antes de will-navigate poder cancelar): só navegação concluída
        // do frame principal, como recarregar. Navegação na mesma página usa did-navigate-in-page e não desliga.
        wc.on('did-navigate', () => desligar(wc));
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
