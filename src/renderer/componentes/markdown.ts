// Markdown das respostas do Chat, no subconjunto que elas usam (puro, sem DOM): lê o texto e devolve blocos; quem cria os
// elementos é markdown-dom.ts. Nada daqui vira HTML. O texto pode ainda estar chegando (`aberto`): a marca pela metade no
// fim espera, para nada piscar nem mudar de lugar.
import { buscaDeCrases, lerTrechos, planoDosTrechos, type Trecho } from './markdown-trechos.ts';

export { enderecoSeguro, type Trecho } from './markdown-trechos.ts';

export type Alinhamento = 'esquerda' | 'centro' | 'direita';
export type Bloco =
  | { tipo: 'paragrafo'; trechos: Trecho[] }
  | { tipo: 'titulo'; nivel: number; trechos: Trecho[] }
  /** `fechado`: o código está inteiro (dá para copiar). */
  | { tipo: 'codigo'; linguagem: string; texto: string; fechado: boolean }
  | { tipo: 'lista'; ordenada: boolean; inicio: number; itens: Bloco[][] }
  | { tipo: 'citacao'; blocos: Bloco[] }
  /** Linha com menos células que o cabeçalho fica com menos. */
  | { tipo: 'tabela'; colunas: Alinhamento[]; cabeca: Trecho[][]; linhas: Trecho[][][] }
  | { tipo: 'regra' };

/** Listas e citações umas dentro das outras: daqui em diante as marcas são texto. */
const MAX_NIVEL = 8;

const vazia = (l: string): boolean => l.trim() === '';

function recuoDe(l: string): number {
  let n = 0;
  while (l[n] === ' ') n++;
  return n;
}

interface Cerca { recuo: number; char: string; tamanho: number; linguagem: string }
function lerCerca(l: string): Cerca | null {
  const m = /^( *)(`{3,}|~{3,})/.exec(l);
  if (!m) return null;
  const info = l.slice(m[0].length);
  const char = m[2]![0]!;
  if (char === '`' && info.includes('`')) return null; // ```assim``` é código no meio do texto
  return { recuo: m[1]!.length, char, tamanho: m[2]!.length, linguagem: info.trim().split(/\s/, 1)[0]!.slice(0, 30) };
}
function fechaCerca(l: string, c: Cerca): boolean {
  const t = l.trim();
  return t.length >= c.tamanho && t[0] === c.char && t === c.char.repeat(t.length);
}

function lerTitulo(l: string): { nivel: number; texto: string } | null {
  const m = /^ {0,3}(#{1,6})[ \t]/.exec(l);
  if (!m) return null;
  let texto = l.slice(m[0].length).trim();
  let fim = texto.length;
  while (texto[fim - 1] === '#') fim--;
  if (fim === 0 || ' \t'.includes(texto[fim - 1]!)) texto = texto.slice(0, fim).trimEnd(); // "## Título ##"
  return { nivel: m[1]!.length, texto };
}

function ehRegra(l: string): boolean {
  const c = l.trimStart()[0];
  if (c !== '-' && c !== '*' && c !== '_') return false;
  let n = 0;
  for (const x of l) { if (x === c) n++; else if (x !== ' ' && x !== '\t') return false; }
  return n >= 3;
}

interface Marcador { recuo: number; ordenada: boolean; numero: number; conteudo: number; vazio: boolean }
function lerMarcador(l: string): Marcador | null {
  const m = /^( *)(?:[-+*]|(\d{1,9})[.)])(?=([ \t]+)|$)/.exec(l);
  if (!m) return null;
  const espacos = m[3]?.length ?? 1;
  const conteudo = m[0].length + (espacos > 4 ? 1 : espacos);
  return { recuo: m[1]!.length, ordenada: m[2] !== undefined, numero: Number(m[2] ?? 0), conteudo, vazio: m[0].length + (m[3]?.length ?? 0) >= l.length };
}

const ehCitacao = (l: string): boolean => /^ {0,3}>/.test(l);
/** Só barras, traços, dois-pontos e espaços, com uma barra: a linha que separa o cabeçalho da tabela, ou o começo dela. */
const pareceSeparador = (l: string): boolean => l.includes('|') && /^[\s|:-]+$/.test(l);

/** `comCodigo`: a barra dentro de um código fechado não separa. */
function celulas(l: string, comCodigo = false): string[] {
  let t = l.trim();
  if (t.startsWith('|')) t = t.slice(1);
  const fecharCrases = comCodigo ? buscaDeCrases(t) : null;
  const r: string[] = [];
  let atual = '';
  let inicio = 0;
  let codigoAte = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === '|') { atual += t.slice(inicio, i) + '|'; i++; inicio = i + 1; }
    else if (i < codigoAte) continue;
    else if (t[i] === '\\') i++;
    else if (t[i] === '`' && fecharCrases) {
      let depois = i;
      while (t[depois] === '`') depois++;
      const fecha = fecharCrases(depois - i, depois);
      if (fecha >= 0) codigoAte = fecha + (depois - i);
      i = depois - 1;
    }
    else if (t[i] === '|') { r.push((atual + t.slice(inicio, i)).trim()); atual = ''; inicio = i + 1; }
  }
  const resto = (atual + t.slice(inicio)).trim();
  if (resto !== '' || r.length === 0) r.push(resto);
  return r;
}

