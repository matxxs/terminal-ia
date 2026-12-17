// A árvore do painel Arquivos, sem DOM: as linhas visíveis (pastas abertas, carregadas sob demanda) e o que cada tecla
// faz, como numa árvore do Windows (APG treeview). Testado em test/arquivos-arvore.test.ts. Tudo aqui é linear no número de
// linhas: uma pasta com milhares de arquivos não pode travar a janela (e os terminais, que estão nela).
import type { ListaAlterados, ListaPasta, MarcaGit, MudadosDaPasta, ResultadoFiltro } from '../../shared/arquivos.ts';
import { ordenarEntradas, semAcento } from '../../shared/arquivos.ts';

export interface LinhaArvore {
  caminho: string;
  nome: string;
  nivel: number;
  pasta: boolean;
  aberta: boolean;
  marca: MarcaGit | null;
  /** Só na pasta: o que há de mudado dentro dela, em qualquer profundidade. */
  mudados?: MudadosDaPasta | null;
  /** Só na pasta aberta que ainda não chegou ou não pôde ser lida. */
  carregando: boolean;
  /** A posição entre as irmãs (1…) e quantas são: aria-posinset e aria-setsize. */
  posicao: number;
  irmaos: number;
}

/** `achada`: pasta da lista de resultados da busca (plana): clicar nela a mostra aberta na árvore. */
export interface Linha extends LinhaArvore { sub?: string; achada?: true }
/** O que a busca (ou "Só alterados") mostra no lugar da árvore da pasta. */
export interface ResultadoDaBusca { itens: Linha[]; incompleto: boolean; soLimite?: true }

export const juntarCaminho = (pasta: string, nome: string): string => (pasta ? `${pasta}/${nome}` : nome);
export const pastaDe = (caminho: string): string => caminho.split('/').slice(0, -1).join('/');

/** As linhas visíveis: a raiz e, dentro de cada pasta aberta e já lida, o que ela tem. */
export function linhasVisiveis(listas: ReadonlyMap<string, ListaPasta>, abertas: ReadonlySet<string>): LinhaArvore[] {
  const r: LinhaArvore[] = [];
  const descer = (pasta: string, nivel: number): void => {
    const entradas = listas.get(pasta)?.entradas ?? [];
    entradas.forEach((e, i) => {
      const caminho = juntarCaminho(pasta, e.nome);
      const aberta = e.pasta && abertas.has(caminho);
      r.push({ caminho, nome: e.nome, nivel, pasta: e.pasta, aberta, marca: e.marca, mudados: e.mudados, carregando: aberta && !listas.has(caminho), posicao: i + 1, irmaos: entradas.length });
      if (aberta) descer(caminho, nivel + 1);
    });
  };
  descer('', 1);
  return r;
}

/** As pastas cujo conteúdo está à vista: a raiz e as abertas que aparecem. */
export function pastasVisiveis(linhas: readonly LinhaArvore[]): string[] {
  return ['', ...linhas.filter((l) => l.pasta && l.aberta).map((l) => l.caminho)];
}

const milhar = (n: number): string => n.toLocaleString('pt-BR');

