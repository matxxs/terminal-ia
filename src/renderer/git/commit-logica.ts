// O painel Commit sem DOM: a árvore das mudanças (a mesma lógica da árvore do painel Arquivos, arvore-logica.ts, com as
// pastas tiradas dos caminhos), as marcações de cada linha (inclusive a parcial de uma pasta) e os textos do painel, do menu
// do ramo e da junção. Testado em test/git-commit-logica.test.ts.
import { ordenarEntradas, type EntradaPasta, type ListaPasta } from '../../shared/arquivos.ts';
import {
  textoArquivos, textoCommits, textoNomesInvalidos, TEXTO_NOMES_NAO_CONFERIDOS, type ArquivoConflito, type EscolhaConflito, type EstadoGit, type MarcaMudanca, type Mudanca, type MudancaFixa,
  type TipoConflito,
} from '../../shared/git.ts';
import { juntarCaminho, linhasVisiveis, type LinhaArvore } from '../arquivos/arvore-logica.ts';

export const NOME_MUDANCA: Readonly<Record<MarcaMudanca, string>> = { M: 'alterado', A: 'novo', D: 'apagado' };
/** O que a linha de uma mudança fixa (fora do commit pelo painel) diz no lugar da marca. */
export const NOME_FIXO: Readonly<Record<MudancaFixa, string>> = {
  repositorio: 'repositório dentro da pasta', tirado: 'tirado do git — faça o commit pelo terminal',
};
export const NOTA_PARCIAL = 'Arquivos marcados entram inteiros, como estão na pasta.';

export interface ArvoreMudancas {
  /** Como as listas de pastas do painel Arquivos: o que cada pasta tem, pastas primeiro. */
  listas: Map<string, ListaPasta>;
  marcas: Map<string, MarcaMudanca>;
  /** As mudanças que não vão pelo painel (repositório dentro da pasta, arquivo tirado do git). */
  fixos: Map<string, MudancaFixa>;
  /** Os arquivos mudados dentro de cada pasta, em qualquer nível (os fixos também). */
  arquivosDe: Map<string, string[]>;
}

export function arvoreDasMudancas(mudancas: readonly Mudanca[]): ArvoreMudancas {
  const filhos = new Map<string, Map<string, boolean>>([['', new Map()]]);
  const marcas = new Map<string, MarcaMudanca>();
  const fixos = new Map<string, MudancaFixa>();
  const arquivosDe = new Map<string, string[]>();
  for (const m of mudancas) {
    marcas.set(m.caminho, m.marca);
    if (m.fixo) fixos.set(m.caminho, m.fixo);
    const partes = m.caminho.split('/');
    let pasta = '';
    partes.forEach((nome, i) => {
      const ehPasta = i < partes.length - 1;
      filhos.get(pasta)!.set(nome, ehPasta);
      pasta = juntarCaminho(pasta, nome);
      if (ehPasta) {
        if (!filhos.has(pasta)) filhos.set(pasta, new Map());
        const lista = arquivosDe.get(pasta) ?? [];
        lista.push(m.caminho);
        arquivosDe.set(pasta, lista);
      }
    });
  }
  const listas = new Map<string, ListaPasta>();
  for (const [pasta, nomes] of filhos) {
    const entradas: EntradaPasta[] = ordenarEntradas([...nomes].map(([nome, ehPasta]) => ({ nome, pasta: ehPasta, marca: null, mudados: null })));
    listas.set(pasta, { entradas, total: entradas.length, escondidas: [], git: 'sim' });
  }
  return { listas, marcas, fixos, arquivosDe };
}

/** `fixo`: não se marca (a mudança fixa, ou a pasta que só tem delas). */
export type Marcacao = 'sim' | 'nao' | 'misto' | 'fixo';
export interface LinhaMudanca extends LinhaArvore {
  /** Só no arquivo. */
  mudanca: MarcaMudanca | null;
  /** Só no arquivo que não vai pelo painel. */
  fixo: MudancaFixa | null;
  marcacao: Marcacao;
}

/** Os arquivos de uma pasta que se marcam (os fixos ficam de fora). */
const marcaveis = (a: ArvoreMudancas, pasta: string): string[] => (a.arquivosDe.get(pasta) ?? []).filter((c) => !a.fixos.has(c));

