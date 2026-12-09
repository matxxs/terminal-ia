export const LIMITE_BUFFER = 200 * 1024;

/** Mantém ~200 KB recentes; só corta ao passar de 2x o limite, em fronteira de linha ou de ESC, sem partir surrogate. */
export function aparar(buffer: string, limite: number = LIMITE_BUFFER): string {
  if (buffer.length <= limite * 2) return buffer;
  let ini = buffer.length - limite;
  const nl = buffer.indexOf('\n', ini);
  if (nl !== -1) ini = nl + 1;
  else {
    const esc = buffer.indexOf('\x1b', ini);
    if (esc !== -1) ini = esc;
    else if (/[\udc00-\udfff]/.test(buffer[ini] ?? '')) ini++;
  }
  return buffer.slice(ini);
}
