import type { Projeto } from '../main/db.ts';
import type { Resp } from '../shared/api.ts';

// O main faz upsert (mesmo id para a mesma pasta) e ordena por ultimo_uso DESC:
// o projeto devolvido sai da posição antiga e vai para o início.
export function mesclarProjeto(lista: Projeto[], novo: Projeto): Projeto[] {
  return [novo, ...lista.filter((p) => p.id !== novo.id)];
}

export type DecisaoAbertura =
  | { acao: 'abrir'; projeto: Projeto }
  | { acao: 'nada' }
  | { acao: 'remover'; id: number; aviso: string }
  | { acao: 'avisar'; aviso: string };

/**
 * O que fazer com a resposta de abrir um projeto. `recente`: o projeto salvo que o usuário clicou
 * (recentes do Início ou barra lateral); pasta que sumiu sai dos recentes. Sem recente (diálogo ou
 * pasta solta), qualquer erro só vira aviso.
 */
export function decidirAbertura(r: Resp<Projeto | null>, recente: Projeto | null): DecisaoAbertura {
  if (r.ok) return r.dados ? { acao: 'abrir', projeto: r.dados } : { acao: 'nada' };
  if (r.codigo === 'inexistente' && recente) {
    return { acao: 'remover', id: recente.id, aviso: `A pasta ${recente.caminho} não existe mais e foi removida dos recentes.` };
  }
  return { acao: 'avisar', aviso: r.erro };
}

/** Abre outro projeto: antes, pergunta se a tela aberta tem algo não salvo. Sem a saída, nada muda. */
export async function trocarProjeto(p: Projeto, podeSair: () => Promise<boolean>, trocar: (p: Projeto) => void): Promise<boolean> {
  if (!(await podeSair())) return false;
  trocar(p);
  return true;
}
