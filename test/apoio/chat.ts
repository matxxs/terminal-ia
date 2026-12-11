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
import { montarComandoCodex } from '../../src/main/chat/comando-codex.ts';

const FALSO = fileURLToPath(new URL('./claude-falso.mjs', import.meta.url));
const FALSO_CODEX = fileURLToPath(new URL('./codex-falso.mjs', import.meta.url));
const AMOSTRAS_CODEX = fileURLToPath(new URL('./codex-real/', import.meta.url));
/**
 * Muda o limite de silêncio de um serviço já em uso e refaz o relógio das respostas em andamento. O relógio de silêncio começa
 * quando a pergunta sai, e a partida de um processo novo conta nele: com a máquina carregada, um limite curto desde o início
 * dá "demorou demais" antes de o Claude falso dizer qualquer coisa. Os testes deixam o limite folgado, esperam o sinal de vida
 * (o texto ou a atividade que prova que o processo já respondeu) e só então o encurtam, para o silêncio que vem depois.
 */
export function mudarSilencio(servico: unknown, ms: number): void {
  const s = servico as { tempos: { silencio: number }; ativas: Map<string, { turno: unknown }>; vigiar(a: unknown, t: unknown): void };
  s.tempos.silencio = ms;
  for (const a of s.ativas.values()) if (a.turno) s.vigiar(a, a.turno);
}
/** Espera o serviço entrar no pedido sem stream da conversa (o primeiro sinal de vida depois do texto interrompido): o limite dele vale. */
export function semStreamDe(servico: unknown, conversaId: string): Promise<void> {
  const s = servico as { ativas: Map<string, { turno: { montador: { semStream: boolean } } | null }> };
  return ate(() => s.ativas.get(conversaId)?.turno?.montador.semStream === true, 'pedido sem stream');
}
export const espera = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

export async function ate(condicao: () => boolean, oque: string, limite = 10_000): Promise<void> {
  const t = Date.now();
  while (!condicao()) {
    if (Date.now() - t > limite) throw new Error(`não aconteceu em ${limite} ms: ${oque}`);
    await espera(10);
  }
}

// O shim que o npm gera para um pacote com programa em JS, palavra por palavra.
const shim = (js: string): string => `@ECHO off\r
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
endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\${js}" %*\r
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
  /** O que o Codex simulado leu da entrada na última pergunta. */
  entradaTexto: () => string;
  chamada: () => { args: string[]; cwd: string; env: string[]; valores?: Record<string, string | null> };
  /** O que fechar antes de apagar a pasta, em ordem (os t.after rodam do primeiro ao último). */
  aoLimpar: (() => unknown)[];
}

export type Jeito = 'exe' | 'cmd';
export type Programa = 'claude' | 'codex';
/** O roteiro simulado, onde o npm põe o programa em JS, e como o app monta o comando. */
const PROGRAMAS = {
  claude: { falso: FALSO, js: ['claude', 'cli.mjs'], montar: montarComando },
  // O pacote de verdade tem type: module, e o shim aponta para o .js dele.
  codex: { falso: FALSO_CODEX, js: ['@openai', 'codex', 'bin', 'codex.js'], montar: montarComandoCodex },
} as const;

/** Espaço, parênteses, %, ! e acento no caminho. Sem & e ^: com eles é o próprio claude.cmd do npm que quebra. */
export function montarCena(t: TestContext, jeito: Jeito, env: Ambiente = {}, programa: Programa = 'claude'): Cena {
  const p = PROGRAMAS[programa];
  const base = mkdtempSync(path.join(tmpdir(), 'tia-chat-'));
  const instalado = path.join(base, 'João da Silva (100%TEMP%) x!');
  const pasta = path.join(base, 'dados', 'chat');
  const registro = path.join(base, 'registro');
  for (const d of [instalado, pasta, registro]) mkdirSync(d, { recursive: true });
  let caminho = path.join(instalado, `${programa}.exe`);
  if (jeito === 'cmd') {
    caminho = path.join(instalado, `${programa}.cmd`);
    writeFileSync(caminho, shim(p.js.join('\\')));
    const pacote = path.join(instalado, 'node_modules', ...p.js.slice(0, programa === 'codex' ? 2 : 1));
    mkdirSync(path.join(instalado, 'node_modules', ...p.js.slice(0, -1)), { recursive: true });
    if (programa === 'codex') writeFileSync(path.join(pacote, 'package.json'), '{"type":"module"}');
    writeFileSync(path.join(instalado, 'node_modules', ...p.js), readFileSync(p.falso));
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
    rmSync(base, { recursive: true, force: true, maxRetries: 100, retryDelay: 100 });
  });
  const semClaude = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|NODE_|CODEX|OPENAI)/i.test(k)));
  // Só o node (para o claude.cmd e o codex.cmd) e o Windows: o Claude e o Codex da pessoa não podem estar ao alcance de um teste.
  const doTeste = [path.dirname(process.execPath), ...(process.platform === 'win32' ? [path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')] : [])];
  for (const d of doTeste) for (const x of ['', '.exe', '.cmd', '.bat']) for (const n of ['claude', 'codex']) assert.ok(!existsSync(path.join(d, `${n}${x}`)), `há um ${n} de verdade em ${d}`);
  for (const k of Object.keys(semClaude)) if (k.toLowerCase() === 'path') delete semClaude[k];
  return {
    base, pasta, caminho, aoLimpar, env: { ...semClaude, PATH: doTeste.join(path.delimiter), FALSO_PASTA: registro, FALSO_CANO: cano, FALSO_AMOSTRAS: AMOSTRAS_CODEX, ...env },
    abertos: () => abertos, vivos: () => ligacoes.size,
    // O .exe simulado é o próprio node com o roteiro na frente; o resto do comando é o de produção.
    comando: (c, args, e) => {
      assert.ok(path.resolve(c).startsWith(base + path.sep), 'só abre programa da pasta do teste');
      const cmd = p.montar(c, args, e);
      return jeito === 'cmd' ? cmd : { ...cmd, arquivo: process.execPath, args: [p.falso, ...cmd.args] };
    },
    entrada: () => {
      const f = path.join(registro, 'entrada.jsonl');
      return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>) : [];
    },
    entradaTexto: () => { const f = path.join(registro, 'entrada.txt'); return existsSync(f) ? readFileSync(f, 'utf8') : ''; },
    chamada: () => JSON.parse(readFileSync(path.join(registro, 'args.json'), 'utf8')),
  };
}

export const JEITOS: Jeito[] = process.platform === 'win32' ? ['exe', 'cmd'] : ['exe'];
