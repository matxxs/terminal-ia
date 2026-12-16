// Os comandos oficiais de login de cada IA que tem contas: medidos no Claude Code 2.1.348 e no Codex 0.177.4.
import type { IaComConta } from '../../shared/contas.ts';

export const COMANDOS_DE_LOGIN: Readonly<Record<IaComConta, Readonly<Record<'entrar' | 'situacao' | 'sair', readonly string[]>>>> = {
  claude: { entrar: ['auth', 'login'], situacao: ['auth', 'status'], sair: ['auth', 'logout'] },
  codex: { entrar: ['login'], situacao: ['login', 'status'], sair: ['logout'] },
};
