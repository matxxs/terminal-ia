// Marcas "M", "A" e "C" (conflito) e a versão do último commit, pelo git que a pessoa tem no PATH. Só comandos de leitura (rev-parse, status,
// cat-file), com tempo limite e sem shell; o git nunca é procurado na pasta do projeto (um git.exe dela rodaria no lugar).
// --no-optional-locks: o status não regrava o índice; core.fsmonitor=false: a configuração do repositório não roda nada.
// Sem git, fora de um repositório ou qualquer falha: null, e a tela fica sem marcas e sem aviso. Passou do tempo: 'demorou', e a
// tela diz isso.
import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';
import type { MarcaGit, MudadosDaPasta } from '../../shared/arquivos.ts';
import { pastasComMudancas } from '../../shared/arquivos.ts';
import { caminhoDeRede } from '../git.ts';

/**
 * Roda o git com estes argumentos na pasta: a saída; null se falhou ou passou de `maxBytes`; 'demorou' se passou do tempo
 * (`tempoMs`, ou o do executor).
 */
export type ExecutorGit = (args: readonly string[], pasta: string, maxBytes: number, tempoMs?: number) => Promise<Uint8Array | null | 'demorou'>;

export const TEMPO_GIT_MS = 5000;
/** O status de um repositório grande demora: ninguém espera por ele (listar e ler não esperam), então ele tem mais tempo. */
export const TEMPO_STATUS_MS = 20_000;
/** Antes de qualquer comando: nada que o git faça por conta própria grava ou executa algo. */
export const ARGS_SEGUROS = ['--no-optional-locks', '-c', 'core.fsmonitor=false'] as const;

type Env = Record<string, string | undefined>;
const variavel = (env: Env, nome: string): string | undefined =>
  env[Object.keys(env).find((k) => k.toLowerCase() === nome.toLowerCase()) ?? nome];
const ehArquivo = (c: string): boolean => { try { return statSync(c, { throwIfNoEntry: false })?.isFile() ?? false; } catch { return false; } };

/** O git.exe do PATH (só pastas absolutas e locais; nunca um .cmd ou .bat, que precisaria de shell). */
export function acharGit(env: Env = process.env, plataforma: string = process.platform, existe = ehArquivo): string | null {
  const win = plataforma === 'win32';
  const p = win ? path.win32 : path.posix;
  for (const pasta of (variavel(env, 'PATH') ?? '').split(win ? ';' : ':')) {
    const d = pasta.trim().replace(/^"(.*)"$/, '$1');
    if (!d || !p.isAbsolute(d) || caminhoDeRede(d)) continue;
    const c = p.join(d, win ? 'git.exe' : 'git');
    if (existe(c)) return c;
  }
  return null;
}

/** Executor de verdade: `programa` é o git (nos testes, o node com um git falso em `prefixo`). */
export function criarExecutorGit(programa: string, prefixo: readonly string[] = [], tempoMs = TEMPO_GIT_MS, env: Env = process.env): ExecutorGit {
  return (args, pasta, maxBytes, tempo = tempoMs) => new Promise((resolver) => {
    try {
      execFile(programa, [...prefixo, ...ARGS_SEGUROS, ...args], {
        cwd: pasta, timeout: tempo, maxBuffer: maxBytes, encoding: 'buffer', windowsHide: true, shell: false,
        env: { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
      }, (erro, saida) => {
        // parado pelo tempo limite: `killed` sem ser pela saída grande demais (que também para o processo)
        const e = erro as (Error & { killed?: boolean; code?: unknown }) | null;
        if (e) resolver(e.killed && e.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'demorou' : null);
        else resolver(new Uint8Array(saida));
      });
    } catch {
      resolver(null);
    }
  });
}

export interface InfoGit { marca: MarcaGit; /** Renomeado: o caminho antigo, a partir da raiz do repositório. */ origem: string | null }
export interface StatusGit {
  /** Onde a pasta do projeto fica dentro do repositório ("" na raiz, senão "sub/pasta/"). */
  prefixo: string;
  /** Por caminho dentro do projeto, com "/". */
  marcas: Map<string, InfoGit>;
  /** Por pasta (a partir do projeto), o que há de mudado dentro dela, em qualquer profundidade. */
  pastas: Map<string, MudadosDaPasta>;
}

/** Os códigos do `git status` de um arquivo com conflito (as linhas "u" do painel Commit): os dois lados mexeram nele. */
export const CODIGOS_CONFLITO: readonly string[] = ['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'];

/** Marca de uma linha do `git status --porcelain`; null: não aparece (apagado, ignorado). */
export function marcaDoStatus(xy: string): MarcaGit | null {
  const [x, y] = [xy[0], xy[1]];
  if (xy === '??') return 'A';
  if (CODIGOS_CONFLITO.includes(xy)) return 'C';
  if (x === '!' || y === 'D' || (x === 'D' && y === ' ')) return null;
  if (x === 'A' || x === 'C' || y === 'A') return 'A';
  return /[MTURD]/.test(xy) ? 'M' : null;
}

/**
 * Saída de `git status --porcelain=v1 -z` (caminhos a partir da raiz do repositório, sem aspas nem escapes, em UTF-8): só os
 * de dentro de `prefixo`, a partir dele. Renomeado ("R  novo\0antigo\0") é alterado, comparado com o antigo.
 */
export function interpretarStatus(saida: string, prefixo: string): Map<string, InfoGit> {
  const r = new Map<string, InfoGit>();
  const partes = saida.split('\0');
  for (let i = 0; i < partes.length; i++) {
    const e = partes[i]!;
    if (e.length < 4 || e[2] !== ' ') continue;
    const xy = e.slice(0, 2);
    const caminho = e.slice(3);
    const origem = xy[0] === 'R' || xy[0] === 'C' ? (partes[++i] ?? null) : null;
    const marca = marcaDoStatus(xy);
    // conflito de arquivo que não existe na pasta (DD, apagado dos dois lados): fica só no painel Commit; o UD tem a nossa versão
    if (!marca || (marca === 'C' && xy === 'DD') || !caminho.startsWith(prefixo) || caminho.endsWith('/')) continue;
    r.set(caminho.slice(prefixo.length), { marca, origem: xy[0] === 'R' ? origem : null });
  }
  return r;
}

const texto = (b: Uint8Array): string => new TextDecoder().decode(b);

/** O status da pasta: null sem repositório (ou falha); 'demorou' se o git passou do tempo. */
export async function lerStatus(git: ExecutorGit, pasta: string, tempoStatusMs = TEMPO_STATUS_MS): Promise<StatusGit | null | 'demorou'> {
  const p = await git(['rev-parse', '--show-prefix'], pasta, 64 * 1024);
  if (p === null || p === 'demorou') return p;
  const prefixo = texto(p).trim();
  const s = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all', '--', '.'], pasta, 32 * 1024 * 1024, tempoStatusMs);
  if (s === null || s === 'demorou') return s;
  const marcas = interpretarStatus(texto(s), prefixo);
  return { prefixo, marcas, pastas: pastasComMudancas([...marcas].map(([c, i]) => [c, i.marca] as const)) };
}

/** O arquivo como está no último commit; `caminhoNaRaiz` a partir da raiz do repositório. Grande demais ou ausente: null. */
export function versaoNoCommit(git: ExecutorGit, pasta: string, caminhoNaRaiz: string, maxBytes: number): Promise<Uint8Array | null | 'demorou'> {
  return git(['cat-file', 'blob', `HEAD:${caminhoNaRaiz}`], pasta, maxBytes);
}
