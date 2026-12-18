// Lógica pura (sem DOM) da grade de terminais (Configurações › Parâmetros › "Dividir a tela entre os terminais do projeto"):
// quantos terminais ficam à vista, quais e em que parte. Testada em test/grade-logica.test.ts.

/** Do 7º terminal em diante, só na aba. */
export const MAX_A_VISTA = 6;
/** Menor parte, em px: sem espaço para isso, a grade mostra menos terminais. */
export const PARTE_MIN_LARGURA = 360;
export const PARTE_MIN_ALTURA = 180;
/** A linha entre as partes (o `gap` de `.tt-pilha.tt-grade`, em app.css). */
export const VAO = 1;
/** Colunas da grade no CSS: 6 dividem uma linha em 1, 2 ou 3 partes iguais. */
export const COLUNAS = 6;

/** Quantos terminais em cada linha, de cima para baixo. */
export const FORMAS: Readonly<Record<number, readonly number[]>> = { 1: [1], 2: [2], 3: [2, 1], 4: [2, 2], 5: [3, 2], 6: [3, 3] };

export interface Area { largura: number; altura: number }
/** Uma parte: linha e coluna (contando de 1) e quantas das 6 colunas ela ocupa. */
export interface Parte { id: string; linha: number; coluna: number; colunas: number }
export interface Grade { linhas: number; partes: Parte[] }

/**
 * Recolher e expandir (spec, seção 4b): estado da tela de cada projeto, só na memória, nunca gravado. `recolhidos`: os que a
 * pessoa tirou da grade (ficam só na aba, marcada "recolhido"); `expandido`: o que ocupa a área inteira (null: nenhum). Nenhuma
 * função muda o objeto que recebe.
 */
export interface Recolha { readonly recolhidos: readonly string[]; readonly expandido: string | null }
export const SEM_RECOLHA: Recolha = { recolhidos: [], expandido: null };

/** O expandido, se ainda existe e não está recolhido; senão null. */
function expandidoEm(ids: readonly string[], r: Recolha): string | null {
  const { expandido } = r;
  return expandido !== null && ids.includes(expandido) && !r.recolhidos.includes(expandido) ? expandido : null;
}

/** A forma de `k` cabe na área: cada parte com o mínimo, descontadas as linhas entre elas. */
export function cabe(k: number, area: Area): boolean {
  const forma = FORMAS[k];
  if (!forma) return false;
  const porLinha = Math.max(...forma);
  const largura = (area.largura - VAO * (porLinha - 1)) / porLinha;
  const altura = (area.altura - VAO * (forma.length - 1)) / forma.length;
  return largura >= PARTE_MIN_LARGURA && altura >= PARTE_MIN_ALTURA;
}

/** Quantos dos `n` ficam à vista: a maior quantidade, até 6, cuja forma cabe. Um sempre cabe (ocupa a área, como sem a grade). */
export function quantosAVista(n: number, area: Area): number {
  for (let k = Math.min(n, MAX_A_VISTA); k > 1; k--) if (cabe(k, area)) return k;
  return Math.min(n, 1);
}

/**
 * Do usado mais recentemente ao mais antigo: `foco` na frente, depois os de `usados` que ainda existem e, no fim, os que nunca
 * tiveram o foco, na ordem das abas (`ids`).
 */
export function ordemDeUso(ids: readonly string[], usados: readonly string[], foco: string | null): string[] {
  const existe = new Set(ids);
  const frente = foco !== null && existe.has(foco) ? [foco] : [];
  const conhecidos = [...new Set(usados)].filter((id) => id !== foco && existe.has(id));
  const visto = new Set([...frente, ...conhecidos]);
  return [...frente, ...conhecidos, ...ids.filter((id) => !visto.has(id))];
}

/**
 * Os que cabem, entre os usados mais recentemente (`uso`), dispostos na ordem das abas (`ids`), linha a linha. Os recolhidos ficam
 * de fora e não contam no limite de 6; com um expandido (que existe e não está recolhido), só ele, na área inteira.
 */
export function montarGrade(ids: readonly string[], uso: readonly string[], area: Area, recolha: Recolha = SEM_RECOLHA): Grade {
  const expandido = expandidoEm(ids, recolha);
  if (expandido !== null) return { linhas: 1, partes: [{ id: expandido, linha: 1, coluna: 1, colunas: COLUNAS }] };
  const candidatos = ids.filter((id) => !recolha.recolhidos.includes(id));
  const k = quantosAVista(candidatos.length, area);
  const recentes = new Set(ordemDeUso(candidatos, uso, null).slice(0, k));
  const aVista = candidatos.filter((id) => recentes.has(id));
  const forma = FORMAS[k] ?? [];
  const partes: Parte[] = [];
  forma.forEach((n, i) => {
    const colunas = COLUNAS / n;
    for (let j = 0; j < n; j++) partes.push({ id: aVista[partes.length]!, linha: i + 1, coluna: j * colunas + 1, colunas });
  });
  return { linhas: forma.length, partes };
}

/** O `grid-area` da parte. */
export function areaDaParte(p: Parte): string {
  return `${p.linha} / ${p.coluna} / span 1 / span ${p.colunas}`;
}

