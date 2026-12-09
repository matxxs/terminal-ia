import * as nodePty from '@lydell/node-pty';
import type { IPty } from '@lydell/node-pty';
import type { EstadoTerminal, Evento, TipoCli } from '../shared/eventos.ts';
import { StatusTerminal } from './status-terminal.ts';
import { ObservadorSessoes } from './leitores/observador.ts';
import { acharNoPath, comandoPadrao } from './clis.ts';

const LIMITE_BUFFER = 200 * 1024;

interface Entrada {
  pty: IPty | null;
  status: StatusTerminal;
  observador: ObservadorSessoes | null;
  timer: ReturnType<typeof setInterval> | null;
  buffer: string;
  ultimoEstado: EstadoTerminal | null;
  vivo: boolean;
}

export interface OpcoesCriar { id: string; tipo: TipoCli; cwd: string; cols: number; rows: number }

export class GerenciadorPty {
  private terminais = new Map<string, Entrada>();
  private aoEvento: (e: Evento) => void;
  private aoDados: (id: string, dados: string) => void;

  constructor(aoEvento: (e: Evento) => void, aoDados: (id: string, dados: string) => void) {
    this.aoEvento = aoEvento;
    this.aoDados = aoDados;
  }

  private emitir(e: Evento): void {
    try {
      this.aoEvento(e);
    } catch {
      /* callback nunca derruba o main */
    }
  }

  private emitirEstado(id: string, e: Entrada, estado: EstadoTerminal): void {
    if (e.ultimoEstado === estado) return;
    e.ultimoEstado = estado;
    this.emitir({ tipo: 'terminal.estado', terminalId: id, estado, ts: Date.now() });
  }

  private resolverComando(tipo: TipoCli): string | null {
    if (tipo === 'comum') return comandoPadrao('comum', process.platform, process.env);
    return acharNoPath(tipo, process.env, process.platform);
  }

  criar(o: OpcoesCriar): void {
    const status = new StatusTerminal(o.cols, o.rows);
    const e: Entrada = { pty: null, status, observador: null, timer: null, buffer: '', ultimoEstado: null, vivo: false };
    this.terminais.set(o.id, e);
    try {
      const comando = this.resolverComando(o.tipo);
      if (!comando) throw new Error('CLI não encontrada');
      const pty = nodePty.spawn(comando, [], {
        name: 'xterm-256color', cwd: o.cwd, cols: o.cols, rows: o.rows,
        env: process.env as { [k: string]: string },
      });
      e.pty = pty;
      e.vivo = true;
      pty.onData((dados) => {
        try {
          e.buffer += dados;
          if (e.buffer.length > LIMITE_BUFFER) e.buffer = e.buffer.slice(e.buffer.length - LIMITE_BUFFER);
          void e.status.escrever(dados);
          this.aoDados(o.id, dados);
        } catch {
          /* ignora */
        }
      });
      pty.onExit(() => {
        e.vivo = false;
        this.pararMonitores(e);
        this.emitirEstado(o.id, e, 'encerrado');
      });
      e.timer = setInterval(() => {
        try {
          if (e.vivo) this.emitirEstado(o.id, e, e.status.estado());
        } catch {
          /* ignora */
        }
      }, 500);
      if (o.tipo === 'claude') {
        e.observador = new ObservadorSessoes({ terminalId: o.id, cwd: o.cwd, aoEvento: (ev) => this.emitir(ev) });
        e.observador.iniciar();
      }
    } catch {
      e.vivo = false;
      this.pararMonitores(e);
      this.emitirEstado(o.id, e, 'indisponivel');
    }
  }

  private pararMonitores(e: Entrada): void {
    if (e.timer) clearInterval(e.timer);
    e.timer = null;
    try {
      e.observador?.parar();
    } catch {
      /* ignora */
    }
    e.observador = null;
  }

  escrever(id: string, dados: string): void {
    try {
      const e = this.terminais.get(id);
      if (e?.vivo) e.pty?.write(dados);
    } catch {
      /* ignora */
    }
  }

  redimensionar(id: string, cols: number, rows: number): void {
    try {
      const e = this.terminais.get(id);
      if (!e || !Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1) return;
      if (e.vivo) e.pty?.resize(cols, rows);
      e.status.redimensionar(cols, rows);
    } catch {
      /* ignora */
    }
  }

  fechar(id: string): void {
    const e = this.terminais.get(id);
    if (!e) return;
    this.terminais.delete(id);
    this.pararMonitores(e);
    try {
      if (e.vivo) e.pty?.kill();
    } catch {
      /* ignora */
    }
    e.vivo = false;
    e.status.liberar();
  }

  reproduzir(id: string): string {
    return this.terminais.get(id)?.buffer ?? '';
  }

  quantosVivos(): number {
    let n = 0;
    for (const e of this.terminais.values()) if (e.vivo) n++;
    return n;
  }

  encerrarTodos(): void {
    for (const id of [...this.terminais.keys()]) this.fechar(id);
  }
}
