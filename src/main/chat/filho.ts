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
