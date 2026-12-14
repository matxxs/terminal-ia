// Dois projetos lado a lado: quais estão à vista, de que lado, qual lado está em uso e quanto cada um ocupa. Lógica pura; quem
// aplica é telas/lados.ts. Toda função devolve a própria vista recebida quando nada muda.

/** Opção em Configurações: verdadeiro ou falso. */
export const CHAVE_LADO_A_LADO = 'projetos.ladoALado';
/** `{ ids, proporcao, emUso }`, gravado só com a opção ligada. */
export const CHAVE_LADOS = 'projetos.lados';

/** Em px, como no app.css. */
export const LADO_MINIMO = 400;
export const DIVISORIA = 4;
export const MEIO = 0.5;
const PASSO = 24;

export interface Vista {
  readonly ligada: boolean;
  /** Da esquerda para a direita: nenhum, um ou, só com a opção ligada, dois projetos diferentes. */
  readonly ids: readonly number[];
  /** Posição, em `ids`, do lado em uso. */
  readonly emUso: 0 | 1;
  /** Parte da largura que a pessoa deu à esquerda, entre 0 e 1. O que aparece ainda respeita o mínimo de cada lado. */
  readonly proporcao: number;
}

type ComId = { readonly id: number };
type Contagem = Readonly<Record<number, number>>;

/** O projeto aberto, para todo o resto do app. */
export function projetoEmUso(v: Vista): number | null { return v.ids[v.emUso] ?? null; }

/** A pessoa clicou ou pôs o foco no lado desse projeto. */
export function usar(v: Vista, id: number): Vista {
  const i = v.ids.indexOf(id);
  return i < 0 || i === v.emUso ? v : { ...v, emUso: i as 0 | 1 };
}

export function outroLado(v: Vista): Vista { return v.ids.length < 2 ? v : { ...v, emUso: v.emUso === 0 ? 1 : 0 }; }

/** Abrir um projeto (pelo menu, por uma pasta): vai para o lado dele, abre ao lado ou toma o lado em uso. */
export function escolher(v: Vista, id: number): Vista {
  if (v.ids.includes(id)) return usar(v, id);
  if (!v.ligada || v.ids.length === 0) return { ...v, ids: [id], emUso: 0 };
  if (v.ids.length === 1) return { ...v, ids: [v.ids[0]!, id], emUso: 1 };
  return { ...v, ids: v.ids.map((x, i) => (i === v.emUso ? id : x)) };
}

/** O X do lado, "Fechar projeto" ou um projeto removido. */
export function tirar(v: Vista, id: number): Vista {
  return v.ids.includes(id) ? { ...v, ids: v.ids.filter((x) => x !== id), emUso: 0 } : v;
}

/** À direita entra um projeto com terminais abertos ou, se não há, o primeiro da lista: o efeito aparece na hora. */
export function ligar(v: Vista, projetos: readonly ComId[], contagem: Contagem): Vista {
  const aberto = projetoEmUso(v);
  const ligada: Vista = { ...v, ligada: true, emUso: 0 };
  if (aberto === null) return { ...ligada, ids: [] };
  const outros = projetos.filter((p) => p.id !== aberto);
  const direita = outros.find((p) => (contagem[p.id] ?? 0) > 0) ?? outros[0];
  return { ...ligada, ids: direita ? [aberto, direita.id] : [aberto] };
}

export function desligar(v: Vista): Vista {
  const aberto = projetoEmUso(v);
  return { ...v, ligada: false, ids: aberto === null ? [] : [aberto], emUso: 0 };
}

// ---------- o que é gravado ----------

export function valorLados({ ids, proporcao, emUso }: Vista): { ids: number[]; proporcao: number; emUso: number } {
  return { ids: [...ids], proporcao, emUso };
}

