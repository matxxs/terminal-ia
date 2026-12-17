// O que a aba de leitura mostra, sem DOM: as linhas com as mudanças desde o último commit (como o TortoiseGit), os
// trechos para "Mudança anterior/Próxima mudança", a régua ao lado (que é a barra de rolagem do texto: as marcas e o
// polegar) e os textos. Testado em test/arquivos-linhas.test.ts.
import type { Codificacao, LeituraArquivo, MarcaGit, Trecho } from '../../shared/arquivos.ts';
import { partesCombinacao, type Combinacao } from '../../shared/atalhos.ts';

/** As setas como na tecla ("Ctrl+↓"), para a dica e o nome dos botões de mudança. */
const SETAS: Readonly<Record<string, string>> = {
  'Seta para cima': '↑', 'Seta para baixo': '↓', 'Seta para a esquerda': '←', 'Seta para a direita': '→',
};
export const teclaCurta = (c: Combinacao): string => partesCombinacao(c).map((p) => SETAS[p] ?? p).join('+');
/** A combinação no formato de aria-keyshortcuts ("Control+ArrowDown"). */
export const teclaAria = (c: Combinacao): string => c.replace(/^Ctrl\+/, 'Control+').replace('Win+', 'Meta+');

export type TipoLinha = '' | 'nova' | 'alterada' | 'apagada';
export interface LinhaVista {
  tipo: TipoLinha;
  /** Índice da linha no arquivo (0…); null na linha apagada, que está em `antiga`. */
  atual: number | null;
  antiga: string | null;
  /** Na versão anterior de uma linha alterada (logo acima dela): o índice da linha de agora. */
  anteriorDe: number | null;
}
export interface Vista {
  linhas: LinhaVista[];
  /** Onde começa cada trecho (índice em `linhas`). */
  inicios: number[];
}

/** O que a margem mostra e o que o leitor de tela diz: o estado nunca fica só na cor. */
export const MARGEM: Readonly<Record<Exclude<TipoLinha, ''>, string>> = { nova: '+', alterada: '~', apagada: '−' };
export const LEITOR: Readonly<Record<Exclude<TipoLinha, ''>, string>> = {
  nova: 'linha nova', alterada: 'linha alterada', apagada: 'linha apagada',
};

/** O que o leitor de tela diz antes do texto da linha ('' nas iguais). */
export function leitorDe(l: LinhaVista): string {
  if (l.anteriorDe !== null) return `versão anterior da linha ${l.anteriorDe + 1}`;
  return l.tipo ? LEITOR[l.tipo] : '';
}

const igual = (atual: number): LinhaVista => ({ tipo: '', atual, antiga: null, anteriorDe: null });

/** As linhas do texto lido do disco, com qualquer quebra; a quebra do fim não é uma linha a mais. */
export function linhasDoTexto(texto: string): string[] {
  const linhas = texto.split(/\r\n|\n|\r/);
  if (linhas.length > 0 && linhas.at(-1) === '') linhas.pop();
  return linhas;
}

/**
 * As linhas do arquivo com os trechos encaixados. Linha alterada: a versão anterior logo acima, como apagada e sem número.
 * Num trecho com mais linhas de um lado, as que sobram são novas (ou apagadas, no lugar onde estavam).
 */
export function montarVista(total: number, trechos: readonly Trecho[] | null): Vista {
  const linhas: LinhaVista[] = [];
  const inicios: number[] = [];
  let i = 0;
  for (const t of trechos ?? []) {
    if (t.linha < i || t.linha + t.novas > total) break; // trechos que não batem com o arquivo: mostra o arquivo como está
    while (i < t.linha) linhas.push(igual(i++));
    inicios.push(linhas.length);
    const pares = Math.min(t.novas, t.antigas.length);
    for (let k = 0; k < pares; k++) {
      linhas.push({ tipo: 'apagada', atual: null, antiga: t.antigas[k]!, anteriorDe: i });
      linhas.push({ tipo: 'alterada', atual: i++, antiga: null, anteriorDe: null });
    }
    for (let k = pares; k < t.novas; k++) linhas.push({ tipo: 'nova', atual: i++, antiga: null, anteriorDe: null });
    for (let k = pares; k < t.antigas.length; k++) linhas.push({ tipo: 'apagada', atual: null, antiga: t.antigas[k]!, anteriorDe: null });
  }
  while (i < total) linhas.push(igual(i++));
  return { linhas, inicios };
}

