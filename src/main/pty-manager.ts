import { statSync } from 'node:fs';
import * as nodePty from '@lydell/node-pty';
import type { IPty } from '@lydell/node-pty';
import type { EstadoTerminal, Evento, TipoCli } from '../shared/eventos.ts';
import { StatusTerminal } from './status-terminal.ts';
import { ObservadorSessoes } from './leitores/observador.ts';
import { acharNoPath, comandoPadrao } from './clis.ts';
import { aparar } from './replay.ts';
import { limitarTamanho } from '../shared/tamanho.ts';
import type { Reproducao } from '../shared/api.ts';
import { nomeAutomatico } from '../shared/nome-terminal.ts';
import type { NomesDoClaude } from './nome-claude.ts';

interface Entrada {
  pty: IPty | null;
  status: StatusTerminal;
  observador: ObservadorSessoes | null;
  timer: ReturnType<typeof setInterval> | null;
  buffer: string;
  ultimoEstado: EstadoTerminal | null;
  vivo: boolean;
  recebeu: boolean;
  /** Fechado pelo app: a saída do processo (que vem depois do kill) não vira "encerrado". */
  fechado: boolean;
}

export interface OpcoesCriar { id: string; tipo: TipoCli; cwd: string; cols: number; rows: number }

/** `spawn` e `resolverComando` são pontos de injeção para testes (sem processo real); em produção ficam os padrões. */
export interface OpcoesGerenciador {
  /** Lê da saída o nome que o Claude dá à conversa. */
  nomes?: NomesDoClaude;
  spawn?: typeof nodePty.spawn;
  resolverComando?: (tipo: TipoCli) => string | null;
}

export class GerenciadorPty {
  private terminais = new Map<string, Entrada>();
  private aoEvento: (e: Evento) => void;
  private aoDados: (id: string, dados: string) => void;
  private spawn: typeof nodePty.spawn;
  private resolver: (tipo: TipoCli) => string | null;
  private nomes: NomesDoClaude | undefined;

  constructor(aoEvento: (e: Evento) => void, aoDados: (id: string, dados: string) => void, opcoes: OpcoesGerenciador = {}) {
    this.aoEvento = aoEvento;
    this.aoDados = aoDados;
    this.nomes = opcoes.nomes;
    this.spawn = opcoes.spawn ?? nodePty.spawn;
    this.resolver = opcoes.resolverComando ?? ((tipo) => this.resolverComando(tipo));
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

  private falhar(id: string, e: Entrada): void {
    e.vivo = false;
    this.pararMonitores(e);
    // setImmediate: a resposta do invoke (com o id) precisa chegar ao renderer antes do evento.
    setImmediate(() => { if (!e.fechado) this.emitirEstado(id, e, 'indisponivel'); });
  }

  criar(o: OpcoesCriar): void {
    const t = limitarTamanho(o.cols, o.rows) ?? { cols: 80, rows: 24 };
    const status = new StatusTerminal(t.cols, t.rows);
    const e: Entrada = {
      pty: null, status, observador: null, timer: null, buffer: '', ultimoEstado: null, vivo: false, recebeu: false, fechado: false,
    };
    this.terminais.set(o.id, e);
    let pty: IPty;
    try {
      const comando = this.resolver(o.tipo);
      if (!comando) throw new Error('CLI não encontrada');
      if (!statSync(o.cwd).isDirectory()) throw new Error('Pasta inexistente');
      const env = { ...process.env } as { [k: string]: string };
      // Só para as CLIs (não procurar o executável na pasta do projeto); o terminal comum fica como o do usuário.
      if (process.platform === 'win32' && o.tipo !== 'comum') env.NoDefaultCurrentDirectoryInExePath = '1';
      pty = this.spawn(comando, [], { name: 'xterm-256color', cwd: o.cwd, cols: t.cols, rows: t.rows, env });
    } catch {
      this.falhar(o.id, e);
      return;
    }
    e.pty = pty;
    e.vivo = true;
    if (nomeAutomatico(o.tipo)) this.nomes?.abrir(o.id);
    pty.onData((dados) => {
      try {
        e.recebeu = true;
        e.buffer = aparar(e.buffer + dados);
        void e.status.escrever(dados);
        this.aoDados(o.id, dados);
        this.nomes?.receber(o.id, dados);
      } catch {
        /* ignora */
      }
    });
    pty.onExit(() => {
      e.vivo = false;
      this.pararMonitores(e);
      if (e.fechado) return; // fechado pelo app: o terminal já saiu da tela e do banco
      this.nomes?.encerrar(o.id);
      this.emitirEstado(o.id, e, e.recebeu ? 'encerrado' : 'indisponivel');
    });
    e.timer = setInterval(() => {
      try {
        if (e.vivo) this.emitirEstado(o.id, e, e.status.estado());
      } catch {
        /* ignora */
      }
    }, 500);
    if (o.tipo === 'claude') {
      try {
        e.observador = new ObservadorSessoes({ terminalId: o.id, cwd: o.cwd, aoEvento: (ev) => this.emitir(ev) });
        e.observador.iniciar();
      } catch {
        e.observador = null; // terminal segue vivo, só sem leitura de sessão
      }
    }
  }

  private pararMonitores(e: Entrada): void {
    if (e.timer) clearInterval(e.timer);
    e.timer = null;
    const obs = e.observador;
    e.observador = null;
    try {
      if (obs) void Promise.resolve(obs.parar()).catch(() => {});
    } catch {
      /* ignora */
    }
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
      const t = limitarTamanho(cols, rows);
      if (!e || !t) return;
      if (e.vivo) e.pty?.resize(t.cols, t.rows);
      e.status.redimensionar(t.cols, t.rows);
    } catch {
      /* ignora */
    }
  }

  fechar(id: string): void {
    const e = this.terminais.get(id);
    if (!e) return;
    e.fechado = true;
    this.terminais.delete(id);
    this.nomes?.esquecer(id);
    this.pararMonitores(e);
    try {
      if (e.vivo) e.pty?.kill();
    } catch {
      /* ignora */
    }
    e.vivo = false;
    e.status.liberar();
  }

  /** Dados e estado no mesmo instante; id sem entrada (PTY fechado ou de uma execução anterior) = encerrado. */
  reproduzir(id: string): Reproducao {
    const e = this.terminais.get(id);
    return e ? { dados: e.buffer, estado: e.ultimoEstado } : { dados: '', estado: 'encerrado' };
  }

  quantosVivos(): number {
    let n = 0;
    for (const e of this.terminais.values()) if (e.vivo) n++;
    return n;
  }

  /** Terminais vivos e o pid do processo de cada um (a raiz da árvore que a medição de CPU soma). */
  processos(): Array<{ id: string; pid: number }> {
    const r: Array<{ id: string; pid: number }> = [];
    for (const [id, e] of this.terminais) if (e.vivo && e.pty && e.pty.pid > 0) r.push({ id, pid: e.pty.pid });
    return r;
  }

  /** Saída do app: os terminais continuam no banco, com o último nome. */
  encerrarTodos(): void {
    for (const id of [...this.terminais.keys()]) {
      this.nomes?.encerrar(id);
      this.fechar(id);
    }
  }
}
