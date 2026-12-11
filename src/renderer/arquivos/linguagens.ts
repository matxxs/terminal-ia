// As linguagens que a aba de leitura colore: uma configuração para o motor (sintaxe-motor.ts) ou um colorido próprio
// (Markdown, XML/HTML), e uma linha na TABELA no fim do arquivo. Linguagem nova: uma configuração e uma linha na tabela, e
// um exemplo em test/sintaxe.test.ts.
import { juntar, type Colorir, type Config, type Especial, type Texto } from './sintaxe-motor.ts';

const C_COMENTARIOS = { linha: ['//'], blocos: [['/*', '*/']] } as const;
const ASPAS_C: Texto[] = [{ abre: '"', fecha: '"', escape: '\\' }, { abre: "'", fecha: "'", escape: '\\' }];
const FORMA_CLASSE = /^[A-Z](?=[\w]*[a-z])\w*$/;

const PASCAL_CHAVES = `and array as asm begin case class const constructor destructor dispinterface div do downto else end except exports
  file finalization finally for function goto if implementation in inherited initialization inline interface is label library mod
  nil not object of or out packed procedure program property raise record repeat resourcestring set shl shr then threadvar to try
  type unit until uses var while with xor private protected public published strict override virtual abstract overload reintroduce
  dynamic message static sealed final helper reference operator absolute assembler cdecl default deprecated export external forward
  implements index platform read readonly register safecall stdcall stored write writeonly varargs automated package requires
  contains on at true false`;
const PASCAL_TIPOS = `integer cardinal shortint smallint longint int64 uint64 byte word longword nativeint nativeuint boolean bytebool
  wordbool longbool char ansichar widechar string ansistring widestring unicodestring shortstring rawbytestring pchar pansichar
  pwidechar pointer real single double extended currency comp variant olevariant tdatetime tdate ttime`;
