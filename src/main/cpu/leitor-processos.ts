import { spawn as spawnPadrao } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import { SCRIPT_LEITOR } from './script-leitor.ts';
import type { Processo, Snapshot } from './calculo.ts';

/** Uma leitura por chamada; qualquer falha rejeita e deixa o auxiliar parado (a próxima chamada o inicia de novo). */
export interface Leitor {
  ler(): Promise<Snapshot>;
  /** Encerra o auxiliar (fecha a entrada dele e, se não sair, o mata pelo pid). Definitivo. */
  parar(): void;
}

export interface OpcoesLeitor {
  /** Padrão: powershell.exe do Windows PowerShell 5.1, pelo caminho completo da pasta do sistema (nunca pelo PATH). */
  executavel?: string;
  argumentos?: string[];
  /** Enviado pela entrada padrão logo após iniciar; vazio para um auxiliar de teste. */
  script?: string;
  /** Compilar o código C# leva ~0,6 s; folga para máquina ocupada ou antivírus. */
  tempoInicioMs?: number;
  tempoLeituraMs?: number;
  /** Quanto esperar o auxiliar sair sozinho ao fechar a entrada, antes de matá-lo. */
  gracaMs?: number;
  spawn?: typeof spawnPadrao;
  /** Quanto esperar o auxiliar anterior sair de verdade antes de iniciar outro; esgotado, a leitura falha (nunca há dois). */
  esperaSaidaMs?: number;
  /** Compartilhado entre leitores: garante um auxiliar vivo por vez. Padrão: um só para o processo inteiro. */
  coordenador?: Coordenador;
}

/** `saida` resolve quando o último auxiliar iniciado por quem usa este coordenador terminou (ou nunca chegou a existir). */
export interface Coordenador { saida: Promise<void> }
export const criarCoordenador = (): Coordenador => ({ saida: Promise.resolve() });
const COORDENADOR_PADRAO = criarCoordenador();

const LIMITE_LINHA = 8 * 1024 * 1024;
const LIMITE_PROCESSOS = 200_000;

