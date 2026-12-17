import { statSync } from 'node:fs';
import { homedir } from 'node:os';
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
import { ehDigitacao } from '../shared/respostas-terminal.ts';
import { ehEsforco, modeloValido, temContas, type Esforco } from '../shared/contas.ts';
import { COMANDOS_DE_LOGIN, OPCAO_DE_ESFORCO, SEM_TELA_CHEIA } from './contas/comandos.ts';
import { ambienteDaConta } from './contas/pasta.ts';
import { raizProjetosClaude } from './subagentes/transcript.ts';

/** Quanto o primeiro Codex de cada abertura do app espera a ajuda dele responder (prepararCodex), em ms. */
const PRAZO_DO_CODEX = 4000;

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
  /** A pessoa mandou algo ao processo (tecla, colar) desde que ele abriu. Foco, respostas do terminal e redimensionar não contam. */
  digitou: boolean;
  /** O kill() do node-pty já foi chamado (no fim do processo ou ao fechar o vivo): nunca uma segunda vez. */
  liberado: boolean;
  /** Só no terminal retomado: o código da conversa, que sai da última linha antes de ela ir para a tela. */
  conversa: string | null;
}

/**
 * `pedido`: o primeiro pedido à IA (Claude ou Codex), como último argumento (o "Corrigir com agente" do painel Commit).
 * `retomar`: o código da conversa guardada, para --resume. Só o main o tem: vem do banco, nunca da tela.
 * `pastaConta`, `modelo` e `esforco`: o que ServicoContas.lancamento devolve (contas/servico.ts). Sem pasta, é a conta Principal; o modelo e
 * o esforço só valem em conversa nova.
 * `entrar`: a aba é só o login da IA naquela conta, sem nada do resto; não há conversa a acompanhar, e o nome da aba não segue o título
 * que o login escreve (poderia ter o e-mail).
 */
