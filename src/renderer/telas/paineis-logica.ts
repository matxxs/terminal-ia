// Lógica pura (sem DOM) dos painéis por CLI da tela de terminais: testada em test/paineis-logica.test.ts.
import type { TerminalReg } from '../../main/db.ts';
import { TIPOS_CLI, type EstadoTerminal, type TipoCli } from '../../shared/eventos.ts';
import { ROTULO_CLI, partesTitulo, tituloCompleto } from '../../shared/nome-terminal.ts';
import { TEXTO_SEM_ESTADO, textoDoEstado } from '../componentes/estado-texto.ts';
import { textoTerminais } from '../componentes/lateral-estado.ts';
import { proximoFoco } from './terminais-logica.ts';

export interface TerminalNoPainel {
  id: string;
  /** null só em título gravado sem número. */
  numero: string | null;
  /** Nome da conversa ou digitado; null se só há o nome da CLI, que já está no título do painel. */
  nome: string | null;
  /** Nome completo ("Claude Code #2 - Corrigir login"): rótulos, leitor de tela, dicas, avisos e perguntas. */
  titulo: string;
  estado: EstadoTerminal | null;
}

export interface ModeloPainel {
  tipo: TipoCli;
  rotulo: string;
  /** Na ordem de criação. */
  itens: TerminalNoPainel[];
  vista: TerminalNoPainel;
  /** Terminais fora da vista que precisam de resposta. */
  pedindo: number;
}

/**
 * Um painel por CLI com terminal no projeto, na ordem fixa das CLIs. À vista fica o `lembrado` daquela CLI,
 * se ainda existe; senão o criado por último.
 */
export function modeloPaineis(
  regs: TerminalReg[],
  estadoDe: (id: string) => EstadoTerminal | null,
  lembrado: (tipo: TipoCli) => string | undefined,
): ModeloPainel[] {
  const ordenados = [...regs].sort((a, b) => a.criadoEm - b.criadoEm); // estável: empate mantém a ordem do banco
  return TIPOS_CLI.flatMap((tipo) => {
    const doTipo = ordenados.filter((t) => t.tipo === tipo);
    const itens = doTipo.map((t): TerminalNoPainel =>
      ({ id: t.id, ...partesTitulo(t), titulo: tituloCompleto(t, doTipo.length > 1), estado: estadoDe(t.id) }));
    const id = lembrado(tipo);
    const vista = itens.find((i) => i.id === id) ?? itens.at(-1);
    if (!vista) return [];
    const pedindo = itens.filter((i) => i !== vista && i.estado === 'pergunta').length;
    return [{ tipo, rotulo: ROTULO_CLI[tipo], itens, vista, pedindo }];
  });
}

/** Chave do que vale na sessão por projeto e CLI: o terminal à vista e a fila de terminais aberta ou fechada. */
export function chavePainel(projetoId: number, tipo: TipoCli): string {
  return `${projetoId}:${tipo}`;
}

/** Nome acessível do título com 2 ou mais terminais: "Claude Code, 2 terminais, 1 precisa da sua resposta". */
export function rotuloDoTitulo(rotulo: string, total: number, pedindo: number): string {
  const base = `${rotulo}, ${textoTerminais(total)}`;
  return pedindo === 0 ? base : `${base}, ${pedindo} ${pedindo === 1 ? 'precisa' : 'precisam'} da sua resposta`;
}

/** "Claude Code #2 - Corrigir login, Aguardando": nome acessível e dica na fila, onde o status é só um ponto. */
export function rotuloNaFila(t: TerminalNoPainel): string {
  return `${t.titulo}, ${t.estado ? textoDoEstado(t.estado) : TEXTO_SEM_ESTADO}`;
}

/** Terminal à vista depois de fechar `fechado`: se era ele, o seguinte, senão o anterior (null: era o último). */
export function vistaAposFechar(ids: string[], vista: string, fechado: string): string | null {
  return vista === fechado ? proximoFoco(ids, fechado) : vista;
}

/**
 * Ordem do painel na grade e na faixa de recolhidos. Filho da grade que não é painel de CLI vem como -1:
 * fica onde foi posto, logo depois do painel a que pertence.
 */
export function ordemDoPainel(chave: string | undefined): number {
  return (TIPOS_CLI as (string | undefined)[]).indexOf(chave);
}

/** Item da fila com o foco depois que ela mudou: o mesmo, senão o seguinte que ficou, senão o anterior. */
export function focoNaFila(antes: string[], depois: string[], focado: string): string | null {
  const i = antes.indexOf(focado);
  const ficou = (id: string): boolean => depois.includes(id);
  return antes.slice(i).find(ficou) ?? antes.slice(0, i).findLast(ficou) ?? null;
}

/** Espaço deixado ao lado do item trazido à vista: o vizinho aparece e mostra que há mais. */
const FOLGA = 22;

/** Rolagem da fila que deixa o item inteiro à vista, mexendo o mínimo; item maior que a fila mostra o começo. */
export function rolagemDaFila(fila: { rolagem: number; largura: number }, item: { inicio: number; fim: number }): number {
  const folga = Math.max(0, Math.min(FOLGA, (fila.largura - (item.fim - item.inicio)) / 2));
  if (item.inicio - folga < fila.rolagem) return Math.max(0, item.inicio - folga);
  if (item.fim + folga > fila.rolagem + fila.largura) return Math.min(item.inicio, item.fim + folga - fila.largura);
  return fila.rolagem;
}

/** Há terminais escondidos antes ou depois do trecho à vista da fila (1px de folga: a rolagem é fracionária). */
export function restoDaFila(fila: { rolagem: number; largura: number; total: number }): { antes: boolean; depois: boolean } {
  return { antes: fila.rolagem > 1, depois: fila.rolagem + fila.largura < fila.total - 1 };
}
