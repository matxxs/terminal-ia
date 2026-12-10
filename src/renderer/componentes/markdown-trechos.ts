// O que vai dentro de uma linha de Markdown (puro, sem DOM): negrito, itálico, código, links e endereços soltos. O texto
// não é confiável: o tempo é proporcional ao tamanho e a profundidade tem limite, qualquer que seja ele.

export type Trecho =
  | { tipo: 'texto'; texto: string }
  | { tipo: 'codigo'; texto: string }
  | { tipo: 'forte' | 'enfase'; filhos: Trecho[] }
  /** `destino`: o site, para mostrar ao lado; null quando o próprio texto já começa por ele. */
  | { tipo: 'link'; url: string; destino: string | null; filhos: Trecho[] }
  | { tipo: 'quebra' };

/** Negrito dentro de itálico dentro de negrito…: daqui em diante as marcas somem e o texto continua. */
const MAX_ENFASE = 6;
const MAX_ENDERECO = 4096;

/**
 * Endereço que pode virar link: só http e https, sem usuário e senha. Volta como o navegador o entende, só com ASCII (site
 * em punycode, o resto com %): o que se mostra é o que se abre, sem caractere invisível nem de direção no meio.
 */
export function enderecoSeguro(cru: string): { url: string; host: string } | null {
  if (cru.length > MAX_ENDERECO || !/^https?:\/\//i.test(cru) || !URL.canParse(cru)) return null;
  const u = new URL(cru);
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username !== '' || u.password !== '' || u.host === '') return null;
  return { url: u.href, host: u.host };
}