/**
 * Faixas da régua: cada sequência de linhas do mesmo tipo de mudança, em fração da altura do texto rolado (0 a 1), que
 * tem `margem` px de respiro em cima e embaixo e `altura` px por linha. Assim cada marca fica onde a linha está, na mesma
 * escala do polegar.
 */
export function faixasDaRegua(linhas: readonly { tipo: TipoLinha }[], g: { altura: number; margem: number }): { tipo: Exclude<TipoLinha, ''>; inicio: number; tamanho: number }[] {
  const r: { tipo: Exclude<TipoLinha, ''>; inicio: number; tamanho: number }[] = [];
  const total = 2 * g.margem + linhas.length * g.altura;
  for (let i = 0; i < linhas.length;) {
    const tipo = linhas[i]!.tipo;
    let j = i + 1;
    while (j < linhas.length && linhas[j]!.tipo === tipo) j++;
    if (tipo) r.push({ tipo, inicio: (g.margem + i * g.altura) / total, tamanho: ((j - i) * g.altura) / total });
    i = j;
  }
  return r;
}

/** Medidas da rolagem do texto (px): onde ela está, o texto inteiro, a parte à vista e a altura do trilho da régua. */
export interface MedidasRolagem { topo: number; total: number; visivel: number; trilho: number }
/** Menor polegar: dá para pegar com o mouse num arquivo de milhares de linhas. */
export const POLEGAR_MINIMO = 24;

/** O polegar da régua: começo e tamanho (px no trilho), na proporção da parte à vista; null quando tudo cabe. */
export function polegarDaRegua(m: MedidasRolagem): { inicio: number; tamanho: number } | null {
  const curso = m.total - m.visivel;
  if (curso <= 0 || m.trilho <= 0) return null;
  const tamanho = Math.min(m.trilho, Math.max(POLEGAR_MINIMO, (m.visivel / m.total) * m.trilho));
  return { inicio: (m.trilho - tamanho) * Math.min(1, Math.max(0, m.topo / curso)), tamanho };
}

/**
 * Clique no trilho em `y` (px do alto do trilho): a rolagem que põe o meio do polegar ali. Polegar sem para onde andar
 * (trilho de 24 px ou menos): a rolagem fica onde está.
 */
export function topoPeloTrilho(y: number, m: MedidasRolagem): number {
  const p = polegarDaRegua(m);
  if (!p || p.tamanho >= m.trilho) return m.topo;
  return (m.total - m.visivel) * Math.min(1, Math.max(0, (y - p.tamanho / 2) / (m.trilho - p.tamanho)));
}

/**
 * Arrastar o polegar `dy` px a partir da rolagem `topo`: o texto anda na mesma proporção do curso do polegar. Polegar sem
 * para onde andar: fica em `topo`.
 */
export function topoPeloArraste(topo: number, dy: number, m: MedidasRolagem): number {
  const p = polegarDaRegua(m);
  if (!p || p.tamanho >= m.trilho) return topo;
  const curso = m.total - m.visivel;
  return Math.min(curso, Math.max(0, topo + (dy * curso) / (m.trilho - p.tamanho)));
}

/** O trecho para onde ir a partir da linha `atual` (-1: antes do começo); null depois do último ou antes do primeiro. */
export function trechoVizinho(inicios: readonly number[], atual: number, passo: 1 | -1): number | null {
  if (passo > 0) {
    const i = inicios.findIndex((x) => x > atual);
    return i < 0 ? null : i;
  }
  for (let i = inicios.length - 1; i >= 0; i--) if (inicios[i]! < atual) return i;
  return null;
}

const numero = (n: number): string => n.toLocaleString('pt-BR');
const plural = (n: number, um: string, varios: string): string => `${numero(n)} ${n === 1 ? um : varios}`;

