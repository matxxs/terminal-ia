// Lógica pura (sem DOM) dos terminais agrupados por CLI na barra lateral: testada em test/lateral-grupos.test.ts.
import type { TerminalReg } from '../../main/db.ts';
import { TIPOS_CLI, type EstadoTerminal, type TipoCli } from '../../shared/eventos.ts';
import { ROTULO_CLI, partesTitulo } from '../../shared/nome-terminal.ts';
import { textoTerminais } from './lateral-estado.ts';

export interface ItemGrupo { id: string; numero: string | null; nome: string; estado: EstadoTerminal | null }
export interface GrupoTerminais { tipo: TipoCli; rotulo: string; itens: ItemGrupo[] }

/** Um grupo por CLI que tem terminal no projeto, na ordem fixa das CLIs; itens na ordem de criação. */
export function agruparTerminais(terminais: TerminalReg[], estadoDe: (id: string) => EstadoTerminal | null): GrupoTerminais[] {
  const ordenados = [...terminais].sort((a, b) => a.criadoEm - b.criadoEm); // estável: empate mantém a ordem do banco
  return TIPOS_CLI.map((tipo) => ({
    tipo,
    rotulo: ROTULO_CLI[tipo],
    itens: ordenados.filter((t) => t.tipo === tipo).map((t) => ({ id: t.id, ...partesTitulo(t), estado: estadoDe(t.id) })),
  })).filter((g) => g.itens.length > 0);
}

/** "Claude Code, 2 terminais": nome acessível do grupo (na barra recolhida, também a dica). */
export function rotuloGrupo(rotulo: string, n: number): string {
  return `${rotulo}, ${textoTerminais(n)}`;
}

/** Grupo aberto ou fechado vale para a sessão, por projeto e CLI. */
export function chaveGrupo(projetoId: number, tipo: TipoCli): string {
  return `${projetoId}:${tipo}`;
}
