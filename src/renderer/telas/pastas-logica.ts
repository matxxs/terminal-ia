// Ordem das pastas no menu e as perguntas antes de uma sair do app. Lógica pura; quem aplica é pastas-estado.ts, o menu lateral,
// telas/pastas.ts e app.ts. Toda função que move devolve a própria lista recebida quando nada muda.
import { textoTerminais } from '../componentes/lateral-estado.ts';

/** Os ids das pastas, na ordem que a pessoa escolheu. Sem valor gravado, vale a ordem de hoje (a do banco). */
export const CHAVE_ORDEM = 'pastas.ordem';
/** O grupo "PASTAS" do menu aberto (true) ou fechado (false). */
export const CHAVE_GRUPO = 'pastas.grupoAberto';

type ComId = { readonly id: number };
type Pasta = ComId & { readonly nome: string; readonly caminho: string };

/** Só uma lista de ids inteiros positivos vale; repetidos e o que não é id saem. Outra coisa: não há ordem gravada. */
export function lerOrdem(valor: unknown): number[] | null {
  if (!Array.isArray(valor)) return null;
  const ids = valor.filter((v): v is number => Number.isInteger(v) && (v as number) > 0);
  return [...new Set(ids)];
}

export function lerGrupoAberto(valor: unknown): boolean { return valor !== false; }

/** As da ordem gravada primeiro, na ordem dela; as que não estão nela (novas) no fim, na ordem recebida. */
export function aplicarOrdem<T extends ComId>(lista: readonly T[], ordem: readonly number[] | null): T[] {
  if (!ordem || ordem.length === 0) return [...lista];
  const porId = new Map(lista.map((p) => [p.id, p]));
  const primeiro = ordem.flatMap((id) => porId.get(id) ?? []);
  return [...primeiro, ...lista.filter((p) => !ordem.includes(p.id))];
}

/** Pasta aberta de novo fica no lugar dela, com os dados novos; pasta nova entra no fim. */
export function incluirPasta<T extends ComId>(lista: readonly T[], nova: T): T[] {
  return lista.some((p) => p.id === nova.id) ? lista.map((p) => (p.id === nova.id ? nova : p)) : [...lista, nova];
}

/** Para a posição `destino` (limitada à lista); o resto anda junto. */
export function moverPara<T extends ComId>(lista: readonly T[], id: number, destino: number): readonly T[] {
  const de = lista.findIndex((p) => p.id === id);
  const para = Math.min(Math.max(destino, 0), lista.length - 1);
  if (de < 0 || de === para) return lista;
  const resto = lista.filter((p) => p.id !== id);
  return [...resto.slice(0, para), lista[de]!, ...resto.slice(para)];
}

export function moverUm<T extends ComId>(lista: readonly T[], id: number, passo: -1 | 1): readonly T[] {
  const i = lista.findIndex((p) => p.id === id);
  return i < 0 ? lista : moverPara(lista, id, i + passo);
}

/**
 * Arrastando a linha `arrastada`: a posição em que ela fica com o ponteiro na altura `y`. `meios`: a altura do meio de cada
 * linha, de cima para baixo, com a arrastada no lugar de antes. Ela fica abaixo de toda outra cujo meio o ponteiro passou.
 */
export function destinoDoArraste(meios: readonly number[], arrastada: number, y: number): number {
  return meios.filter((m, k) => k !== arrastada && m < y).length;
}

// "ábaco" junto de "abelha", "Éden" junto de "edital", e "pasta2" antes de "pasta10".
const COLACAO = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

/** Em ordem de nome, sem diferenciar maiúsculas e acentos; nomes iguais desempatam pelo caminho. */
export function ordenarPorNome<T extends Pasta>(lista: readonly T[]): T[] {
  return [...lista].sort((a, b) => COLACAO.compare(a.nome, b.nome) || COLACAO.compare(a.caminho, b.caminho) || a.id - b.id);
}

/** A ordem gravada sem a pasta removida; sem ordem gravada, continua sem. */
export function semPasta(ordem: readonly number[] | null, id: number): number[] | null {
  return ordem === null ? null : ordem.filter((x) => x !== id);
}

/** Quem recebe o foco quando a pasta sai da lista: a de baixo; na última, a de cima. */
export function vizinhaAoRemover(ids: readonly number[], id: number): number | null {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  return ids[i + 1] ?? ids[i - 1] ?? null;
}

/** O que o leitor de tela ouve depois de mudar uma pasta de lugar. */
export function textoPosicao(nome: string, indice: number, total: number): string {
  return `${nome}, ${indice + 1} de ${total}`;
}

const SEM_CONFERIR = 'Não foi possível conferir os terminais desta pasta.';

/**
 * A pergunta antes de remover: os terminais só aparecem quando há, e os que trabalham só quando algum está ocupado.
 * `terminais` null: não deu para conferir, e a pergunta diz isso.
 */
export function perguntaRemover(nome: string, terminais: number | null, trabalhando: number): { titulo: string; texto: string[] } {
  const texto = ['A pasta e os arquivos dela continuam no seu computador.'];
  if (terminais === null) texto.push(SEM_CONFERIR);
  else if (terminais === 1) {
    texto.push(`O terminal aberto nela será fechado${trabalhando > 0 ? ' (ele está trabalhando agora)' : ''}, e a aba salva dessa pasta some.`);
  } else if (terminais > 1) {
    const agora = trabalhando === 0 ? '' : ` (${trabalhando} ${trabalhando === 1 ? 'está' : 'estão'} trabalhando agora)`;
    texto.push(`Os ${terminais} terminais abertos nela serão fechados${agora}, e as abas salvas dessa pasta somem.`);
  }
  return { titulo: `Remover "${nome}" do Terminal IA?`, texto };
}

/**
 * A pasta de um projeto salvo não responde: pode ser só o pendrive fora ou a rede desconectada, e tirá-la do app apaga as abas e
 * o que retoma as conversas delas. `guardado` null: não deu para conferir o que ela tem.
 */
export function perguntaPastaSumida(caminho: string, guardado: { terminais: number; conversas: number } | null): { titulo: string; texto: string[] } {
  const perda = (): string => {
    if (guardado === null) return `${SEM_CONFERIR} Se você a remover do app, os terminais e as conversas dela serão perdidos.`;
    const { terminais, conversas } = guardado;
    const oque = textoTerminais(terminais) + (conversas === 0 ? '' : ` e ${conversas} ${conversas === 1 ? 'conversa' : 'conversas'}`);
    return `Se você a remover do app, ${oque} ${terminais === 1 && conversas === 0 ? 'será perdido' : 'serão perdidos'}.`;
  };
  return {
    titulo: 'Pasta não encontrada',
    texto: [`A pasta ${caminho} não foi encontrada. Ela pode estar num disco ou numa unidade de rede que está desconectada.`, perda()],
  };
}
