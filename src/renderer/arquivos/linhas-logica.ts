// O que a aba de leitura mostra, sem DOM: as linhas com as mudanças desde o último commit (como o TortoiseGit), os
// trechos para "Mudança anterior/Próxima mudança", a régua ao lado e os textos. Testado em test/arquivos-linhas.test.ts.
import type { Codificacao, LeituraArquivo, Trecho } from '../../shared/arquivos.ts';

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

/**
 * As linhas do arquivo com os trechos encaixados. Linha alterada: a versão anterior logo acima, como apagada e sem número.
 * Num trecho com mais linhas de um lado, as que sobram são novas (ou apagadas, no lugar onde estavam).
 */
export function montarVista(total: number, trechos: readonly Trecho[] | null, mostrar: boolean): Vista {
  const linhas: LinhaVista[] = [];
  const inicios: number[] = [];
  let i = 0;
  for (const t of mostrar && trechos ? trechos : []) {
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

/** Faixas da régua: cada sequência de linhas do mesmo tipo de mudança, em fração da altura (0 a 1). */
export function faixasDaRegua(linhas: readonly LinhaVista[]): { tipo: Exclude<TipoLinha, ''>; inicio: number; tamanho: number }[] {
  const r: { tipo: Exclude<TipoLinha, ''>; inicio: number; tamanho: number }[] = [];
  const n = Math.max(1, linhas.length);
  for (let i = 0; i < linhas.length;) {
    const tipo = linhas[i]!.tipo;
    let j = i + 1;
    while (j < linhas.length && linhas[j]!.tipo === tipo) j++;
    if (tipo) r.push({ tipo, inicio: i / n, tamanho: (j - i) / n });
    i = j;
  }
  return r;
}

/** O trecho para onde ir a partir da linha `atual` (-1: antes do começo); volta ao outro extremo no fim. */
export function trechoVizinho(inicios: readonly number[], atual: number, passo: 1 | -1): number | null {
  if (inicios.length === 0) return null;
  if (passo > 0) {
    const i = inicios.findIndex((x) => x > atual);
    return i < 0 ? 0 : i;
  }
  for (let i = inicios.length - 1; i >= 0; i--) if (inicios[i]! < atual) return i;
  return inicios.length - 1;
}

const numero = (n: number): string => n.toLocaleString('pt-BR');
const plural = (n: number, um: string, varios: string): string => `${numero(n)} ${n === 1 ? um : varios}`;

/** "2 trechos desde o último commit"; null quando não há o que contar (sem git, ou sem marca). */
export function textoDosTrechos(marca: 'M' | 'A' | null, trechos: readonly Trecho[] | null): string | null {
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

/** O rodapé enquanto a aba está à vista: "Pascal · Windows-1252 · só leitura · 214 linhas". */
export function textoDoRodape(linguagem: string, codificacao: Codificacao, linhas: number): string {
  return `${linguagem} · ${codificacao} · só leitura · ${plural(linhas, 'linha', 'linhas')}`;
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
