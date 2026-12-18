// Lógica pura (sem DOM) da barra de abas e das contagens do rodapé: testada em test/abas-logica.test.ts.
import type { TerminalReg } from '../../main/db.ts';
import type { EstadoTerminal, TipoCli } from '../../shared/eventos.ts';
import { textoDaAba, tituloCompleto, type TextoAba } from '../../shared/nome-terminal.ts';
import { TEXTO_SEM_ESTADO, textoDoEstado } from '../componentes/estado-texto.ts';
import { textoTerminais } from '../componentes/lateral-estado.ts';

/** A conversa da IA da aba ao reabrir o app: sem processo ainda, voltando, ou não voltou. null: nada disso. */
export type Retomada = 'pausada' | 'retomando' | 'falhou' | null;

export interface Aba {
  id: string;
  tipo: TipoCli;
  texto: TextoAba;
  /** Nome completo ("Claude Code - Corrigir login"): dica, leitor de tela, avisos e perguntas. */
  titulo: string;
  estado: EstadoTerminal | null;
  retomada: Retomada;
  /** O nome da conta, ao lado do nome da aba e no rótulo; null: a IA tem uma conta só (ou nenhuma). */
  conta: string | null;
  /** Na grade, a pessoa recolheu o terminal (botão Recolher da faixa): a aba mostra o traço do Recolher e o rótulo diz "recolhido". */
  recolhido: boolean;
}

/** O terminal comum não tem status: nem sinal na aba, nem aviso, nem contagem. */
export function temStatus(tipo: TipoCli): boolean {
  return tipo !== 'comum';
}

/**
 * Uma aba por terminal do projeto, na ordem de criação. O número só entra quando dois teriam o mesmo nome. `contaDe`: o nome da conta
 * que a aba mostra (null: nenhum).
 */
export function modeloAbas(
  regs: TerminalReg[], estadoDe: (id: string) => EstadoTerminal | null, retomadaDe: (id: string) => Retomada = () => null,
  contaDe: (t: TerminalReg) => string | null = () => null, recolhidoDe: (id: string) => boolean = () => false,
): Aba[] {
  const ordenados = [...regs].sort((a, b) => a.criadoEm - b.criadoEm); // estável: empate mantém a ordem do banco
  const nomes = ordenados.map((t) => tituloCompleto(t, false));
  return ordenados.map((t, i) => {
    const repetido = nomes.some((n, j) => j !== i && n === nomes[i]);
    return {
      id: t.id, tipo: t.tipo, texto: textoDaAba(t, repetido), titulo: tituloCompleto(t, repetido), estado: estadoDe(t.id), retomada: retomadaDe(t.id),
      conta: contaDe(t), recolhido: recolhidoDe(t.id),
    };
  });
}

const TEXTO_RETOMADA = { pausada: 'pausada, retoma ao abrir', retomando: 'retomando a conversa', falhou: 'não deu para retomar' } as const;

/** O que a aba diz depois do nome ("Aguardando", "pausada, retoma ao abrir"); null: o terminal comum, que não tem status. */
export function situacaoDaAba(a: Aba): string | null {
  if (a.retomada !== null) return TEXTO_RETOMADA[a.retomada];
  return temStatus(a.tipo) ? (a.estado ? textoDoEstado(a.estado) : TEXTO_SEM_ESTADO) : null;
}

/** "Claude Code - Corrigir login, conta Trabalho, Aguardando, recolhido": nome acessível e dica da aba, onde o status é só um sinal. */
export function rotuloDaAba(a: Aba): string {
  const nome = a.conta === null ? a.titulo : `${a.titulo}, conta ${a.conta}`;
  const situacao = situacaoDaAba(a);
  const rotulo = situacao === null ? nome : `${nome}, ${situacao}`;
  return a.recolhido ? `${rotulo}, recolhido` : rotulo;
}

/** Terminal à vista ao abrir o projeto: o último que esteve, se ainda existe; senão o criado por último. */
export function vistaLembrada(ids: string[], lembrada: string | undefined): string | null {
  return ids.find((id) => id === lembrada) ?? ids.at(-1) ?? null;
}

/** A aba seguinte (1) ou a anterior (-1), dando a volta. */
export function abaVizinha(ids: string[], vista: string, passo: 1 | -1): string {
  return ids[(ids.indexOf(vista) + passo + ids.length) % ids.length]!;
}

/** Terminal à vista depois de fechar `fechado`: se era ele, o da direita, senão o da esquerda (null: era o último). */
export function vistaAposFechar(ids: string[], vista: string, fechado: string): string | null {
  if (vista !== fechado) return vista;
  const i = ids.indexOf(fechado);
  return ids[i + 1] ?? ids[i - 1] ?? null;
}

/** Partes do rodapé; null: não aparece. */
export interface Contagens { total: string; trabalhando: string | null; pedindo: string | null }

export function contagensDoRodape(terminais: { tipo: TipoCli; estado: EstadoTerminal | null }[]): Contagens {
  const com = (e: EstadoTerminal): number => terminais.filter((t) => temStatus(t.tipo) && t.estado === e).length;
  const trabalhando = com('ocupado');
  const pedindo = com('pergunta');
  return {
    total: terminais.length === 0 ? 'Nenhum terminal' : textoTerminais(terminais.length),
    trabalhando: trabalhando === 0 ? null : `${trabalhando} trabalhando`,
    pedindo: pedindo === 0 ? null : `${pedindo} ${pedindo === 1 ? 'precisa' : 'precisam'} da sua resposta`,
  };
}

/** Há abas escondidas antes ou depois do trecho à vista da barra (1px de folga: a rolagem é fracionária). */
export function restoDasAbas(barra: { rolagem: number; largura: number; total: number }): { antes: boolean; depois: boolean } {
  return { antes: barra.rolagem > 1, depois: barra.rolagem + barra.largura < barra.total - 1 };
}
