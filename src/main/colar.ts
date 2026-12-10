import type { Resp } from '../shared/api.ts';

/** Só o que se usa da janela do Electron: os testes passam uma de mentira e nunca tocam na área de transferência. */
export interface JanelaColar { isDestroyed(): boolean; webContents: { paste(): void } }

/** Cola onde está o foco da página, como o "Colar" de um menu. A tela só pede com o foco num terminal que ainda roda. */
export function tratarColar(janela: JanelaColar | null, remetente: unknown, argumentos: unknown[]): Resp<null> {
  if (argumentos.length > 0) return { ok: false, erro: 'Pedido inválido.' };
  if (!janela || janela.isDestroyed() || janela.webContents !== remetente) return { ok: false, erro: 'Janela inválida.' };
  janela.webContents.paste();
  return { ok: true, dados: null };
}
