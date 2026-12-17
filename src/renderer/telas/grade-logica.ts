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

/** Os que cabem, entre os usados mais recentemente (`uso`), dispostos na ordem das abas (`ids`), linha a linha. */
export function montarGrade(ids: readonly string[], uso: readonly string[], area: Area): Grade {
  const k = quantosAVista(ids.length, area);
  const recentes = new Set(ordemDeUso(ids, uso, null).slice(0, k));
  const aVista = ids.filter((id) => recentes.has(id));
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

/** Quem fica com o foco depois de fechar `fechado`: o mesmo, se era outro; senão o usado mais recentemente que ficou (null: era o último). */
export function focoAposFechar(uso: readonly string[], foco: string, fechado: string): string | null {
  if (foco !== fechado) return foco;
  return uso.find((id) => id !== fechado) ?? null;
}

/** A ordem de uso com um terminal que acabou de ser criado sem receber o foco: ele aparece, e o com o foco continua na frente. */
export function comNovo(uso: readonly string[], novo: string): string[] {
  return [...uso.slice(0, 1), novo, ...uso.slice(1)];
}
