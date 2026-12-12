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
import { argumentosDeRetomada } from '../shared/retomada.ts';
import { pidVivo, RELOGIO_REAL, SinalPronto, ultimaLinha, type Relogio } from './sinal-pronto.ts';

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
  /** aoTerminalEncerrado já chamado para este terminal. */
  avisouFim: boolean;
  /** Só no terminal retomado: o sinal de pronto e o de conversa sumida. */
  sinal: SinalPronto | null;
}

/**
 * `pedido`: o primeiro pedido à IA (Claude ou Codex), como último argumento (o "Resolver com a IA" do painel Commit).
 * `retomar`: o código da conversa guardada, para --resume. Só o main o tem: vem do banco, nunca da tela.
 */
export interface OpcoesCriar { id: string; tipo: TipoCli; cwd: string; cols: number; rows: number; pedido?: string; retomar?: string }

/** Argumentos e variáveis a mais para lançar o Claude (painéis de subagente; ver src/main/subagentes/servico.ts). */
export interface ExtrasLancamento { args: string[]; env: Record<string, string> }
export interface ContextoLancamento { terminalId: string; comando: string; cwd: string }

/** `spawn` e `resolverComando` são pontos de injeção para testes (sem processo real); em produção ficam os padrões. */
export interface OpcoesGerenciador {
  /** Lê da saída o nome que o Claude dá à conversa. */
  nomes?: NomesDoClaude;
  spawn?: typeof nodePty.spawn;
  resolverComando?: (tipo: TipoCli) => string | null;
  /** Só para tipo 'claude'. Null ou erro: abre sem extras. */
  extrasClaude?: (ctx: ContextoLancamento) => ExtrasLancamento | null;
  /** Uma vez por terminal: o processo saiu, o app fechou ou ele não iniciou. */
  aoTerminalEncerrado?: (id: string) => void;
  /**
   * O processo terminou sem o app pedir. Não contam: fechar a aba, sair do app, instalar uma atualização, nem a retomada que
   * falhou (essa vai para aoRetomadaFalhou e a conversa fica: a pessoa decide pelo aviso).
   */
  aoSairSozinho?: (id: string) => void;
  /** Terminal retomado: a CLI terminou de redesenhar a conversa, ou passaram 15 s (src/main/sinal-pronto.ts). */
  aoPronto?: (id: string) => void;
  /** Terminal retomado que terminou antes do sinal de pronto (a qualquer hora), ou que nem abriu. `linha`: a última que a CLI escreveu. */
  aoRetomadaFalhou?: (id: string, linha: string | null) => void;
  relogio?: Relogio;
  /** O processo ainda existe? Padrão: pidVivo, que só consulta. */
  pidVivo?: (pid: number) => boolean;
}

/** Extras malformados (vindos de código opcional) são ignorados por inteiro. */
function extrasValidos(x: ExtrasLancamento): boolean {
  if (!Array.isArray(x.args) || !x.args.every((a) => typeof a === 'string' && !a.includes('\0'))) return false;
  if (typeof x.env !== 'object' || x.env === null || Array.isArray(x.env)) return false;
  return Object.entries(x.env).every(([k, v]) => k !== '' && !k.includes('=') && !k.includes('\0') && typeof v === 'string' && !v.includes('\0'));
}

const METACARACTERES_CMD = /[&|<>^(),;=]/;

/**
 * Prepara os argumentos extras para o node-pty. No Windows o node-pty só põe aspas em argumento com espaço;
 * um shim .cmd/.bat passa pelo cmd.exe, que leria `&`, `|`, `^`... soltos como comandos. Nesse caso monta a
 * linha de comando já com aspas. Devolve null quando não há como entregar o argumento intacto (aí o Claude
 * abre sem extras): aspas ou `%` e `!` num shim, e argumento com espaço cercado de aspas.
 */
