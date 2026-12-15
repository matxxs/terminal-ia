// O que há numa pasta do projeto, e a procura pelo nome na árvore inteira do filtro. Só lê nomes e tipos: nenhum arquivo é aberto.
// Link (ou junção) que aponta para fora da pasta do projeto, para a rede ou para nada não aparece.
import type { Dirent, Stats } from 'node:fs';
import { lstat, readdir, readlink, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { EntradaPasta, MudadosDaPasta, ResultadoFiltro } from '../../shared/arquivos.ts';
import { LIMITE_PASTA, LIMITE_RESULTADOS, escondida, ordenarEntradas, partesDoCaminho, semAcento } from '../../shared/arquivos.ts';
import { caminhoDeRede } from '../git.ts';
import { dentro } from './confinar.ts';
import type { InfoGit } from './git-status.ts';

const juntar = (pasta: string, nome: string): string => (pasta ? `${pasta}/${nome}` : nome);

/** O que se lê do disco (nos testes, com falhas de mentira). Só leitura. */
export interface FsLeitura {
  readdir(pasta: string): Promise<Pick<Dirent, 'name' | 'isDirectory' | 'isFile' | 'isSymbolicLink'>[]>;
  readlink(c: string): Promise<string>;
  realpath(c: string): Promise<string>;
  stat(c: string): Promise<Pick<Stats, 'isDirectory' | 'isFile'>>;
  lstat(c: string): Promise<Pick<Stats, 'isSymbolicLink'>>;
}
export const FS_DE_VERDADE: FsLeitura = { readdir: (p) => readdir(p, { withFileTypes: true }), readlink, realpath, stat, lstat };
type Item = Awaited<ReturnType<FsLeitura['readdir']>>[number];
type Tipo = 'pasta' | 'arquivo';

/** A entrada não aparece: o .git (pasta ou arquivo) e as pastas de ESCONDIDAS. */
function some(d: Item, pasta: boolean): boolean {
  return d.name.toLowerCase() === '.git' || (pasta && escondida(d.name));
}

/** O que o caminho real é, se ele fica dentro do projeto e fora da rede. */
async function tipoReal(raiz: string, c: string, fs: FsLeitura): Promise<Tipo | null> {
  const real = await fs.realpath(c);
  if (caminhoDeRede(real) || !dentro(raiz, real)) return null;
  const st = await fs.stat(real);
  return st.isDirectory() ? 'pasta' : st.isFile() ? 'arquivo' : null;
}

/**
 * O Windows dá como link todo ponto de nova análise, também os que não são links (o arquivo do OneDrive que está só na nuvem,
 * por exemplo); o readlink deles falha. Sem ser link de verdade (o lstat diz), vale como o que é, se o caminho real ficar dentro.
 * Link de verdade cujo destino não se lê: null.
 */
async function semSerLink(raiz: string, c: string, erro: unknown, fs: FsLeitura): Promise<Tipo | null> {
  if ((erro as NodeJS.ErrnoException)?.code === 'ENOENT' || (await fs.lstat(c)).isSymbolicLink()) return null;
  return tipoReal(raiz, c, fs);
}

/** Pasta, arquivo, ou null (link para fora, quebrado ou para a rede; dispositivo; nome que não se abre). */
async function tipoDe(raiz: string, absPasta: string, d: Item, fs: FsLeitura): Promise<Tipo | null> {
  if (d.isDirectory()) return 'pasta';
  if (d.isFile()) return 'arquivo';
  if (!d.isSymbolicLink()) return null;
  const c = path.join(absPasta, d.name);
  try {
    let alvo: string;
    try { alvo = await fs.readlink(c); } catch (e) { return await semSerLink(raiz, c, e, fs); }
    if (caminhoDeRede(alvo)) return null;
    return await tipoReal(raiz, c, fs);
  } catch {
    return null;
  }
}

export interface OpcoesListar { limite?: number; fs?: FsLeitura; /** O que há de mudado dentro de cada pasta (git-status.ts). */ pastas?: ReadonlyMap<string, MudadosDaPasta> | null }

/**
 * As entradas de uma pasta, pastas primeiro, e os nomes escondidos dela. Uma pasta enorme mostra só as LIMITE_PASTA primeiras
 * (`total` diz quantas são): a árvore com dezenas de milhares de linhas travaria a janela e os terminais junto.
 */
export async function listarPasta(raiz: string, absPasta: string, relPasta: string, marcas: ReadonlyMap<string, InfoGit> | null,
  o: OpcoesListar = {}): Promise<{ entradas: EntradaPasta[]; total: number; escondidas: string[] }> {
  const fs = o.fs ?? FS_DE_VERDADE;
  const entradas: EntradaPasta[] = [];
  const escondidas = new Set<string>();
  for (const d of await fs.readdir(absPasta)) {
    const rel = juntar(relPasta, d.name);
    if (!partesDoCaminho(rel)) continue;
    const tipo = await tipoDe(raiz, absPasta, d, fs);
    if (tipo === null) continue;
    if (some(d, tipo === 'pasta')) { escondidas.add(d.name); continue; }
    entradas.push({
      nome: d.name, pasta: tipo === 'pasta', marca: tipo === 'arquivo' ? marcas?.get(rel)?.marca ?? null : null,
      mudados: tipo === 'pasta' ? o.pastas?.get(rel) ?? null : null,
    });
  }
  return {
    entradas: ordenarEntradas(entradas).slice(0, o.limite ?? LIMITE_PASTA),
    total: entradas.length,
    escondidas: [...escondidas].sort((a, b) => a.localeCompare(b, 'pt-BR')),
  };
}

export interface LimitesFiltro { resultados: number; pastas: number; tempoMs: number }
export const LIMITES_FILTRO: LimitesFiltro = { resultados: LIMITE_RESULTADOS, pastas: 5000, tempoMs: 2000 };

/**
 * Pastas e arquivos com `termo` no nome, sem diferenciar maiúsculas e acentos, em toda a árvore (menos as escondidas e os
 * links, que podiam dar voltas; o ponto de nova análise que não é link conta). Na resposta, as pastas (`pasta: true`) vêm
 * antes dos arquivos. Percorre as pastas mais rasas primeiro; muitos resultados, pastas demais, tempo demais
 * ou pasta que não se deixa ler: `incompleto` (`soLimite`: só pelos muitos resultados).
 */
export async function filtrarArvore(raiz: string, termo: string, marcas: ReadonlyMap<string, InfoGit> | null,
  limites: LimitesFiltro = LIMITES_FILTRO, agora: () => number = Date.now, fs: FsLeitura = FS_DE_VERDADE): Promise<ResultadoFiltro> {
  const alvo = semAcento(termo.trim());
  if (!alvo) return { itens: [], incompleto: false };
  const fim = agora() + limites.tempoMs;
  const itens: ResultadoFiltro['itens'] = [];
  const fila: [string, string][] = [[raiz, '']];
  let pastas = 0;
  let incompleto = false;
  let soLimite = false;
  while (fila.length > 0) {
    if (++pastas > limites.pastas || agora() > fim) { incompleto = true; break; }
    const [abs, rel] = fila.shift()!;
    let lidas: Item[];
    try { lidas = await fs.readdir(abs); } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') incompleto = true; // não se deixou ler; a que sumiu não tem o que achar
      continue;
    }
    for (const d of lidas) {
      const r = juntar(rel, d.name);
      if (!partesDoCaminho(r)) continue;
      let tipo: Tipo | null = d.isDirectory() ? 'pasta' : d.isFile() ? 'arquivo' : null;
      if (d.isSymbolicLink()) {
        const c = path.join(abs, d.name);
        tipo = await fs.readlink(c).then(() => null, (e: unknown) => semSerLink(raiz, c, e, fs)).catch(() => null);
      }
      if (tipo === null || some(d, tipo === 'pasta')) continue;
      const combina = semAcento(d.name).includes(alvo);
      if (tipo === 'pasta') {
        fila.push([path.join(abs, d.name), r]);
        if (combina) itens.push({ caminho: r, marca: null, pasta: true });
      } else if (combina) itens.push({ caminho: r, marca: marcas?.get(r)?.marca ?? null });
    }
    if (itens.length > limites.resultados) { soLimite = !incompleto; incompleto = true; break; }
  }
  const col = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  const ordem = (a: { caminho: string; pasta?: true }, b: { caminho: string; pasta?: true }): number =>
    (a.pasta === b.pasta ? col.compare(a.caminho, b.caminho) : a.pasta ? -1 : 1);
  return { itens: itens.sort(ordem).slice(0, limites.resultados), incompleto, ...(soLimite ? { soLimite } : {}) };
}
