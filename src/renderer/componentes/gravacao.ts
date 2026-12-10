// Lógica pura (sem DOM) de um modal que grava: Esc fecha o modal na hora, mas não desfaz uma gravação já
// enviada. O resultado só sai depois que ela termina, para a tela não ficar diferente do banco.
export interface ResultadoGravacao<T> { valor: T; /** O modal fechou (Esc) com a gravação em andamento. */ fechouAntes: boolean }

export function criarGravacao<T>() {
  let emAndamento: Promise<void> | null = null;
  let gravado: { valor: T } | null = null;
  return {
    /** Roda a gravação; a falha é relançada para quem chamou avisar. */
    async gravar(fn: () => Promise<T>): Promise<void> {
      const p = fn().then((valor) => { gravado = { valor }; });
      emAndamento = p.catch(() => {}).then(() => { emAndamento = null; });
      await p;
    },
    /** Depois que o modal fecha: o valor gravado, ou null se desistiu antes de gravar ou se falhou. */
    async resultado(fechou: Promise<void>): Promise<ResultadoGravacao<T> | null> {
      await fechou;
      const fechouAntes = gravado === null && emAndamento !== null;
      if (emAndamento) await emAndamento;
      const g = gravado as { valor: T } | null;
      return g ? { valor: g.valor, fechouAntes } : null;
    },
  };
}

/**
 * Uma gravação por vez (clique duplo, Enter repetido, outro botão da mesma tela). Com uma em andamento, o pedido
 * novo é ignorado e a promessa devolvida é a da que está rodando.
 */
export function umPorVez(): (fn: () => Promise<void>) => Promise<void> {
  let atual: Promise<void> | null = null;
  return (fn) => {
    atual ??= fn().finally(() => { atual = null; });
    return atual;
  };
}
