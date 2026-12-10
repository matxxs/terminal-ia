import type { Resp } from '../shared/api.ts';
import { sanitizarNomeTerminal } from '../shared/nome-terminal.ts';
import type { Banco, TerminalReg } from './db.ts';

/** Canal terminal:renomear. Tudo vem do renderer: o id é conferido e o nome, limpo e limitado aqui. */
export function tratarRenomear(banco: Pick<Banco, 'renomearTerminal'>, id: unknown, nome: unknown): Resp<TerminalReg> {
  if (typeof id !== 'string' || !id) return { ok: false, erro: 'Terminal inválido.' };
  const n = sanitizarNomeTerminal(nome);
  if (!n.ok) return n;
  const reg = banco.renomearTerminal(id, n.nome);
  return reg ? { ok: true, dados: reg } : { ok: false, erro: 'Terminal não encontrado.' };
}
