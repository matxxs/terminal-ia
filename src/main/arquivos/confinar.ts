// O caminho pedido pela tela resolvido de verdade, dentro da pasta do projeto. Atalhos e links que apontam para fora contam como
// fora, e um link para a rede nunca é seguido (seguir podia esperar a rede e mandar as credenciais do Windows ao servidor).
import { lstat, readlink, realpath } from 'node:fs/promises';
import path from 'node:path';
import { partesDoCaminho } from '../../shared/arquivos.ts';
import { caminhoDeRede } from '../git.ts';

export type Resolvido = { ok: true; caminho: string } | { ok: false; motivo: 'invalido' | 'fora' | 'ausente' };

/** `alvo` é `raiz` ou fica dentro dela (os dois já resolvidos; no Windows sem diferenciar maiúsculas). */
export function dentro(raiz: string, alvo: string, p: Pick<typeof path, 'relative' | 'isAbsolute' | 'sep'> = path): boolean {
  const r = p.relative(raiz, alvo);
  return r === '' || (!r.startsWith('..' + p.sep) && r !== '..' && !p.isAbsolute(r));
}

const naoExiste = (e: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException)?.code ?? '');

/**
 * Um passo do caminho: se é um link (ou junção), só é seguido se apontar para dentro do projeto, e nunca para a rede ou um
 * dispositivo (\\servidor, //servidor, \\?\, \\.\). Assim nada fora da pasta é olhado, nem o que há dentro de um link para fora.
 */
async function passo(raiz: string, c: string): Promise<string | null> {
  if (!(await lstat(c)).isSymbolicLink()) return c;
  if (caminhoDeRede(await readlink(c))) return null;
  const real = await realpath(c);
  return caminhoDeRede(real) || !dentro(raiz, real) ? null : real;
}

/** Pasta do projeto resolvida (null: não existe mais, ou é de rede). */
export async function raizReal(pasta: string): Promise<string | null> {
  if (caminhoDeRede(pasta)) return null;
  try { return await realpath(pasta); } catch { return null; }
}

/** `relativo` ("" é a própria pasta), com "/", resolvido dentro de `raiz` (já resolvida por raizReal). */
export async function resolverNoProjeto(raiz: string, relativo: unknown): Promise<Resolvido> {
  const partes = partesDoCaminho(relativo);
  if (!partes) return { ok: false, motivo: 'invalido' };
  let atual = raiz;
  try {
    for (const p of partes) {
      const seguido = await passo(raiz, path.join(atual, p));
      if (seguido === null) return { ok: false, motivo: 'fora' };
      atual = seguido;
    }
    const real = await realpath(atual);
    if (caminhoDeRede(real) || !dentro(raiz, real)) return { ok: false, motivo: 'fora' };
    return { ok: true, caminho: real };
  } catch (e) {
    if (naoExiste(e)) return { ok: false, motivo: 'ausente' };
    throw e;
  }
}
