import { TEMAS, achados, validarTema } from '../../shared/temas.ts';
import type { Tema } from '../../shared/temas.ts';

export type ModoFiltro = 'todos' | 'escuros' | 'claros' | 'importados';
export const LIMITE_IMPORTACAO = 64 * 1024;
export const ID_PADRAO = 'grafite';
export const LIMITE_TEMAS_IMPORTADOS = 50;
export const LIMITE_AUTOR = 80;

const CORES = [
  'fundo', 'painel', 'principal', 'borda', 'bordaCampo', 'texto', 'suave',
  'acento', 'acentoTexto', 'sobreAcento', 'verde', 'amarelo', 'vermelho',
] as const;

export function normalizarBusca(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function filtrarTemas(temas: Tema[], importados: ReadonlySet<string>, modo: ModoFiltro, busca: string): Tema[] {
  const termo = normalizarBusca(busca);
  return temas.filter((t) => {
    if (modo === 'escuros' && !t.escuro) return false;
    if (modo === 'claros' && t.escuro) return false;
    if (modo === 'importados' && !importados.has(t.id)) return false;
    return termo === '' || normalizarBusca(t.nome).includes(termo);
  });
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
  if (existentes.filter((t) => !TEMAS.some((b) => b.id === t.id)).length >= LIMITE_TEMAS_IMPORTADOS) {
    return { ok: false, erros: [`Você já tem ${LIMITE_TEMAS_IMPORTADOS} temas importados. Remova algum antes de importar outro.`] };
  }
  const erros: string[] = [];
  if (typeof o.id !== 'string' || !/^[a-z0-9-]{2,32}$/.test(o.id)) {
    erros.push('Campo "id" inválido: use de 2 a 32 caracteres entre letras minúsculas, números e hífen.');
  }
  if (typeof o.nome !== 'string' || o.nome.trim().length < 1 || o.nome.length > 40) {
    erros.push('Campo "nome" inválido: use de 1 a 40 caracteres.');
  }
  if (typeof o.autor !== 'string') erros.push('Campo "autor" ausente ou inválido: deve ser um texto.');
  else if (o.autor.length > LIMITE_AUTOR) erros.push(`Campo "autor" muito longo: use no máximo ${LIMITE_AUTOR} caracteres.`);
  if (typeof o.escuro !== 'boolean') erros.push('Campo "escuro" ausente ou inválido: use true ou false.');
  for (const k of CORES) {
    const v = o[k];
    if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) erros.push(`Cor "${k}" ausente ou inválida: use o formato #rrggbb.`);
  }
  if (erros.length > 0) return { ok: false, erros };

  const r = validarTema(o);
  if (!r.ok) {
    // Só o contraste chega aqui; lista cada falha em vez de só a primeira.
    const parcial = { ...o, ...Object.fromEntries(CORES.map((k) => [k, (o[k] as string).toLowerCase()])) } as unknown as Tema;
    const falhas = achados(parcial);
    return { ok: false, erros: falhas.length > 0 ? falhas.map((f) => `Contraste insuficiente em ${f.replace(/\./g, ',')}`) : [r.erro] };
  }
  if (existentes.some((t) => t.id === r.tema.id)) {
    return { ok: false, erros: [`Já existe um tema com o id "${r.tema.id}". Troque o id no arquivo e importe de novo.`] };
  }
  return { ok: true, tema: r.tema };
}

/** Resolve o tema salvo por id; id desconhecido ou valor inválido cai no grafite. */
export function escolherTemaAtivo(id: unknown, todos: readonly Tema[]): Tema {
  const achado = typeof id === 'string' ? todos.find((t) => t.id === id) : undefined;
  return achado ?? todos.find((t) => t.id === ID_PADRAO) ?? TEMAS[0]!;
}

export function serializarImportados(temas: readonly Tema[]): Tema[] {
  return temas.map((t) => ({ ...t }));
}

/** Relê a lista salva (array, ou texto JSON de um array), revalidando cada tema; descarta o que falhar. */
export function desserializarImportados(bruto: unknown): { temas: Tema[]; descartados: number } {
  let lista: unknown = bruto;
  if (typeof lista === 'string') { try { lista = JSON.parse(lista); } catch { return { temas: [], descartados: 0 }; } }
  if (!Array.isArray(lista)) return { temas: [], descartados: 0 };
  const temas: Tema[] = [];
  let descartados = 0;
  for (const item of lista) {
    const r = validarTema(item);
    if (!r.ok || TEMAS.some((t) => t.id === r.tema.id) || temas.some((t) => t.id === r.tema.id)) { descartados++; continue; }
    temas.push(r.tema);
  }
  return { temas, descartados };
}

export interface ResultadoRemocao { removido: boolean; grafiteAplicado: boolean; temaGravado: boolean }

/**
 * Ordem segura da remoção: primeiro a lista; só depois, se o removido era o ativo, o id do tema.
 * Se a lista não grava, nada muda. Se o id não grava depois, o id guardado vira desconhecido
 * e o app já cai no grafite ao iniciar, então a interface aplica o grafite mesmo assim.
 */
export async function executarRemocao(
  eraAtivo: boolean,
  salvar: (chave: string, valor: unknown) => Promise<boolean>,
  restantes: readonly Tema[],
): Promise<ResultadoRemocao> {
  if (!(await salvar('temas.importados', serializarImportados(restantes)))) {
    return { removido: false, grafiteAplicado: false, temaGravado: false };
  }
  if (!eraAtivo) return { removido: true, grafiteAplicado: false, temaGravado: true };
  const temaGravado = await salvar('tema', ID_PADRAO);
  return { removido: true, grafiteAplicado: true, temaGravado };
}
