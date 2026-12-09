// Lógica pura (sem DOM) do clique em um botão de ação do modal: roda a ação, espera se for
// assíncrona, reporta erro e fecha SÓ a instância capturada, e só se ela ainda for a aberta.
export async function executarAcao(
  aoClicar: () => void | Promise<void>,
  fecharInstancia: () => void,
  aindaAberta: () => boolean,
  aoErro: (texto: string) => void,
  pendente: (ativo: boolean) => void = () => {},
): Promise<void> {
  pendente(true);
  try {
    await aoClicar();
  } catch (e) {
    aoErro(e instanceof Error ? e.message : String(e));
  } finally {
    pendente(false);
    if (aindaAberta()) fecharInstancia();
  }
}
