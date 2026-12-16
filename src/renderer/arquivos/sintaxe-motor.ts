// O motor das cores de sintaxe, feito pelo próprio app (sem biblioteca): cada linha vira pedaços com a classe do que eles
// são, a partir da configuração de uma linguagem (linguagens.ts). Classes: 'k' palavra-chave, 's' texto, 'c' comentário,
// 'n' número, 't' tipo, '' o resto. Comentários e textos de várias linhas continuam na linha seguinte.

export type Classe = '' | 'k' | 's' | 'c' | 'n' | 't';
export type Pedaco = readonly [Classe, string];

export interface Texto {
  abre: string; fecha: string;
  /** Caractere que protege o seguinte (\" no C, `" no PowerShell). */
  escape?: string;
  /** A aspa repetida é uma aspa dentro do texto ('It''s' no Pascal e no SQL). */
  dobra?: boolean;
  multilinha?: boolean;
}
/** Um pedaço especial que começa em `i`: a classe e o tamanho. */
export type Especial = (linha: string, i: number, noInicio: boolean) => readonly [Classe, number] | null;

export interface Config {
  semCaixa?: boolean;
  linha?: readonly string[];
  blocos?: readonly (readonly [string, string])[];
  textos?: readonly Texto[];
  chaves?: string;
  tipos?: string;
  /** Palavra com esta forma é um tipo (TPedido no Delphi, Pedido no C#). */
  tipoPorForma?: RegExp;
  numero?: RegExp;
  palavra?: RegExp;
  especial?: Especial;
  /** Classe de um texto que termina em `fim` (as chaves do JSON são tipos). */
  classeDoTexto?: (linha: string, fim: number) => Classe;
}

type Estado = { fim: string; classe: Classe; escape?: string; dobra?: boolean } | null;
export type Colorir = (linhas: readonly string[]) => Pedaco[][];
export interface Linguagem { nome: string; colorir: Colorir }

const conjunto = (palavras = ''): ReadonlySet<string> => new Set(palavras.split(/\s+/).filter(Boolean));
const NUMERO_C = /0[xX][\da-fA-F_]+[uUlLnN]*|0[bB][01_]+[uUlLnN]*|(?:\d[\d_]*(?:\.\d[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?[fFdDmMlLuUnN]*/y;
const PALAVRA = /[A-Za-z_][\w]*/y;
const IDENT = /[\w$]/;

function acharFimTexto(l: string, j: number, t: { fecha: string; escape?: string; dobra?: boolean }): number {
  for (let k = j; k < l.length;) {
    if (t.escape && l[k] === t.escape) { k += 2; continue; }
    if (l.startsWith(t.fecha, k)) {
      if (t.dobra && l.startsWith(t.fecha, k + t.fecha.length)) { k += 2 * t.fecha.length; continue; }
      return k + t.fecha.length;
    }
    k++;
  }
  return -1;
}

/** Junta pedaços vizinhos da mesma classe. */
export function juntar(): { add(c: Classe, t: string): void; pedacos: Pedaco[] } {
  const pedacos: Pedaco[] = [];
  return {
    pedacos,
    add(c, t) {
      if (!t) return;
      const u = pedacos.at(-1);
      if (u && u[0] === c) pedacos[pedacos.length - 1] = [c, u[1] + t]; else pedacos.push([c, t]);
    },
  };
}

/** O que começa num lugar da linha: a classe, o tamanho e, se a linha acaba antes dele, o que continua na seguinte. */
type Achado = readonly [Classe, number, Estado?];

/** Onde acaba, na linha, o comentário ou o texto que vem da anterior; −1: passa dela inteira. */
function fimDoQueVem(l: string, e: NonNullable<Estado>): number {
  if (e.classe !== 'c') return acharFimTexto(l, 0, { fecha: e.fim, escape: e.escape, dobra: e.dobra });
  const f = l.indexOf(e.fim);
  return f < 0 ? -1 : f + e.fim.length;
}

export function motor(cfg: Config): Colorir {
  const chaves = conjunto(cfg.chaves);
  const tipos = conjunto(cfg.tipos);
  const caixa = (w: string): string => (cfg.semCaixa ? w.toLowerCase() : w);
  const numero = cfg.numero ?? NUMERO_C;
  const palavra = cfg.palavra ?? PALAVRA;
  const em = (l: string, i: number, s: string): boolean =>
    (cfg.semCaixa ? l.slice(i, i + s.length).toLowerCase() === s : l.startsWith(s, i));

  function comentario(l: string, i: number): Achado | null {
    for (const s of cfg.linha ?? []) if (em(l, i, s)) return ['c', l.length - i];
    for (const [a, b] of cfg.blocos ?? []) {
      if (!l.startsWith(a, i)) continue;
      const f = l.indexOf(b, i + a.length);
      return f < 0 ? ['c', l.length - i, { fim: b, classe: 'c' }] : ['c', f + b.length - i];
    }
    return null;
  }

  function texto(l: string, i: number): Achado | null {
    for (const t of cfg.textos ?? []) {
      if (!l.startsWith(t.abre, i)) continue;
      const f = acharFimTexto(l, i + t.abre.length, t);
      if (f >= 0) return [cfg.classeDoTexto?.(l, f) ?? 's', f - i];
      return ['s', l.length - i, t.multilinha ? { fim: t.fecha, classe: 's', escape: t.escape, dobra: t.dobra } : null];
    }
    return null;
  }

  const classeDaPalavra = (p: string): Classe => (chaves.has(caixa(p)) ? 'k' : tipos.has(caixa(p)) || cfg.tipoPorForma?.test(p) ? 't' : '');

  function linha(l: string, estado: Estado): { pedacos: Pedaco[]; estado: Estado } {
    const { add, pedacos } = juntar();
    let i = 0;
    if (estado) {
      const f = fimDoQueVem(l, estado);
      if (f < 0) { add(estado.classe, l); return { pedacos, estado }; }
      add(estado.classe, l.slice(0, f));
      i = f;
    }
    let noInicio = i === 0 || l.slice(0, i).trim() === '';
    while (i < l.length) {
      if (l[i] === ' ' || l[i] === '\t') {
        let j = i;
        while (j < l.length && (l[j] === ' ' || l[j] === '\t')) j++;
        add('', l.slice(i, j));
        i = j;
        continue;
      }
      const a: Achado | null = comentario(l, i) ?? cfg.especial?.(l, i, noInicio) ?? texto(l, i);
      noInicio = false;
      if (a) {
        add(a[0], l.slice(i, i + a[1]));
        if (a[2]) return { pedacos, estado: a[2] };
        i += a[1];
        continue;
      }
      if (i === 0 || !IDENT.test(l[i - 1]!)) {
        numero.lastIndex = i;
        const n = numero.exec(l);
        if (n && n[0]) { add('n', n[0]); i += n[0].length; continue; }
      }
      palavra.lastIndex = i;
      const p = palavra.exec(l)?.[0];
      if (p) add(classeDaPalavra(p), p); else add('', l[i]!);
      i += p ? p.length : 1;
    }
    return { pedacos, estado: null };
  }

  return (linhas) => {
    let estado: Estado = null;
    return linhas.map((l) => {
      const r = linha(l, estado);
      estado = r.estado;
      return r.pedacos;
    });
  };
}
