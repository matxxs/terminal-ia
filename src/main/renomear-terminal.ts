import type { Resp } from '../shared/api.ts';
import { ROTULO_CLI, nomeAutomatico, sanitizarNomeTerminal } from '../shared/nome-terminal.ts';
import type { Banco, TerminalReg } from './db.ts';

/** Canal terminal:renomear. Tudo vem do renderer: o id e a CLI são conferidos e o nome, limpo e limitado aqui. */
export function tratarRenomear(banco: Pick<Banco, 'obterTerminal' | 'renomearTerminal'>, id: unknown, nome: unknown): Resp<TerminalReg> {
  if (typeof id !== 'string' || !id) return { ok: false, erro: 'Terminal inválido.' };
  const tipo = banco.obterTerminal(id)?.tipo;
  if (tipo && nomeAutomatico(tipo)) {
    return { ok: false, erro: `O nome do terminal do ${ROTULO_CLI[tipo]} vem da própria conversa e não pode ser digitado.` };
  }
  const n = sanitizarNomeTerminal(nome);
  if (!n.ok) return n;
  const reg = banco.renomearTerminal(id, n.nome);
  return reg ? { ok: true, dados: reg } : { ok: false, erro: 'Terminal não encontrado.' };
}