/** A vista ao abrir o app. Sem valor gravado que sirva, é a de quem acabou de ligar a opção com o primeiro da lista aberto. */
export function lerVista(ligada: unknown, salvo: unknown, projetos: readonly ComId[], contagem: Contagem): Vista {
  const s = (typeof salvo === 'object' && salvo !== null ? salvo : {}) as Record<string, unknown>;
  const proporcao = typeof s.proporcao === 'number' && s.proporcao > 0 && s.proporcao < 1 ? s.proporcao : MEIO;
  const primeiro: Vista = { ligada: false, ids: projetos.slice(0, 1).map((p) => p.id), emUso: 0, proporcao };
  if (ligada !== true) return primeiro;
  const gravados: unknown[] = Array.isArray(s.ids) && s.ids.length <= 2 && new Set(s.ids).size === s.ids.length ? s.ids : [];
  const ids = gravados.filter((id): id is number => projetos.some((p) => p.id === id)); // os removidos saem da vista
  if (ids.length === 0) return ligar(primeiro, projetos, contagem);
  return { ligada: true, ids, emUso: ids.length === 2 && s.emUso === 1 ? 1 : 0, proporcao };
}

// ---------- as telas montadas: uma por projeto aberto nesta execução do app (telas/lados.ts) ----------

/**
 * O que a tela de um projeto montado faz agora. `aVista`: aparece. `escondida`: está na vista, mas a janela só tem largura para
 * o lado em uso. `guardada`: fora da vista, ou o app está em outra tela; ela continua montada, recebendo a saída dos terminais,
 * mas não pede nada ao main (git, vigia da pasta) nem mede os terminais, até aparecer de novo.
 */
export type SituacaoTela = 'aVista' | 'escondida' | 'guardada';
export function situacaoDaTela(id: number, v: Vista, naTela: readonly number[], mostrando: boolean): SituacaoTela {
  if (!mostrando || !v.ids.includes(id)) return 'guardada';
  return naTela.includes(id) ? 'aVista' : 'escondida';
}

/** Começo dos ids da tela que monta: o primeiro que nenhuma das montadas usa (os ids da página não podem se repetir). */
export function prefixoLivre(usados: Iterable<string>): string {
  const u = new Set(usados);
  for (let n = 1; ; n++) {
    const p = n === 1 ? 'tt' : `tt${n}`;
    if (!u.has(p)) return p;
  }
}

// ---------- larguras ----------

/** Os que aparecem numa área dessa largura: se não cabem dois, só o lado em uso. */
export function projetosNaTela(v: Vista, largura: number): readonly number[] {
  return v.ids.length < 2 || largura >= 2 * LADO_MINIMO + DIVISORIA ? v.ids : [v.ids[v.emUso]!];
}

const limitar = (px: number, largura: number): number => Math.min(Math.max(px, LADO_MINIMO), largura - DIVISORIA - LADO_MINIMO);

/** Em px, com os dois lados à vista numa área dessa largura. É a mesma conta que o grid do app.css faz. */
export function larguraEsquerda(proporcao: number, largura: number): number { return limitar(proporcao * (largura - DIVISORIA), largura); }

/** A divisória foi levada a `x` px do começo da área. */
export function proporcaoEm(x: number, largura: number): number { return limitar(x, largura) / (largura - DIVISORIA); }

/** null: a tecla não é da divisória. */
export function proporcaoDaTecla(tecla: string, proporcao: number, largura: number): number | null {
  const atual = larguraEsquerda(proporcao, largura);
  switch (tecla) {
    case 'ArrowLeft': return proporcaoEm(atual - PASSO, largura);
    case 'ArrowRight': return proporcaoEm(atual + PASSO, largura);
    case 'Home': return proporcaoEm(0, largura);
    case 'End': return proporcaoEm(largura, largura);
    case 'Enter': return MEIO;
    default: return null;
  }
}

/** Para o leitor de tela: a parte da esquerda, em porcentagem. */
export function faixaDaDivisoria(proporcao: number, largura: number): { agora: number; min: number; max: number } {
  const parte = (px: number): number => Math.round((limitar(px, largura) / (largura - DIVISORIA)) * 100);
  return { agora: parte(proporcao * (largura - DIVISORIA)), min: parte(0), max: parte(largura) };
}