/** Pastas à vista que vieram cortadas (enormes): quantas aparecem de quantas, e o caminho para achar o resto. */
export function avisosDeCorte(listas: ReadonlyMap<string, ListaPasta>, visiveis: readonly string[]): string[] {
  const r: string[] = [];
  for (const p of visiveis) {
    const l = listas.get(p);
    if (!l || l.total <= l.entradas.length) continue;
    const texto = `ostrando ${milhar(l.entradas.length)} de ${milhar(l.total)}. Use o filtro para achar o resto.`;
    r.push(p === '' ? `M${texto}` : `Em ${p}: m${texto}`);
  }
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

/**
 * Mostra a pasta na árvore: ela e todas as de cima entram em `conjunto` (as abertas; com 'fechar', o conjunto das fechadas, de
 * onde elas saem). As que já estavam abertas continuam.
 */
export function revelarPasta(conjunto: Set<string>, caminho: string, modo: 'abrir' | 'fechar' = 'abrir'): void {
  const partes = caminho.split('/');
  for (let k = 1; k <= partes.length; k++) {
    const c = partes.slice(0, k).join('/');
    if (modo === 'abrir') conjunto.add(c); else conjunto.delete(c);
  }
}

/**
 * A árvore do botão "Só alterados": só as pastas que levam a arquivos mudados e esses arquivos, abertas a não ser as que a
 * pessoa fechou (`fechadas`, à parte das pastas abertas da árvore normal: desligar o botão a devolve como estava). Com
 * `filtro`, só os arquivos e as pastas cujo nome o tem (sem diferenciar maiúsculas e acentos) e o caminho até eles. `pastas`: o que cada
 * pasta leva, contado sobre todos os mudados (o filtro não muda os números da pasta).
 */
export function arvoreDeAlterados(
  itens: readonly { caminho: string; marca: MarcaGit }[], pastas: Readonly<Record<string, MudadosDaPasta>>, filtro: string,
  fechadas: ReadonlySet<string> = new Set(),
): LinhaArvore[] {
  const alvo = semAcento(filtro.trim());
  const filhos = new Map<string, { nome: string; pasta: boolean; marca: MarcaGit | null }[]>();
  const vistas = new Set<string>();
  const por = (pai: string, e: { nome: string; pasta: boolean; marca: MarcaGit | null }): void => {
    const l = filhos.get(pai);
    if (l) l.push(e); else filhos.set(pai, [e]);
  };
  /** A pasta `partes[0..k)` e as de cima entram; para na primeira que já entrou (as de cima dela também). */
  const incluirPastas = (partes: readonly string[], k: number): void => {
    for (let j = k; j > 0; j--) {
      const pasta = partes.slice(0, j).join('/');
      if (vistas.has(pasta)) break;
      vistas.add(pasta);
      por(pastaDe(pasta), { nome: partes[j - 1]!, pasta: true, marca: null });
    }
  };
  const combina = (nome: string): boolean => !alvo || semAcento(nome).includes(alvo);
  for (const i of itens) {
    const partes = i.caminho.split('/');
    const nome = partes.at(-1)!;
    if (combina(nome)) {
      por(pastaDe(i.caminho), { nome, pasta: false, marca: i.marca });
      incluirPastas(partes, partes.length - 1);
      continue;
    }
    // o arquivo não combina, mas uma pasta do caminho dele pode combinar: ela e as de cima entram
    for (let k = partes.length - 1; k > 0; k--) if (combina(partes[k - 1]!)) { incluirPastas(partes, k); break; }
  }
  const r: LinhaArvore[] = [];
  const descer = (pasta: string, nivel: number): void => {
    const entradas = ordenarEntradas(filhos.get(pasta) ?? []);
    entradas.forEach((e, i) => {
      const caminho = juntarCaminho(pasta, e.nome);
      const aberta = e.pasta && !fechadas.has(caminho);
      r.push({ caminho, nome: e.nome, nivel, pasta: e.pasta, aberta, marca: e.marca, mudados: e.pasta ? pastas[caminho] ?? null : null, carregando: false, posicao: i + 1, irmaos: entradas.length });
      if (aberta) descer(caminho, nivel + 1);
    });
  };
  descer('', 1);
  return r;
}

/** Os achados da busca como linhas de uma lista plana: o nome e, ao lado, a pasta onde está. */
export function linhasDaBusca(itens: ResultadoFiltro['itens']): Linha[] {
  return itens.map((i, k) => {
    const nome = i.caminho.split('/').at(-1)!;
    const sub = pastaDe(i.caminho);
    return {
      caminho: i.caminho, nome, nivel: 1, pasta: i.pasta === true, aberta: false, marca: i.marca, carregando: false, posicao: k + 1, irmaos: itens.length,
      ...(sub ? { sub } : {}), ...(i.pasta ? { achada: true as const } : {}),
    };
  });
}

/** A nota da busca por `filtro`: nada achado, ou por que pode haver mais do que a lista mostra; '': nada a dizer. */
export function textoDaBusca(r: ResultadoDaBusca, filtro: string): string {
  const t = filtro.trim();
  const n = r.itens.length;
  if (n === 0) return r.incompleto ? `A procura parou antes de olhar todas as pastas e não achou “${t}” até ali.` : `Nada com “${t}” no nome.`;
  if (r.soLimite) return `Mostrando os primeiros ${n} resultados.`;
  if (r.incompleto) return `Mostrando ${n} ${n === 1 ? 'resultado' : 'resultados'}. A procura parou antes de olhar todas as pastas.`;
  return '';
}

/** A nota de "Só alterados" (`r`: o que a árvore dele mostra); '': nada a dizer. */
export function textoDosAlterados(alterados: ListaAlterados | null, r: ResultadoDaBusca | null, filtro: string): string {
  if (!alterados) return 'Carregando…';
  if (alterados.git === 'demorou') return 'O git demorou para responder. Tente de novo daqui a pouco.'; // não se sabe o que mudou
  const t = filtro.trim();
  if (!r || r.itens.length === 0) return t ? `Nenhum arquivo mudado com “${t}” no nome.` : 'Nenhum arquivo mudado.';
  return r.incompleto ? `Mostrando os primeiros ${milhar(alterados.itens.length)} arquivos mudados.` : '';
}
