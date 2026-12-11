// Lógica pura (sem DOM) da biblioteca de temas: busca, filtros, contraste, importação e leitura dos guardados.
import { CORES_TEMA, ID_PADRAO, TEMAS, achados, misturar, razaoContraste, validarTema } from '../../shared/temas.ts';
import type { Tema } from '../../shared/temas.ts';
import { temTextoVisivel } from '../../shared/nome.ts';
import { coresDoTema } from '../componentes/xterm-tema.ts';
import { derivar } from '../tema-derivado.ts';

/** Tema importado de um arquivo ou, com `proprio`, criado no editor do app. Ficam na mesma lista guardada. */
export type TemaPessoal = Tema & { proprio?: true };

export type ModoFiltro = 'todos' | 'escuros' | 'claros';
export const LIMITE_IMPORTACAO = 64 * 1024;
export { ID_PADRAO };
export const LIMITE_TEMAS_PESSOAIS = 50;
export const AVISO_LIMITE = `Você já tem ${LIMITE_TEMAS_PESSOAIS} temas importados ou criados. Remova algum antes de incluir outro.`;
export const LIMITE_AUTOR = 80;
const TAMANHO_ID = 32;

const embutido = (id: string): boolean => TEMAS.some((t) => t.id === id);

export function normalizarBusca(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** Filtra por modo e por nome ou autor. */
export function filtrarTemas<T extends Tema>(temas: readonly T[], modo: ModoFiltro, busca: string): T[] {
  const termo = normalizarBusca(busca);
  return temas.filter((t) => {
    if (modo === 'escuros' && !t.escuro) return false;
    if (modo === 'claros' && t.escuro) return false;
    return termo === '' || normalizarBusca(t.nome).includes(termo) || normalizarBusca(t.autor).includes(termo);
  });
}

export type NivelContraste = 'AAA' | 'AA' | 'baixo';
export function nivelContraste(razao: number): NivelContraste {
  return razao >= 7 ? 'AAA' : razao >= 4.5 ? 'AA' : 'baixo';
}

/** Uma casa, com vírgula e sem arredondar para cima: 6,99 não pode aparecer como "7,0:1 · AA". */
export function formatarRazao(razao: number): string {
  return `${(Math.floor(razao * 10 + 1e-9) / 10).toFixed(1).replace('.', ',')}:1`;
}

/** Contraste do texto no pior caso: a menor razão entre as três superfícies que recebem texto. */
export function razaoDoTexto(t: Tema): number {
  return Math.min(...[t.fundo, t.painel, t.principal].map((s) => razaoContraste(t.texto, s)));
}

export function textoContraste(t: Tema): string {
  const razao = razaoDoTexto(t);
  return `Contraste do texto ${formatarRazao(razao)} · ${nivelContraste(razao)}`;
}

/** O começo da linha do autor: origem (só dos pessoais) e autor, quando há um nome para mostrar. */
export function origemEAutor(autor: string, origem?: string): string {
  return `${origem ? `${origem} · ` : ''}${temTextoVisivel(autor) ? `por ${autor} · ` : ''}`;
}

/** Os 6 pontos de cor de um tema, na ordem em que aparecem. */
export const PONTOS = ['acento', 'verde', 'vermelho', 'amarelo', 'azul', 'magenta'] as const;

/**
 * Variáveis das miniaturas e dos pontos de cor: as 13 cores do tema, as que o app calcula e as 6 dos pontos, que são
 * as do terminal. Na miniatura do cartão, como no desenho, o corpo fica um degrau à frente da barra lateral: nos
 * escuros, corpo e terminal são principal e fundo; nos claros, painel e principal.
 */
export function variaveisDaPrevia(t: Tema): Record<`--t-${string}`, string> {
  const d = derivar(t);
  const pontos = coresDoTema(t);
  return {
    ...Object.fromEntries(CORES_TEMA.map((c) => [`--t-${c}`, t[c]])),
    ...Object.fromEntries(PONTOS.map((c) => [`--t-ponto-${c}`, pontos[c]])),
    '--t-lateral': d['--lateral'], '--t-lateral-ativo': d['--lateral-ativo'], '--t-tenue': d['--tenue'],
    '--t-barra': misturar(d['--lateral'], t.bordaCampo, 0.6), // itens da barra lateral na miniatura, medidos no desenho
    '--t-previa-corpo': t.escuro ? t.principal : t.painel, '--t-previa-terminal': t.escuro ? t.fundo : t.principal,
  };
}

/** Id ainda não usado a partir de `base`: ela mesma ou com -2, -3… sem passar do tamanho aceito. */
export function idLivre(base: string, usados: ReadonlySet<string>): string {
  const cortar = (n: number): string => base.slice(0, n).replace(/-+$/, '');
  let id = cortar(TAMANHO_ID);
  for (let n = 2; usados.has(id); n++) id = `${cortar(TAMANHO_ID - `-${n}`.length)}-${n}`;
  return id;
}

export type ResultadoImportacao = { ok: true; tema: Tema } | { ok: false; erros: string[] };

/** Valida o texto de um arquivo de tema e devolve TODOS os problemas encontrados, em português. */
export function interpretarImportacao(texto: string, existentes: readonly Tema[]): ResultadoImportacao {
  if (new TextEncoder().encode(texto).length > LIMITE_IMPORTACAO) {
    return { ok: false, erros: ['O arquivo passa de 64 KB. Um arquivo de tema é bem menor que isso.'] };
  }
  let json: unknown;
  try { json = JSON.parse(texto); } catch { return { ok: false, erros: ['O arquivo não é um JSON válido.'] }; }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, erros: ['O JSON do tema deve ser um objeto com os campos do tema.'] };
  }
  const o = json as Record<string, unknown>;
  if (existentes.filter((t) => !embutido(t.id)).length >= LIMITE_TEMAS_PESSOAIS) return { ok: false, erros: [AVISO_LIMITE] };
  const erros: string[] = [];
  if (typeof o.id !== 'string' || !/^[a-z0-9-]{2,32}$/.test(o.id)) {
    erros.push('Campo "id" inválido: use de 2 a 32 caracteres entre letras minúsculas, números e hífen.');
  }
  if (typeof o.nome !== 'string' || !temTextoVisivel(o.nome) || o.nome.length > 40) {
    erros.push('Campo "nome" inválido: use de 1 a 40 caracteres.');
  }
  if (typeof o.autor !== 'string') erros.push('Campo "autor" ausente ou inválido: deve ser um texto.');
  else if (o.autor.length > LIMITE_AUTOR) erros.push(`Campo "autor" muito longo: use no máximo ${LIMITE_AUTOR} caracteres.`);
  if (typeof o.escuro !== 'boolean') erros.push('Campo "escuro" ausente ou inválido: use true ou false.');
  for (const k of CORES_TEMA) {
    const v = o[k];
    if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) erros.push(`Cor "${k}" ausente ou inválida: use o formato #rrggbb.`);
  }
  if (erros.length > 0) return { ok: false, erros };

  const r = validarTema(o);
  if (!r.ok) {
    // Só o contraste chega aqui; lista cada falha em vez de só a primeira.
    const parcial = { ...o, ...Object.fromEntries(CORES_TEMA.map((k) => [k, (o[k] as string).toLowerCase()])) } as unknown as Tema;
    const falhas = achados(parcial);
    return { ok: false, erros: falhas.length > 0 ? falhas.map((f) => `Contraste insuficiente em ${f.replace(/\./g, ',')}`) : [r.erro] };
  }
  if (existentes.some((t) => t.id === r.tema.id)) {
    return { ok: false, erros: [`Já existe um tema com o id "${r.tema.id}". Troque o id no arquivo e importe de novo.`] };
  }
  return { ok: true, tema: r.tema };
}

