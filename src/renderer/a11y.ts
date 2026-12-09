export const SELETOR_FOCAVEL =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function destinoDoTab(focaveis: HTMLElement[] | { id?: string }[], ativo: unknown, voltando: boolean): number {
  const total = focaveis.length;
  if (total === 0) return -1;
  const i = (focaveis as unknown[]).indexOf(ativo);
  if (i < 0) return voltando ? total - 1 : 0;
  return voltando ? (i === 0 ? total - 1 : i - 1) : (i === total - 1 ? 0 : i + 1);
}

export function indiceDaTecla(tecla: string, indice: number, total: number): number | null {
  if (total <= 0) return null;
  switch (tecla) {
    case 'ArrowRight': case 'ArrowDown': return (indice + 1) % total;
    case 'ArrowLeft': case 'ArrowUp': return (indice - 1 + total) % total;
    case 'Home': return 0;
    case 'End': return total - 1;
    default: return null;
  }
}
