// As abas de arquivo como no VS Code, sem DOM: um clique num arquivo (na árvore ou no painel Commit) o mostra na
// pré-visualização, só para ler, em itálico, e uma só por vez (o próximo clique troca o arquivo dela); clique duplo ou Enter
// fixam a aba, que já edita. Testado em test/arquivos-previa.test.ts.

/** O que a aba de arquivo é agora: pré-visualização, fixa sem poder editar (só leitura), editando, ou editada e não salva. */
export type EstadoAba = 'previa' | 'lendo' | 'editando' | 'nao-salvo';

export type ComoAbrir =
  | { tipo: 'mostrar'; id: string }
  | { tipo: 'fixar'; id: string }
  | { tipo: 'trocar'; id: string }
  | { tipo: 'nova'; fixa: boolean };

/**
 * O que abrir `caminho` faz com as abas. `fixa`: clique duplo ou Enter. O arquivo já numa aba: ela aparece (e, se é a
 * pré-visualização dele e veio fixa, fixa). Senão, um clique troca o arquivo da pré-visualização, se há uma; o resto abre aba.
 */
export function comoAbrir(abas: readonly { id: string; caminho: string; fixa: boolean }[], previa: string | null, caminho: string, fixa: boolean): ComoAbrir {
  const ja = abas.find((a) => a.caminho === caminho);
  if (ja) return fixa && !ja.fixa ? { tipo: 'fixar', id: ja.id } : { tipo: 'mostrar', id: ja.id };
  if (!fixa && previa !== null && abas.some((a) => a.id === previa)) return { tipo: 'trocar', id: previa };
  return { tipo: 'nova', fixa };
}

export function estadoDaAba(o: { fixa: boolean; editando: boolean; naoSalvo: boolean }): EstadoAba {
  if (!o.fixa) return 'previa';
  if (!o.editando) return 'lendo';
  return o.naoSalvo ? 'nao-salvo' : 'editando';
}

const SOBRE: Readonly<Record<EstadoAba, string>> = { previa: 'pré-visualização', lendo: 'só leitura', editando: 'editando', 'nao-salvo': 'não salvo' };
/** O nome (aria-label) e a dica da aba: o estado vai no texto, e não só no itálico ou no ponto de "não salvo". */
export function rotuloDaAbaArquivo(nome: string, caminho: string, estado: EstadoAba): { rotulo: string; dica: string } {
  return { rotulo: `${nome}, ${SOBRE[estado]}`, dica: `${caminho} (${SOBRE[estado]})` };
}
