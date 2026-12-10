// Abrir e encerrar processos do Chat no Windows, sem janela e com a árvore inteira.
import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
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

const saiu = (f: ChildProcessWithoutNullStreams): boolean => f.pid === undefined || f.exitCode !== null || f.signalCode !== null;

/**
 * Mata o processo e os filhos: com o claude.cmd do npm, o primeiro é um cmd.exe, e matar só ele deixaria o Claude órfão.
 * Termina quando o taskkill termina. O PID não pode ser de outro programa: o Node segura o processo até ver a saída dele.
 */
export function matarArvore(f: ChildProcessWithoutNullStreams): Promise<void> {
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
      t.once('error', direto);
      t.once('exit', (codigo) => { if (codigo === 0) pronto(); else direto(); });
    } catch {
      direto();
    }
  });
}
