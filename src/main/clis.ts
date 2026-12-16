import { existsSync, statSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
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

/** Os arquivos que valem como este programa numa pasta, na ordem em que valem. */
function arquivosDoPrograma(nome: string, env: Env, plataforma: string): string[] {
  if (plataforma !== 'win32') return [nome];
  // No Windows só vale o que tem extensão executável: o shim npm sem extensão não roda no pty.
  const exts = (variavel(env, 'PATHEXT') ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean);
  const inteiro = exts.some((e) => nome.toLowerCase().endsWith(e.toLowerCase())) ? [nome] : [];
  return [...new Set([...inteiro, ...exts.flatMap((e) => [nome + e.toLowerCase(), nome + e])])];
}

export function acharNoPath(nome: string, env: Env, plataforma: string): string | null {
  const arquivos = arquivosDoPrograma(nome, env, plataforma);
  for (const d of pastasDoPath(env, plataforma)) {
    const a = arquivos.find((x) => ehArquivo(path.join(d, x)));
    if (a) return path.join(d, a);
  }
  return null;
}

/** O que a procura pergunta ao disco. */
export interface Disco { stat(p: string): Promise<{ isFile(): boolean }>; readdir(p: string): Promise<string[]> }
const negado = (e: unknown): boolean => ['EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '');

/** Quanto esperar uma unidade dar sinal. */
const PRAZO_UNIDADE_MS = 3_000;
/**
 * As perguntas "você está aí?" em andamento, uma por unidade para o app inteiro: numa de rede que caiu, cada uma leva uns 20 s, e o
 * Node só faz 4 operações de arquivo ao mesmo tempo.
 */
const sondas = new Map<string, { resposta: Promise<boolean>; ate: number }>();
async function responde(raiz: string, disco: Disco, prazo: number): Promise<boolean> {
  let s = sondas.get(raiz);
  if (!s) {
    s = { resposta: disco.stat(raiz).then(() => true, negado).finally(() => { sondas.delete(raiz); }), ate: Date.now() + prazo };
    sondas.set(raiz, s);
  }
  let relogio: NodeJS.Timeout | undefined;
  const semSinal = new Promise<boolean>((r) => { relogio = setTimeout(() => { r(false); }, Math.max(0, s.ate - Date.now())); });
  try { return await Promise.race([s.resposta, semSinal]); } finally { clearTimeout(relogio); }
}

/**
 * A mesma procura, de vários programas de uma vez e sem parar o app. Cada unidade (C:, \\servidor\pasta) é olhada por conta própria, e a
 * que não dá sinal no prazo fica de fora desta vez: o que está nas outras vale.
 */
export async function acharSemTravar<N extends string>(
  nomes: readonly N[], env: Env, plataforma: string, disco: Disco = { stat, readdir }, prazo: number = PRAZO_UNIDADE_MS,
): Promise<Map<N, string | null>> {
  const caminhos = plataforma === 'win32' ? path.win32 : path.posix;
  const procurados = nomes.map((nome) => ({ nome, arquivos: arquivosDoPrograma(nome, env, plataforma) }));
  const pastas = pastasDoPath(env, plataforma).map((pasta, ordem) => ({ pasta, ordem, raiz: caminhos.parse(pasta).root.toLowerCase() }));
  const achados = new Map<N, { ordem: number; caminho: string }>();
  const antes = (nome: N, ordem: number): boolean => ordem < (achados.get(nome)?.ordem ?? Infinity);
  await Promise.all([...new Set(pastas.map((p) => p.raiz))].map(async (raiz) => {
    if (!(await responde(raiz, disco, prazo))) return;
    for (const { pasta, ordem } of pastas.filter((p) => p.raiz === raiz)) {
      // Uma pergunta por pasta, e não uma por extensão de cada programa. Pasta que não se deixa listar: pergunta por cada arquivo.
      const tem = await disco.readdir(pasta).then((l) => new Set(l.map((a) => a.toLowerCase())), (e: unknown) => (negado(e) ? null : new Set<string>()));
      for (const { nome, arquivos } of procurados) {
        for (const a of arquivos) {
          if (!antes(nome, ordem)) break;
          if (tem && !tem.has(a.toLowerCase())) continue;
          const caminho = caminhos.join(pasta, a);
          const vale = await disco.stat(caminho).then((s) => s.isFile(), () => false);
          if (vale && antes(nome, ordem)) achados.set(nome, { ordem, caminho }); // outra unidade pode ter achado um de antes na espera
        }
      }
    }
  }));
  return new Map(nomes.map((n) => [n, achados.get(n)?.caminho ?? null]));
}

export function comandoPadrao(tipo: TipoCli, plataforma: string, env: Env): string {
  if (tipo !== 'comum') return tipo;
  if (plataforma === 'win32') return 'powershell.exe';
  return env.SHELL || '/bin/bash';
}

const CLIS: TipoCli[] = ['claude', 'codex', 'gemini', 'opencode'];

export async function detectarClis(env: Env = process.env): Promise<CliInfo[]> {
  const achados = await acharSemTravar(CLIS, env, process.platform);
  return CLIS.map((tipo) => ({ tipo, nome: ROTULO_CLI[tipo], caminho: achados.get(tipo) ?? null }));
}
