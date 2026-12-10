// Apoio dos testes do Chat com processo de verdade: o Claude simulado chamado direto (como um claude.exe) ou por um
// claude.cmd igual ao que o npm cria. Tudo em pasta temporária; nunca o Claude nem as pastas da pessoa.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import type { Socket } from 'node:net';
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
  /** Quantos processos do Claude simulado (e netos) já abriram. */
  abertos: () => number;
  /**
   * Quantos estão vivos agora, pela ligação que cada um mantém com o teste. Nunca por número de processo: o Windows os
   * reaproveita, e o teste poderia tomar por seu um programa da pessoa.
   */
  vivos: () => number;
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
  const cano = process.platform === 'win32' ? `\\\\.\\pipe\\tia-chat-${randomUUID()}` : path.join(base, 'cano');
  const ligacoes = new Set<Socket>();
  let abertos = 0;
  const servidor = createServer((s) => {
    abertos++;
    ligacoes.add(s);
    s.on('error', () => {});
    s.on('close', () => { ligacoes.delete(s); });
    s.resume();
    s.write('ok');
  }).listen(cano);
  const aoLimpar: (() => unknown)[] = [];
  t.after(async () => {
    for (const f of aoLimpar) await f();
    for (const s of ligacoes) s.destroy(); // quem ainda estiver vivo sai sozinho
    await new Promise((r) => { servidor.close(r); });
    await espera(50);
    rmSync(base, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
  });
  const semClaude = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|NODE_)/i.test(k)));
  // Só o node (para o claude.cmd) e o Windows: o Claude da pessoa não pode estar ao alcance de um teste.
  const doTeste = [path.dirname(process.execPath), ...(process.platform === 'win32' ? [path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')] : [])];
  for (const d of doTeste) for (const x of ['', '.exe', '.cmd', '.bat']) assert.ok(!existsSync(path.join(d, `claude${x}`)), `há um Claude de verdade em ${d}`);
  for (const k of Object.keys(semClaude)) if (k.toLowerCase() === 'path') delete semClaude[k];
  return {
    base, pasta, caminho, aoLimpar, env: { ...semClaude, PATH: doTeste.join(path.delimiter), FALSO_PASTA: registro, FALSO_CANO: cano, ...env },
    abertos: () => abertos, vivos: () => ligacoes.size,
    // O .exe simulado é o próprio node com o roteiro na frente; o resto do comando é o de produção.
    comando: (c, args, e) => {
      assert.ok(path.resolve(c).startsWith(base + path.sep), 'só abre programa da pasta do teste');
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
