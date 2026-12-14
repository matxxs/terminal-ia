// Parâmetro "Linhas guardadas por terminal" (o histórico de rolagem de cada xterm), em Configurações → Parâmetros.
export const CHAVE_HISTORICO = 'terminais.historico';
export const OPCOES_HISTORICO: readonly number[] = [5000, 10000, 20000, 50000];
export const HISTORICO_PADRAO = 10000;

const RECUSA = 'Escolha 5.000, 10.000, 20.000 ou 50.000 linhas.';

/** O motivo de o valor não servir; null se é uma das opções. */
export const erroDoHistorico = (valor: unknown): string | null =>
  typeof valor === 'number' && OPCOES_HISTORICO.includes(valor) ? null : RECUSA;

/** O que vale para o valor lido do banco: sem chave ou com valor que não se entende, 10.000. */
export const historicoDe = (valor: unknown): number => (typeof valor === 'number' && OPCOES_HISTORICO.includes(valor) ? valor : HISTORICO_PADRAO);

/** 10000 → "10.000", com o ponto dos milhares, sem depender da língua do sistema. */
export const rotuloDoHistorico = (linhas: number): string => String(linhas).replace(/\B(?=(\d{3})+$)/g, '.');
