import type { Resp } from '../shared/api.ts';
import type { Banco } from './db.ts';
import type { GerenciadorPty } from './pty-manager.ts';

/** Só o que se usa da janela do Electron: quem pede precisa ser a página dela. */
export interface JanelaRemover { isDestroyed(): boolean; webContents: unknown }

/**
 * Canal projeto:remover: tira a pasta do app (o cascade do banco leva os terminais e as abas salvas); arquivo nenhum é
 * tocado. Os terminais só fecham depois que o banco apagou: se apagar falhar, a pessoa vê o erro com tudo ainda rodando.
 */
export function tratarRemoverProjeto(
  banco: Pick<Banco, 'listarTerminais' | 'removerProjeto'>, pty: Pick<GerenciadorPty, 'fechar'>,
  janela: JanelaRemover | null, remetente: unknown, id: unknown,
): Resp<null> {
  if (!janela || janela.isDestroyed() || janela.webContents !== remetente) return { ok: false, erro: 'Janela inválida.' };
  if (typeof id !== 'number' || !Number.isInteger(id)) return { ok: false, erro: 'Projeto inválido.' };
  const terminais = banco.listarTerminais(id);
  banco.removerProjeto(id);
  for (const t of terminais) {
    try { pty.fechar(t.id); } catch { /* a pasta já saiu do banco: um terminal que não fecha não desfaz isso nem segura os outros */ }
  }
  return { ok: true, dados: null };
}
