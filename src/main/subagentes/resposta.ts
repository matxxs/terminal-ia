import type { Resp } from '../../shared/api.ts';
import { ID_AGENTE, ID_TERMINAL, type EstadoSubagentes } from '../../shared/eventos.ts';

export interface FonteEstado { estado(): EstadoSubagentes }
export interface FonteDispensar { dispensar(terminalId: string, agentId: string): void }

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

/** Canal subagentes:dispensar. Os ids só servem para achar um subagente em andamento; nenhum caminho sai deles. */
export function dispensarSubagente(fonte: FonteDispensar | null, args: unknown[]): Resp<null> {
  const [terminalId, agentId] = args;
  if (args.length !== 2 || typeof terminalId !== 'string' || !ID_TERMINAL.test(terminalId) || typeof agentId !== 'string' || !ID_AGENTE.test(agentId)) {
    return { ok: false, erro: 'Pedido inválido.' };
  }
  try {
    fonte?.dispensar(terminalId, agentId);
    return { ok: true, dados: null };
  } catch {
    return { ok: false, erro: 'Não foi possível fechar o painel.' };
  }
}
