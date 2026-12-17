// Os textos que vão para a IA (a mensagem do commit e a resolução dos conflitos) e a limpeza do que ela devolve. Só texto: quem junta
// as mudanças, deixando de fora o que parece senha, é servico.ts. Testado em test/git-sugestao.test.ts e test/git-casos.test.ts.
import { MAX_MENSAGEM, seguroNoComando, type ArquivoConflito, type Mudanca, type TipoConflito } from '../../shared/git.ts';

const FECHA_ASPA: Readonly<Record<string, string>> = { '"': '"', "'": "'", '`': '`', '“': '”' };
/**
 * A primeira e a última aspa são um par em volta do texto inteiro? Em `"Salvar" vira "Gravar"` não: a primeira fecha no meio. A
 * que abre e fecha com o mesmo sinal abre quando vem depois de um espaço ou sinal e colada na palavra; o apóstrofo dentro de
 * uma palavra (d'água) não conta.
 */
function aspasEmVolta(t: string): boolean {
  const fecha = FECHA_ASPA[t[0] ?? ''];
  if (t.length < 2 || t.at(-1) !== fecha) return false;
  let abertas = 1;
  for (let i = 1; i < t.length - 1 && abertas > 0; i++) {
    const [antes, c, depois] = [t[i - 1]!, t[i]!, t[i + 1]!];
    if ((c !== t[0] && c !== fecha) || (c === "'" && /^[\p{L}\p{N}]{2}$/u.test(antes + depois))) continue;
    const abre = t[0] === fecha ? /[\s([{<=/:"'`—–-]/.test(antes) && !/[\s.,;:!?)\]}]/.test(depois) : c !== fecha;
    abertas += abre ? 1 : -1;
  }
  return abertas === 1;
}

/** O que a IA devolveu, sem cercas de código nem aspas em volta. */
export function limparSugestao(texto: string): string {
  let t = texto.trim();
  const cerca = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(t);
  if (cerca) t = cerca[1]!.trim();
  if (aspasEmVolta(t)) t = t.slice(1, -1).trim();
  return t.slice(0, MAX_MENSAGEM);
}

/** O pedido da mensagem do commit: os arquivos marcados, o jeito dos últimos commits e as mudanças (já limitadas). */
export function montarPedidoDeMensagem(escolhidas: readonly Mudanca[], recentes: string, mudancas: string): string {
  const titulos = recentes.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  return [
    'Escreva a mensagem de um commit git para as mudanças abaixo. Responda só com a mensagem, sem comentários, sem aspas e sem',
    'bloco de código: uma primeira linha curta (até 72 caracteres) dizendo o que muda e, se ajudar, uma linha em branco e um',
    'parágrafo curto com o porquê. Escreva a mensagem inteira, o assunto e o corpo, em português do Brasil, mesmo que o diff, os',
    'nomes dos arquivos ou os commits recentes estejam em outro idioma. Dos commits recentes siga só o jeito (por exemplo o',
    'prefixo, se o projeto usa um), nunca o idioma.',
    '',
    ...(titulos.length ? ['Commits recentes do projeto:', ...titulos.map((t) => `- ${t}`), ''] : []),
    'Arquivos do commit (M alterado, A novo, D apagado):',
    ...escolhidas.map((m) => `${m.marca} ${m.caminho}`),
    '',
    'Mudanças:',
    mudancas,
  ].join('\n');
}

/** Como o pedido à IA chama cada tipo de conflito que fica para a pessoa. */
const TIPO_NO_PEDIDO: Record<TipoConflito, string> = {
  binario: 'binário', semMarcas: 'sem marcas de conflito', apagado: 'apagado de um lado', submodulo: 'submódulo', outro: 'conflito de nomes',
};

/**
 * O pedido para a IA resolver os conflitos: uma linha só, sem aspas, %, ! ou quebra (vai como argumento da CLI). A IA cuida dos
 * de texto; os outros (binário, apagado de um lado, submódulo) vão com o tipo, para ela deixar com a pessoa. Nada que desfaz a
 * junção, escolhe um lado à força ou faz commit.
 */
export function montarPedidoDeResolucao(chega: string, ramo: string | null, conflitos: readonly ArquivoConflito[]): string {
  const nome = (r: string | null, outro: string): string => (r && seguroNoComando(r) ? r : outro);
  const lista = (cs: readonly string[]): string => (cs.length > 20 ? `${cs.slice(0, 20).join(', ')} e mais ${cs.length - 20}` : cs.join(', '));
  const pendentes = conflitos.filter((x) => !x.pronto);
  const especiais = pendentes.filter((x) => x.tipo);
  const deTexto = pendentes.length > 0 ? pendentes.filter((x) => !x.tipo).map((x) => x.caminho) : conflitos.filter((x) => !x.tipo).map((x) => x.caminho);
  const seguros = [...deTexto, ...especiais.map((x) => x.caminho)].every(seguroNoComando);
  let t = `Resolva os conflitos da junção de ${nome(chega, 'outro ramo')} em ${nome(ramo, 'o ramo atual')}. `;
  if (!seguros) t += 'Arquivos com conflito: os que o git status mostra como não juntados. ';
  else if (deTexto.length > 0) t += `Arquivos com conflito: ${lista(deTexto)}. `;
  else t += 'Não há arquivo de texto com conflito. ';
  t += 'Em cada um, mantenha a intenção dos dois lados e tire as marcas de conflito. ';
  if (seguros && especiais.length > 0) {
    t += `Não mexa nestes, que a pessoa decide pelo painel Commit ou pelo terminal: ${lista(especiais.map((x) => `${x.caminho} (${TIPO_NO_PEDIDO[x.tipo!]})`))}. `;
  }
  return `${t}Não faça commit e não rode git merge --abort, git reset, git checkout --ours ou --theirs nem git stash: a pessoa confere e conclui a junção pelo painel Commit.`;
}
