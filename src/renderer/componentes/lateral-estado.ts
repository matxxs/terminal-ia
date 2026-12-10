// Lógica pura (sem DOM) da barra lateral recolhível: testada em test/lateral-estado.test.ts.
import type { Resp } from '../../shared/api.ts';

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

/** Nome do projeto na barra recolhida (só o ícone e o número ficam à vista). */
export function rotuloProjetoLateral(nome: string, n: number): string {
  return `${nome}, ${textoTerminais(n)}`;
}

export function rotuloItemLateral(rotulo: string, breve: boolean): string {
  return breve ? `${rotulo} (em breve)` : rotulo;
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
