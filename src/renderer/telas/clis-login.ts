// Entrar e sair de uma conta, com o comando da própria IA: entrar abre uma aba de terminal; sair roda por trás, depois de confirmar.
import type { Projeto, TerminalReg } from '../../main/db.ts';
import type { Conta, IaDaTela } from '../../shared/contas.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { abertosNaConta, avisoDeEntrar, perguntaSair } from './clis-logica.ts';

export interface ContextoLogin {
  /** O projeto aberto, onde a aba do login entra; null: nenhum. */
  projetoAtivo(): number | null;
  projetos(): readonly Pick<Projeto, 'id'>[];
  /** A aba do login abriu: leva a ela. */
  aoAbrirTerminal(reg: TerminalReg): void;
}

/** As abas de login abertas por esta janela e a IA de cada uma: quando uma acaba, a situação das contas dela é lida de novo. */
const entrando = new Map<string, IaDaTela>();
/** A IA desta aba de login, que acabou; null: não é uma. */
export function loginQueAcabou(terminalId: string): IaDaTela | null {
  const ia = entrando.get(terminalId) ?? null;
  entrando.delete(terminalId);
  return ia;
}

export async function entrar(ctx: ContextoLogin, conta: Conta): Promise<void> {
  if (ctx.projetoAtivo() === null) { avisar('Para entrar numa conta, primeiro abra uma pasta ou escolha um projeto na barra lateral.'); return; }
  if (!(await confirmar({ ...avisoDeEntrar(conta.nome), sim: 'Entrar' }))) return;
  const projeto = ctx.projetoAtivo();
  if (projeto === null) return;
  let r;
  try { r = await window.api.terminais.criar(projeto, conta.ia, { entrar: conta.id }); } catch { r = { ok: false as const, erro: 'Não foi possível abrir a aba do login.' }; }
  if (!r.ok) { avisar(r.erro, 'erro'); return; }
  entrando.set(r.dados.id, conta.ia);
  ctx.aoAbrirTerminal(r.dados);
}

/** Em todos os projetos; null: não deu para conferir. */
async function terminaisAbertos(ctx: ContextoLogin, conta: Conta): Promise<number | null> {
  try {
    const listas = await Promise.all(ctx.projetos().map((p) => window.api.terminais.listar(p.id)));
    return abertosNaConta(conta, await Promise.all(listas.flat().map(async (t) => ({ ...t, estado: await window.api.terminais.estado(t.id) }))));
  } catch {
    return null;
  }
}

/** Pergunta antes. `aoComecar`: a pessoa confirmou. Devolve se saiu; a falha já foi avisada. */
export async function sair(ctx: ContextoLogin, conta: Conta, aoComecar: () => void): Promise<boolean> {
  if (!(await confirmar({ ...perguntaSair(conta, await terminaisAbertos(ctx, conta)), sim: 'Sair' }))) return false;
  aoComecar();
  let r;
  try { r = await window.api.contas.sair(conta.id); } catch { r = { ok: false as const, erro: 'Não deu para sair desta conta. Tente de novo.' }; }
  if (!r.ok) { avisar(r.erro, 'erro'); return false; }
  avisar(`Você saiu da conta "${conta.nome}".`);
  return true;
}
