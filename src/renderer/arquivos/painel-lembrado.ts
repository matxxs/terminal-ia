// Qual painel (Arquivos ou Commit) fica aberto em cada projeto, lembrado entre aberturas do app nas chaves `arquivos.painel` e
// `commit.painel`: a lista dos projetos com ele aberto. A configuração é lida uma vez a cada carga da página.
import { avisar } from '../componentes/avisos.ts';

export const CHAVE_PAINEL = 'arquivos.painel';
export const CHAVE_COMMIT = 'commit.painel';
export type QualPainel = 'arquivos' | 'commit';
const CHAVES: Readonly<Record<QualPainel, string>> = { arquivos: CHAVE_PAINEL, commit: CHAVE_COMMIT };
const FALHA_SALVAR: Readonly<Record<QualPainel, string>> = {
  arquivos: 'Não foi possível salvar se o painel Arquivos fica aberto ou fechado. Vale só até fechar o app.',
  commit: 'Não foi possível salvar se o painel Commit fica aberto ou fechado. Vale só até fechar o app.',
};
/** Projetos com cada painel aberto (config); null: ainda não lido. */
let comPainel: Record<QualPainel, Set<number>> | null = null;
let lendo: Promise<void> | null = null;

const ids = (v: unknown): Set<number> => new Set(Array.isArray(v) ? v.filter((x): x is number => Number.isSafeInteger(x)) : []);
function lerComPainel(): Promise<void> {
  const ler = (chave: string): Promise<Set<number>> => window.api.config.obter<unknown>(chave, []).then(ids, () => new Set<number>());
  lendo ??= Promise.all([ler(CHAVE_PAINEL), ler(CHAVE_COMMIT)]).then(([arquivos, commit]) => { comPainel = { arquivos, commit }; });
  return lendo;
}
function salvarComPainel(qual: QualPainel): void {
  if (!comPainel) return;
  const falhou = (): void => { avisar(FALHA_SALVAR[qual], 'erro'); };
  window.api.config.salvar(CHAVES[qual], [...comPainel[qual]]).then((r) => { if (!r.ok) falhou(); }, falhou);
}

/** Roda `f` com a lembrança já lida: na hora, se ela já foi lida nesta carga da página. */
export const comPaineisLidos = (f: () => void): Promise<void> => (comPainel ? Promise.resolve(f()) : lerComPainel().then(f));
/** O painel que o projeto deixou aberto; null: nenhum (ou ainda não lido). */
export function painelLembrado(projetoId: number): QualPainel | null {
  if (comPainel?.commit.has(projetoId)) return 'commit';
  return comPainel?.arquivos.has(projetoId) ? 'arquivos' : null;
}
/** O projeto agora está com `qual` aberto (null: nenhum): grava só o que mudou. Antes de ler, nada. */
export function lembrarPainel(projetoId: number, qual: QualPainel | null): void {
  if (!comPainel) return;
  for (const q of ['arquivos', 'commit'] as const) {
    const aberto = qual === q;
    if (comPainel[q].has(projetoId) === aberto) continue;
    if (aberto) comPainel[q].add(projetoId); else comPainel[q].delete(projetoId);
    salvarComPainel(q);
  }
}
export function esquecerPainel(projetoId: number): void {
  for (const qual of ['arquivos', 'commit'] as const) if (comPainel?.[qual].delete(projetoId)) salvarComPainel(qual);
}
