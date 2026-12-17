// O que as IAs respondem sobre a conta, lido sem confiar no formato: o que não se entende é "não deu para conferir", nunca um erro.
import { stripVTControlCharacters } from 'node:util';
import { ESFORCOS, ESFORCOS_SEM_SABER, modeloValido, type Conexao, type Esforco, type ModeloIa } from '../../shared/contas.ts';
import { limparNome } from '../../shared/nome-terminal.ts';
import type { FimCurto } from '../chat/filho.ts';

/** `org`: só para saber se duas contas são a mesma; não sai do main. */
export interface Lida { conexao: Conexao; email: string | null; plano: string | null; org: string | null }
const so = (conexao: Conexao): Lida => ({ conexao, email: null, plano: null, org: null });
export const DESCONHECIDA: Lida = so('desconhecida');
export const FALTA_ENTRAR: Lida = so('falta-entrar');

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texto = (v: unknown): string | null => (typeof v === 'string' ? limparNome(v)?.slice(0, 200) ?? null : null);

/** Onde acaba o que abre em `inicio`, contando chaves e colchetes fora dos textos; null: não fecha. */
function ondeFecha(saida: string, inicio: number): number | null {
  let abertos = 0;
  let emTexto = false;
  for (let i = inicio; i < saida.length; i++) {
    const c = saida[i];
    if (emTexto) {
      if (c === '\\') i++;
      else if (c === '"') emTexto = false;
    } else if (c === '"') emTexto = true;
    else if (c === '{' || c === '[') abertos++;
    else if ((c === '}' || c === ']') && --abertos === 0) return i + 1;
  }
  return null;
}

const TENTATIVAS = 20;
/**
 * O primeiro JSON que serve: a IA pode escrever avisos antes e depois dele, e códigos de cor ou a marca BOM em volta. Só no começo de uma
 * linha: numa resposta quebrada e enorme, tentar em cada chave prenderia o app.
 */
function acharJson<T>(bruta: string, ler: (v: unknown) => T | null): T | null {
  const saida = stripVTControlCharacters(bruta).replaceAll('\uFEFF', '');
  const inicios = /^[[{]/gm;
  for (let n = 0, m = inicios.exec(saida); m && n < TENTATIVAS; n++, m = inicios.exec(saida)) {
    const onde = ondeFecha(saida, m.index);
    if (onde === null) continue;
    try {
      const lido = ler(JSON.parse(saida.slice(m.index, onde)));
      if (lido !== null) return lido;
    } catch { /* ainda não é ele */ }
  }
  return null;
}

/** `claude auth status`: quem decide é loggedIn, e não o código de saída. */
export function situacaoDoClaude(r: FimCurto): Lida {
  if (r.cortado) return DESCONHECIDA;
  return acharJson(r.saida, (v): Lida | null => {
    if (!ehObjeto(v) || typeof v.loggedIn !== 'boolean') return null;
    return v.loggedIn ? { conexao: 'conectada', email: texto(v.email), plano: texto(v.planTier) ?? texto(v.subscriptionType), org: texto(v.orgId) } : FALTA_ENTRAR;
  }) ?? DESCONHECIDA;
}

/** `codex login status`: o código decide, e o 1 só vale com a frase, que pode vir em qualquer das saídas e depois de um aviso. */
export function situacaoDoCodex(r: FimCurto): Lida {
  if (r.codigo === 0) return so('conectada');
  return r.codigo === 1 && /not logged in/i.test(`${r.saida}\n${r.erro}`) ? FALTA_ENTRAR : DESCONHECIDA;
}

/** Os níveis que o app conhece, entre os que o modelo aceita. Sem a lista, não se sabe. */
function esforcosDe(niveis: unknown): readonly Esforco[] {
  if (!Array.isArray(niveis)) return ESFORCOS_SEM_SABER;
  const aceitos = new Set(niveis.map((n: unknown) => (ehObjeto(n) ? n.effort : null)));
  return ESFORCOS.filter((e) => aceitos.has(e));
}

/** `codex debug models`: os que o Codex mostra na lista dele. Vazio: não deu para ler. */
export function lerModelosDoCodex(r: FimCurto): ModeloIa[] {
  if (r.codigo !== 0) return [];
  return acharJson(r.saida, (v) => {
    const lista: unknown[] = Array.isArray(v) ? v : ehObjeto(v) && Array.isArray(v.models) ? v.models : [];
    const modelos = new Map<string, ModeloIa>();
    for (const m of lista) {
      if (!ehObjeto(m) || m.visibility !== 'list' || !modeloValido(m.slug) || modelos.has(m.slug)) continue;
      modelos.set(m.slug, { nome: m.slug, esforcos: esforcosDe(m.supported_reasoning_levels) });
    }
    return modelos.size ? [...modelos.values()] : null; // um aviso como "[1] …" também é uma lista
  }) ?? [];
}