export interface OpcoesCriar {
  id: string; tipo: TipoCli; cwd: string; cols: number; rows: number; pedido?: string; retomar?: string; pastaConta?: string | null; modelo?: string | null;
  esforco?: Esforco | null; entrar?: true;
}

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
  /**
   * Se o Codex instalado abre sem tela cheia (`--no-alt-screen`), pela ajuda dele; null: não deu para saber. Perguntado uma vez, quando
   * o primeiro Codex vai abrir (prepararCodex). Ausente, ou enquanto não responde: sem tela cheia, com a opção.
   */
  codexSemTelaCheia?: () => Promise<boolean | null>;
  /** Quanto prepararCodex espera a resposta, em ms. */
  prazoDoCodex?: number;
  /** Uma vez por terminal: o processo saiu, o app fechou ou ele não iniciou. */
  aoTerminalEncerrado?: (id: string) => void;
  /**
   * A IA terminou sozinha, com código 0, com o app aberto: a conversa dela não volta (quem ouve apaga a conversa guardada).
   * Só com código 0, e no terminal retomado só depois do pronto. Nunca: código diferente de 0, fechar a aba, sair do app,
   * instalar uma atualização, nem a retomada que falhou.
   */
  aoSairSozinho?: (id: string) => void;
  /** Terminal retomado: a CLI terminou de redesenhar a conversa, ou passaram 15 s (src/main/sinal-pronto.ts). */
  aoPronto?: (id: string) => void;
  /**
   * A conversa retomada não voltou (a conversa fica guardada; a pessoa decide pelo aviso). Quando: o terminal retomado nem
   * abriu (`linha` null); terminou antes do sinal de pronto, com qualquer código; ou terminou com código diferente de 0
   * depois do pronto sem a pessoa ter digitado nada. `linha`: a última que a CLI escreveu.
   */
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
  private perguntarAoCodex: (() => Promise<boolean | null>) | undefined;
  private prazoDoCodex: number;
  /** O que a ajuda do Codex disse; null: ainda não disse. */
  private codexAceita: boolean | null = null;
  private perguntandoAoCodex: Promise<void> | null = null;
  /** Só a primeira pergunta segura o terminal. */
  private primeiraAoCodex: Promise<void> | null = null;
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
    this.perguntarAoCodex = opcoes.codexSemTelaCheia;
    this.prazoDoCodex = opcoes.prazoDoCodex ?? PRAZO_DO_CODEX;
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

  /**
   * O processo terminou sem o app pedir (nem fechar a aba, nem sair, nem atualizar). Uma conversa que pode ainda existir
   * nunca se perde: só o código 0 apaga.
   * - Retomado, antes do sinal de pronto, com qualquer código: a retomada falhou.
   * - Código 0 (retomado depois do pronto, ou não retomado): a IA terminou sozinha; quem ouve apaga a conversa.
   * - Outro código, retomado e sem a pessoa ter digitado nada: a retomada falhou (a CLI que recusa a conversa pode ficar
   *   parada mais de 500 ms antes de sair, e aí o pronto já veio).
   * - Outro código nos demais casos: a conversa fica, e a aba só encerra.
   */
  private fimSemOApp(id: string, e: Entrada, codigo: number | undefined): void {
    const sinal = e.sinal;
    if (sinal !== null && sinal.resultado === null) {
      sinal.terminou(); // falhou, com a última linha; antes do estado: a tela recebe a falha antes do "encerrado"
      return;
    }
    try {
      if (codigo === 0) this.aoSairSozinho?.(id);
      else if (sinal !== null && !e.digitou) this.aoRetomadaFalhou?.(id, ultimaLinha(e.buffer, e.conversa));
    } catch { /* callback nunca derruba o main */ }
  }

  /** As opções do painel de subagentes para este Claude, com as variáveis dele já em `env`; vazio: ele abre normalmente. */
  private extrasDoClaude(ctx: ContextoLancamento, env: { [k: string]: string }): string[] {
    const { comando } = ctx;
    try {
      const extras = this.extrasClaude?.(ctx);
      if (!extras || !extrasValidos(extras) || prepararArgumentos(comando, [...extras.args]) === null) return [];
      const lista = [...extras.args];
      const protegida = env.NoDefaultCurrentDirectoryInExePath;
      Object.assign(env, extras.env);
      if (protegida !== undefined) env.NoDefaultCurrentDirectoryInExePath = protegida;
      return lista;
    } catch {
      return []; // painéis de subagente são opcionais: o Claude abre normalmente
    }
  }

  /**
   * Pergunta ao Codex, uma vez por abertura do app, se ele aceita abrir sem tela cheia: chamado ao abrir o app e antes de cada Codex.
   * Quem abre um Codex espera a primeira pergunta, até o prazo; sem resposta, ele abre sem tela cheia, como sempre, e a resposta que
   * chegar depois vale para os próximos. Se a ajuda não respondeu (falhou), o próximo Codex pergunta de novo, mas sem esperar: uma
   * ajuda que nunca responde não atrasa cada Codex da sessão.
   */
  async prepararCodex(): Promise<void> {
    const perguntar = this.perguntarAoCodex;
    if (this.codexAceita !== null || !perguntar) return;
    this.perguntandoAoCodex ??= Promise.resolve()
      .then(perguntar)
      .then((r) => { if (r !== null) this.codexAceita = r; }, () => {})
      .finally(() => { this.perguntandoAoCodex = null; });
    this.primeiraAoCodex ??= this.perguntandoAoCodex;
    if (this.perguntandoAoCodex !== this.primeiraAoCodex) return;
    let prazo: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.perguntandoAoCodex, new Promise<void>((r) => { prazo = setTimeout(r, this.prazoDoCodex); })]);
    clearTimeout(prazo);
  }

  private opcoesDoCodex(): string[] {
    return this.codexAceita === false ? [] : [SEM_TELA_CHEIA];
  }

  /** Lança o processo do terminal. Lança um erro se não há como abrir (CLI, pasta ou conversa a retomar). */
  private abrirProcesso(o: OpcoesCriar, t: { cols: number; rows: number }): IPty {
    const comando = this.resolver(o.tipo);
    if (!comando) throw new Error('CLI não encontrada');
    if (!statSync(o.cwd).isDirectory()) throw new Error('Pasta inexistente');
    // Nunca abre uma conversa nova no lugar da guardada: sem os argumentos de retomada, o terminal não abre.
    const retomada = o.retomar === undefined ? [] : argumentosDeRetomada(o.tipo, o.retomar);
    if (retomada === null) throw new Error('Conversa inválida');
    const env = { ...process.env } as { [k: string]: string };
    // Só para as CLIs (não procurar o executável na pasta do projeto); o terminal comum fica como o do usuário.
    if (process.platform === 'win32' && o.tipo !== 'comum') env.NoDefaultCurrentDirectoryInExePath = '1';
    const args = o.entrar ? this.argumentosDeEntrar(o.tipo) : this.argumentos(o, comando, env, retomada);
    // Por último: nem os extras do painel desfazem a pasta da conta.
    const daConta = ambienteDaConta(env, o.tipo, o.pastaConta ?? null);
    return this.spawn(comando, args, { name: 'xterm-256color', cwd: o.cwd, cols: t.cols, rows: t.rows, env: daConta });
  }

  private argumentosDeEntrar(tipo: TipoCli): string[] {
    if (!temContas(tipo)) throw new Error('IA sem contas');
    return [...COMANDOS_DE_LOGIN[tipo].entrar];
  }

  /** Os argumentos de uma conversa, nova ou retomada; as variáveis dos extras entram em `env`. */
  private argumentos(o: OpcoesCriar, comando: string, env: { [k: string]: string }, retomada: string[]): string[] | string {
    const extras = o.tipo === 'claude' ? this.extrasDoClaude({ terminalId: o.id, comando, cwd: o.cwd }, env) : [];
    const doCodex = o.tipo === 'codex' ? this.opcoesDoCodex() : [];
    const doModelo = modeloValido(o.modelo) ? ['--model', o.modelo] : [];
    const doEsforco = temContas(o.tipo) && ehEsforco(o.esforco) ? OPCAO_DE_ESFORCO[o.tipo](o.esforco) : [];
    const base = [...doCodex, ...(retomada.length === 0 ? [...doModelo, ...doEsforco] : retomada), ...extras];
    // O pedido só vai se chegar intacto; se não, a IA abre sem ele (e com os extras).
    const comPedido = o.pedido !== undefined && (o.tipo === 'claude' || o.tipo === 'codex') ? prepararArgumentos(comando, [...base, o.pedido]) : null;
    const preparados = prepararArgumentos(comando, base);
    if (preparados === null && retomada.length > 0) throw new Error('Argumentos da retomada');
    return comPedido ?? preparados ?? [];
  }

  criar(o: OpcoesCriar): void {
    const t = limitarTamanho(o.cols, o.rows) ?? { cols: 80, rows: 24 };
    const status = new StatusTerminal(t.cols, t.rows);
    const e: Entrada = {
      pty: null, status, observador: null, timer: null, buffer: '', ultimoEstado: null, vivo: false, recebeu: false, fechado: false, avisouFim: false,
      sinal: null, digitou: false, liberado: false, conversa: o.retomar ?? null,
    };
    this.terminais.set(o.id, e);
    const retomando = o.retomar !== undefined;
    let pty: IPty;
    try {
      pty = this.abrirProcesso(o, t);
    } catch {
      this.falhar(o.id, e, retomando);
      return;
    }
    e.pty = pty;
    e.vivo = true;
    if (retomando) e.sinal = this.sinalDaRetomada(o.id, e, pty);
    if (nomeAutomatico(o.tipo) && !o.entrar) this.nomes?.abrir(o.id);
    this.ouvir(o.id, e, pty);
    e.timer = setInterval(() => {
      try {
        if (e.vivo) this.emitirEstado(o.id, e, e.status.estado());
      } catch {
        /* ignora */
      }
    }, 500);
    if (o.tipo === 'claude' && !o.entrar) {
      try {
        const raiz = raizProjetosClaude(process.env, homedir(), o.pastaConta);
        e.observador = new ObservadorSessoes({ terminalId: o.id, cwd: o.cwd, raiz, aoEvento: (ev) => this.emitir(ev) });
        e.observador.iniciar();
      } catch {
        e.observador = null; // terminal segue vivo, só sem leitura de sessão
      }
    }
  }

  private sinalDaRetomada(id: string, e: Entrada, pty: IPty): SinalPronto {
    return new SinalPronto({
      relogio: this.relogio,
      // O pid de agora: no Windows o node-pty devolve pid 0 no spawn e só o preenche quando o ConPTY conecta.
      processoVivo: () => this.pidVivo(pty.pid),
      aoPronto: () => { if (!e.fechado) this.aoPronto?.(id); },
      aoFalhou: () => { if (!e.fechado) this.aoRetomadaFalhou?.(id, ultimaLinha(e.buffer, e.conversa)); },
    });
  }

  /** A saída e o fim do processo. */
  private ouvir(id: string, e: Entrada, pty: IPty): void {
    pty.onData((dados) => {
      try {
        e.recebeu = true;
        e.buffer = aparar(e.buffer + dados);
        e.sinal?.saida(dados);
        void e.status.escrever(dados);
        this.aoDados(id, dados);
        this.nomes?.receber(id, dados);
      } catch {
        /* ignora */
      }
    });
    pty.onExit((fim) => {
      // Uma saída só: a que o kill() (o da liberação abaixo ou o do fechar) ainda gerar não decide nem avisa nada de novo.
      if (e.liberado) return;
      e.liberado = true;
      try {
        this.aoFimDoProcesso(id, e, fim?.exitCode);
      } finally {
        // Como o VS Code: no Windows o PTY cujo processo terminou segura o ConPTY (um conhost, um Worker e os pipes) até alguém
        // chamar kill(). Aqui, logo depois da saída: o kill() procura os processos do console pelo pid que o processo acabou
        // de largar, sem achar nenhum. Esperar a aba fechar deixaria esse pid velho ser reaproveitado por outro processo. A aba
        // continua "encerrado" na tela; só o console é liberado, sem aviso nenhum.
        try { pty.kill(); } catch { /* já liberado */ }
      }
    });
  }

  /** O processo terminou (o 'exit' do node-pty, uma vez por terminal): decide o que vale e avisa. */
  private aoFimDoProcesso(id: string, e: Entrada, codigo: number | undefined): void {
    // Ainda vivo: o SessionStart que esperava na fila (um /clear logo antes do fim) é guardado (main.ts, aoConversa). Depois
    // dele, o fimSemOApp: no código 0, apagar a conversa vem por último e vale.
    this.avisarFim(id, e);
    e.vivo = false;
    this.pararMonitores(e);
    if (e.fechado) return; // fechado pelo app: o terminal já saiu da tela e do banco
    if (this.saindoDoApp) {
      // O fim é do app (saída, atualização, Windows desligando): nem falha da retomada, nem conversa apagada.
      e.sinal?.parar();
    } else {
      this.fimSemOApp(id, e, codigo);
    }
    this.nomes?.encerrar(id);
    this.emitirEstado(id, e, e.recebeu ? 'encerrado' : 'indisponivel');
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
      if (!e?.vivo) return;
      if (!e.digitou && ehDigitacao(dados)) e.digitou = true;
      e.pty?.write(dados);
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
    // Antes de sair da lista: o SessionStart que ainda esperava na fila (um /clear logo antes de fechar a aba ou sair do
    // app) é de um terminal vivo e fica guardado (main.ts, aoConversa).
    this.avisarFim(id, e);
    this.terminais.delete(id);
    this.nomes?.esquecer(id);
    this.pararMonitores(e);
    // Só o vivo e ainda não liberado: o que já terminou foi liberado no fim do processo. Nunca um kill() depois disso, porque
    // ele procura os processos do console pelo pid guardado no spawn, que a esta altura pode ser de outro processo.
    // Limite conhecido: o node-pty só fica pronto na primeira saída do processo, e até lá guarda o kill() para depois; o
    // processo que termina sem nunca escrever nada deixa o ConPTY dele até o app sair (fechar a aba não o libera).
    if (e.vivo && !e.liberado) {
      e.liberado = true;
      try {
        e.pty?.kill();
      } catch {
        /* ignora */
      }
    }
    e.vivo = false;
    e.status.liberar();
  }

  /** Dados e estado no mesmo instante; id sem entrada (PTY fechado ou de uma execução anterior) = encerrado. */
  reproduzir(id: string): Reproducao {
    const e = this.terminais.get(id);
    return e ? { dados: e.buffer, estado: e.ultimoEstado } : { dados: '', estado: 'encerrado' };
  }

  /** O estado de reproduzir, sem a saída guardada (que pode ter 400 mil caracteres). */
  estado(id: string): EstadoTerminal | null {
    const e = this.terminais.get(id);
    return e ? e.ultimoEstado : 'encerrado';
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