export function prepararArgumentos(comando: string, args: string[], plataforma: string = process.platform): string[] | string | null {
  if (plataforma !== 'win32') return args;
  for (const a of args) {
    if (a.length > 1 && /\s/.test(a) && a.startsWith('"') && a.endsWith('"')) return null;
  }
  if (!/\.(cmd|bat)$/i.test(comando)) return args;
  if (args.some((a) => /["%!\r\n]/.test(a))) return null;
  if (!args.some((a) => METACARACTERES_CMD.test(a))) return args;
  return args
    .map((a) => (a === '' || /[\s&|<>^(),;=]/.test(a) ? `"${a.replace(/(\\+)$/, '$1$1')}"` : a))
    .join(' ');
}

export class GerenciadorPty {
  private terminais = new Map<string, Entrada>();
  private aoEvento: (e: Evento) => void;
  private aoDados: (id: string, dados: string) => void;
  private spawn: typeof nodePty.spawn;
  private resolver: (tipo: TipoCli) => string | null;
  private extrasClaude: ((ctx: ContextoLancamento) => ExtrasLancamento | null) | undefined;
  private aoTerminalEncerrado: ((id: string) => void) | undefined;
  private nomes: NomesDoClaude | undefined;
  private aoSairSozinho: ((id: string) => void) | undefined;
  private aoPronto: ((id: string) => void) | undefined;
  private aoRetomadaFalhou: ((id: string, linha: string | null) => void) | undefined;
  private relogio: Relogio;
  private pidVivo: (pid: number) => boolean;
  /** O app está saindo (ou instalando uma atualização): o fim dos processos não apaga a conversa de ninguém. */
  private saindoDoApp = false;

  constructor(aoEvento: (e: Evento) => void, aoDados: (id: string, dados: string) => void, opcoes: OpcoesGerenciador = {}) {
    this.aoEvento = aoEvento;
    this.aoDados = aoDados;
    this.nomes = opcoes.nomes;
    this.spawn = opcoes.spawn ?? nodePty.spawn;
    this.resolver = opcoes.resolverComando ?? ((tipo) => this.resolverComando(tipo));
    this.extrasClaude = opcoes.extrasClaude;
    this.aoTerminalEncerrado = opcoes.aoTerminalEncerrado;
    this.aoSairSozinho = opcoes.aoSairSozinho;
    this.aoPronto = opcoes.aoPronto;
    this.aoRetomadaFalhou = opcoes.aoRetomadaFalhou;
    this.relogio = opcoes.relogio ?? RELOGIO_REAL;
    this.pidVivo = opcoes.pidVivo ?? pidVivo;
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

  private avisarFim(id: string, e: Entrada): void {
    if (e.avisouFim) return;
    e.avisouFim = true;
    try { this.aoTerminalEncerrado?.(id); } catch { /* callback nunca derruba o main */ }
  }

  private resolverComando(tipo: TipoCli): string | null {
    if (tipo === 'comum') return comandoPadrao('comum', process.platform, process.env);
    return acharNoPath(tipo, process.env, process.platform);
  }

  private falhar(id: string, e: Entrada, retomando: boolean): void {
    e.vivo = false;
    this.pararMonitores(e);
    this.avisarFim(id, e);
    // setImmediate: a resposta do invoke (com o id) precisa chegar ao renderer antes do evento.
    setImmediate(() => {
      if (e.fechado) return;
      // Não abriu: não é a IA terminando, e a conversa fica guardada. A tela mostra o aviso de conversa que não voltou.
      if (retomando) { try { this.aoRetomadaFalhou?.(id, null); } catch { /* callback nunca derruba o main */ } }
      this.emitirEstado(id, e, 'indisponivel');
    });
  }

  criar(o: OpcoesCriar): void {
    const t = limitarTamanho(o.cols, o.rows) ?? { cols: 80, rows: 24 };
    const status = new StatusTerminal(t.cols, t.rows);
    const e: Entrada = {
      pty: null, status, observador: null, timer: null, buffer: '', ultimoEstado: null, vivo: false, recebeu: false, fechado: false, avisouFim: false,
      sinal: null,
    };
    this.terminais.set(o.id, e);
    const retomando = o.retomar !== undefined;
    let pty: IPty;
    try {
      const comando = this.resolver(o.tipo);
      if (!comando) throw new Error('CLI não encontrada');
      if (!statSync(o.cwd).isDirectory()) throw new Error('Pasta inexistente');
      // Nunca abre uma conversa nova no lugar da guardada: sem os argumentos de retomada, o terminal não abre.
      const retomada = o.retomar === undefined ? [] : argumentosDeRetomada(o.tipo, o.retomar);
      if (retomada === null) throw new Error('Conversa inválida');
      const env = { ...process.env } as { [k: string]: string };
      // Só para as CLIs (não procurar o executável na pasta do projeto); o terminal comum fica como o do usuário.
      if (process.platform === 'win32' && o.tipo !== 'comum') env.NoDefaultCurrentDirectoryInExePath = '1';
      let lista: string[] = [];
      if (o.tipo === 'claude' && this.extrasClaude) {
        try {
          const extras = this.extrasClaude({ terminalId: o.id, comando, cwd: o.cwd });
          if (extras && extrasValidos(extras) && prepararArgumentos(comando, [...extras.args]) !== null) {
            lista = [...extras.args];
            const protegida = env.NoDefaultCurrentDirectoryInExePath;
            Object.assign(env, extras.env);
            if (protegida !== undefined) env.NoDefaultCurrentDirectoryInExePath = protegida;
          }
        } catch {
          lista = []; // painéis de subagente são opcionais: o Claude abre normalmente
        }
      }
      const base = [...retomada, ...lista];
      // O pedido só vai se chegar intacto; se não, a IA abre sem ele (e com os extras).
      const comPedido = o.pedido !== undefined && (o.tipo === 'claude' || o.tipo === 'codex') ? prepararArgumentos(comando, [...base, o.pedido]) : null;
      const preparados = prepararArgumentos(comando, base);
      if (preparados === null && retomada.length > 0) throw new Error('Argumentos da retomada');
      const args: string[] | string = comPedido ?? preparados ?? [];
      pty = this.spawn(comando, args, { name: 'xterm-256color', cwd: o.cwd, cols: t.cols, rows: t.rows, env });
    } catch {
      this.falhar(o.id, e, retomando);
      return;
    }
    e.pty = pty;
    e.vivo = true;
    if (retomando) {
      const pid = pty.pid;
      e.sinal = new SinalPronto({
        relogio: this.relogio,
        processoVivo: () => this.pidVivo(pid),
        aoPronto: () => { if (!e.fechado) this.aoPronto?.(o.id); },
        aoFalhou: () => { if (!e.fechado) this.aoRetomadaFalhou?.(o.id, ultimaLinha(e.buffer)); },
      });
    }
    if (nomeAutomatico(o.tipo)) this.nomes?.abrir(o.id);
    pty.onData((dados) => {
      try {
        e.recebeu = true;
        e.buffer = aparar(e.buffer + dados);
        e.sinal?.saida(dados);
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
      this.avisarFim(o.id, e);
      if (e.fechado) return; // fechado pelo app: o terminal já saiu da tela e do banco
      if (this.saindoDoApp) {
        // O fim é do app (saída, atualização, Windows desligando): nem falha da retomada, nem conversa apagada.
        e.sinal?.parar();
      } else {
        // Retomado que sai antes do sinal de pronto, a qualquer hora: a retomada falhou (rede, login, conversa sumida, queda).
        // A conversa fica, e a pessoa decide pelo aviso ("Começar uma nova" ou "Fechar aba").
        const retomadaFalhou = e.sinal !== null && e.sinal.resultado === null;
        // A IA terminou dentro da aba com o app aberto: a conversa dela não volta.
        if (!retomadaFalhou) { try { this.aoSairSozinho?.(o.id); } catch { /* callback nunca derruba o main */ } }
        e.sinal?.terminou(); // antes do estado: a tela recebe a falha antes do "encerrado"
      }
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
    e.sinal?.parar();
    this.terminais.delete(id);
    this.nomes?.esquecer(id);
    this.pararMonitores(e);
    this.avisarFim(id, e);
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

  /** Há (ou houve, nesta execução do app) um processo para este terminal: a aba não está pausada. */
  existe(id: string): boolean {
    return this.terminais.has(id);
  }

  estaVivo(id: string): boolean {
    return this.terminais.get(id)?.vivo === true;
  }

  /**
   * true: daqui em diante o fim dos processos é do app (saída, instalação de atualização, Windows desligando) e a conversa de
   * cada aba fica guardada. false: a instalação falhou e o app continua aberto.
   */
  marcarSaidaDoApp(sim: boolean): void {
    this.saindoDoApp = sim;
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
