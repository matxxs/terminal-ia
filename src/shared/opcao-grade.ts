// Opção "Dividir a tela entre os terminais do projeto" (Configurações › Parâmetros › Terminais do projeto). Desligada por padrão:
// cada projeto mostra um terminal por vez, nas abas. Ligada, a área dos terminais vira uma grade (renderer/telas/grade-logica.ts).
export const CHAVE_GRADE = 'terminais.grade';

/** Só `true` liga: sem a chave, ou com um valor que não se entende, fica como sempre foi. */
export const gradeLigada = (valor: unknown): boolean => valor === true;

/** O que config:salvar recusa nesta chave (null: aceita). */
export function erroDaGrade(valor: unknown): string | null {
  return typeof valor === 'boolean' ? null : 'Valor inválido.';
}