/** Células a mais: as barras podem ser de um código. O que ainda sobrar fica na última, à vista. */
function celulasDaLinha(l: string, colunas: number): string[] {
  let cs = celulas(l);
  if (cs.length > colunas) cs = celulas(l, true);
  while (cs.length > colunas && cs.at(-1) === '') cs.pop();
  return cs.length > colunas ? [...cs.slice(0, colunas - 1), cs.slice(colunas - 1).join(' | ')] : cs;
}

function colunasDe(cabeca: string, separador: string | undefined): Alinhamento[] | null {
  if (separador === undefined || !cabeca.includes('|') || !pareceSeparador(separador)) return null;
  const cs = celulas(separador);
  if (cs.length !== celulas(cabeca).length || !cs.every((c) => /^:?-+:?$/.test(c))) return null;
  return cs.map((c) => (!c.endsWith(':') ? 'esquerda' : c.startsWith(':') ? 'centro' : 'direita'));
}

/** Linha que começa um bloco novo mesmo colada num parágrafo. Número, só o 1: "em\n1984. Foi" continua o parágrafo. */
function comecaBloco(l: readonly string[], i: number): boolean {
  const linha = l[i]!;
  if (lerCerca(linha) || lerTitulo(linha) || ehCitacao(linha) || ehRegra(linha)) return true;
  const m = lerMarcador(linha);
  if (m && !m.vazio && (!m.ordenada || m.numero === 1)) return true;
  return colunasDe(linha, l[i + 1]) !== null;
}

/**
 * A última linha ainda chegando é só uma marca, que pode virar várias coisas: espera o resto. O começo de uma linha destas
 * também é uma destas: o que já apareceu nunca volta a esperar.
 */
