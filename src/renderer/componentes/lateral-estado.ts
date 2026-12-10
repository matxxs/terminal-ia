// Lógica pura (sem DOM) da barra lateral recolhível: testada em test/lateral-estado.test.ts.
import type { Resp } from '../../shared/api.ts';
import { iniciais } from '../../shared/nome.ts';

/** Chave da tabela config com o estado da barra lateral ('1' recolhida, '0' expandida). */
export const CHAVE_LATERAL = 'sidebar.recolhida';

export function lerRecolhida(valor: unknown): boolean {
  return valor === '1';
}

export function valorRecolhida(recolhida: boolean): '1' | '0' {
  return recolhida ? '1' : '0';
}

export function rotuloAlternarLateral(recolhida: boolean): string {
  return recolhida ? 'Expandir barra lateral' : 'Recolher barra lateral';
}

export function textoTerminais(n: number): string {
  return `${n} ${n === 1 ? 'terminal' : 'terminais'}`;
}

/** Com dois projetos lado a lado, onde está este e se é o do lado em uso; '' sozinho ou fora da vista. */
export function textoDoLado(naTela: readonly number[], id: number, emUso: number | null): string {
  const i = naTela.indexOf(id);
  if (naTela.length < 2 || i < 0) return '';
  return `à vista à ${i === 0 ? 'esquerda' : 'direita'}${id === emUso ? ', em uso' : ''}`;
}

/** Nome do projeto na barra recolhida (só o ícone e o número ficam à vista). */
export function rotuloProjetoLateral(nome: string, n: number, lado = ''): string {
  return [nome, textoTerminais(n), ...(lado ? [lado] : [])].join(', ');
}

/** 1 a 2 letras no lugar do ícone de pasta (barra recolhida): primeira e última palavra do nome. */
export function iniciaisProjeto(nome: string): string {
  return iniciais(nome.replace(/[^\p{L}\p{N}]+/gu, ' ')) || '?';
}

export function rotuloItemLateral(rotulo: string, breve: boolean): string {
  return breve ? `${rotulo} (em breve)` : rotulo;
}

/** O perfil no pé da barra abre Configurações. Começa pelo que está escrito nele. */
export function rotuloPerfil(nome: string): string {
  return `${nome || 'Seu nome'}, Perfil local: abrir configurações`;
}

/** Cor da pasta: fixa para cada projeto, em rodízio. */
export function corDoProjeto(id: number): 'acento' | 'azul' | 'magenta' {
  return (['magenta', 'acento', 'azul'] as const)[id % 3]!;
}

const FALHA_SALVAR = 'Não foi possível salvar a preferência da barra lateral. Ela vale só até fechar o app.';

/** Grava o estado; devolve a mensagem para o aviso se falhar (a tela mantém o estado na sessão). */
export async function salvarRecolhida(
  recolhida: boolean,
  salvar: (chave: string, valor: string) => Promise<Resp<null>>,
): Promise<string | null> {
  try {
    const r = await salvar(CHAVE_LATERAL, valorRecolhida(recolhida));
    return r.ok ? null : FALHA_SALVAR;
  } catch {
    return FALHA_SALVAR;
  }
}
