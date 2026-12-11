// Painel Arquivos e aba de leitura: o que passa entre o main e a tela, e as regras que os dois lados usam. O app só lê:
// nada aqui cria, altera, move ou executa arquivo do projeto.

/** "M": alterado desde o último commit; "A": novo, ainda sem commit. */
export type MarcaGit = 'M' | 'A';

/**
 * As marcas do git. 'sim': lidas (há marcas e legenda); 'nao': sem git ou fora de um repositório (sem marcas, sem aviso);
 * 'lendo': o git ainda não respondeu (a tela pede de novo com `esperar`); 'demorou': passou do tempo, e a tela diz isso.
 * Listar e ler nunca esperam pelo git.
 */
export type EstadoGit = 'sim' | 'nao' | 'lendo' | 'demorou';

export interface EntradaPasta { nome: string; pasta: boolean; marca: MarcaGit | null }
export interface ListaPasta {
  /** No máximo LIMITE_PASTA, pastas primeiro. */
  entradas: EntradaPasta[];
  /** Quantas a pasta tem (sem as escondidas): mais que `entradas`, a lista foi cortada. */
  total: number;
  /** Nomes desta pasta que o painel não mostra (ESCONDIDAS). */
  escondidas: string[];
  git: EstadoGit;
}

export interface ResultadoFiltro {
  /** Caminhos dentro do projeto, com "/", em ordem alfabética. */
  itens: { caminho: string; marca: MarcaGit | null }[];
  /** Parou antes do fim (muitos resultados, pastas demais ou tempo): há mais do que os itens. */
  incompleto: boolean;
}

export type Codificacao = 'UTF-8' | 'UTF-8 com BOM' | 'UTF-16' | 'Windows-1252';

/**
 * Um trecho mudado desde o último commit: a partir da linha `linha` (0 = a primeira) do arquivo de agora, `novas` linhas
 * entraram no lugar das `antigas` (o texto delas no commit). Só `antigas`: linhas apagadas; só `novas`: linhas novas.
 */
export interface Trecho { linha: number; novas: number; antigas: string[] }

export type LeituraArquivo =
  | {
      tipo: 'texto'; texto: string; codificacao: Codificacao;
      /** Arquivo grande: só o começo veio. */
      cortado: { bytesLidos: number; bytesTotal: number } | null;
      marca: MarcaGit | null;
      /** null: sem comparação (sem git, sem marca, arquivo alterado e cortado, versão do commit ilegível ou mudanças demais). */
      trechos: Trecho[] | null;
      /** 'lendo': as marcas ou a comparação ainda não vieram (a tela lê de novo com `esperar`). */
      git: EstadoGit;
      /** Mudanças demais para marcar linha a linha (nada é marcado, para não marcar linha igual como alterada). */
      demais: boolean;
    }
  | { tipo: 'binario'; bytesTotal: number }
  | { tipo: 'ausente' };

/**
 * Arquivos mudaram na pasta do projeto. `caminhos` null: muitos ou não se sabe quais; vazio: só as marcas do git mudaram.
 * `git`: mudou algo em .git. `vigia`: a vigia da pasta parou (false) ou voltou (true).
 */
export interface MudancaArquivos { projetoId: number; caminhos: string[] | null; git: boolean; vigia?: boolean }
export function mudancaValida(m: unknown): m is MudancaArquivos {
  if (typeof m !== 'object' || m === null) return false;
  const o = m as Record<string, unknown>;
  return Number.isSafeInteger(o.projetoId) && typeof o.git === 'boolean' && (o.vigia === undefined || typeof o.vigia === 'boolean')
    && (o.caminhos === null || (Array.isArray(o.caminhos) && o.caminhos.every((c) => typeof c === 'string')));
}

/** Pastas que o painel não mostra, em qualquer nível (sem diferenciar maiúsculas). */
export const ESCONDIDAS: readonly string[] = ['.git', 'node_modules', 'dist', 'build', 'bin', 'obj', '__history', '__recovery', '.vs'];
export function escondida(nome: string): boolean {
  const n = nome.toLowerCase();
  return ESCONDIDAS.includes(n);
}

/** Arquivo maior que isto mostra só o começo. 1 MB e 20 mil linhas: a aba abre em menos de um segundo. */
export const LIMITE_BYTES = 1024 * 1024;
export const LIMITE_LINHAS = 20_000;
/** Uma pasta mostra no máximo isto (pastas primeiro); o resto se acha pelo filtro. Assim a árvore não trava a janela. */
export const LIMITE_PASTA = 2000;
/** Do filtro: resultados mostrados e o maior texto aceito. */
export const LIMITE_RESULTADOS = 200;
export const MAX_FILTRO = 200;
export const MAX_CAMINHO = 2048;

/** Nome reservado, com ou sem espaços antes da extensão: "aux .txt" é o AUX para o Windows e o git o recusa. */
const RESERVADO = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\..*)?$/i;

/**
 * Partes de um caminho dentro do projeto, como a tela manda ("src/Vendas/uPedido.pas"; "" é a pasta do projeto), ou null se
 * ele não pode ser de um arquivo de dentro: absoluto, de outra unidade, de rede, com "..", ".", "\\", ":" (fluxo alternativo),
 * caractere de controle, nome reservado do Windows (CON, NUL, COM1…) ou ponto e espaço no fim do nome.
 */
export function partesDoCaminho(bruto: unknown): string[] | null {
  if (typeof bruto !== 'string' || bruto.length > MAX_CAMINHO) return null;
  if (bruto === '') return [];
  const partes = bruto.split('/');
  for (const p of partes) {
    if (p === '' || p === '.' || p === '..') return null;
    if (/[\\:*?"<>|\u0000-\u001f\u007f]/.test(p)) return null;
    if (/[. ]$/.test(p) || RESERVADO.test(p)) return null;
  }
  return partes;
}

/** Nome sem acento e em minúsculas: a ordem da árvore e o filtro não diferenciam "Á" de "a". */
export function semAcento(t: string): string {
  return t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Ordem da árvore: pastas primeiro, depois arquivos, em ordem alfabética sem diferenciar maiúsculas e acentos. */
export function ordenarEntradas<T extends { nome: string; pasta: boolean }>(entradas: readonly T[]): T[] {
  const col = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return [...entradas].sort((a, b) => (a.pasta === b.pasta ? col.compare(a.nome, b.nome) || (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0) : a.pasta ? -1 : 1));
}
