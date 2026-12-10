// Validação da pasta de um projeto (abrir, soltar ou reabrir um recente). Sem Electron: testável.
import { statSync } from 'node:fs';
import path from 'node:path';
import type { CodigoErro } from '../shared/api.ts';

export type PastaVerificada = { ok: true; caminho: string } | { ok: false; erro: string; codigo?: CodigoErro };

/**
 * Caminho absoluto, local e de uma pasta que existe. Pasta que sumiu (ou virou arquivo) devolve
 * codigo 'inexistente': o renderer tira o projeto dos recentes.
 */
export function verificarPastaProjeto(bruto: unknown): PastaVerificada {
  if (typeof bruto !== 'string' || !bruto || !path.isAbsolute(bruto)) return { ok: false, erro: 'Caminho inválido.' };
  if (/^[\\/]{2}/.test(bruto)) return { ok: false, erro: 'Pastas de rede (\\\\servidor\\pasta) não são aceitas. Use uma pasta local.' };
  const caminho = path.resolve(bruto);
  let pasta = false;
  try {
    pasta = statSync(caminho).isDirectory();
  } catch {
    pasta = false;
  }
  if (!pasta) return { ok: false, erro: 'A pasta escolhida não existe ou não é uma pasta.', codigo: 'inexistente' };
  return { ok: true, caminho };
}
