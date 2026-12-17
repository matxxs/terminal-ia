// Painel Arquivos e aba de arquivo: o que passa entre o main e a tela, e as regras que os dois lados usam. O app só grava o
// arquivo aberto na aba, e só quando a pessoa desfaz um trecho ou salva (Ctrl+S ou "Salvar sozinho"); nunca cria, move,
// apaga ou executa arquivo do projeto.
import type { Quebra } from './codificar.ts';

/** "M": alterado desde o último commit; "A": novo, ainda sem commit; "C": em conflito (junção parada). */
export type MarcaGit = 'M' | 'A' | 'C';
/** Do mais importante ao menos: a pasta leva a marca de maior prioridade que tem dentro. */
export const MARCAS_POR_PRIORIDADE: readonly MarcaGit[] = ['C', 'M', 'A'];
/** O que há de mudado dentro de uma pasta, em qualquer profundidade: a marca de maior prioridade e quantos arquivos. */
export interface MudadosDaPasta { marca: MarcaGit; contagem: number }

/** O texto do leitor de tela para uma pasta com mudanças dentro. */
export const textoMudadosDentro = (n: number): string => `${n} ${n === 1 ? 'arquivo mudado' : 'arquivos mudados'} dentro`;

/** O painel mostra este caminho? Não: o que fica sob uma pasta escondida (ESCONDIDAS) ou com nome que o Windows não aceita. */
export function aparecePeloPainel(caminho: string): boolean {
  const partes = partesDoCaminho(caminho);
  return partes !== null && partes.length > 0 && !partes.slice(0, -1).some(escondida);
}

/**
 * Das marcas dos arquivos (caminho com "/" a partir do projeto), o que cada pasta de cima leva, em todas as profundidades:
 * a marca de maior prioridade (C vence M, que vence A) e quantos arquivos mudados há dentro. Arquivo que o painel não mostra
 * não conta (a pasta dele não aparece).
 */
export function pastasComMudancas(marcas: Iterable<readonly [string, MarcaGit]>): Map<string, MudadosDaPasta> {
  const r = new Map<string, MudadosDaPasta>();
  for (const [caminho, marca] of marcas) {
    if (!aparecePeloPainel(caminho)) continue;
    for (let i = caminho.lastIndexOf('/'); i > 0; i = caminho.lastIndexOf('/', i - 1)) {
      const pasta = caminho.slice(0, i);
      const atual = r.get(pasta);
      if (!atual) r.set(pasta, { marca, contagem: 1 });
      else {
        atual.contagem++;
        if (MARCAS_POR_PRIORIDADE.indexOf(marca) < MARCAS_POR_PRIORIDADE.indexOf(atual.marca)) atual.marca = marca;
      }
    }
  }
  return r;
}

/**
 * As marcas do git. 'sim': lidas (há marcas e legenda); 'nao': sem git ou fora de um repositório (sem marcas, sem aviso);
 * 'lendo': o git ainda não respondeu (a tela pede de novo com `esperar`); 'demorou': passou do tempo, e a tela diz isso.
 * Listar e ler nunca esperam pelo git.
 */
export type EstadoGit = 'sim' | 'nao' | 'lendo' | 'demorou';

/** `marca`: do arquivo; `mudados`: da pasta (o que há de mudado dentro dela); null: nada, ou sem git. */
export interface EntradaPasta { nome: string; pasta: boolean; marca: MarcaGit | null; mudados: MudadosDaPasta | null }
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
  /** Caminhos dentro do projeto, com "/": as pastas (`pasta: true`, sem marca) primeiro, depois os arquivos, cada grupo em ordem alfabética. */
  itens: { caminho: string; marca: MarcaGit | null; pasta?: true }[];
  /** Não olhou tudo (muitos resultados, pastas demais, tempo, ou pasta que não se deixou ler): pode haver mais do que os itens. */
  incompleto: boolean;
  /** O único motivo de não ter olhado tudo foi já ter achado mais que o limite: os itens são os primeiros. */
  soLimite?: true;
}

/** Os arquivos mudados do projeto inteiro, para o botão "Só alterados". `cortado`: eram mais que LIMITE_ALTERADOS. */
export interface ListaAlterados {
  itens: { caminho: string; marca: MarcaGit }[];
  cortado: boolean;
  /** Das pastas de cima, com as contagens de todos (também dos que o corte deixou de fora). */
  pastas: Record<string, MudadosDaPasta>;
  git: EstadoGit;
}
/** O máximo de arquivos mudados que o botão "Só alterados" mostra. */
export const LIMITE_ALTERADOS = 5000;

