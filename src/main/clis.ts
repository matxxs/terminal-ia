import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { TipoCli } from '../shared/eventos.ts';
import type { CliInfo } from '../shared/api.ts';
import { ROTULO_CLI } from '../shared/nome-terminal.ts';

type Env = Record<string, string | undefined>;

function ehArquivo(p: string): boolean {
  try {
    return existsSync(p) && statSync(p).isFile();
  } catch {
    return false;
  }
}

function variavel(env: Env, nome: string): string | undefined {
  if (env[nome] !== undefined) return env[nome];
  const k = Object.keys(env).find((x) => x.toLowerCase() === nome.toLowerCase());
  return k ? env[k] : undefined;
}

/**
 * As pastas do PATH onde o app procura um programa (as CLIs, o Chat e o git), sem as aspas em volta. Entrada relativa (".", "bin",
 * "C:bin", "\bin") depende da pasta atual e não vale.
 */
export function pastasDoPath(env: Env, plataforma: string): string[] {
  const win = plataforma === 'win32';
  return (variavel(env, 'PATH') ?? '').split(win ? ';' : ':').map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
    .filter((d) => (win ? /^([a-z]:[\\/]|\\\\)/i.test(d) : d.startsWith('/')));
}

export function acharNoPath(nome: string, env: Env, plataforma: string): string | null {
  const win = plataforma === 'win32';
  const dirs = pastasDoPath(env, plataforma);
  const exts = win ? (variavel(env, 'PATHEXT') ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean) : [];
  for (const d of dirs) {
    const base = path.join(d, nome);
    if (!win) {
      if (ehArquivo(base)) return base;
      continue;
    }
    // No Windows só vale o que tem extensão executável: o shim npm sem extensão não roda no pty.
    if (exts.some((e) => nome.toLowerCase().endsWith(e.toLowerCase())) && ehArquivo(base)) return base;
    for (const e of exts) {
      const c = base + e.toLowerCase();
      if (ehArquivo(c)) return c;
      const c2 = base + e;
      if (c2 !== c && ehArquivo(c2)) return c2;
    }
  }
  return null;
}

export function comandoPadrao(tipo: TipoCli, plataforma: string, env: Env): string {
  if (tipo !== 'comum') return tipo;
  if (plataforma === 'win32') return 'powershell.exe';
  return env.SHELL || '/bin/bash';
}

const CLIS: TipoCli[] = ['claude', 'codex', 'gemini', 'opencode'];

export function detectarClis(env: Env = process.env): CliInfo[] {
  return CLIS.map((tipo) => ({ tipo, nome: ROTULO_CLI[tipo], caminho: acharNoPath(tipo, env, process.platform) }));
}
