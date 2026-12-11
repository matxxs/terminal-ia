// Estado dos temas (em uso, instalados, pessoais) e as operações que o gravam. Sem DOM.
// Regra de todas: o estado devolvido é sempre o que ficou gravado, também quando uma gravação falha.
import { TEMAS } from '../../shared/temas.ts';
import type { Tema } from '../../shared/temas.ts';
import { ID_PADRAO, desserializarPessoais, escolherTemaAtivo, type TemaPessoal } from './aparencia-logica.ts';

export const CHAVE_INSTALADOS = 'temas.instalados';
const CHAVE_ATIVO = 'tema';
const CHAVE_PESSOAIS = 'temas.importados';
/** Vêm instalados e não podem ser removidos: o padrão (Clássico) e os dois de antes dele. */
const FIXOS: readonly string[] = [ID_PADRAO, 'grafite', 'claro'];

export interface EstadoTemas {
  ativoId: string;
  /** Ids dos temas embutidos instalados. */
  instalados: readonly string[];
  /** Importados de arquivo e criados no app. */
  pessoais: readonly TemaPessoal[];
}

/** Grava uma chave de config; false se não gravou (nunca lança). */
export type Salvar = (chave: string, valor: unknown) => Promise<boolean>;
export interface Resultado { ok: boolean; estado: EstadoTemas }

const embutido = (id: string): boolean => TEMAS.some((t) => t.id === id);

/** Lê a lista guardada. Sem ela (primeiro uso ou versão anterior), valem os fixos e o tema em uso. */
export function lerInstalados(bruto: unknown, ativoId: string): string[] {
  const guardados = Array.isArray(bruto) ? bruto.filter((id): id is string => typeof id === 'string') : [];
  return [...new Set([...FIXOS, ...guardados, ativoId])].filter(embutido);
}

export const todosOsTemas = (e: EstadoTemas): TemaPessoal[] => [...TEMAS, ...e.pessoais];
export const temasInstalados = (e: EstadoTemas): TemaPessoal[] => [...TEMAS.filter((t) => e.instalados.includes(t.id)), ...e.pessoais];
export const temaAtivo = (e: EstadoTemas): Tema => escolherTemaAtivo(e.ativoId, todosOsTemas(e));

export type AcaoTema = 'em-uso' | 'aplicar' | 'baixar';
export function acaoDoTema(e: EstadoTemas, id: string): AcaoTema {
  if (id === e.ativoId) return 'em-uso';
  return embutido(id) && !e.instalados.includes(id) ? 'baixar' : 'aplicar';
}

export const podeRemover = (id: string): boolean => !FIXOS.includes(id);

/** Lê tudo na abertura do app e grava o que precisou de acerto. Falha ao gravar não impede abrir. */
export async function carregarTemas(
  obter: (chave: string, padrao: unknown) => Promise<unknown>, salvar: Salvar,
): Promise<{ estado: EstadoTemas; descartados: number }> {
  const lidos = desserializarPessoais(await obter(CHAVE_PESSOAIS, []));
  const salvo = await obter(CHAVE_ATIVO, ID_PADRAO);
  const novoId = typeof salvo === 'string' ? lidos.renomeados.get(salvo) : undefined;
  const ativoId = escolherTemaAtivo(novoId ?? salvo, [...TEMAS, ...lidos.temas]).id;
  // O id em uso vai antes da lista: com a lista já renomeada, o id antigo apontaria para o embutido de mesmo id.
  const idGravado = novoId === undefined || await salvar(CHAVE_ATIVO, novoId);
  if (idGravado && (lidos.descartados > 0 || lidos.renomeados.size > 0)) await salvar(CHAVE_PESSOAIS, lidos.temas);
  const bruto = await obter(CHAVE_INSTALADOS, null);
  const instalados = lerInstalados(bruto, ativoId);
  // Gravada já na primeira vez: senão, ao trocar de tema, o que estava em uso deixaria de contar como instalado.
  if (JSON.stringify(bruto) !== JSON.stringify(instalados)) await salvar(CHAVE_INSTALADOS, instalados);
  return { estado: { ativoId, instalados, pessoais: lidos.temas }, descartados: lidos.descartados };
}

/** Os 13 temas vêm no app: baixar só o põe em Instalados. */
export async function baixar(e: EstadoTemas, id: string, salvar: Salvar): Promise<Resultado> {
  const instalados = lerInstalados([...e.instalados, id], e.ativoId);
  return await salvar(CHAVE_INSTALADOS, instalados) ? { ok: true, estado: { ...e, instalados } } : { ok: false, estado: e };
}

export async function aplicar(e: EstadoTemas, id: string, salvar: Salvar): Promise<Resultado> {
  return await salvar(CHAVE_ATIVO, id) ? { ok: true, estado: { ...e, ativoId: id } } : { ok: false, estado: e };
}

/**
 * Remove um embutido de Instalados ou apaga um pessoal. Se ele está em uso, primeiro grava a volta ao padrão (Clássico):
 * se isso falhar, nada muda; se a remoção falhar depois, o app fica no padrão e o tema continua instalado.
 */
export async function remover(e: EstadoTemas, id: string, salvar: Salvar): Promise<Resultado> {
  if (!podeRemover(id)) return { ok: false, estado: e };
  let estado = e;
  if (id === e.ativoId) {
    const volta = await aplicar(e, ID_PADRAO, salvar);
    if (!volta.ok) return volta;
    estado = volta.estado;
  }
  if (embutido(id)) {
    const instalados = estado.instalados.filter((x) => x !== id);
    return await salvar(CHAVE_INSTALADOS, instalados) ? { ok: true, estado: { ...estado, instalados } } : { ok: false, estado };
  }
  const pessoais = estado.pessoais.filter((t) => t.id !== id);
  return await salvar(CHAVE_PESSOAIS, pessoais) ? { ok: true, estado: { ...estado, pessoais } } : { ok: false, estado };
}

/** Inclui um tema importado ou criado; com o id de um que já existe, troca no lugar (edição). */
export async function guardarPessoal(e: EstadoTemas, tema: TemaPessoal, salvar: Salvar): Promise<Resultado> {
  const existe = e.pessoais.some((t) => t.id === tema.id);
  const pessoais = existe ? e.pessoais.map((t) => (t.id === tema.id ? tema : t)) : [...e.pessoais, tema];
  return await salvar(CHAVE_PESSOAIS, pessoais) ? { ok: true, estado: { ...e, pessoais } } : { ok: false, estado: e };
}
