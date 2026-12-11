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

export function motor(cfg: Config): Colorir {
  const chaves = conjunto(cfg.chaves);
  const tipos = conjunto(cfg.tipos);
  const caixa = (w: string): string => (cfg.semCaixa ? w.toLowerCase() : w);
  const numero = cfg.numero ?? NUMERO_C;
  const palavra = cfg.palavra ?? PALAVRA;
  const em = (l: string, i: number, s: string): boolean =>
    (cfg.semCaixa ? l.slice(i, i + s.length).toLowerCase() === s : l.startsWith(s, i));

  function linha(l: string, estado: Estado): { pedacos: Pedaco[]; estado: Estado } {
    const { add, pedacos } = juntar();
    let i = 0;
    if (estado) {
      const f = estado.classe === 'c'
        ? (l.indexOf(estado.fim) < 0 ? -1 : l.indexOf(estado.fim) + estado.fim.length)
        : acharFimTexto(l, 0, { fecha: estado.fim, escape: estado.escape, dobra: estado.dobra });
      if (f < 0) { add(estado.classe, l); return { pedacos, estado }; }
      add(estado.classe, l.slice(0, f));
      i = f;
    }
    let noInicio = i === 0 || l.slice(0, i).trim() === '';
    fora: while (i < l.length) {
      const ch = l[i]!;
      if (ch === ' ' || ch === '\t') {
        let j = i;
        while (j < l.length && (l[j] === ' ' || l[j] === '\t')) j++;
        add('', l.slice(i, j));
        i = j;
        continue;
      }
      for (const s of cfg.linha ?? []) {
        if (em(l, i, s)) { add('c', l.slice(i)); return { pedacos, estado: null }; }
      }
      for (const [a, b] of cfg.blocos ?? []) {
        if (!l.startsWith(a, i)) continue;
        const f = l.indexOf(b, i + a.length);
        if (f < 0) { add('c', l.slice(i)); return { pedacos, estado: { fim: b, classe: 'c' } }; }
        add('c', l.slice(i, f + b.length));
        i = f + b.length;
        noInicio = false;
        continue fora;
      }
      const esp = cfg.especial?.(l, i, noInicio);
      if (esp) {
        add(esp[0], l.slice(i, i + esp[1]));
        i += esp[1];
        noInicio = false;
        continue;
      }
      for (const t of cfg.textos ?? []) {
        if (!l.startsWith(t.abre, i)) continue;
        const f = acharFimTexto(l, i + t.abre.length, t);
        if (f < 0) {
          add('s', l.slice(i));
          return { pedacos, estado: t.multilinha ? { fim: t.fecha, classe: 's', escape: t.escape, dobra: t.dobra } : null };
        }
        add(cfg.classeDoTexto?.(l, f) ?? 's', l.slice(i, f));
        i = f;
        noInicio = false;
        continue fora;
      }
      if (i === 0 || !IDENT.test(l[i - 1]!)) {
        numero.lastIndex = i;
        const n = numero.exec(l);
        if (n && n[0]) { add('n', n[0]); i += n[0].length; noInicio = false; continue; }
      }
      palavra.lastIndex = i;
      const w = palavra.exec(l);
      if (w && w[0]) {
        const p = w[0];
        const c = chaves.has(caixa(p)) ? 'k' : tipos.has(caixa(p)) || cfg.tipoPorForma?.test(p) ? 't' : '';
        add(c, p);
        i += p.length;
        noInicio = false;
        continue;
      }
      add('', ch);
      i++;
      noInicio = false;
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
