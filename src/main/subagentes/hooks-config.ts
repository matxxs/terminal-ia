import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Gera <userData>/hooks/: hook.cjs (cópia de dist/main/hook.cjs), claude-settings.json (com os painéis de subagente) e
// claude-sessao.json (sem eles), que o app passa ao Claude com --settings. Nada em ~/.claude é lido ou alterado.
// SessionStart traz o código da conversa de cada aba, que volta ao reabrir o app (src/shared/retomada.ts).
export const EVENTOS_HOOK = ['SubagentStart', 'SubagentStop', 'SessionEnd', 'SessionStart'] as const;
export type EventoHook = typeof EVENTOS_HOOK[number];
/** Sem os painéis de subagente: só o gancho que guarda o código da conversa. */
export const EVENTOS_SESSAO: readonly EventoHook[] = ['SessionStart'];
export const VAR_TERMINAL = 'TERMINAL_IA_TERMINAL_ID';
// O comando do hook passa pelo shell (cmd no Windows) e o caminho do settings pode passar por um shim .cmd.
const PROIBIDOS = /["%^&|<>$`\u0000-\u001f\u007f]/;

export function caminhoSeguroParaComando(p: string): string | null {
  if (!p || PROIBIDOS.test(p)) return null;
  return p.replaceAll('\\', '/');
}

export function montarConfigHooks(arquivoHookSeguro: string, eventos: readonly EventoHook[] = EVENTOS_HOOK): string {
  const hooks: Record<string, unknown> = {};
  for (const ev of eventos) {
    hooks[ev] = [{ hooks: [{ type: 'command', command: `node "${arquivoHookSeguro}" ${ev}`, async: true }] }];
  }
  return JSON.stringify({ hooks }, null, 2) + '\n';
}

export interface OpcoesHooks { pastaUserData: string; fonteHook: string; nodeDisponivel: boolean }
export type ResultadoHooks =
  | { ok: true; pastaHooks: string; arquivoSettings: string; arquivoSessao: string; arquivoHook: string; pastaFila: string }
  | { ok: false; motivo: string };

function gravarSeMudou(arquivo: string, conteudo: string): void {
  const atual = (): string | null => { try { return readFileSync(arquivo, 'utf8'); } catch { return null; } };
  if (atual() === conteudo) return;
  // Grava num nome temporário na mesma pasta e renomeia por cima: o hook nunca lê meio arquivo.
  const temporario = `${arquivo}.${process.pid}.tmp`;
  try {
    writeFileSync(temporario, conteudo);
    try {
      renameSync(temporario, arquivo);
    } catch (e) {
      if (atual() !== conteudo) throw e;
    }
  } finally {
    rmSync(temporario, { force: true });
  }
}

export const pastaDaFila = (pastaUserData: string): string => path.join(pastaUserData, 'hooks', 'fila');

export function prepararHooks(o: OpcoesHooks): ResultadoHooks {
  if (!o.nodeDisponivel) return { ok: false, motivo: 'Node.js não encontrado no PATH.' };
  const pastaHooks = path.join(o.pastaUserData, 'hooks');
  const arquivoHook = path.join(pastaHooks, 'hook.cjs');
  const arquivoSettings = path.join(pastaHooks, 'claude-settings.json');
  const arquivoSessao = path.join(pastaHooks, 'claude-sessao.json');
  const pastaFila = pastaDaFila(o.pastaUserData);
  const seguro = caminhoSeguroParaComando(arquivoHook);
  if (!seguro || !caminhoSeguroParaComando(arquivoSettings) || !caminhoSeguroParaComando(arquivoSessao)) {
    return { ok: false, motivo: 'A pasta de dados do app tem um caractere que o Windows não aceita num comando.' };
  }
  try {
    mkdirSync(pastaFila, { recursive: true });
    gravarSeMudou(arquivoHook, readFileSync(o.fonteHook, 'utf8'));
    gravarSeMudou(arquivoSettings, montarConfigHooks(seguro));
    gravarSeMudou(arquivoSessao, montarConfigHooks(seguro, EVENTOS_SESSAO));
  } catch (e) {
    return { ok: false, motivo: `Não foi possível preparar os hooks: ${(e as Error).message}` };
  }
  return { ok: true, pastaHooks, arquivoSettings, arquivoSessao, arquivoHook, pastaFila };
}
