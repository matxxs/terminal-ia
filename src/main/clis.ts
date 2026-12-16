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

/** Quanto esperar cada resposta do disco. */
const PRAZO_DISCO_MS = 3_000;
/**
 * As perguntas ao disco em andamento, para o app inteiro: quem faz a mesma espera a que já foi feita, com o prazo dela. Numa unidade de rede
 * que caiu, cada uma leva uns 20 s, e o Node só faz 4 operações de arquivo ao mesmo tempo.
 */
const perguntas = new Map<string, { resposta: Promise<unknown>; venceu: Promise<void> }>();

/** Vence depois de `ms` com o app andando. Contado em partes, para o tempo em que ele ficou parado valer só uma delas. */
function contarPrazo(ms: number): { venceu: Promise<void>; parar(): void } {
  let partes = 10;
  let relogio: NodeJS.Timeout | undefined;
  const venceu = new Promise<void>((r) => { relogio = setInterval(() => { if (--partes === 0) { clearInterval(relogio); r(); } }, ms / partes); });
  return { venceu, parar: () => { clearInterval(relogio); } };
}
const umaVolta = (): Promise<void> => new Promise((r) => { setImmediate(r); });

/** Lança se a resposta não veio no prazo. */
async function perguntar<T>(chave: string, fazer: () => Promise<T>, prazo: number): Promise<T> {
  let p = perguntas.get(chave);
  if (!p) {
    const { venceu, parar } = contarPrazo(prazo);
    p = { resposta: fazer().finally(() => { perguntas.delete(chave); parar(); }), venceu };
    perguntas.set(chave, p);
  }
  // Com o app parado, a resposta pode ter chegado sem ter sido lida: as voltas leem o que chegou.
  const semResposta = p.venceu.then(umaVolta).then(umaVolta).then(() => { throw new Error('O disco não respondeu.'); });
  return Promise.race([p.resposta as Promise<T>, semResposta]);
}

/**
 * A mesma procura, de vários programas de uma vez e sem parar o app. Cada unidade (C:, \\servidor\pasta) é olhada por conta própria, e a
 * que para de responder é deixada de lado desta vez: o que está nas outras vale. O programa que não foi achado quando alguma não
 * respondeu fica fora da resposta, porque pode estar nela; null é só quando todas responderam.
 */
export async function acharSemTravar<N extends string>(
  nomes: readonly N[], env: Env, plataforma: string, disco: Disco = { stat, readdir }, prazo: number = PRAZO_DISCO_MS,
): Promise<Map<N, string | null>> {
  const caminhos = plataforma === 'win32' ? path.win32 : path.posix;
  const procurados = nomes.map((nome) => ({ nome, arquivos: arquivosDoPrograma(nome, env, plataforma) }));
  const pastas = pastasDoPath(env, plataforma).map((pasta, ordem) => ({ pasta, ordem, raiz: caminhos.parse(pasta).root.toLowerCase() }));
  const achados = new Map<N, { ordem: number; caminho: string }>();
  const antes = (nome: N, ordem: number): boolean => ordem < (achados.get(nome)?.ordem ?? Infinity);
  let todasResponderam = true;
  const olhar = async (raiz: string): Promise<void> => {
    if (!(await perguntar(`unidade ${raiz}`, () => disco.stat(raiz).then(() => true, negado), prazo))) return;
    for (const { pasta, ordem } of pastas.filter((p) => p.raiz === raiz)) {
      // Uma pergunta por pasta, e não uma por extensão de cada programa. Pasta que não se deixa listar: pergunta por cada arquivo.
      const tem = await perguntar(`pasta ${pasta}`, () => disco.readdir(pasta)
        .then((l) => new Set(l.map((a) => a.toLowerCase())), (e: unknown) => (negado(e) ? null : new Set<string>())), prazo);
      for (const { nome, arquivos } of procurados) {
        for (const a of arquivos) {
          if (!antes(nome, ordem)) break;
          if (tem && !tem.has(a.toLowerCase())) continue;
          const caminho = caminhos.join(pasta, a);
          const vale = await perguntar(`arquivo ${caminho}`, () => disco.stat(caminho).then((s) => s.isFile(), () => false), prazo);
          if (vale && antes(nome, ordem)) achados.set(nome, { ordem, caminho }); // outra unidade pode ter achado um de antes na espera
        }
      }
    }
  };
  await Promise.all([...new Set(pastas.map((p) => p.raiz))].map((raiz) => olhar(raiz).catch(() => { todasResponderam = false; })));
  const onde = new Map<N, string | null>();
  for (const nome of nomes) {
    const caminho = achados.get(nome)?.caminho ?? null;
    if (caminho !== null || todasResponderam) onde.set(nome, caminho);
  }
  return onde;
}

export function comandoPadrao(tipo: TipoCli, plataforma: string, env: Env): string {
  if (tipo !== 'comum') return tipo;
  if (plataforma === 'win32') return 'powershell.exe';
  return env.SHELL || '/bin/bash';
}

const CLIS: TipoCli[] = ['claude', 'codex', 'gemini', 'opencode'];

/** Falha se não deu para saber de alguma: na lista, ela apareceria como "não encontrada". */
export async function detectarClis(env: Env = process.env, disco?: Disco, prazo?: number): Promise<CliInfo[]> {
  const achados = await acharSemTravar(CLIS, env, process.platform, disco, prazo);
  return CLIS.map((tipo) => {
    const caminho = achados.get(tipo);
    if (caminho === undefined) throw new Error('Uma unidade do PATH não respondeu.');
    return { tipo, nome: ROTULO_CLI[tipo], caminho };
  });
}
