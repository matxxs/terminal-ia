// Opção "Abrir painéis dos subagentes do Claude", em Configurações. O main a lê a cada Claude aberto.
export const CHAVE_PAINEIS = 'subagentes.paineis';

/** Só `false` desliga: opção nunca gravada, ou com um valor que não se entende, vale ligada. */
export const paineisLigados = (valor: unknown): boolean => valor !== false;
