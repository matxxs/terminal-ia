import type { Resp } from '../../shared/api.ts';
import type { EstadoSubagentes } from '../../shared/eventos.ts';

export interface FonteEstado { estado(): EstadoSubagentes }

/** Canal subagentes:estado. Sem argumentos: nenhum caminho ou id vem do renderer. */
export function responderEstadoSubagentes(fonte: FonteEstado | null, args: unknown[]): Resp<EstadoSubagentes> {
  if (args.length > 0) return { ok: false, erro: 'Pedido inválido.' };
  if (!fonte) return { ok: true, dados: { disponivel: false, motivo: 'Painéis de subagente não iniciados.', ativos: [] } };
  try {
    return { ok: true, dados: fonte.estado() };
  } catch {
    return { ok: false, erro: 'Não foi possível ler os subagentes.' };
  }
}
