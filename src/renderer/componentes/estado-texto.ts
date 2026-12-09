import type { EstadoTerminal } from '../../shared/eventos.ts';

const TEXTOS: Record<EstadoTerminal, string> = {
  ocupado: 'Trabalhando',
  ocioso: 'Aguardando',
  pergunta: 'Precisa da sua resposta',
  encerrado: 'Encerrado',
  indisponivel: 'Indisponível',
};

/** Texto visível do status: o status nunca é só cor. */
export function textoDoEstado(e: EstadoTerminal): string {
  return TEXTOS[e];
}

/** Antes do primeiro evento de estado (terminal recém-criado ou janela reaberta). */
export const TEXTO_SEM_ESTADO = 'Sem status ainda';