/**
 * Quem fica com o foco depois de fechar `fechado`: o mesmo, se era outro; senão o usado mais recentemente que ficou à vista, fora
 * dos `recolhidos` (`usados`: a ordem de uso lembrada; quem nunca teve o foco vem depois, na ordem das abas `ids`). Se só sobraram
 * recolhidos, o usado mais recentemente entre eles, que sai da recolha; se nenhum tem registro de uso, o vizinho de aba (o da direita
 * ou, sem ele, o da esquerda). null: não sobrou nenhum terminal.
 */
export function focoAposFechar(ids: readonly string[], usados: readonly string[], foco: string, fechado: string, recolhidos: readonly string[] = []): string | null {
  if (foco !== fechado) return foco;
  const restantes = ids.filter((id) => id !== fechado);
  const conhecidos = [...new Set(usados)].filter((id) => restantes.includes(id));
  const ordem = ordemDeUso(restantes, usados, null);
  const i = ids.indexOf(fechado);
  return ordem.find((id) => !recolhidos.includes(id)) ?? conhecidos[0] ?? ids[i + 1] ?? ids[i - 1] ?? null;
}

/** A ordem de uso com um terminal que acabou de ser criado sem receber o foco: ele aparece, e o com o foco continua na frente. */
export function comNovo(uso: readonly string[], novo: string): string[] {
  return [...uso.slice(0, 1), novo, ...uso.slice(1)];
}

/** Quantas partes a grade teria: a tela compara com as que tem para saber se a área que mudou de tamanho pede outra grade. */
export function quantosNaGrade(ids: readonly string[], area: Area, recolha: Recolha = SEM_RECOLHA): number {
  return montarGrade(ids, [], area, recolha).partes.length;
}

/** Recolher (botão da aba, Ctrl+Shift+M): sai da grade e, se era o expandido, a grade volta com os outros. */
export function recolher(r: Recolha, id: string): Recolha {
  if (r.recolhidos.includes(id)) return r;
  return { recolhidos: [...r.recolhidos, id], expandido: r.expandido === id ? null : r.expandido };
}

/** A aba mostrou o terminal (clique, setas, Ctrl+Tab): ele perde a marca e, havendo um expandido, passa a ser o expandido. */
export function trazer(r: Recolha, id: string): Recolha {
  const expandido = r.expandido === null ? null : id;
  if (!r.recolhidos.includes(id) && expandido === r.expandido) return r;
  return { recolhidos: r.recolhidos.filter((x) => x !== id), expandido };
}

/** Expandir ou restaurar (botão da aba, Ctrl+Shift+Enter): o expandido volta à grade; outro passa a ser o expandido. Recolhido: nada. */
export function alternarExpandido(r: Recolha, id: string): Recolha {
  if (r.recolhidos.includes(id)) return r;
  return { recolhidos: r.recolhidos, expandido: r.expandido === id ? null : id };
}

/**
 * Os botões que a aba de um terminal tem antes do X, na grade: 'parte', Recolher e Expandir (cada um dos que estão na tela, com 2 ou
 * mais nela; a parte dele também tem a borda); 'expandido', Restaurar a divisão; null, nenhum (1 só na tela, recolhido, sem lugar
 * na grade ou sem a grade, `g` null).
 */
export type BotoesDaAba = 'parte' | 'expandido' | null;
export function botoesDaAba(g: Grade | null, r: Recolha, id: string): BotoesDaAba {
  if (g === null || !g.partes.some((p) => p.id === id)) return null;
  if (r.expandido === id) return 'expandido';
  return g.partes.length >= 2 ? 'parte' : null;
}

/** O terminal fechou: sai dos recolhidos e, se era o expandido, a grade volta. */
export function tirarDaRecolha(r: Recolha, id: string): Recolha {
  if (!r.recolhidos.includes(id) && r.expandido !== id) return r;
  return { recolhidos: r.recolhidos.filter((x) => x !== id), expandido: r.expandido === id ? null : r.expandido };
}

/** "Começar uma nova": a conversa nova fica no lugar da antiga, também recolhida ou expandida. */
export function trocarNaRecolha(r: Recolha, antigo: string, novo: string): Recolha {
  if (!r.recolhidos.includes(antigo) && r.expandido !== antigo) return r;
  return { recolhidos: r.recolhidos.map((x) => (x === antigo ? novo : x)), expandido: r.expandido === antigo ? novo : r.expandido };
}

/**
 * Com quem fica o foco na grade: o expandido, se há; `foco`, se não está recolhido; senão o usado mais recentemente que não está.
 * Sem nenhum à vista (não acontece: o último a sair da tela deixa outro à vista), `foco` mesmo.
 */
export function focoNaGrade(ids: readonly string[], uso: readonly string[], foco: string | null, r: Recolha): string | null {
  const expandido = expandidoEm(ids, r);
  if (expandido !== null) return expandido;
  if (foco === null || !r.recolhidos.includes(foco)) return foco;
  return ordemDeUso(ids, uso, null).find((id) => !r.recolhidos.includes(id)) ?? foco;
}
