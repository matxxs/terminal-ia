// O que as IAs respondem sobre a conta, lido sem confiar no formato: o que não se entende é "não deu para conferir", nunca um erro.
import { stripVTControlCharacters } from 'node:util';
import { modeloValido, type Conexao } from '../../shared/contas.ts';
import { limparNome } from '../../shared/nome-terminal.ts';
import type { FimCurto } from '../chat/filho.ts';

/** `org`: só para saber se duas contas são a mesma; não sai do main. */
export interface Lida { conexao: Conexao; email: string | null; plano: string | null; org: string | null }
const so = (conexao: Conexao): Lida => ({ conexao, email: null, plano: null, org: null });
export const DESCONHECIDA: Lida = so('desconhecida');
export const FALTA_ENTRAR: Lida = so('falta-entrar');

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texto = (v: unknown): string | null => (typeof v === 'string' ? limparNome(v)?.slice(0, 200) ?? null : null);

const TENTATIVAS = 20;
/**
 * O primeiro JSON que serve e vai até o fim do texto: a IA pode escrever avisos antes dele, e códigos de cor ou a marca BOM em volta.
 * Só no começo de uma linha: numa resposta quebrada e enorme, tentar em cada chave prenderia o app.
 */
function acharJson<T>(bruta: string, ler: (v: unknown) => T | null): T | null {
  const saida = stripVTControlCharacters(bruta).replaceAll('\uFEFF', '');
  const inicios = /^[[{]/gm;
  for (let n = 0, m = inicios.exec(saida); m && n < TENTATIVAS; n++, m = inicios.exec(saida)) {
    try {
      const lido = ler(JSON.parse(saida.slice(m.index)));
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

/** `codex debug models`: os que o Codex mostra na lista dele. Vazio: não deu para ler. */
export function lerModelosDoCodex(r: FimCurto): string[] {
  if (r.codigo !== 0) return [];
  const lista = acharJson(r.saida, (v) => (Array.isArray(v) ? v as unknown[] : ehObjeto(v) && Array.isArray(v.models) ? v.models as unknown[] : null)) ?? [];
  return [...new Set(lista.flatMap((m) => (ehObjeto(m) && m.visibility === 'list' && modeloValido(m.slug) ? [m.slug] : [])))];
}