/** Arquivo: no commit se não está em `fora`. Pasta: sim, não ou parte (misto). O fixo não se marca. */
export function marcacaoDe(a: ArvoreMudancas, caminho: string, pasta: boolean, fora: ReadonlySet<string>): Marcacao {
  if (!pasta) return a.fixos.has(caminho) ? 'fixo' : fora.has(caminho) ? 'nao' : 'sim';
  const dentro = marcaveis(a, caminho);
  if (dentro.length === 0) return 'fixo';
  const n = dentro.filter((c) => !fora.has(c)).length;
  return n === dentro.length ? 'sim' : n === 0 ? 'nao' : 'misto';
}

/** As linhas à vista: todas as pastas abertas, menos as que a pessoa fechou (`fechadas`). */
export function linhasDasMudancas(a: ArvoreMudancas, fechadas: ReadonlySet<string>, fora: ReadonlySet<string>): LinhaMudanca[] {
  const abertas = new Set([...a.arquivosDe.keys()].filter((p) => !fechadas.has(p)));
  return linhasVisiveis(a.listas, abertas).map((l) => ({
    ...l, marca: null, mudanca: l.pasta ? null : a.marcas.get(l.caminho) ?? null, fixo: l.pasta ? null : a.fixos.get(l.caminho) ?? null,
    marcacao: marcacaoDe(a, l.caminho, l.pasta, fora),
  }));
}

/** Marcar ou desmarcar: a pasta inteira, ou em parte, passa a ir toda; a que ia toda sai toda. O fixo não muda. */
export function alternar(a: ArvoreMudancas, caminho: string, pasta: boolean, fora: Set<string>): void {
  const m = marcacaoDe(a, caminho, pasta, fora);
  if (m === 'fixo') return;
  const alvo = pasta ? marcaveis(a, caminho) : [caminho];
  for (const c of alvo) if (m === 'sim') fora.add(c); else fora.delete(c);
}

/** O que vai no commit agora: as mudanças que a pessoa não tirou (o que apareceu depois entra marcado), menos as fixas. */
export function vaoNoCommit(mudancas: readonly Mudanca[], fora: ReadonlySet<string>): string[] {
  return mudancas.filter((m) => !m.fixo && !fora.has(m.caminho)).map((m) => m.caminho);
}

/** Algum arquivo marcado já tem parte no índice: o commit leva o arquivo inteiro (NOTA_PARCIAL). */
export const temParcialMarcado = (mudancas: readonly Mudanca[], fora: ReadonlySet<string>): boolean =>
  mudancas.some((m) => m.parcial && !m.fixo && !fora.has(m.caminho));

/** O aviso, antes do botão, de que o commit pelo painel apagaria os arquivos com nome que o Windows não aceita (o texto da recusa do main). */
export const textoRecusados = (n: number): string => textoNomesInvalidos(n);
/**
 * A nota antes do botão do commit: os nomes que o Windows não aceita, ou (sem nenhum conhecido) o aviso de que os nomes do
 * repositório não puderam ser conferidos. Vazia quando o commit pelo painel é seguro.
 */
export const textoDaNotaDoCommit = (e: Pick<EstadoGit, 'recusados' | 'nomesNaoConferidos'>): string =>
  e.recusados > 0 ? textoRecusados(e.recusados) : e.nomesNaoConferidos ? TEXTO_NOMES_NAO_CONFERIDOS : '';
/** O commit pelo painel fica parado: há nome que o Windows não aceita, ou os nomes não puderam ser conferidos. */
export const commitBloqueado = (e: Pick<EstadoGit, 'recusados' | 'nomesNaoConferidos'> | null | undefined): boolean =>
  !!e && (e.recusados > 0 || e.nomesNaoConferidos === true);
/** O botão do commit, parado, quando há nome que o Windows não aceita no repositório. */
export const TEXTO_COMMIT_BLOQUEADO = 'Commit só pelo terminal';
/** O botão (e o item do menu) de uma operação que está na rede. */
export const TEXTO_CANCELAR_REDE = { puxar: 'Cancelar: parar de puxar', enviar: 'Cancelar: parar de enviar' } as const;

/** O que a linha de um conflito que não é de texto diz. */
export const NOME_CONFLITO: Readonly<Record<TipoConflito, string>> = {
  binario: 'binário — escolha um lado', semMarcas: 'sem marcas — escolha como fica', apagado: 'apagado de um lado',
  submodulo: 'submódulo — resolva pelo terminal', outro: 'resolva pelo terminal',
};

