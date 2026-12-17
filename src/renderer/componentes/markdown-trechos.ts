// O que vai dentro de uma linha de Markdown (puro, sem DOM): negrito, itálico, código, links e endereços soltos. O texto
// não é confiável: o tempo é proporcional ao tamanho e a profundidade tem limite, qualquer que seja ele.
import { lerLink } from '../../shared/link.ts';

export type Trecho =
  | { tipo: 'texto'; texto: string }
  | { tipo: 'codigo'; texto: string }
  | { tipo: 'forte' | 'enfase'; filhos: Trecho[] }
  /** `destino`: o site, para mostrar ao lado; null quando o próprio texto já começa por ele. */
  | { tipo: 'link'; url: string; destino: string | null; filhos: Trecho[] }
  | { tipo: 'quebra' };

/** Negrito dentro de itálico dentro de negrito…: daqui em diante as marcas somem e o texto continua. */
const MAX_ENFASE = 6;

/**
 * Endereço que pode virar link. Volta como o navegador o entende, só com ASCII (site em punycode, o resto com %): o que se
 * mostra é o que se abre, sem caractere invisível nem de direção no meio.
 */
export function enderecoSeguro(cru: string): { url: string; host: string } | null {
  const u = lerLink(cru);
  return u && { url: u.href, host: u.host };
}

