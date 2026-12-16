// Validação da pasta de um projeto (abrir, soltar ou reabrir um recente). Sem Electron: testável.
import { statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { CodigoErro } from '../shared/api.ts';

export type PastaVerificada = { ok: true; caminho: string } | { ok: false; erro: string; codigo?: CodigoErro };

const INEXISTENTE: PastaVerificada = { ok: false, erro: 'A pasta escolhida não existe ou não é uma pasta.', codigo: 'inexistente' };

/** Caminho absoluto e local, sem olhar o disco. */
function verificarCaminho(bruto: unknown): PastaVerificada {
  if (typeof bruto !== 'string' || !bruto || !path.isAbsolute(bruto)) return { ok: false, erro: 'Caminho inválido.' };
  if (/^[\\/]{2}/.test(bruto)) return { ok: false, erro: 'Pastas de rede (\\\\servidor\\pasta) não são aceitas. Use uma pasta local.' };
  return { ok: true, caminho: path.resolve(bruto) };
}

/**
 * Caminho absoluto, local e de uma pasta que existe. Pasta que sumiu (ou virou arquivo) devolve
 * codigo 'inexistente': o renderer tira o projeto dos recentes.
 */
export function verificarPastaProjeto(bruto: unknown): PastaVerificada {
  const v = verificarCaminho(bruto);
  try {
    return !v.ok || statSync(v.caminho).isDirectory() ? v : INEXISTENTE;
  } catch {
    return INEXISTENTE;
  }
}

/** A mesma conferência, sem parar o app: numa unidade de rede que caiu, o Windows pode levar uns 20 s para responder. */
export async function verificarPastaSemTravar(bruto: unknown): Promise<PastaVerificada> {
  const v = verificarCaminho(bruto);
  try {
    return !v.ok || (await stat(v.caminho)).isDirectory() ? v : INEXISTENTE;
  } catch {
    return INEXISTENTE;
  }
}