function soMarca(l: string): boolean {
  return l.length <= 200 && /^(?:#{1,6}|\+|\d{1,9}[.)]?|[>\s]+|`+|~+|[-*_\s]+|[-|:\s]+)$/.test(l.trim());
}

/** Um bloco e a linha depois dele. `bloco` null: ainda não há o que mostrar. */
interface Lido { bloco: Bloco | null; fim: number }

function lerCodigo(l: readonly string[], i: number, cerca: Cerca, aberto: boolean): Lido {
  let fim = i + 1;
  while (fim < l.length && !fechaCerca(l[fim]!, cerca)) fim++;
  const texto = l.slice(i + 1, fim).map((x) => x.slice(Math.min(recuoDe(x), cerca.recuo))).join('\n');
  return { bloco: { tipo: 'codigo', linguagem: cerca.linguagem, texto, fechado: !aberto || fim < l.length }, fim: fim + 1 };
}

function lerCitacao(l: readonly string[], i: number, nivel: number, aberto: boolean): Lido {
  const dentro: string[] = [];
  for (; i < l.length && !vazia(l[i]!); i++) {
    if (ehCitacao(l[i]!)) dentro.push(l[i]!.replace(/^ {0,3}> ?/, ''));
    else if (vazia(dentro.at(-1)!) || comecaBloco(l, i)) break;
    else dentro.push(l[i]!);
  }
  const chegando = aberto && i >= l.length; // o texto que acaba aqui ainda pode continuar
  const blocos = lerBlocos(dentro, nivel + 1, chegando);
  return { bloco: blocos.length > 0 || !chegando ? { tipo: 'citacao', blocos } : null, fim: i };
}

/** `i`: a linha do cabeçalho; a de baixo é a separadora. */
function lerTabela(l: readonly string[], i: number, colunas: Alinhamento[], incompleta: boolean): Lido {
  const cabeca = l[i]!;
  const comBarra = cabeca.trimStart().startsWith('|');
  const linhas: Trecho[][][] = [];
  for (i += 2; i < l.length && !vazia(l[i]!); i++) {
    if (comBarra ? !l[i]!.trimStart().startsWith('|') : comecaBloco(l, i)) break;
    if (incompleta && i === l.length - 1) { i++; break; } // a linha da tabela entra inteira, quando acabar
    linhas.push(celulasDaLinha(l[i]!, colunas.length).map((c) => lerTrechos(c, false)));
  }
  return { bloco: { tipo: 'tabela', colunas, cabeca: celulas(cabeca).map((c) => lerTrechos(c, false)), linhas }, fim: i };
}

function lerParagrafo(l: readonly string[], i: number, aberto: boolean): Lido {
  const paragrafo = [l[i]!.trim()];
  for (i++; i < l.length && !vazia(l[i]!) && !comecaBloco(l, i); i++) paragrafo.push(l[i]!.trim());
  const chegando = aberto && i >= l.length;
  // Linha com cara de cabeçalho de tabela: só aparece quando a seguinte disser o que ela é.
  if (chegando && paragrafo.at(-1)!.startsWith('|')) paragrafo.pop();
  return { bloco: paragrafo.length > 0 ? { tipo: 'paragrafo', trechos: lerTrechos(paragrafo.join('\n'), chegando) } : null, fim: i };
}

/** O bloco que começa na linha `i`, que não é vazia. `incompleta`: a última linha ainda não acabou. */
function lerBloco(l: readonly string[], i: number, nivel: number, aberto: boolean, incompleta: boolean): Lido {
  const linha = l[i]!;
  const cerca = lerCerca(linha);
  if (cerca) {
    if (incompleta && i === l.length - 1) return { bloco: null, fim: l.length }; // a linguagem ainda está chegando
    return lerCodigo(l, i, cerca, aberto);
  }
  const titulo = lerTitulo(linha);
  if (titulo) return { bloco: { tipo: 'titulo', nivel: titulo.nivel, trechos: lerTrechos(titulo.texto, incompleta && i === l.length - 1) }, fim: i + 1 };
  if (ehRegra(linha)) return { bloco: { tipo: 'regra' }, fim: i + 1 };
  if (nivel < MAX_NIVEL && ehCitacao(linha)) return lerCitacao(l, i, nivel, aberto);
  const marcador = nivel < MAX_NIVEL ? lerMarcador(linha) : null;
  if (marcador) return lerLista(l, i, marcador, nivel, aberto);
  const colunas = colunasDe(linha, l[i + 1]);
  if (colunas && !(incompleta && i + 1 === l.length - 1)) return lerTabela(l, i, colunas, incompleta);
  return lerParagrafo(l, i, aberto);
}

/**
 * `l` já sem o recuo e as marcas dos blocos de fora. `aoBloco`: chamado com a linha em que cada bloco deste nível começa.
 */
function lerBlocos(l: readonly string[], nivel: number, aberto: boolean, aoBloco?: (linha: number) => void): Bloco[] {
  let incompleta = aberto; // a última linha ainda não acabou
  if (aberto && l.length > 0 && (vazia(l.at(-1)!) || soMarca(l.at(-1)!))) { l = l.slice(0, -1); incompleta = false; }
  const blocos: Bloco[] = [];
  for (let i = 0; i < l.length;) {
    if (vazia(l[i]!)) { i++; continue; }
    const { bloco, fim } = lerBloco(l, i, nivel, aberto, incompleta);
    if (bloco) { blocos.push(bloco); aoBloco?.(i); }
    i = fim;
  }
  return blocos;
}

/** A primeira linha que não é vazia, de `k` em diante. */
function proximaCheia(l: readonly string[], k: number): number {
  while (k < l.length && vazia(l[k]!)) k++;
  return k;
}

/** As linhas do item que começa em `i`, já sem o recuo dele, e a linha depois dele. `base`: o recuo da lista. */
function linhasDoItem(l: readonly string[], i: number, m: Marcador, base: number): { dentro: string[]; fim: number } {
  const dentro = [l[i]!.slice(m.conteudo)];
  let cerca = lerCerca(dentro[0]!);
  for (i++; i < l.length;) {
    const linha = l[i]!;
    const recuo = recuoDe(linha);
    const semRecuo = linha.slice(Math.min(recuo, m.conteudo));
    if (cerca) { // o código do item vai até a cerca fechar, mesmo sem recuo
      if (fechaCerca(semRecuo, cerca)) cerca = null;
    } else if (vazia(linha)) {
      const k = proximaCheia(l, i);
      if (k >= l.length || recuoDe(l[k]!) < base + 2) break;
      dentro.push('');
      i = k;
      continue;
    } else if (recuo >= base + 2) {
      cerca = lerCerca(semRecuo);
    } else if (vazia(dentro.at(-1)!) || lerMarcador(linha) || comecaBloco(l, i)) break;
    dentro.push(semRecuo);
    i++;
  }
  return { dentro, fim: i };
}

function lerLista(l: readonly string[], i: number, primeiro: Marcador, nivel: number, aberto: boolean): Lido {
  const itens: Bloco[][] = [];
  const base = primeiro.recuo;
  let m: Marcador | null = primeiro;
  while (m) {
    const { dentro, fim } = linhasDoItem(l, i, m, base);
    i = fim;
    const chegando = aberto && i >= l.length;
    const filhos = lerBlocos(dentro, nivel + 1, chegando);
    if (filhos.length > 0 || !chegando) itens.push(filhos);
    const k = proximaCheia(l, i);
    const seguinte: Marcador | null = k < l.length && !ehRegra(l[k]!) ? lerMarcador(l[k]!) : null;
    m = seguinte && seguinte.ordenada === primeiro.ordenada && seguinte.recuo < base + 2 ? seguinte : null;
    if (m) i = k;
  }
  return { bloco: itens.length > 0 ? { tipo: 'lista', ordenada: primeiro.ordenada, inicio: primeiro.numero, itens } : null, fim: i };
}

/** Uma linha que termina em \r pode ser metade de um \r\n: as duas formas dão o mesmo número de linhas. */
function linhasDe(texto: string): string[] {
  return texto.split(/\r\n|\r|\n/).map((x) => (/^ *\t/.test(x) ? x.replace(/^[ \t]+/, (r) => r.replaceAll('\t', '    ')) : x));
}

export function analisar(texto: string, aberto: boolean): Bloco[] {
  return lerBlocos(linhasDe(texto), 0, aberto);
}

export interface Leitor {
  /** `mudouDe`: os blocos antes deste são os mesmos objetos da leitura anterior. */
  ler(texto: string, aberto: boolean): { blocos: Bloco[]; mudouDe: number };
}

/** Lê um texto que cresce: só o último bloco, que ainda pode mudar, é lido de novo. */
export function criarLeitor(): Leitor {
  let lido = '';
  let blocos: Bloco[] = [];
  let inicios: number[] = []; // onde cada bloco começa no texto
  return {
    ler(texto, aberto) {
      const continua = texto.startsWith(lido);
      const mantidos = continua ? Math.max(0, blocos.length - 1) : 0;
      const de = mantidos > 0 ? inicios[mantidos]! : 0;
      const resto = texto.slice(de);
      const posicoes = [0];
      for (const m of resto.matchAll(/\r\n|\r|\n/g)) posicoes.push(m.index + m[0].length);
      const novosInicios: number[] = [];
      const novos = lerBlocos(linhasDe(resto), 0, aberto, (linha) => { novosInicios.push(de + posicoes[linha]!); });
      blocos = [...blocos.slice(0, mantidos), ...novos];
      inicios = [...inicios.slice(0, mantidos), ...novosInicios];
      lido = texto;
      return { blocos, mudouDe: mantidos };
    },
  };
}

/** A resposta sem marcas, uma linha por parágrafo, item ou linha de tabela: o que o leitor de tela ouve no fim. */
export function textoPlano(blocos: readonly Bloco[]): string {
  return blocos.map((b): string => {
    switch (b.tipo) {
      case 'paragrafo': case 'titulo': return planoDosTrechos(b.trechos);
      case 'codigo': return b.texto;
      case 'lista': return b.itens.map(textoPlano).join('\n');
      case 'citacao': return textoPlano(b.blocos);
      case 'tabela': return [b.cabeca, ...b.linhas].map((l) => l.map(planoDosTrechos).join(', ')).join('\n');
      case 'regra': return '';
    }
  }).filter((x) => x !== '').join('\n');
}
