// Parâmetro "Codex sem histórico no terminal", em Configurações → Parâmetros. Desligado (padrão), o Codex abre com --no-alt-screen:
// a conversa vai para o histórico do terminal e a roda do mouse rola, como no Claude.
export const CHAVE_CODEX_TELA_CHEIA = 'codex.telaCheia';
export const CODEX_TELA_CHEIA_PADRAO = false;

const RECUSA = 'Escolha ligado ou desligado.';

/** O motivo de o valor não servir; null se é booleano. */
export const erroDaTelaCheia = (valor: unknown): string | null => (typeof valor === 'boolean' ? null : RECUSA);

/** O que vale para o valor lido do banco: sem chave ou com valor que não se entende, sem tela cheia (false). */
export const telaCheiaDe = (valor: unknown): boolean => (typeof valor === 'boolean' ? valor : CODEX_TELA_CHEIA_PADRAO);

/** Argumentos que o Codex recebe antes de tudo o mais (e do pedido inicial, sempre o último): `--no-alt-screen` sem tela cheia. */
export const argumentosDoCodex = (telaCheia: boolean): string[] => (telaCheia ? [] : ['--no-alt-screen']);
