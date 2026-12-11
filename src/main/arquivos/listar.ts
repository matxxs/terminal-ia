// O que há numa pasta do projeto, e a procura pelo nome na árvore inteira do filtro. Só lê nomes e tipos: nenhum arquivo é aberto.
// Link (ou junção) que aponta para fora da pasta do projeto, para a rede ou para nada não aparece.
import type { Dirent } from 'node:fs';
import { readdir, readlink, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { EntradaPasta, ResultadoFiltro } from '../../shared/arquivos.ts';
import { LIMITE_RESULTADOS, escondida, ordenarEntradas, partesDoCaminho, semAcento } from '../../shared/arquivos.ts';
import { caminhoDeRede } from '../git.ts';
import { dentro } from './confinar.ts';
import type { InfoGit } from './git-status.ts';

const juntar = (pasta: string, nome: string): string => (pasta ? `${pasta}/${nome}` : nome);

/** A entrada não aparece: o .git (pasta ou arquivo) e as pastas de ESCONDIDAS. */
function some(d: Dirent, pasta: boolean): boolean {
  return d.name.toLowerCase() === '.git' || (pasta && escondida(d.name));
}

/** Pasta, arquivo, ou null (link para fora, quebrado ou para a rede; dispositivo; nome que não se abre). */
async function tipoDe(raiz: string, absPasta: string, d: Dirent): Promise<'pasta' | 'arquivo' | null> {
  if (d.isDirectory()) return 'pasta';
  if (d.isFile()) return 'arquivo';
  if (!d.isSymbolicLink()) return null;
  try {
    const c = path.join(absPasta, d.name);
    if (caminhoDeRede(await readlink(c))) return null;
    const real = await realpath(c);
    if (caminhoDeRede(real) || !dentro(raiz, real)) return null;
    const st = await stat(real);
    return st.isDirectory() ? 'pasta' : st.isFile() ? 'arquivo' : null;
  } catch {
    return null;
  }
}

/** As entradas de uma pasta, pastas primeiro, e os nomes escondidos dela. */
export async function listarPasta(raiz: string, absPasta: string, relPasta: string, marcas: ReadonlyMap<string, InfoGit> | null):
Promise<{ entradas: EntradaPasta[]; escondidas: string[] }> {
  const entradas: EntradaPasta[] = [];
  const escondidas = new Set<string>();
  for (const d of await readdir(absPasta, { withFileTypes: true })) {
    const rel = juntar(relPasta, d.name);
    if (!partesDoCaminho(rel)) continue;
    const tipo = await tipoDe(raiz, absPasta, d);
    if (tipo === null) continue;
    if (some(d, tipo === 'pasta')) { escondidas.add(d.name); continue; }
    entradas.push({ nome: d.name, pasta: tipo === 'pasta', marca: tipo === 'arquivo' ? marcas?.get(rel)?.marca ?? null : null });
  }
  return { entradas: ordenarEntradas(entradas), escondidas: [...escondidas].sort((a, b) => a.localeCompare(b, 'pt-BR')) };
}

export interface LimitesFiltro { resultados: number; pastas: number; tempoMs: number }
export const LIMITES_FILTRO: LimitesFiltro = { resultados: LIMITE_RESULTADOS, pastas: 5000, tempoMs: 2000 };

/**
 * Arquivos com `termo` no nome, sem diferenciar maiúsculas e acentos, em toda a árvore (menos as escondidas e os links, que
 * podiam dar voltas). Pastas mais rasas primeiro; muitos resultados, pastas demais ou tempo demais: `incompleto`.
 */
export async function filtrarArvore(raiz: string, termo: string, marcas: ReadonlyMap<string, InfoGit> | null,
  limites: LimitesFiltro = LIMITES_FILTRO, agora: () => number = Date.now): Promise<ResultadoFiltro> {
  const alvo = semAcento(termo.trim());
  if (!alvo) return { itens: [], incompleto: false };
  const fim = agora() + limites.tempoMs;
  const itens: ResultadoFiltro['itens'] = [];
  const fila: [string, string][] = [[raiz, '']];
  let pastas = 0;
  let incompleto = false;
  while (fila.length > 0) {
    if (++pastas > limites.pastas || agora() > fim) { incompleto = true; break; }
    const [abs, rel] = fila.shift()!;
    let lidas: Dirent[];
    try { lidas = await readdir(abs, { withFileTypes: true }); } catch { continue; }
    for (const d of lidas) {
      const r = juntar(rel, d.name);
      if (d.isSymbolicLink() || !partesDoCaminho(r) || some(d, d.isDirectory())) continue;
      if (d.isDirectory()) fila.push([path.join(abs, d.name), r]);
      else if (d.isFile() && semAcento(d.name).includes(alvo)) itens.push({ caminho: r, marca: marcas?.get(r)?.marca ?? null });
    }
    if (itens.length > limites.resultados) { incompleto = true; break; }
  }
  const col = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return { itens: itens.sort((a, b) => col.compare(a.caminho, b.caminho)).slice(0, limites.resultados), incompleto };
}