/** null se o texto do link já começa pelo site de destino, letra por letra ("git-scm.com/docs"). */
function destinoAVista(texto: string, host: string): string | null {
  const t = texto.slice(0, MAX_ENDERECO).toLowerCase().replace(/^https?:\/\//, '');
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
  const limite = Math.min(t.length, i + MAX_ENDERECO + 2);
  for (; i < limite; i++) {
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

/**
 * `aberto`: o texto ainda está chegando. A marca pela metade no fim não aparece, e o negrito, o código e o link que só
 * falta fechar já aparecem como vão ficar: nada pisca nem muda de lugar quando o resto chega.
 */
export function lerTrechos(texto: string, aberto: boolean, dentroDeLink = false): Trecho[] {
  let t = texto;
  if (aberto) {
    let fim = t.length;
    while (fim > 0 && '*_`[\\'.includes(t[fim - 1]!)) fim--;
    t = t.slice(0, fim);
  }
  const partes: (Trecho | Marca)[] = [];
  let ultima: Marca | null = null;
  let pendente = '';
  const escrever = (): void => { if (pendente !== '') { partes.push({ tipo: 'texto', texto: pendente }); pendente = ''; } };
  const por = (x: Trecho | Marca): void => { escrever(); partes.push(x); };
  const { pares, aberto: semPar } = paresDeColchetes(t);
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
    } else if (c === '\\') {
      const seguinte = t[i + 1] ?? '';
      const escapa = ESCAPAVEL.test(seguinte);
      pendente += escapa ? seguinte : '\\';
      i += escapa ? 2 : 1;
    } else if (c === '`') {
      let n = 1;
      while (t[i + n] === '`') n++;
      const fecho = fecharCrases(n, i + n);
      const metade = fecho < 0 && aberto && n <= 2 && !t.includes('\n', i);
      if (fecho < 0 && !metade) { pendente += t.slice(i, i + n); i += n; continue; }
      const dentro = t.slice(i + n, metade ? t.length : fecho).replaceAll('\n', ' ');
      const folgado = dentro.length > 2 && dentro.startsWith(' ') && dentro.endsWith(' ') && dentro.trim() !== '';
      por({ tipo: 'codigo', texto: folgado ? dentro.slice(1, -1) : dentro });
      i = metade ? t.length : fecho + n;
    } else if (c === '[' || c === '![') {
      const colchete = i + c.length - 1;
      const fecho = pares.get(colchete);
      const temDestino = fecho !== undefined && t[fecho + 1] === '(';
      const d = !dentroDeLink && temDestino ? lerDestino(t, fecho + 2) : null;
      const e = d !== null && d !== 'metade' ? enderecoSeguro(d.cru) : null;
      if (e && d !== null && d !== 'metade') {
        const miolo = lerTrechos(t.slice(colchete + 1, fecho), false, true);
        const filhos: Trecho[] = miolo.length > 0 ? miolo : [{ tipo: 'texto', texto: c === '[' ? e.url : 'imagem' }];
        por({ tipo: 'link', url: e.url, destino: destinoAVista(planoDosTrechos(filhos), e.host), filhos });
        i = d.fim;
        continue;
      }
      // Link pela metade: já aparece só o texto dele. Colado numa palavra (v[0) ou seguido de espaço ([ ]), não é link.
      const podeSer = aberto && !dentroDeLink && !PALAVRA.test(antesDe(t, i)) && !ESPACO.test(depoisDe(t, colchete + 1));
      const esperando = fecho === undefined ? colchete === semPar && !t.includes('\n', i)
        : fecho === t.length - 1 || (d === 'metade' && /^h?t{0,2}p?s?:?\/{0,2}$|^https?:\/\/\S*/i.test(t.slice(fecho + 2, fecho + 12)));
      if (!podeSer || !esperando) { pendente += c; i += c.length; }
      else if (fecho === undefined) i = colchete + 1;
      else {
        for (const x of lerTrechos(t.slice(colchete + 1, fecho), false, true)) por(x);
        i = t.length;
      }
    } else if (c === '<') {
      const fim = /[^\s<>]{0,4096}>/y;
      fim.lastIndex = i + 1;
      const cru = /^<https?:/i.test(t.slice(i, i + 7)) ? fim.exec(t)?.[0].slice(0, -1) : undefined;
      const e = cru === undefined || dentroDeLink ? null : enderecoSeguro(cru);
      if (!e || cru === undefined) { pendente += '<'; i++; continue; }
      por({ tipo: 'link', url: e.url, destino: destinoAVista(cru, e.host), filhos: [{ tipo: 'texto', texto: cru }] });
      i += cru.length + 2;
    } else if (c === '*' || c === '_') {
      let n = 1;
      while (t[i + n] === c) n++;
      const [antes, depois] = [antesDe(t, i), depoisDe(t, i + n)];
      const [espacoAntes, espacoDepois] = [ESPACO.test(antes), ESPACO.test(depois)];
      const [pontoAntes, pontoDepois] = [PONTUACAO.test(antes), PONTUACAO.test(depois)];
      const esquerda = !espacoDepois && (!pontoDepois || espacoAntes || pontoAntes);
      const direita = !espacoAntes && (!pontoAntes || espacoDepois || pontoDepois);
      const abre = c === '*' ? esquerda : esquerda && (!direita || pontoAntes);
      const fecha = c === '*' ? direita : direita && (!esquerda || pontoDepois);
      escrever();
      const marca: Marca = {
        tipo: 'marca', char: c, sobra: n, tamanho: n, abre, fecha, adivinha: abre && (n > 1 || espacoAntes || pontoAntes),
        fechamentos: 0, aberturas: [], anterior: ultima, proxima: null, solta: false,
      };
      if (ultima) ultima.proxima = marca;
      ultima = marca;
      partes.push(marca);
      i += n;
    } else { // http:// ou https://
      SOLTO.lastIndex = i;
      const cru = dentroDeLink || /[\p{L}\p{N}]/u.test(antesDe(t, i)) ? '' : SOLTO.exec(t)?.[0] ?? '';
      const limpo = aparar(cru);
      // Encostado no fim do texto que chega, ainda pode crescer: por enquanto é texto, para não abrir o lugar errado.
      const e = aberto && i + cru.length >= t.length ? null : enderecoSeguro(limpo);
      if (!e) { // passa por ele inteiro: procurar outro endereço dentro dele percorreria o mesmo texto muitas vezes
        const n = Math.max(limpo.length, c.length);
        pendente += t.slice(i, i + n);
        i += n;
        continue;
      }
      por({ tipo: 'link', url: e.url, destino: destinoAVista(limpo, e.host), filhos: [{ tipo: 'texto', texto: limpo }] });
      i += limpo.length;
    }
  }
  escrever();
  casarMarcas(partes, aberto);
  return montarArvore(partes);
}

const ehMarca = (x: Trecho | Marca): x is Marca => x.tipo === 'marca';

/** Regra do CommonMark (delimiter stack): cada marca de fechar procura para trás a de abrir, sem repassar o que já falhou. */
function casarMarcas(partes: readonly (Trecho | Marca)[], aberto: boolean): void {
  const tirar = (m: Marca): void => {
    if (m.anterior) m.anterior.proxima = m.proxima;
    if (m.proxima) m.proxima.anterior = m.anterior;
    m.solta = true;
  };
  const fundos = new Map<string, Marca | null>();
  let f: Marca | null = partes.find(ehMarca) ?? null;
  while (f) {
    if (!f.fecha || f.sobra === 0) { f = f.proxima; continue; }
    const chave = `${f.char}${f.abre}${f.tamanho % 3}`;
    const fundo = fundos.get(chave) ?? null;
    let a: Marca | null = f.anterior;
    for (; a && a !== fundo; a = a.anterior) {
      const impar = (a.fecha || f.abre) && (a.tamanho + f.tamanho) % 3 === 0 && !(a.tamanho % 3 === 0 && f.tamanho % 3 === 0);
      if (a.char === f.char && a.abre && !impar) break;
    }
    if (!a || a === fundo) {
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
  if (!aberto) return;
  // O que ficou aberto no fim do texto que chega: fica aberto até o fim (montarArvore fecha).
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