/** null se o texto do link já começa pelo site de destino, letra por letra ("git-scm.com/docs"). */
function destinoAVista(texto: string, host: string): string | null {
  const t = texto.slice(0, host.length + 9).toLowerCase().replace(/^https?:\/\//, ''); // até uma letra depois do site
  return t.startsWith(host) && /^(?:$|[/?#])/.test(t.slice(host.length)) ? null : host;
}

export function planoDosTrechos(ts: readonly Trecho[]): string {
  return ts.map((t) => ('filhos' in t ? planoDosTrechos(t.filhos) : t.tipo === 'quebra' ? '\n' : t.texto)).join('');
}

/** Uma sequência de * ou de _, que abre, fecha ou é só texto. */
interface Marca {
  tipo: 'marca'; char: string; sobra: number; tamanho: number; abre: boolean; fecha: boolean;
  /** Pode abrir no texto que ainda chega, antes de a marca de fechar aparecer. */
  adivinha: boolean;
  fechamentos: number; aberturas: ('forte' | 'enfase')[]; anterior: Marca | null; proxima: Marca | null; solta: boolean;
}

const ESPECIAL = /[\\`[<*_\n]|!\[|https?:\/\//gi;
const SOLTO = /[^\s\p{C}\p{DI}<>"`[\]{}|\\^]+/uy;
const ESCAPAVEL = /[!-/:-@[-`{-~]/;
const ESPACO = /\s/;
const PONTUACAO = /[\p{P}\p{S}]/u;
const PALAVRA = /[\p{L}\p{N}_]/u;

/** O caractere (inteiro, se for um par substituto) antes de `i`. */
function antesDe(t: string, i: number): string {
  if (i === 0) return ' ';
  const c = t.charCodeAt(i - 1);
  return c >= 0xdc00 && c <= 0xdfff && i > 1 ? t.slice(i - 2, i) : t[i - 1]!;
}
const depoisDe = (t: string, i: number): string => (i >= t.length ? ' ' : String.fromCodePoint(t.codePointAt(i)!));

/** Para cada `[`, o `]` dele; e o último `[` que ficou sem par. */
function paresDeColchetes(t: string): { pares: Map<number, number>; aberto: number } {
  const pares = new Map<number, number>();
  const pilha: number[] = [];
  for (const m of t.matchAll(/\\[^]|[[\]]/g)) {
    if (m[0] === '[') pilha.push(m.index);
    else if (m[0] === ']') { const a = pilha.pop(); if (a !== undefined) pares.set(a, m.index); }
  }
  return { pares, aberto: pilha.at(-1) ?? -1 };
}

/** Onde começa cada sequência de crases, por tamanho: achar a de fechar não percorre o texto de novo. */
export function buscaDeCrases(t: string): (tamanho: number, depois: number) => number {
  const porTamanho = new Map<number, { em: number[]; i: number }>();
  for (const m of t.matchAll(/`+/g)) {
    const s = porTamanho.get(m[0].length);
    if (s) s.em.push(m.index); else porTamanho.set(m[0].length, { em: [m.index], i: 0 });
  }
  return (tamanho, depois) => {
    const s = porTamanho.get(tamanho);
    if (!s) return -1;
    while (s.i < s.em.length && s.em[s.i]! < depois) s.i++;
    return s.em[s.i] ?? -1;
  };
}

/** Depois de `](`: o endereço e onde o link acaba. 'metade': o texto acabou antes do `)`. */
function lerDestino(t: string, i: number): { cru: string; fim: number } | 'metade' | null {
  const inicio = i;
  let fundo = 0;
  for (; i < t.length; i++) { // para no colchete seguinte: cada letra é lida uma vez só, por mais links que haja
    const c = t[i]!;
    if (c === '(') fundo++;
    else if (c === ')') { if (fundo === 0) break; fundo--; }
    else if (ESPACO.test(c) || (c === '[' || c === ']') || (c === '<' && i > inicio)) break;
  }
  const cru = t.slice(inicio, i).replace(/^<(.*)>$/, '$1');
  if (i >= t.length) return 'metade';
  if (t[i] === ')') return { cru, fim: i + 1 };
  // Um título entre aspas depois do endereço não aparece em lugar nenhum: é pulado.
  const titulo = /\s{1,9}(["'])[^"'\n[\]]{0,300}\1?\s{0,9}/y;
  titulo.lastIndex = i;
  const m = titulo.exec(t);
  if (!m) return null;
  if (titulo.lastIndex >= t.length) return 'metade';
  return t[titulo.lastIndex] === ')' ? { cru, fim: titulo.lastIndex + 1 } : null;
}

/** Endereço no meio do texto: a pontuação do fim da frase e o parêntese que ele não abriu ficam de fora. */
function aparar(cru: string): string {
  let abre = 0;
  let fecha = 0;
  for (const c of cru) { if (c === '(') abre++; else if (c === ')') fecha++; }
  let fim = cru.length;
  for (; fim > 0; fim--) {
    const c = cru[fim - 1]!;
    if (c === ')' && fecha > abre) fecha--;
    else if (!'.,;:!?\'*_~'.includes(c)) break;
  }
  return cru.slice(0, fim);
}

/** O que começa num caractere especial, e onde acaba: um texto a continuar, ou trechos já prontos. */
type Lido = { texto: string; fim: number } | { trechos: Trecho[]; fim: number };

/** Quantas vezes o caractere de `i` se repete a partir dele. */
function repeticoes(t: string, i: number): number {
  let n = 1;
  while (t[i + n] === t[i]) n++;
  return n;
}

function lerEscape(t: string, i: number): Lido {
  const seguinte = t[i + 1] ?? '';
  return ESCAPAVEL.test(seguinte) ? { texto: seguinte, fim: i + 2 } : { texto: '\\', fim: i + 1 };
}

function lerCodigo(t: string, i: number, aberto: boolean, fecharCrases: ReturnType<typeof buscaDeCrases>): Lido {
  const n = repeticoes(t, i);
  const fecho = fecharCrases(n, i + n);
  const metade = fecho < 0 && aberto && n <= 2 && !t.includes('\n', i);
  if (fecho < 0 && !metade) return { texto: t.slice(i, i + n), fim: i + n };
  const dentro = t.slice(i + n, metade ? t.length : fecho).replaceAll('\n', ' ');
  const folgado = dentro.length > 2 && dentro.startsWith(' ') && dentro.endsWith(' ') && dentro.trim() !== '';
  return { trechos: [{ tipo: 'codigo', texto: folgado ? dentro.slice(1, -1) : dentro }], fim: metade ? t.length : fecho + n };
}

/** `[texto](endereço)` e `![imagem](endereço)`, também os que ainda estão chegando. */
function lerColchetes(t: string, i: number, { pares, aberto: semPar }: ReturnType<typeof paresDeColchetes>, aberto: boolean): Lido {
  const imagem = t[i] === '!';
  const colchete = imagem ? i + 1 : i;
  const soTexto: Lido = { texto: t.slice(i, colchete + 1), fim: colchete + 1 };
  const fecho = pares.get(colchete);
  const d = fecho !== undefined && t[fecho + 1] === '(' ? lerDestino(t, fecho + 2) : null;
  const e = d !== null && d !== 'metade' ? enderecoSeguro(d.cru) : null;
  if (e && d !== null && d !== 'metade') {
    const miolo = lerTrechos(t.slice(colchete + 1, fecho), false, true);
    const filhos: Trecho[] = miolo.length > 0 ? miolo : [{ tipo: 'texto', texto: imagem ? 'imagem' : e.url }];
    return { trechos: [{ tipo: 'link', url: e.url, destino: destinoAVista(planoDosTrechos(filhos), e.host), filhos }], fim: d.fim };
  }
  // Link pela metade: já aparece só o texto dele. Colado numa palavra (v[0) ou seguido de espaço ([ ]), não é link.
  if (!aberto || PALAVRA.test(antesDe(t, i)) || ESPACO.test(depoisDe(t, colchete + 1))) return soTexto;
  if (fecho === undefined) return colchete === semPar && !t.includes('\n', i) ? { trechos: [], fim: colchete + 1 } : soTexto;
  const esperando = fecho === t.length - 1 || (d === 'metade' && /^h?t{0,2}p?s?:?\/{0,2}$|^https?:\/\/\S*/i.test(t.slice(fecho + 2, fecho + 12)));
  return esperando ? { trechos: lerTrechos(t.slice(colchete + 1, fecho), false, true), fim: t.length } : soTexto;
}

/** O link de um endereço que está, ele mesmo, à vista no texto. */
function linkDoEndereco(cru: string): Trecho | null {
  const e = enderecoSeguro(cru);
  return e && { tipo: 'link', url: e.url, destino: destinoAVista(cru, e.host), filhos: [{ tipo: 'texto', texto: cru }] };
}

/** `<https://…>` */
function lerEntreSinais(t: string, i: number): Lido {
  const fim = /[^\s<>]*>/y;
  fim.lastIndex = i + 1;
  const cru = /^<https?:/i.test(t.slice(i, i + 7)) ? fim.exec(t)?.[0].slice(0, -1) ?? '' : '';
  const link = linkDoEndereco(cru);
  return link ? { trechos: [link], fim: i + cru.length + 2 } : { texto: '<', fim: i + 1 };
}

/** Endereço no meio do texto. `inicio`: o http:// ou https:// que está em `i`. */
function lerSolto(t: string, i: number, inicio: string, aberto: boolean): Lido {
  SOLTO.lastIndex = i;
  const cru = /[\p{L}\p{N}]/u.test(antesDe(t, i)) ? '' : SOLTO.exec(t)?.[0] ?? '';
  const limpo = aparar(cru);
  // Encostado no fim do texto que chega, ainda pode crescer: por enquanto é texto, para não abrir o lugar errado.
  const link = aberto && i + cru.length >= t.length ? null : linkDoEndereco(limpo);
  if (link) return { trechos: [link], fim: i + limpo.length };
  // passa por ele inteiro: procurar outro endereço dentro dele percorreria o mesmo texto muitas vezes
  const fim = i + Math.max(limpo.length, inicio.length);
  return { texto: t.slice(i, fim), fim };
}

/** A sequência de * ou de _ em `i`: pelos vizinhos dela, pode abrir, fechar, os dois ou nada (CommonMark: flanking). */
function novaMarca(t: string, i: number, anterior: Marca | null): Marca {
  const char = t[i]!;
  const n = repeticoes(t, i);
  const [antes, depois] = [antesDe(t, i), depoisDe(t, i + n)];
  const [espacoAntes, espacoDepois] = [ESPACO.test(antes), ESPACO.test(depois)];
  const [pontoAntes, pontoDepois] = [PONTUACAO.test(antes), PONTUACAO.test(depois)];
  const esquerda = !espacoDepois && (!pontoDepois || espacoAntes || pontoAntes);
  const direita = !espacoAntes && (!pontoAntes || espacoDepois || pontoDepois);
  const abre = char === '*' ? esquerda : esquerda && (!direita || pontoAntes);
  const fecha = char === '*' ? direita : direita && (!esquerda || pontoDepois);
  const marca: Marca = {
    tipo: 'marca', char, sobra: n, tamanho: n, abre, fecha, adivinha: abre && (n > 1 || espacoAntes || pontoAntes),
    fechamentos: 0, aberturas: [], anterior, proxima: null, solta: false,
  };
  if (anterior) anterior.proxima = marca;
  return marca;
}

/** O texto em partes, na ordem: os trechos já prontos e as sequências de * e _, que ainda não se sabe o que são. */
function lerPartes(t: string, aberto: boolean, dentroDeLink: boolean): (Trecho | Marca)[] {
  const partes: (Trecho | Marca)[] = [];
  let ultima: Marca | null = null;
  let pendente = '';
  const escrever = (): void => { if (pendente !== '') { partes.push({ tipo: 'texto', texto: pendente }); pendente = ''; } };
  const por = (x: Trecho | Marca): void => { escrever(); partes.push(x); };
  const colchetes = paresDeColchetes(t);
  const fecharCrases = buscaDeCrases(t);

  for (let i = 0; i < t.length;) {
    ESPECIAL.lastIndex = i;
    const m = ESPECIAL.exec(t);
    if (!m) { pendente += t.slice(i); break; }
    pendente += t.slice(i, m.index);
    i = m.index;
    const c = m[0];
    if (c === '\n') {
      pendente = pendente.trimEnd();
      por({ tipo: 'quebra' });
      i++;
      while (t[i] === ' ' || t[i] === '\t') i++;
    } else if (c === '*' || c === '_') {
      ultima = novaMarca(t, i, ultima);
      por(ultima);
      i += ultima.tamanho;
    } else {
      const lido = c === '\\' ? lerEscape(t, i)
        : c === '`' ? lerCodigo(t, i, aberto, fecharCrases)
        : dentroDeLink ? { texto: c, fim: i + c.length } // um link não tem outro dentro
        : c === '<' ? lerEntreSinais(t, i)
        : c === '[' || c === '![' ? lerColchetes(t, i, colchetes, aberto)
        : lerSolto(t, i, c, aberto);
      if ('texto' in lido) pendente += lido.texto; else for (const x of lido.trechos) por(x);
      i = lido.fim;
    }
  }
  escrever();
  return partes;
}

/**
 * `aberto`: o texto ainda está chegando. A marca pela metade no fim não aparece, e o negrito, o código e o link que só
 * falta fechar já aparecem como vão ficar: nada pisca nem muda de lugar quando o resto chega.
 */
export function lerTrechos(texto: string, aberto: boolean, dentroDeLink = false): Trecho[] {
  let fim = texto.length;
  if (aberto) while (fim > 0 && '*_`[\\'.includes(texto[fim - 1]!)) fim--;
  const partes = lerPartes(texto.slice(0, fim), aberto, dentroDeLink);
  casarMarcas(partes);
  if (aberto) abrirAteOFim(partes);
  return montarArvore(partes);
}

const ehMarca = (x: Trecho | Marca): x is Marca => x.tipo === 'marca';

function tirar(m: Marca): void {
  if (m.anterior) m.anterior.proxima = m.proxima;
  if (m.proxima) m.proxima.anterior = m.anterior;
  m.solta = true;
}

/** A marca mais perto, para trás, que `f` pode fechar; null se não há nenhuma depois de `fundo`. */
function aberturaDe(f: Marca, fundo: Marca | null): Marca | null {
  for (let a = f.anterior; a && a !== fundo; a = a.anterior) {
    const impar = (a.fecha || f.abre) && (a.tamanho + f.tamanho) % 3 === 0 && !(a.tamanho % 3 === 0 && f.tamanho % 3 === 0);
    if (a.char === f.char && a.abre && !impar) return a;
  }
  return null;
}

/** Regra do CommonMark (delimiter stack): cada marca de fechar procura para trás a de abrir, sem repassar o que já falhou. */
function casarMarcas(partes: readonly (Trecho | Marca)[]): void {
  const fundos = new Map<string, Marca | null>();
  let f: Marca | null = partes.find(ehMarca) ?? null;
  while (f) {
    if (!f.fecha || f.sobra === 0) { f = f.proxima; continue; }
    const chave = `${f.char}${f.abre}${f.tamanho % 3}`;
    const a = aberturaDe(f, fundos.get(chave) ?? null);
    if (!a) {
      fundos.set(chave, f.anterior);
      const proxima: Marca | null = f.proxima;
      if (!f.abre) tirar(f);
      f = proxima;
      continue;
    }
    while (a.proxima && a.proxima !== f) tirar(a.proxima);
    const usa = a.sobra >= 2 && f.sobra >= 2 ? 2 : 1;
    a.aberturas.push(usa === 2 ? 'forte' : 'enfase');
    f.fechamentos++;
    a.sobra -= usa;
    f.sobra -= usa;
    if (a.sobra === 0) tirar(a);
    if (f.sobra === 0) { const proxima: Marca | null = f.proxima; tirar(f); f = proxima; }
  }
}

/** O que ficou aberto no fim do texto que chega: fica aberto até o fim (montarArvore fecha). */
function abrirAteOFim(partes: readonly (Trecho | Marca)[]): void {
  let m = partes.findLast((x): x is Marca => ehMarca(x) && !x.solta) ?? null;
  for (let n = 0; m && n < 2; m = m.anterior) {
    if (!m.adivinha || m.sobra === 0) continue;
    n++;
    if (m.sobra >= 2) { m.aberturas.push('forte'); m.sobra -= 2; }
    if (m.sobra === 1) { m.aberturas.push('enfase'); m.sobra = 0; }
  }
}

function montarArvore(partes: readonly (Trecho | Marca)[]): Trecho[] {
  const raiz: Trecho[] = [];
  const pilha: Trecho[][] = [raiz];
  let alemDoLimite = 0;
  const por = (x: Trecho): void => {
    const onde = pilha.at(-1)!;
    const antes = onde.at(-1);
    if (x.tipo === 'texto' && antes?.tipo === 'texto') antes.texto += x.texto; else onde.push(x);
  };
  for (const p of partes) {
    if (!ehMarca(p)) { por(p); continue; }
    for (let n = p.fechamentos; n > 0; n--) { if (alemDoLimite > 0) alemDoLimite--; else pilha.pop(); }
    if (p.sobra > 0) por({ tipo: 'texto', texto: p.char.repeat(p.sobra) });
    for (const tipo of p.aberturas.toReversed()) {
      if (pilha.length > MAX_ENFASE) { alemDoLimite++; continue; }
      const filhos: Trecho[] = [];
      pilha.at(-1)!.push({ tipo, filhos });
      pilha.push(filhos);
    }
  }
  return raiz;
}