/** A janela de escolher o que fica num conflito que não é de texto: o texto e um botão por escolha. */
export function escolhaDoConflito(c: ArquivoConflito, ramo: string, chega: string): { texto: string[]; opcoes: { valor: EscolhaConflito; rotulo: string }[] } | null {
  if (c.tipo === 'apagado') {
    const quem = c.apagou === 'seu' ? `${ramo} apagou este arquivo e ${chega} o mudou.` : `${chega} apagou este arquivo e ${ramo} o mudou.`;
    return {
      texto: [quem, 'Manter: fica o arquivo como está na pasta. Apagar: ele sai do projeto.'],
      opcoes: [{ valor: 'manter', rotulo: 'Manter o arquivo' }, { valor: 'apagar', rotulo: 'Apagar o arquivo' }],
    };
  }
  if (c.tipo === 'binario' || c.tipo === 'semMarcas') {
    return {
      texto: [c.tipo === 'binario'
        ? 'O git não junta este arquivo: ele é binário, e cada ramo tem uma versão.'
        : 'Este arquivo está em conflito, mas não tem marcas de conflito. Confira como ele está na pasta.',
      'A versão escolhida fica na pasta e vai no commit da junção.'],
      opcoes: [
        { valor: 'seu', rotulo: `Ficar com a versão de ${ramo}` }, { valor: 'chega', rotulo: `Ficar com a de ${chega}` },
        { valor: 'manter', rotulo: 'Usar o arquivo como está na pasta' },
      ],
    };
  }
  return null;
}

export const textoDoCommit = (n: number): string => (n === 0 ? 'Marque o que vai no commit' : `Commit de ${textoArquivos(n)}`);
/** O nome do botão da barra de abas, com o número do canto. */
export const rotuloDoBotao = (n: number): string => (n === 0 ? 'Commit' : `Commit, ${textoArquivos(n)} ${n === 1 ? 'mudado' : 'mudados'}`);

/** O botão do ramo no rodapé: "main ↓2 ↑1" (as setas só com o que contar). */
export function textoDoRamo(e: EstadoGit): string {
  if (e.ramo === null) return 'fora de um ramo';
  return `${e.ramo}${e.puxar > 0 ? ` ↓${e.puxar}` : ''}${e.enviar > 0 ? ` ↑${e.enviar}` : ''}`;
}
/** O que o menu do ramo diz das contas com o servidor (desde a última busca). */
export function contasDoRamo(e: EstadoGit): string {
  if (!e.temRemoto) return 'O projeto não tem servidor';
  if (!e.servidor) return 'Ainda não está no servidor';
  if (e.puxar === 0 && e.enviar === 0) return 'Em dia com o servidor';
  const partes = [...(e.puxar > 0 ? [`${textoCommits(e.puxar)} para puxar`] : []), ...(e.enviar > 0 ? [`${e.puxar > 0 ? e.enviar : textoCommits(e.enviar)} para enviar`] : [])];
  return partes.join(' · ');
}
export function rotuloDoRamo(e: EstadoGit): string {
  const contas = e.servidor && (e.puxar > 0 || e.enviar > 0) ? `, ${contasDoRamo(e).replace(' · ', ', ')}` : '';
  return `Ramo ${e.ramo ?? 'nenhum (fora de um ramo)'}${contas}: menu do ramo`;
}

export const perguntaEnviar = (n: number, servidor: string): string => `Enviar ${textoCommits(n)} para ${servidor}?`;
export const perguntaPublicar = (ramo: string, remoto: string): string => `Publicar o ramo ${ramo} em ${remoto}?`;
/** O servidor para publicar sem perguntar: "origin", ou o único que há; null: a pessoa escolhe. */
export const remotoPadrao = (remotos: readonly string[]): string | null =>
  (remotos.includes('origin') ? 'origin' : remotos.length === 1 ? remotos[0]! : null);
export const PERGUNTA_JUNTAR = 'Seu ramo e o do servidor mudaram. Juntar agora?';

export const textoParou = (n: number): string => `A junção parou: ${textoArquivos(n)} com conflito`;
export const textoConcluir = (faltam: number): string =>
  (faltam === 0 ? 'Concluir a junção' : `Concluir a junção (falta${faltam === 1 ? '' : 'm'} ${textoArquivos(faltam)})`);
