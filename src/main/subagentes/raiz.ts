import { lstatSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Caminho real de `arquivo` se ele (com todos os links simbólicos e junções resolvidos) fica sob a raiz real;
 * senão null. O arquivo pode ainda não existir: resolve-se o ancestral mais próximo que existe.
 */
export function caminhoRealDentroDaRaiz(arquivo: string, raiz: string): string | null {
  let realRaiz: string;
  try { realRaiz = realpathSync(raiz); } catch { return null; }
  let atual = path.resolve(arquivo);
  const resto: string[] = [];
  let real: string;
  for (;;) {
    try { real = realpathSync(atual); break; } catch (e) {
      const codigo = (e as NodeJS.ErrnoException).code;
      if (codigo !== 'ENOENT' && codigo !== 'ENOTDIR') return null;
      // Existe mas não resolve (link pendurado): pode passar a apontar para fora depois.
      try { lstatSync(atual); return null; } catch { /* não existe mesmo */ }
      const pai = path.dirname(atual);
      if (pai === atual) return null;
      resto.unshift(path.basename(atual));
      atual = pai;
    }
  }
  const final = path.join(real, ...resto);
  const rel = path.relative(realRaiz, final);
  // path.relative compara em minúsculas no Windows; o sinal Kelvin (U+212A) vira "k" e enganaria. Exige também maiúsculas.
  const prefixo = final.slice(0, realRaiz.length);
  if (process.platform === 'win32' ? prefixo.toLowerCase() !== realRaiz.toLowerCase() || prefixo.toUpperCase() !== realRaiz.toUpperCase() : prefixo !== realRaiz) return null;
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return null;
  return final;
}

/** O arquivo já aberto (`ino`) é o mesmo do caminho real, e esse caminho fica sob a raiz. */
export function abertoDentroDaRaiz(arquivo: string, raiz: string, ino: bigint): boolean {
  const real = caminhoRealDentroDaRaiz(arquivo, raiz);
  if (!real) return false;
  try { return statSync(real, { bigint: true }).ino === ino; } catch { return false; }
}