/** "2 trechos desde o último commit"; null quando não há o que contar (sem git, ou sem marca). */
export function textoDosTrechos(marca: MarcaGit | null, trechos: readonly Trecho[] | null): string | null {
  if (marca === 'A') return 'Arquivo novo desde o último commit';
  if (marca !== 'M' || trechos === null) return null;
  // nenhuma linha mudou: só o que a comparação de linhas não vê (fim de linha, BOM, codificação, modo, a quebra do fim)
  if (trechos.length === 0) return 'Só mudou o fim de linha, a codificação ou o modo do arquivo';
  return `${plural(trechos.length, 'trecho', 'trechos')} desde o último commit`;
}

export function tamanho(bytes: number): string {
  if (bytes < 1024) return plural(bytes, 'byte', 'bytes');
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toLocaleString('pt-BR', { maximumFractionDigits: kb < 10 ? 1 : 0 })} KB`;
  return `${(kb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
}

/**
 * O rodapé enquanto a aba de leitura está à vista. Fixa ('nao'): "Pascal · Windows-1252 · só leitura · 214 linhas". Na
 * pré-visualização: "… · pré-visualização · 214 linhas", e o lembrete "clique duplo ou Enter edita" se o arquivo edita ('edita').
 */
export function textoDoRodape(linguagem: string, codificacao: Codificacao, linhas: number, previa: 'nao' | 'edita' | 'so-leitura' = 'nao'): string {
  const n = plural(linhas, 'linha', 'linhas');
  if (previa === 'nao') return `${linguagem} · ${codificacao} · só leitura · ${n}`;
  return `${linguagem} · ${codificacao} · pré-visualização · ${n}${previa === 'edita' ? ' · clique duplo ou Enter edita' : ''}`;
}

/**
 * A linha do arquivo de uma linha da vista (o clique duplo na pré-visualização): a versão anterior de uma alterada leva a ela,
 * e a apagada, à linha de baixo (no fim, à última). `exata`: é a própria linha, e a coluna do clique vale. null: sem linhas.
 */
export function linhaDoArquivo(linhas: readonly LinhaVista[], i: number): { linha: number; exata: boolean } | null {
  if (linhas.length === 0) return null;
  const k = Math.max(0, Math.min(i, linhas.length - 1));
  const l = linhas[k]!;
  if (l.atual !== null) return { linha: l.atual, exata: k === i };
  if (l.anteriorDe !== null) return { linha: l.anteriorDe, exata: false };
  for (let d = k + 1; d < linhas.length; d++) if (linhas[d]!.atual !== null) return { linha: linhas[d]!.atual!, exata: false };
  for (let d = k - 1; d >= 0; d--) if (linhas[d]!.atual !== null) return { linha: linhas[d]!.atual!, exata: false };
  return { linha: 0, exata: false };
}

/** Avisos sobre o texto mostrado: arquivo grande (só o começo), git que demorou e mudanças que não deu para mostrar. */
export function avisosDaLeitura(l: Extract<LeituraArquivo, { tipo: 'texto' }>, linhas: number): string[] {
  const r: string[] = [];
  if (l.cortado) {
    r.push(`Arquivo grande: aqui está só o começo, até a linha ${numero(linhas)} (${tamanho(l.cortado.bytesLidos)} de ${tamanho(l.cortado.bytesTotal)}).`);
    if (l.marca === 'M') r.push('Num arquivo grande, as mudanças desde o último commit não aparecem.');
  } else if (l.git === 'demorou') {
    r.push('O git demorou demais para responder: as marcas e as mudanças desde o último commit não aparecem.');
  } else if (l.marca === 'M' && l.trechos === null && l.demais) {
    r.push('Mudanças demais para marcar linha a linha.');
  } else if (l.marca === 'M' && l.trechos === null && l.git === 'sim') {
    r.push('Não deu para comparar com o último commit: a versão de lá é grande demais ou não é texto.');
  }
  if (l.bloqueio) r.push(l.bloqueio); // por que não dá para editar nem desfazer
  return r;
}

/** Caminho com " › " entre as pastas (o cabeçalho da aba): ["src", "Vendas"] e "uPedido.pas". */
export function partesDoTitulo(caminho: string): { pastas: string[]; nome: string } {
  const p = caminho.split('/');
  return { pastas: p.slice(0, -1), nome: p.at(-1) ?? caminho };
}
