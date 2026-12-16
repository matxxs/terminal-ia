// Abrir e encerrar processos do Chat no Windows, sem janela e com a árvore inteira. O git no tempo limite (git/executor.ts) é
// encerrado por aqui também.
import { spawn } from 'node:child_process';
import type { ChildProcess, ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import type { Comando } from './comando.ts';

export type Ambiente = Record<string, string | undefined>;

/** No Windows o nome da variável não diferencia maiúscula: Path, PATH. */
export const variavel = (env: Ambiente, nome: string): string | undefined =>
  env[Object.keys(env).find((k) => k.toLowerCase() === nome.toLowerCase()) ?? nome];

/** Programa do Windows pelo caminho completo, para não depender do PATH nem da pasta atual. */
export function doSistema(programa: string, env: Ambiente): string {
  return path.win32.join(variavel(env, 'SystemRoot') || 'C:\\Windows', 'System32', programa);
}

export function abrirFilho(c: Comando, pasta: string): ChildProcessWithoutNullStreams {
  return spawn(c.arquivo, c.args, { cwd: pasta, env: c.env, windowsHide: true, windowsVerbatimArguments: c.literal, stdio: 'pipe' });
}

/**
 * O que um comando curto disse. `codigo` null: não abriu, ou foi encerrado antes de acabar (`cortado`); `saida` e `erro` têm o que deu
 * para ler.
 */
export interface FimCurto { codigo: number | null; saida: string; erro: string; cortado: boolean }
export interface OpcoesCurto {
  /** Em ms: passou disso, a árvore de processos é encerrada. */
  limite?: number;
  desistir?: AbortSignal;
  /** De cada saída, em bytes: o que vem depois é jogado fora. */
  teto?: number;
  /** O comando acabou, ou foi encerrado, e algum programa dele ficou vivo, com a saída aberta. */
  aoDeixarFilho?: () => void;
}

/** Depois da saída ou da morte, quanto esperar o resto da saída (um neto pode ter ficado com ela aberta). */
export const PRAZO_RESTO = 1_000;

/**
 * Um comando que responde e acaba (versão, situação da conta), sem nada na entrada. Nunca lança nem passa do limite. Quem acaba e deixa um
 * programa com a saída aberta já respondeu: vale o que ele disse.
 */
export function rodarCurto(c: Comando, pasta: string, { limite = 10_000, desistir, teto = 4_000_000, aoDeixarFilho }: OpcoesCurto = {}): Promise<FimCurto> {
  return new Promise((pronto) => {
    const lido = { saida: [] as Buffer[], erro: [] as Buffer[] };
    let cortado = false;
    let fechou = false;
    const acabar = (codigo: number | null): void => {
      // Quem foi encerrado também sai com um código (1, do taskkill), que não é resposta dele.
      pronto({ codigo: cortado ? null : codigo, saida: Buffer.concat(lido.saida).toString('utf8'), erro: Buffer.concat(lido.erro).toString('utf8'), cortado });
    };
    if (desistir?.aborted) { cortado = true; acabar(null); return; }
    try {
      const f = abrirFilho(c, pasta);
      const fim = (codigo: number | null): void => { fechou = true; clearTimeout(relogio); desistir?.removeEventListener('abort', cortar); acabar(codigo); };
      /** O comando morreu: falta só a saída dele fechar, e ela não fecha se alguém ficou com ela. */
      const morreu = (codigo: number | null): void => {
        if (fechou) return;
        clearTimeout(relogio);
        relogio = setTimeout(() => {
          f.stdout.destroy();
          f.stderr.destroy();
          aoDeixarFilho?.();
          fim(codigo);
        }, PRAZO_RESTO);
      };
      const cortar = (): void => { cortado = true; void matarArvore(f).then(() => { morreu(null); }); };
      let relogio = setTimeout(cortar, limite);
      desistir?.addEventListener('abort', cortar, { once: true });
      f.once('error', () => { fim(null); });
      f.once('exit', (codigo) => { if (!cortado) morreu(codigo); });
      f.once('close', fim);
      for (const [fluxo, partes] of [[f.stdout, lido.saida], [f.stderr, lido.erro]] as const) {
        let bytes = 0;
        fluxo.on('data', (d: Buffer) => { if (bytes < teto) { partes.push(d); bytes += d.length; } });
      }
      f.stdin.on('error', () => {});
      f.stdin.end();
    } catch {
      acabar(null);
    }
  });
}

/** Medido: uns 0,2 s. Travado, não pode prender a saída do app. */
const PRAZO_TASKKILL = 5_000;

const saiu = (f: ChildProcess): boolean => f.pid === undefined || f.exitCode !== null || f.signalCode !== null;

/**
 * Mata o processo e os filhos: com o claude.cmd do npm, o primeiro é um cmd.exe, e matar só ele deixaria o Claude órfão.
 * O taskkill recebe um número, e o Windows reaproveita números depressa. Enquanto o Node não vê a saída do filho ele segura o
 * processo, e o número é só dele; por isso o taskkill só começa com o filho vivo e é cancelado no instante em que ele sai.
 * Medido: a árvore já morreu inteira quando o filho sai, e quem só tem um pai morto com o mesmo número não é atingido.
 */
export function matarArvore(f: ChildProcess): Promise<void> {
  return new Promise((pronto) => {
    const direto = (): void => {
      try { if (!saiu(f)) f.kill('SIGKILL'); } catch { /* já saiu */ }
      pronto();
    };
    if (saiu(f)) { pronto(); return; }
    if (process.platform !== 'win32') { direto(); return; }
    try {
      const t = spawn(doSistema('taskkill.exe', process.env), ['/PID', String(f.pid), '/T', '/F'],
        { stdio: 'ignore', windowsHide: true, timeout: PRAZO_TASKKILL });
      f.once('exit', () => { t.kill(); pronto(); });
      t.once('error', direto);
      t.once('exit', (codigo) => { if (codigo === 0) pronto(); else direto(); });
    } catch {
      direto();
    }
  });
}