/** Resolve o tema salvo por id; sem id salvo, id desconhecido ou valor inválido cai no padrão (Clássico). */
export function escolherTemaAtivo(id: unknown, todos: readonly Tema[]): Tema {
  const achado = typeof id === 'string' ? todos.find((t) => t.id === id) : undefined;
  return achado ?? todos.find((t) => t.id === ID_PADRAO) ?? TEMAS[0]!;
}

export interface PessoaisLidos {
  temas: TemaPessoal[];
  descartados: number;
  /** Id de antes → id novo: temas importados com um id que, numa versão depois, passou a vir no app. */
  renomeados: ReadonlyMap<string, string>;
}

/** Relê a lista salva (array, ou texto JSON de um array), revalidando cada tema; descarta o que falhar. */
export function desserializarPessoais(bruto: unknown): PessoaisLidos {
  let lista: unknown = bruto;
  if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch { lista = null; } }
  const temas: TemaPessoal[] = [];
  const renomeados = new Map<string, string>();
  if (!Array.isArray(lista)) return { temas, descartados: 0, renomeados };
  const validos: TemaPessoal[] = [];
  for (const item of lista) {
    const r = validarTema(item);
    if (!r.ok || validos.some((t) => t.id === r.tema.id)) continue;
    validos.push((item as TemaPessoal).proprio === true ? { ...r.tema, proprio: true } : r.tema);
  }
  const usados = new Set([...TEMAS, ...validos].map((t) => t.id));
  for (const t of validos) {
    if (!embutido(t.id)) { temas.push(t); continue; }
    const id = idLivre(t.id, usados);
    usados.add(id);
    renomeados.set(t.id, id);
    temas.push({ ...t, id });
  }
  return { temas, descartados: lista.length - temas.length, renomeados };
}
