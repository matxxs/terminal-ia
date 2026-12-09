import type { Projeto } from '../main/db.ts';

// O main faz upsert (mesmo id para a mesma pasta) e ordena por ultimo_uso DESC:
// o projeto devolvido sai da posição antiga e vai para o início.
export function mesclarProjeto(lista: Projeto[], novo: Projeto): Projeto[] {
  return [novo, ...lista.filter((p) => p.id !== novo.id)];
}
