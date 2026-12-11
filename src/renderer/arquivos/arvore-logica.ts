// A árvore do painel Arquivos, sem DOM: as linhas visíveis (pastas abertas, carregadas sob demanda) e o que cada tecla
// faz, como numa árvore do Windows (APG treeview). Testado em test/arquivos-arvore.test.ts.
import type { ListaPasta, MarcaGit } from '../../shared/arquivos.ts';

export interface LinhaArvore {
  caminho: string;
  nome: string;
  nivel: number;
  pasta: boolean;
  aberta: boolean;
  marca: MarcaGit | null;
  /** Só na pasta aberta que ainda não chegou ou não pôde ser lida. */
  carregando: boolean;
}

export const juntarCaminho = (pasta: string, nome: string): string => (pasta ? `${pasta}/${nome}` : nome);
export const pastaDe = (caminho: string): string => caminho.split('/').slice(0, -1).join('/');

/** As linhas visíveis: a raiz e, dentro de cada pasta aberta e já lida, o que ela tem. */
export function linhasVisiveis(listas: ReadonlyMap<string, ListaPasta>, abertas: ReadonlySet<string>): LinhaArvore[] {
  const r: LinhaArvore[] = [];
  const descer = (pasta: string, nivel: number): void => {
    for (const e of listas.get(pasta)?.entradas ?? []) {
      const caminho = juntarCaminho(pasta, e.nome);
      const aberta = e.pasta && abertas.has(caminho);
      r.push({ caminho, nome: e.nome, nivel, pasta: e.pasta, aberta, marca: e.marca, carregando: aberta && !listas.has(caminho) });
      if (aberta) descer(caminho, nivel + 1);
    }
  };
  descer('', 1);
  return r;
}

export type Acao =
  | { tipo: 'focar'; indice: number }
  | { tipo: 'abrir'; indice: number }
  | { tipo: 'fechar'; indice: number }
  | { tipo: 'ativar'; indice: number };

/** O que uma tecla faz na linha `i`: andar, abrir ou fechar a pasta, ou abrir o arquivo. null: a tecla não é da árvore. */
export function acaoDaTecla(linhas: readonly LinhaArvore[], i: number, tecla: string): Acao | null {
  const l = linhas[i];
  if (!l) return null;
  const ultimo = linhas.length - 1;
  switch (tecla) {
    case 'ArrowDown': return { tipo: 'focar', indice: Math.min(ultimo, i + 1) };
    case 'ArrowUp': return { tipo: 'focar', indice: Math.max(0, i - 1) };
    case 'Home': return { tipo: 'focar', indice: 0 };
    case 'End': return { tipo: 'focar', indice: ultimo };
    case 'ArrowRight':
      if (!l.pasta) return { tipo: 'focar', indice: i };
      if (!l.aberta) return { tipo: 'abrir', indice: i };
      return { tipo: 'focar', indice: linhas[i + 1]?.nivel === l.nivel + 1 ? i + 1 : i };
    case 'ArrowLeft': {
      if (l.pasta && l.aberta) return { tipo: 'fechar', indice: i };
      for (let k = i - 1; k >= 0; k--) if (linhas[k]!.nivel === l.nivel - 1) return { tipo: 'focar', indice: k };
      return { tipo: 'focar', indice: i };
    }
    case 'Enter': case ' ':
      return l.pasta ? { tipo: l.aberta ? 'fechar' : 'abrir', indice: i } : { tipo: 'ativar', indice: i };
    default: return null;
  }
}

/** Ao reler a árvore, a linha que estava com o foco, ou a mais próxima que sobrou (a pasta dela, se ela sumiu). */
export function indiceDoCaminho(linhas: readonly LinhaArvore[], caminho: string | null): number {
  if (linhas.length === 0) return -1;
  for (let c = caminho; c; c = pastaDe(c)) {
    const i = linhas.findIndex((l) => l.caminho === c);
    if (i >= 0) return i;
  }
  return 0;
}

/** Fechar uma pasta fecha também as de dentro dela (ao abrir de novo, ela volta como a pessoa deixou só no primeiro nível). */
export function fecharPasta(abertas: Set<string>, caminho: string): void {
  for (const c of [...abertas]) if (c === caminho || c.startsWith(`${caminho}/`)) abertas.delete(c);
}