/** 'ASCII': só bytes abaixo de 0x80, sem BOM; ainda não diz se o arquivo é Windows-1252 ou UTF-8 (a escolha vem ao gravar um acento). */
export type Codificacao = 'ASCII' | 'UTF-8' | 'UTF-8 com BOM' | 'UTF-16' | 'Windows-1252';
export const CODIFICACOES: readonly Codificacao[] = ['ASCII', 'UTF-8', 'UTF-8 com BOM', 'UTF-16', 'Windows-1252'];
/** O que a pessoa escolhe para o arquivo só ASCII que ganha um acento, quando nem o commit nem a extensão dizem. */
export type EscolhaAscii = 'Windows-1252' | 'UTF-8';
/** Ao gravar: como a tela leu o texto (o main só grava se lê os bytes do mesmo jeito) e a escolha, se houve. */
export interface FormatoGravar { lida: Codificacao; escolha: EscolhaAscii | null }
export function formatoGravarValido(f: unknown): f is FormatoGravar {
  if (typeof f !== 'object' || f === null || Array.isArray(f)) return false;
  const o = f as Record<string, unknown>;
  return Object.keys(o).length === 2 && CODIFICACOES.includes(o.lida as Codificacao)
    && (o.escolha === null || o.escolha === 'Windows-1252' || o.escolha === 'UTF-8');
}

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
      /** O hash (SHA-256) do arquivo lido: o main só grava se o disco ainda tem este. null quando não dá para editar. */
      versao: string | null;
      /** A quebra de linha que o arquivo mais usa; null: nenhuma. */
      quebra: Quebra | null;
      /** Por que não dá para editar nem desfazer (arquivo grande, somente leitura, formato que não volta igual); null: dá. */
      bloqueio: string | null;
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

// ---------- editar e desfazer ----------

/** No erro de gravar, quando nem o que o arquivo tinha voltou (main/arquivos/gravar-no-lugar.ts): a tela dá a esse aviso tempo de ser lido. */
export const INCOMPLETO = 'O arquivo pode ter ficado incompleto';

/** Um trecho como veio na leitura e, dele, as linhas a desfazer (null: todas). A "unidade" `u` do trecho: para u menor que
 * `novas` e que `antigas.length`, a linha `linha + u`, que volta a ser `antigas[u]`; depois, a nova que sai ou a apagada que volta. */
export interface PedacoDesfazer { trecho: Trecho; unidades: number[] | null }
export const unidadesDoTrecho = (t: Trecho): number => Math.max(t.novas, t.antigas.length);

/** O maior texto que a tela pode mandar gravar (o arquivo gravado ainda tem de caber em LIMITE_BYTES). */
export const MAX_TEXTO = 2 * LIMITE_BYTES;
export const MAX_PEDACOS = 1000;
export const ehVersao = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

function trechoValido(t: unknown): t is Trecho {
  if (typeof t !== 'object' || t === null || Array.isArray(t)) return false;
  const o = t as Record<string, unknown>;
  if (Object.keys(o).length !== 3) return false;
  const conta = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= LIMITE_LINHAS;
  return conta(o.linha) && conta(o.novas) && Array.isArray(o.antigas) && o.antigas.length <= LIMITE_LINHAS
    && o.antigas.every((a) => typeof a === 'string' && a.length <= MAX_TEXTO);
}
/** O que a tela manda desfazer: de 1 a MAX_PEDACOS trechos, cada um com unidades que existem nele, sem repetir; nem o mesmo
 * trecho duas vezes, nem dois trechos um por cima do outro (desfeitos de baixo para cima, sairiam linhas trocadas). */
export function pedacosValidos(p: unknown): p is PedacoDesfazer[] {
  if (!Array.isArray(p) || p.length === 0 || p.length > MAX_PEDACOS) return false;
  let tamanho = 0;
  for (const x of p) {
    if (typeof x !== 'object' || x === null || Array.isArray(x) || Object.keys(x).length !== 2) return false;
    const { trecho, unidades } = x as Record<string, unknown>;
    if (!trechoValido(trecho) || unidadesDoTrecho(trecho) === 0) return false;
    for (const a of trecho.antigas) tamanho += a.length;
    if (unidades === null) continue;
    if (!Array.isArray(unidades) || unidades.length === 0) return false;
    const n = unidadesDoTrecho(trecho);
    if (!unidades.every((u) => Number.isSafeInteger(u) && u >= 0 && u < n) || new Set(unidades).size !== unidades.length) return false;
  }
  const trechos = (p as PedacoDesfazer[]).map((x) => x.trecho).sort((a, b) => a.linha - b.linha);
  for (let i = 1; i < trechos.length; i++) {
    const a = trechos[i - 1]!;
    if (trechos[i]!.linha < a.linha + Math.max(a.novas, 1)) return false;
  }
  return tamanho <= MAX_TEXTO;
}
