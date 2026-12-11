// O painel Commit sem DOM: a árvore das mudanças (a mesma lógica da árvore do painel Arquivos, arvore-logica.ts, com as
// pastas tiradas dos caminhos), as marcações de cada linha (inclusive a parcial de uma pasta) e os textos do painel, do menu
// do ramo e da junção. Testado em test/git-commit-logica.test.ts.
import { ordenarEntradas, type EntradaPasta, type ListaPasta } from '../../shared/arquivos.ts';
import { textoArquivos, textoCommits, type EstadoGit, type MarcaMudanca, type Mudanca } from '../../shared/git.ts';
import { juntarCaminho, linhasVisiveis, type LinhaArvore } from '../arquivos/arvore-logica.ts';

export const NOME_MUDANCA: Readonly<Record<MarcaMudanca, string>> = { M: 'alterado', A: 'novo', D: 'apagado' };

export interface ArvoreMudancas {
  /** Como as listas de pastas do painel Arquivos: o que cada pasta tem, pastas primeiro. */
  listas: Map<string, ListaPasta>;
  marcas: Map<string, MarcaMudanca>;
  /** Os arquivos mudados dentro de cada pasta, em qualquer nível. */
  arquivosDe: Map<string, string[]>;
}

export function arvoreDasMudancas(mudancas: readonly Mudanca[]): ArvoreMudancas {
  const filhos = new Map<string, Map<string, boolean>>([['', new Map()]]);
  const marcas = new Map<string, MarcaMudanca>();
  const arquivosDe = new Map<string, string[]>();
  for (const m of mudancas) {
    marcas.set(m.caminho, m.marca);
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
    const entradas: EntradaPasta[] = ordenarEntradas([...nomes].map(([nome, ehPasta]) => ({ nome, pasta: ehPasta, marca: null })));
    listas.set(pasta, { entradas, total: entradas.length, escondidas: [], git: 'sim' });
  }
  return { listas, marcas, arquivosDe };
}

export type Marcacao = 'sim' | 'nao' | 'misto';
export interface LinhaMudanca extends LinhaArvore {
  /** Só no arquivo. */
  mudanca: MarcaMudanca | null;
  marcacao: Marcacao;
}

/** Arquivo: no commit se não está em `fora`. Pasta: sim, não ou parte (misto). */
export function marcacaoDe(a: ArvoreMudancas, caminho: string, pasta: boolean, fora: ReadonlySet<string>): Marcacao {
  if (!pasta) return fora.has(caminho) ? 'nao' : 'sim';
  const dentro = a.arquivosDe.get(caminho) ?? [];
  const n = dentro.filter((c) => !fora.has(c)).length;
  return n === dentro.length ? 'sim' : n === 0 ? 'nao' : 'misto';
}

/** As linhas à vista: todas as pastas abertas, menos as que a pessoa fechou (`fechadas`). */
export function linhasDasMudancas(a: ArvoreMudancas, fechadas: ReadonlySet<string>, fora: ReadonlySet<string>): LinhaMudanca[] {
  const abertas = new Set([...a.arquivosDe.keys()].filter((p) => !fechadas.has(p)));
  return linhasVisiveis(a.listas, abertas).map((l) => ({
    ...l, marca: null, mudanca: l.pasta ? null : a.marcas.get(l.caminho) ?? null, marcacao: marcacaoDe(a, l.caminho, l.pasta, fora),
  }));
}

/** Marcar ou desmarcar: a pasta inteira, ou em parte, passa a ir toda; a que ia toda sai toda. */
export function alternar(a: ArvoreMudancas, caminho: string, pasta: boolean, fora: Set<string>): void {
  const alvo = pasta ? a.arquivosDe.get(caminho) ?? [] : [caminho];
  const tirar = marcacaoDe(a, caminho, pasta, fora) === 'sim';
  for (const c of alvo) if (tirar) fora.add(c); else fora.delete(c);
}

/** O que vai no commit agora: as mudanças que a pessoa não tirou (o que apareceu depois entra marcado). */
export function vaoNoCommit(mudancas: readonly Mudanca[], fora: ReadonlySet<string>): string[] {
  return mudancas.filter((m) => !fora.has(m.caminho)).map((m) => m.caminho);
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
export const perguntaPublicar = (ramo: string): string => `Publicar o ramo ${ramo} no servidor?`;
export const PERGUNTA_JUNTAR = 'Seu ramo e o do servidor mudaram. Juntar agora?';

export const textoParou = (n: number): string => `A junção parou: ${textoArquivos(n)} com conflito`;
export const textoConcluir = (faltam: number): string =>
  (faltam === 0 ? 'Concluir a junção' : `Concluir a junção (falta${faltam === 1 ? '' : 'm'} ${textoArquivos(faltam)})`);
