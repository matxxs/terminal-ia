// As cores de Markdown e de XML/HTML, que o motor (sintaxe-motor.ts) não lê: neles o texto comum é o resto, e as marcas são a
// exceção.
import { juntar, type Classe, type Colorir } from './sintaxe-motor.ts';

// Markdown: títulos, citações, blocos e trechos de código.
export const markdown: Colorir = (linhas) => {
  let cerca: string | null = null;
  return linhas.map((l) => {
    const { add, pedacos } = juntar();
    const inicio = /^\s*(```+|~~~+)/.exec(l);
    if (cerca !== null) {
      add('s', l);
      if (inicio && inicio[1]!.startsWith(cerca)) cerca = null;
      return pedacos;
    }
    if (inicio) { cerca = inicio[1]!; add('s', l); return pedacos; }
    if (/^\s{0,3}#{1,6}(\s|$)/.test(l)) { add('k', l); return pedacos; }
    if (/^\s{0,3}>/.test(l)) { add('c', l); return pedacos; }
    const lista = /^(\s*)([-*+]|\d+[.)])(\s)/.exec(l);
    let i = 0;
    if (lista) { add('', lista[1]!); add('n', lista[2]!); i = lista[0].length - 1; }
    while (i < l.length) {
      const j = l.indexOf('`', i);
      if (j < 0) { add('', l.slice(i)); break; }
      add('', l.slice(i, j));
      const f = l.indexOf('`', j + 1);
      if (f < 0) { add('', l.slice(j)); break; }
      add('s', l.slice(j, f + 1));
      i = f + 1;
    }
    return pedacos;
  });
};

// XML e HTML: nomes das marcas, atributos, valores, comentários e entidades. Uma marca pode continuar na linha seguinte.
/** O que só acaba em `fim`: comentário, CDATA e valor de atributo. */
interface AteOFim { fim: string; classe: Classe; depois: 'texto' | 'marca' }
const COMENTARIO: AteOFim = { fim: '-->', classe: 'c', depois: 'texto' };
const CDATA: AteOFim = { fim: ']]>', classe: 's', depois: 'texto' };

/** O que `re` (com a marca y) acha bem em `i`. */
function achado(re: RegExp, l: string, i: number): string | undefined {
  re.lastIndex = i;
  return re.exec(l)?.[0];
}

export const xml: Colorir = (linhas) => {
  let e: 'texto' | 'marca' | AteOFim = 'texto';
  return linhas.map((l) => {
    const { add, pedacos } = juntar();
    let i = 0;
    while (i < l.length) {
      if (typeof e === 'object') {
        const f = l.indexOf(e.fim, i);
        if (f < 0) { add(e.classe, l.slice(i)); break; }
        add(e.classe, l.slice(i, f + e.fim.length));
        i = f + e.fim.length;
        e = e.depois;
        continue;
      }
      if (e === 'marca') {
        const ch = l[i]!;
        if (ch === '>' || l.startsWith('/>', i) || l.startsWith('?>', i)) { const n = ch === '>' ? 1 : 2; add('k', l.slice(i, i + n)); i += n; e = 'texto'; continue; }
        if (ch === '"' || ch === "'") { e = { fim: ch, classe: 's', depois: 'marca' }; add('s', ch); i++; continue; }
        const nome = achado(/[^\s=>/"'?]+/y, l, i);
        add(nome ? 't' : '', nome ?? ch);
        i += nome ? nome.length : 1;
        continue;
      }
      if (l.startsWith('<!--', i)) { e = COMENTARIO; add('c', '<!--'); i += 4; continue; }
      if (l.startsWith('<![CDATA[', i)) { e = CDATA; add('s', '<![CDATA['); i += 9; continue; }
      const abre = l[i] === '<' ? achado(/<[/!?]?[A-Za-z_][\w:.-]*/y, l, i) : undefined;
      if (abre) { add('k', abre); i += abre.length; e = 'marca'; continue; }
      const entidade = l[i] === '&' ? achado(/&(?:#\d+|#x[\da-fA-F]+|\w+);/y, l, i) : undefined;
      if (entidade) { add('n', entidade); i += entidade.length; continue; }
      const j = l.slice(i + 1).search(/[<&]/);
      const fim = j < 0 ? l.length : i + 1 + j;
      add('', l.slice(i, fim));
      i = fim;
    }
    return pedacos;
  });
};
