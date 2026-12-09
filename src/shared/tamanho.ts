export const MAX_COLS = 1000;
export const MAX_ROWS = 500;

/** Limita o tamanho do terminal; devolve null se os valores não forem números finitos. */
export function limitarTamanho(cols: unknown, rows: unknown): { cols: number; rows: number } | null {
  if (typeof cols !== 'number' || typeof rows !== 'number' || !Number.isFinite(cols) || !Number.isFinite(rows)) return null;
  const c = Math.min(MAX_COLS, Math.max(1, Math.round(cols)));
  const r = Math.min(MAX_ROWS, Math.max(1, Math.round(rows)));
  return { cols: c, rows: r };
}
