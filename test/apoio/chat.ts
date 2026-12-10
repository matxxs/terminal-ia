// Apoio dos testes do Chat com processo de verdade: o Claude simulado chamado direto (como um claude.exe) ou por um
// claude.cmd igual ao que o npm cria. Tudo em pasta temporária; nunca o Claude nem as pastas da pessoa.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestContext } from 'node:test';
import type { Ambiente, Comando } from '../../src/main/chat/comando.ts';
import { montarComando } from '../../src/main/chat/comando.ts';

const FALSO = fileURLToPath(new URL('./claude-falso.mjs', import.meta.url));
export const espera = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

export async function ate(condicao: () => boolean, oque: string, limite = 10_000): Promise<void> {
  const t = Date.now();
  while (!condicao()) {
    if (Date.now() - t > limite) throw new Error(`não aconteceu em ${limite} ms: ${oque}`);
    await espera(10);
  }
}

export function vivo(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

// O shim que o npm gera para um pacote com programa em JS, palavra por palavra.
const SHIM = `@ECHO off\r
GOTO start\r
:find_dp0\r
SET dp0=%~dp0\r
EXIT /b\r
:start\r
SETLOCAL\r
CALL :find_dp0\r
\r
IF EXIST "%dp0%\\node.exe" (\r
  SET "_prog=%dp0%\\node.exe"\r
) ELSE (\r
  SET "_prog=node"\r
  SET PATHEXT=%PATHEXT:;.JS;=;%\r
)\r
\r
endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\claude\\cli.mjs" %*\r
`;

export interface Cena {
  base: string;
  /** Pasta de trabalho dos processos, como <userData>/chat. */
  pasta: string;
  caminho: string;
  env: Ambiente;
  comando: (caminho: string, args: readonly string[], env: Ambiente) => Comando;
  pids: () => number[];
  entrada: () => Record<string, unknown>[];
  chamada: () => { args: string[]; cwd: string; env: string[] };
  /** O que fechar antes de apagar a pasta, em ordem (os t.after rodam do primeiro ao último). */
  aoLimpar: (() => unknown)[];
}

export type Jeito = 'exe' | 'cmd';
/** Espaço, parênteses, %, ! e acento no caminho. Sem & e ^: com eles é o próprio claude.cmd do npm que quebra. */
export function montarCena(t: TestContext, jeito: Jeito, env: Ambiente = {}): Cena {
  const base = mkdtempSync(path.join(tmpdir(), 'tia-chat-'));
  const instalado = path.join(base, 'João da Silva (100%TEMP%) x!');
  const pasta = path.join(base, 'dados', 'chat');
  const registro = path.join(base, 'registro');
  for (const d of [instalado, pasta, registro]) mkdirSync(d, { recursive: true });
  let caminho = path.join(instalado, 'claude.exe');
  if (jeito === 'cmd') {
    caminho = path.join(instalado, 'claude.cmd');
    writeFileSync(caminho, SHIM);
    mkdirSync(path.join(instalado, 'node_modules', 'claude'), { recursive: true });
    writeFileSync(path.join(instalado, 'node_modules', 'claude', 'cli.mjs'), readFileSync(FALSO));
  } else {
    writeFileSync(caminho, '');
  }
  const pids = (): number[] => {
    const f = path.join(registro, 'pids.txt');
    return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').map(Number) : [];
  };
  const aoLimpar: (() => unknown)[] = [];
  t.after(async () => {
    for (const f of aoLimpar) await f();
    for (const p of pids()) if (vivo(p)) { try { process.kill(p); } catch { /* já saiu */ } }
    await espera(50);
    rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
  });
  const semClaude = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|NODE_)/i.test(k)));
  const nodeNoPath = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}`;
  for (const k of Object.keys(semClaude)) if (k.toLowerCase() === 'path') delete semClaude[k];
  return {
    base, pasta, caminho, aoLimpar, env: { ...semClaude, PATH: nodeNoPath, FALSO_PASTA: registro, ...env }, pids,
    // O .exe simulado é o próprio node com o roteiro na frente; o resto do comando é o de produção.
    comando: (c, args, e) => {
      const cmd = montarComando(c, args, e);
      return jeito === 'cmd' ? cmd : { ...cmd, arquivo: process.execPath, args: [FALSO, ...cmd.args] };
    },
    entrada: () => {
      const f = path.join(registro, 'entrada.jsonl');
      return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>) : [];
    },
    chamada: () => JSON.parse(readFileSync(path.join(registro, 'args.json'), 'utf8')),
  };
}

export const JEITOS: Jeito[] = process.platform === 'win32' ? ['exe', 'cmd'] : ['exe'];