/** #13, #$0D: caracteres pelo código. */
const especialPascal: Especial = (l, i) => {
  const m = /#\$?[\da-fA-F]+/y;
  m.lastIndex = i;
  const r = l[i] === '#' ? m.exec(l) : null;
  return r ? ['s', r[0].length] : null;
};
const PASCAL: Config = {
  semCaixa: true, linha: ['//'], blocos: [['{', '}'], ['(*', '*)']], textos: [{ abre: "'", fecha: "'", dobra: true }],
  chaves: PASCAL_CHAVES, tipos: PASCAL_TIPOS, tipoPorForma: /^[TI][A-Z](?=\w*[a-z])\w*$/, numero: /\$[\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y,
  especial: especialPascal,
};
const DFM: Config = {
  semCaixa: true, textos: [{ abre: "'", fecha: "'", dobra: true }], chaves: 'object inherited inline end item true false',
  tipoPorForma: /^T[A-Z]\w*$/, numero: /\$[\da-fA-F]+|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y, especial: especialPascal,
};

const SQL: Config = {
  semCaixa: true, linha: ['--'], blocos: [['/*', '*/']], textos: [{ abre: "'", fecha: "'", dobra: true, multilinha: true }],
  chaves: `select from where and or not null is in exists between like as on join inner left right full outer cross union all
    distinct group by order having insert into values update set delete merge using when matched then else end case create
    replace alter drop table view index sequence trigger procedure function package body begin declare exception return returns
    loop for while if elsif exit commit rollback savepoint grant revoke primary key foreign references constraint unique check
    default cursor open fetch close type record raise with start connect prior asc desc limit offset top add column modify
    rename truncate execute immediate nocopy out bulk collect forall each row before after instead of language plpgsql true false`,
  tipos: `varchar varchar2 nvarchar nvarchar2 char nchar number integer int smallint bigint decimal numeric float real double
    precision date timestamp clob nclob blob boolean long raw rowid text serial bigserial bytea json jsonb uuid interval
    binary_integer pls_integer`,
  numero: /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y,
};

const JAVA: Config = {
  ...C_COMENTARIOS, textos: [{ abre: '"""', fecha: '"""', multilinha: true }, ...ASPAS_C], tipoPorForma: FORMA_CLASSE,
  chaves: `abstract assert break case catch class const continue default do else enum extends final finally for goto if
    implements import instanceof interface native new package private protected public return static strictfp super switch
    synchronized this throw throws transient try volatile while var record yield sealed permits non-sealed true false null`,
  tipos: 'boolean byte char double float int long short void String Object Integer Long Double Boolean',
};
const JS_CHAVES = `break case catch class const continue debugger default delete do else export extends finally for function if
  import in instanceof let new return super switch this throw try typeof var void while with yield async await of static get set
  from as true false null undefined`;
const JS_TEXTOS: Texto[] = [...ASPAS_C, { abre: '`', fecha: '`', escape: '\\', multilinha: true }];
const JAVASCRIPT: Config = { ...C_COMENTARIOS, textos: JS_TEXTOS, chaves: JS_CHAVES, tipoPorForma: FORMA_CLASSE };
const TYPESCRIPT: Config = {
  ...C_COMENTARIOS, textos: JS_TEXTOS, tipoPorForma: FORMA_CLASSE,
  chaves: `${JS_CHAVES} interface type enum implements namespace module declare abstract private protected public readonly
    keyof infer is satisfies asserts override`,
  tipos: 'string number boolean any unknown never object symbol bigint void',
};
const CSHARP: Config = {
  ...C_COMENTARIOS, tipoPorForma: FORMA_CLASSE,
  textos: [{ abre: '@"', fecha: '"', dobra: true, multilinha: true }, { abre: '$"', fecha: '"', escape: '\\' }, ...ASPAS_C],
  chaves: `abstract as base break case catch checked class const continue default delegate do else enum event explicit extern
    finally fixed for foreach goto if implicit in interface internal is lock namespace new operator out override params private
    protected public readonly ref return sealed sizeof stackalloc static struct switch this throw try typeof unchecked unsafe using
    virtual volatile while async await var get set init record yield where when nameof true false null`,
  tipos: 'bool byte sbyte char decimal double float int uint long ulong short ushort object string void dynamic',
};
const GO: Config = {
  ...C_COMENTARIOS, textos: [{ abre: '`', fecha: '`', multilinha: true }, ...ASPAS_C],
  chaves: `break case chan const continue default defer else fallthrough for func go goto if import interface map package range
    return select struct switch type var true false nil iota`,
  tipos: `bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32
    uint64 uintptr any`,
};
const PYTHON: Config = {
  linha: ['#'], tipoPorForma: FORMA_CLASSE,
  textos: [
    { abre: '"""', fecha: '"""', escape: '\\', multilinha: true }, { abre: "'''", fecha: "'''", escape: '\\', multilinha: true }, ...ASPAS_C,
  ],
  chaves: `and as assert async await break class continue def del elif else except finally for from global if import in is
    lambda nonlocal not or pass raise return try while with yield match case True False None`,
  tipos: 'int float str bool list dict set tuple bytes bytearray object complex frozenset',
  especial: (l, i, noInicio) => (noInicio && l[i] === '@' ? ['t', (/@[\w.]+/y.exec(l.slice(i)) ?? ['@'])[0].length] : null),
};
const JSON_: Config = {
  ...C_COMENTARIOS, textos: [{ abre: '"', fecha: '"', escape: '\\' }], chaves: 'true false null', numero: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y,
  classeDoTexto: (l, fim) => (/^\s*:/.test(l.slice(fim)) ? 't' : 's'),
};
const CSS: Config = {
  blocos: [['/*', '*/']], textos: ASPAS_C, chaves: '!important',
  numero: /#[\da-fA-F]{3,8}\b|-?(?:\d+\.?\d*|\.\d+)(?:px|em|rem|%|vh|vw|vmin|vmax|ch|ex|fr|s|ms|deg|turn|dpi|dppx)?/y,
  palavra: /[A-Za-z_-][\w-]*/y,
  especial: (l, i, noInicio) => {
    if (l[i] === '@') return ['k', (/@[\w-]+/y.exec(l.slice(i)) ?? ['@'])[0].length];
    if (l[i] === '!' && l.startsWith('!important', i)) return ['k', 10];
    // propriedade: "nome:" no começo de uma linha de declaração (termina em ";", sem "{")
    if (noInicio && !l.includes('{')) {
      const m = /--?[\w-]+(?=\s*:)|[A-Za-z][\w-]*(?=\s*:[^:])/y;
      m.lastIndex = i;
      const r = m.exec(l);
      if (r) return ['t', r[0].length];
    }
    return null;
  },
};
const YAML: Config = {
  textos: [{ abre: '"', fecha: '"', escape: '\\' }, { abre: "'", fecha: "'", dobra: true }],
  chaves: 'true false null yes no on off', numero: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y,
  especial: (l, i, noInicio) => {
    if (l[i] === '#' && (i === 0 || l[i - 1] === ' ' || l[i - 1] === '\t')) return ['c', l.length - i];
    if (noInicio && (l.startsWith('---', i) || l.startsWith('...', i)) && l.slice(i + 3).trim() === '') return ['k', 3];
    if (noInicio && l[i] === '-' && (l[i + 1] === ' ' || i + 1 === l.length)) return ['', 1];
    if (noInicio || /^\s*(?:-\s+)+$/.test(l.slice(0, i))) { // a chave, também depois do "- " de um item de lista
      const m = /[^\s#'"{}[\],&*!|>%@`][^:#]*?(?=\s*:(?:\s|$))/y;
      m.lastIndex = i;
      const r = m.exec(l);
      if (r) return ['t', r[0].length];
    }
    if ((l[i] === '&' || l[i] === '*') && /[\w]/.test(l[i + 1] ?? '')) return ['k', (/[&*][\w-]+/y.exec(l.slice(i)) ?? [''])[0].length];
    return null;
  },
};
const POWERSHELL: Config = {
  semCaixa: true, linha: ['#'], blocos: [['<#', '#>']],
  textos: [
    { abre: '@"', fecha: '"@', multilinha: true }, { abre: "@'", fecha: "'@", multilinha: true },
    { abre: '"', fecha: '"', escape: '`', multilinha: true }, { abre: "'", fecha: "'", dobra: true, multilinha: true },
  ],
  chaves: `if else elseif foreach for while do until switch function param return begin process end try catch finally throw trap
    break continue exit filter in class enum using data dynamicparam workflow parallel sequence inlinescript true false null`,
  palavra: /[A-Za-z_][\w]*(?:-[A-Za-z]\w*)?/y,
  especial: (l, i) => {
    if (l[i] === '$') return ['t', (/\$(?:\{[^}]*\}|[\w:?^$]+)/y.exec(l.slice(i)) ?? ['$'])[0].length];
    if (l[i] === '-') {
      const m = /-(?:eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|contains|notcontains|in|notin|and|or|not|xor|is|isnot|as|replace|split|join|f)\b/iy;
      m.lastIndex = i;
      const r = m.exec(l);
      if (r) return ['k', r[0].length];
    }
    return null;
  },
};
const BAT: Config = {
  semCaixa: true, textos: [{ abre: '"', fecha: '"' }], numero: /\d+/y,
  chaves: `echo set if else goto call for in do exist not defined errorlevel setlocal endlocal enabledelayedexpansion
    enableextensions shift pause exit start cd chdir pushd popd equ neq lss leq gtr geq nul off on cls title type copy move del
    md mkdir rd rmdir ren`,
  especial: (l, i, noInicio) => {
    if (noInicio) {
      if (/@?rem(?:\s|$)/iy.test(l.slice(i)) || l.startsWith('::', i)) return ['c', l.length - i];
      if (l[i] === ':' && /\w/.test(l[i + 1] ?? '')) return ['k', l.length - i];
    }
    if (l[i] === '%' || l[i] === '!') {
      const r = /%%~?[\w]|%~[\w]*\d|%[\w:~,=-]+%|![\w:~,=-]+!/y.exec(l.slice(i));
      if (r) return ['t', r[0].length];
    }
    return null;
  },
};

// Markdown: títulos, citações, blocos e trechos de código.
const markdown: Colorir = (linhas) => {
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
type EstadoXml = 'texto' | 'marca' | 'comentario' | 'cdata' | { aspa: string };
const xml: Colorir = (linhas) => {
  let e: EstadoXml = 'texto';
  return linhas.map((l) => {
    const { add, pedacos } = juntar();
    let i = 0;
    while (i < l.length) {
      if (e === 'comentario' || e === 'cdata') {
        const fim = e === 'comentario' ? '-->' : ']]>';
        const f = l.indexOf(fim, i);
        if (f < 0) { add(e === 'comentario' ? 'c' : 's', l.slice(i)); break; }
        add(e === 'comentario' ? 'c' : 's', l.slice(i, f + 3));
        i = f + 3;
        e = 'texto';
        continue;
      }
      if (typeof e === 'object') {
        const f = l.indexOf(e.aspa, i);
        if (f < 0) { add('s', l.slice(i)); break; }
        add('s', l.slice(i, f + 1));
        i = f + 1;
        e = 'marca';
        continue;
      }
      if (e === 'marca') {
        const ch = l[i]!;
        if (ch === '>' || l.startsWith('/>', i) || l.startsWith('?>', i)) { const n = ch === '>' ? 1 : 2; add('k', l.slice(i, i + n)); i += n; e = 'texto'; continue; }
        if (ch === '"' || ch === "'") { e = { aspa: ch }; add('s', ch); i++; continue; }
        const nome = /[^\s=>/"'?]+/y;
        nome.lastIndex = i;
        const r = nome.exec(l);
        if (r) { add('t', r[0]); i += r[0].length; continue; }
        add('', ch);
        i++;
        continue;
      }
      if (l.startsWith('<!--', i)) { e = 'comentario'; add('c', '<!--'); i += 4; continue; }
      if (l.startsWith('<![CDATA[', i)) { e = 'cdata'; add('s', '<![CDATA['); i += 9; continue; }
      const abre = /<[/!?]?[A-Za-z_][\w:.-]*/y;
      abre.lastIndex = i;
      const m = l[i] === '<' ? abre.exec(l) : null;
      if (m) { add('k', m[0]); i += m[0].length; e = 'marca'; continue; }
      const ent = /&(?:#\d+|#x[\da-fA-F]+|\w+);/y;
      ent.lastIndex = i;
      const n = l[i] === '&' ? ent.exec(l) : null;
      if (n) { add('n', n[0]); i += n[0].length; continue; }
      const j = l.slice(i + 1).search(/[<&]/);
      const fim = j < 0 ? l.length : i + 1 + j;
      add('', l.slice(i, fim));
      i = fim;
    }
    return pedacos;
  });
};

// ---------- outras linguagens: cada uma é uma entrada de configuração ----------
const C_CPP: Config = {
  ...C_COMENTARIOS, textos: ASPAS_C, tipoPorForma: FORMA_CLASSE,
  chaves: `auto break case catch class const constexpr continue default delete do else enum explicit extern for friend goto if
    inline mutable namespace new noexcept operator private protected public register return sizeof static static_cast struct
    switch template this throw try typedef typename union using virtual volatile while nullptr true false NULL override final`,
  tipos: `void bool char short int long float double signed unsigned size_t int8_t int16_t int32_t int64_t uint8_t uint16_t
    uint32_t uint64_t wchar_t std string vector`,
  // diretivas do pré-processador: #include, #define…
  especial: (l, i, noInicio) => (noInicio && l[i] === '#' ? ['k', (/#\s*\w+/y.exec(l.slice(i)) ?? ['#'])[0].length] : null),
};
const KOTLIN: Config = {
  ...C_COMENTARIOS, textos: [{ abre: '"""', fecha: '"""', multilinha: true }, ...ASPAS_C], tipoPorForma: FORMA_CLASSE,
  chaves: `as break class continue do else false for fun if in interface is null object package return super this throw true try
    typealias val var when while by catch constructor init finally get set import data sealed enum open override private
    protected public internal abstract companion lateinit suspend inline operator`,
  tipos: 'Int Long Short Byte Double Float Boolean Char String Unit Any Nothing List Map Set Array',
};
const RUST: Config = {
  ...C_COMENTARIOS, textos: [{ abre: '"', fecha: '"', escape: '\\', multilinha: true }], tipoPorForma: FORMA_CLASSE,
  chaves: `as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub
    ref return self Self static struct super trait true type unsafe use where while`,
  tipos: 'i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box',
  especial: (l, i) => {
    if (l[i] !== "'") return null;
    const c = /'(?:\\.[^']*|[^\\'])'/y.exec(l.slice(i)); // 'a', '\n'
    if (c) return ['s', c[0].length];
    const v = /'[A-Za-z_]\w*/y.exec(l.slice(i)); // tempo de vida: 'a
    return v ? ['t', v[0].length] : null;
  },
};
const PHP: Config = {
  semCaixa: true, linha: ['//', '#'], blocos: [['/*', '*/']],
  textos: ASPAS_C.map((t) => ({ ...t, multilinha: true })), tipoPorForma: FORMA_CLASSE,
  chaves: `abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty
    enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global goto if
    implements include include_once instanceof insteadof interface isset list match namespace new or print private protected
    public readonly require require_once return static switch throw trait try unset use var while xor yield true false null`,
  tipos: 'int float bool string void mixed object iterable never self parent',
  especial: (l, i) => {
    if (l[i] === '$') return ['t', (/\$\w*/y.exec(l.slice(i)) ?? ['$'])[0].length];
    if (l.startsWith('<?php', i)) return ['k', 5];
    if (l.startsWith('?>', i)) return ['k', 2];
    return null;
  },
};
const RUBY: Config = {
  linha: ['#'], blocos: [['=begin', '=end']], textos: ASPAS_C.map((t) => ({ ...t, multilinha: true })), tipoPorForma: FORMA_CLASSE,
  chaves: `alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo
    rescue retry return self super then true undef unless until when while yield require attr_accessor attr_reader private`,
  especial: (l, i) => {
    if (l[i] === '@') return ['t', (/@@?\w*/y.exec(l.slice(i)) ?? ['@'])[0].length];
    if (l[i] === ':' && /[A-Za-z_]/.test(l[i + 1] ?? '') && l[i - 1] !== ':') return ['n', (/:\w+[?!]?/y.exec(l.slice(i)) ?? [':'])[0].length];
    return null;
  },
};
const DART: Config = {
  ...C_COMENTARIOS, tipoPorForma: FORMA_CLASSE,
  textos: [{ abre: "'''", fecha: "'''", multilinha: true }, { abre: '"""', fecha: '"""', multilinha: true }, ...ASPAS_C],
  chaves: `abstract as assert async await break case catch class const continue default do dynamic else enum export extends
    extension external factory false final finally for get if implements import in is late library mixin new null on operator
    part required rethrow return set show static super switch sync this throw true try typedef var while with yield`,
  tipos: 'int double num bool String void List Map Set Future Stream Object',
};
const SWIFT: Config = {
  ...C_COMENTARIOS, tipoPorForma: FORMA_CLASSE,
  textos: [{ abre: '"""', fecha: '"""', multilinha: true }, { abre: '"', fecha: '"', escape: '\\' }],
  chaves: `associatedtype break case catch class continue default defer deinit do else enum extension fallthrough false fileprivate
    for func guard if import in init inout internal is let nil open operator private protocol public repeat rethrows return self
    Self static struct subscript super switch throw throws true try typealias var where while async await some any`,
  tipos: 'Int Double Float Bool String Character Array Dictionary Set Optional Void',
};
/** `#` comenta só no começo de uma palavra (o `#` de "a#b" não). */
const comentarioPorCerquilha: Especial = (l, i) => (l[i] === '#' && (i === 0 || /\s/.test(l[i - 1]!)) ? ['c', l.length - i] : null);
const SHELL: Config = {
  textos: [{ abre: '"', fecha: '"', escape: '\\', multilinha: true }, { abre: "'", fecha: "'", multilinha: true }],
  chaves: `if then else elif fi case esac for select while until do done in function return break continue exit export local
    readonly declare set unset shift source alias echo printf read cd test true false`,
  numero: /\d+\b/y,
  especial: (l, i, noInicio) => {
    if (l[i] === '$') return ['t', (/\$(?:\{[^}]*\}|\w+|[#?@*!$0-9-])?/y.exec(l.slice(i)) ?? ['$'])[0].length];
    return comentarioPorCerquilha(l, i, noInicio);
  },
};
/** INI, .cfg, .conf, .properties, .env e TOML: [seção], chave = valor e comentários de linha. */
const INI: Config = {
  semCaixa: true, textos: [{ abre: '"""', fecha: '"""', multilinha: true }, { abre: '"', fecha: '"', escape: '\\' }, { abre: "'", fecha: "'" }],
  chaves: 'true false yes no on off null', numero: /-?\d+(?:\.\d+)?\b/y,
  especial: (l, i, noInicio) => {
    if (noInicio && /[;#!]/.test(l[i]!)) return ['c', l.length - i];
    if (noInicio && l[i] === '[') return ['k', (/\[\[?[^\]]*\]?\]?/y.exec(l.slice(i)) ?? ['['])[0].length];
    if (noInicio) {
      const r = /(?:export\s+)?[^\s=:[][^=:]*?(?=\s*[=:])/y.exec(l.slice(i));
      if (r) return ['t', r[0].length];
    }
    return l[i] === '#' && /\s/.test(l[i - 1] ?? '') ? ['c', l.length - i] : null; // comentário no fim da linha (TOML)
  },
};
const DOCKERFILE: Config = {
  semCaixa: true, textos: [{ abre: '"', fecha: '"', escape: '\\' }, { abre: "'", fecha: "'" }], numero: /\d+\b/y,
  chaves: `from run cmd label expose env add copy entrypoint volume user workdir arg onbuild stopsignal healthcheck shell maintainer as`,
  especial: (l, i, noInicio) => {
    if (noInicio && l[i] === '#') return ['c', l.length - i];
    if (l[i] === '$') return ['t', (/\$(?:\{[^}]*\}|\w+)?/y.exec(l.slice(i)) ?? ['$'])[0].length];
    return null;
  },
};
const MAKEFILE: Config = {
  textos: [{ abre: '"', fecha: '"', escape: '\\' }, { abre: "'", fecha: "'" }], numero: /\d+\b/y,
  chaves: 'ifeq ifneq ifdef ifndef else endif include define endef export override unexport vpath',
  especial: (l, i, noInicio) => {
    if (l[i] === '#') return ['c', l.length - i];
    if (l[i] === '$') return ['t', (/\$(?:\([^)]*\)|\{[^}]*\}|.)?/y.exec(l.slice(i)) ?? ['$'])[0].length];
    if (noInicio && i === 0) { // alvo: "build: dep"
      const r = /[\w./%-]+(?=\s*::?(?!=))/y.exec(l);
      if (r) return ['k', r[0].length];
    }
    return null;
  },
};

// ---------- a tabela: nome, como colorir, extensões, nomes de arquivo e programas do #! ----------
export interface Entrada { nome: string; cfg: Config | Colorir; extensoes: string; nomes?: string; interpretes?: string }
export const TABELA: readonly Entrada[] = [
  { nome: 'Pascal', cfg: PASCAL, extensoes: 'pas dpr dpk inc lpr pp' },
  { nome: 'Formulário Delphi', cfg: DFM, extensoes: 'dfm fmx lfm' },
  { nome: 'SQL', cfg: SQL, extensoes: 'sql pks pkb prc fnc trg ddl' },
  { nome: 'Java', cfg: JAVA, extensoes: 'java' },
  { nome: 'TypeScript', cfg: TYPESCRIPT, extensoes: 'ts tsx mts cts', interpretes: 'ts-node tsx deno bun' },
  { nome: 'JavaScript', cfg: JAVASCRIPT, extensoes: 'js jsx mjs cjs', interpretes: 'node nodejs' },
  { nome: 'Python', cfg: PYTHON, extensoes: 'py pyw pyi', interpretes: 'python' },
  { nome: 'C#', cfg: CSHARP, extensoes: 'cs csx' },
  { nome: 'Go', cfg: GO, extensoes: 'go' },
  { nome: 'C', cfg: C_CPP, extensoes: 'c h' },
  { nome: 'C++', cfg: C_CPP, extensoes: 'cpp cc cxx hpp hh hxx ino' },
  { nome: 'Kotlin', cfg: KOTLIN, extensoes: 'kt kts' },
  { nome: 'Rust', cfg: RUST, extensoes: 'rs' },
  { nome: 'PHP', cfg: PHP, extensoes: 'php phtml', interpretes: 'php' },
  { nome: 'Ruby', cfg: RUBY, extensoes: 'rb rake gemspec', nomes: 'gemfile rakefile', interpretes: 'ruby' },
  { nome: 'Dart', cfg: DART, extensoes: 'dart' },
  { nome: 'Swift', cfg: SWIFT, extensoes: 'swift' },
  { nome: 'JSON', cfg: JSON_, extensoes: 'json jsonc json5 webmanifest' },
  { nome: 'XML', cfg: xml, extensoes: `xml xsd xsl xslt xaml csproj vbproj fsproj dproj groupproj props targets config resx svg plist
    manifest nuspec wsdl` },
  { nome: 'HTML', cfg: xml, extensoes: 'html htm xhtml vue svelte razor cshtml' },
  { nome: 'CSS', cfg: CSS, extensoes: 'css scss less' },
  { nome: 'Markdown', cfg: markdown, extensoes: 'md markdown' },
  { nome: 'YAML', cfg: YAML, extensoes: 'yml yaml' },
  { nome: 'PowerShell', cfg: POWERSHELL, extensoes: 'ps1 psm1 psd1', interpretes: 'pwsh powershell' },
  { nome: 'Lote do Windows', cfg: BAT, extensoes: 'bat cmd' },
  { nome: 'Shell', cfg: SHELL, extensoes: 'sh bash zsh ksh', nomes: '.bashrc .bash_profile .profile .zshrc', interpretes: 'sh bash zsh ksh dash ash' },
  { nome: 'Configuração', cfg: INI, extensoes: 'ini cfg conf properties toml env editorconfig gitconfig', nomes: '.env' },
  { nome: 'Dockerfile', cfg: DOCKERFILE, extensoes: 'dockerfile', nomes: 'dockerfile containerfile' },
  { nome: 'Makefile', cfg: MAKEFILE, extensoes: 'mk mak', nomes: 'makefile gnumakefile' },
];
