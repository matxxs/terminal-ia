// Os comandos e as opções de cada IA que tem contas: medidos no Claude Code 2.1.348 (2.1.350 no esforço) e no Codex 0.177.4.
import type { Esforco, IaComConta } from '../../shared/contas.ts';

export const COMANDOS_DE_LOGIN: Readonly<Record<IaComConta, Readonly<Record<'entrar' | 'situacao' | 'sair', readonly string[]>>>> = {
  claude: { entrar: ['auth', 'login'], situacao: ['auth', 'status'], sair: ['auth', 'logout'] },
  codex: { entrar: ['login'], situacao: ['login', 'status'], sair: ['logout'] },
};

/**
 * O nível de esforço numa conversa nova. O Codex não tem opção própria: vai pela configuração. Sem aspas no valor, que ele lê como texto: num
 * atalho .cmd, as aspas fariam a IA abrir sem argumento nenhum.
 */
export const OPCAO_DE_ESFORCO: Readonly<Record<IaComConta, (nivel: Esforco) => string[]>> = {
  claude: (nivel) => ['--effort', nivel],
  codex: (nivel) => ['-c', `model_reasoning_effort=${nivel}`],
};

/**
 * Sem tela cheia, a conversa do Codex fica no histórico do terminal e a roda do mouse rola, como no Claude. O app não sabe que versão do
 * Codex está instalada: a opção só vai se a ajuda dele (`codex --help`) tiver.
 */
export const SEM_TELA_CHEIA = '--no-alt-screen';
/** Sem as cores: com o terminal forçado a colorir (CLICOLOR_FORCE, FORCE_COLOR), a ajuda vem com elas. */
export const ajudaTemSemTelaCheia = (ajuda: string): boolean => /(?:^|\s)--no-alt-screen(?![\w-])/.test(ajuda.replace(/\x1b\[[0-9;]*m/g, ''));