export function caminhoPowerShell(env: NodeJS.ProcessEnv = process.env): string {
  const raiz = env.SystemRoot ?? env.windir;
  const base = raiz && path.win32.isAbsolute(raiz) ? raiz : 'C:\\Windows';
  return path.win32.join(base, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

const inteiro = (t: string): number | null => (/^-?\d{1,17}$/.test(t) && Number.isSafeInteger(Number(t)) ? Number(t) : null);

/**
 * Valida e converte a linha de resposta "R<n> <instante> <relogio> <pid>:<ppid>:<criacao>:<cpu>:<ram> ..."; null se não for isso.
 * Sem o quinto campo (auxiliar de teste), o processo vem sem `ram`: memória não medida, que não é 0.
 */
export function analisarResposta(linha: string, n: number): Snapshot | null {
  const partes = linha.split(' ');
  if (partes.length < 4 || partes[0] !== 'R' + n || partes.length - 3 > LIMITE_PROCESSOS) return null;
  const instante = inteiro(partes[1] ?? '');
  const relogio = inteiro(partes[2] ?? '');
  if (instante === null || relogio === null || instante < 0) return null;
  const processos: Processo[] = [];
  for (let i = 3; i < partes.length; i++) {
    const c = (partes[i] ?? '').split(':');
    if (c.length !== 4 && c.length !== 5) return null;
    const pid = inteiro(c[0]!), ppid = inteiro(c[1]!), criacao = inteiro(c[2]!), cpu = inteiro(c[3]!);
    if (pid === null || ppid === null || criacao === null || cpu === null || pid < 0 || ppid < 0 || cpu < 0) return null;
    if (c.length === 4) { processos.push({ pid, ppid, criacao, cpu }); continue; }
    const ram = inteiro(c[4]!);
    if (ram === null || ram < 0) return null;
    processos.push({ pid, ppid, criacao, cpu, ram });
  }
  return { instante, relogio, processos };
}

interface Pendente {
  fase: 'pronto' | 'leitura';
  n: number;
  resolve: (s: Snapshot | null) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class LeitorProcessos implements Leitor {
  private filho: ChildProcess | null = null;
  private buffer = '';
  private pendente: Pendente | null = null;
  private seq = 0;
  private parado = false;
  private readonly o: Required<Omit<OpcoesLeitor, 'spawn'>> & { spawn: typeof spawnPadrao };
  private ocupado = false;

  constructor(opcoes: OpcoesLeitor = {}) {
    this.o = {
      executavel: opcoes.executavel ?? caminhoPowerShell(),
      argumentos: opcoes.argumentos ?? ['-NoProfile', '-NonInteractive', '-Command', '-'],
      script: opcoes.script ?? SCRIPT_LEITOR,
      tempoInicioMs: opcoes.tempoInicioMs ?? 20_000,
      tempoLeituraMs: opcoes.tempoLeituraMs ?? 5_000,
      gracaMs: opcoes.gracaMs ?? 1_000,
      spawn: opcoes.spawn ?? spawnPadrao,
      esperaSaidaMs: opcoes.esperaSaidaMs ?? 5_000,
      coordenador: opcoes.coordenador ?? COORDENADOR_PADRAO,
    };
  }

  /** Pid do auxiliar, se está rodando (para diagnóstico e testes). */
  get pid(): number | null { return this.filho?.pid ?? null; }

  async ler(): Promise<Snapshot> {
    if (this.parado) throw new Error('Leitor parado.');
    if (this.ocupado || this.pendente) throw new Error('Leitura em andamento.');
    this.ocupado = true;
    try {
      if (!this.filho) {
        await this.iniciarQuandoLivre();
        if (!this.filho) throw new Error('Não foi possível iniciar o auxiliar.');
        await this.esperar('pronto', 0, this.o.tempoInicioMs);
      }
      const n = ++this.seq % 1_000_000_000;
      const resposta = this.esperar('leitura', n, this.o.tempoLeituraMs);
      try {
        this.filho?.stdin?.write('L' + n + '\n');
      } catch {
        this.falhar(new Error('Não foi possível pedir a leitura.'));
      }
      const s = await resposta;
      if (!s) throw new Error('Resposta vazia.');
      return s;
    } finally {
      this.ocupado = false;
    }
  }

  /**
   * Só inicia um auxiliar quando o anterior (deste ou de outro leitor) já saiu. A conferência e o início ficam no mesmo trecho
   * síncrono, então dois leitores esperando o mesmo auxiliar não iniciam os dois. Se o anterior não sai no prazo, falha.
   */
  private async iniciarQuandoLivre(): Promise<void> {
    const coord = this.o.coordenador;
    for (;;) {
      const anterior = coord.saida;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const saiu = await Promise.race([
        anterior.then(() => true),
        new Promise<boolean>((r) => { timer = setTimeout(() => r(false), this.o.esperaSaidaMs); timer.unref(); }),
      ]);
      clearTimeout(timer);
      if (!saiu) throw new Error('O auxiliar anterior não encerrou.');
      if (this.parado) throw new Error('Leitor parado.');
      if (coord.saida === anterior) { this.iniciar(); return; }
    }
  }

  private iniciar(): void {
    this.buffer = '';
    const filho = this.o.spawn(this.o.executavel, this.o.argumentos, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    this.filho = filho;
    this.o.coordenador.saida = new Promise<void>((resolve) => {
      filho.once('exit', () => resolve());
      filho.once('error', () => { if (filho.pid === undefined) resolve(); }); // não chegou a existir
    });
    filho.stdout?.setEncoding('utf8');
    filho.stdout?.on('error', () => { if (this.filho === filho) this.falhar(new Error('Saída do auxiliar com erro.')); });
    filho.stderr?.on('error', () => { /* descartado */ });
    filho.stdout?.on('data', (d: string) => { if (this.filho === filho) this.aoDados(d); });
    filho.stderr?.on('data', () => { /* descartado: nada do auxiliar interessa além do protocolo */ });
    filho.stdin?.on('error', () => { if (this.filho === filho) this.falhar(new Error('Entrada do auxiliar fechada.')); });
    filho.on('error', () => { if (this.filho === filho) this.falhar(new Error('Não foi possível iniciar o auxiliar.')); });
    filho.on('exit', () => { if (this.filho === filho) this.falhar(new Error('O auxiliar terminou.')); });
    try {
      if (this.o.script) filho.stdin?.write(this.o.script);
    } catch {
      this.falhar(new Error('Não foi possível enviar o script.'));
    }
  }

  private esperar(fase: 'pronto' | 'leitura', n: number, ms: number): Promise<Snapshot | null> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.falhar(new Error('Tempo esgotado.')), ms);
      this.pendente = { fase, n, resolve, reject, timer };
    });
  }

  private aoDados(d: string): void {
    this.buffer += d;
    if (this.buffer.length > LIMITE_LINHA) { this.falhar(new Error('Resposta grande demais.')); return; }
    let i: number;
    while (this.filho && (i = this.buffer.indexOf('\n')) >= 0) {
      const linha = this.buffer.slice(0, i).replace(/\r$/, '');
      this.buffer = this.buffer.slice(i + 1);
      this.aoLinha(linha);
    }
  }

  private aoLinha(linha: string): void {
    const p = this.pendente;
    if (!p) { if (linha !== '') this.falhar(new Error('Saída inesperada do auxiliar.')); return; }
    if (p.fase === 'pronto') {
      if (linha !== 'PRONTO') { this.falhar(new Error('O auxiliar não ficou pronto.')); return; }
      this.concluir(null);
      return;
    }
    const s = analisarResposta(linha, p.n);
    if (!s) { this.falhar(new Error('Resposta inválida do auxiliar.')); return; }
    this.concluir(s);
  }

  private concluir(s: Snapshot | null): void {
    const p = this.pendente;
    if (!p) return;
    this.pendente = null;
    clearTimeout(p.timer);
    p.resolve(s);
  }

  /** Mata o auxiliar atual e rejeita o que estiver esperando. */
  private falhar(erro: Error): void {
    const p = this.pendente;
    this.pendente = null;
    this.matar();
    if (p) { clearTimeout(p.timer); p.reject(erro); }
  }

  private matar(): void {
    const filho = this.filho;
    this.filho = null;
    this.buffer = '';
    if (!filho) return;
    try { filho.stdin?.end(); } catch { /* ignora */ }
    // Fechar a entrada já encerra o auxiliar; o kill por pid é só a garantia, depois da graça.
    const t = setTimeout(() => { try { if (filho.exitCode === null && filho.signalCode === null) filho.kill(); } catch { /* ignora */ } }, this.o.gracaMs);
    t.unref();
    filho.once('exit', () => clearTimeout(t));
  }

  parar(): void {
    this.parado = true;
    this.falhar(new Error('Leitor parado.'));
  }
}

export function criarLeitorProcessos(opcoes?: OpcoesLeitor): Leitor {
  return new LeitorProcessos(opcoes);
}
