// Como o Chat chama o Codex: uma execução por pergunta (`codex exec`), com opções fixas e a pergunta pela entrada.
// Medido no Codex 0.175.0, contra uma API falsa e sem conta; desenho em
// docs/superpowers/specs/2026-12-10-terminal-ia-v2-chat-ias-design.md.
import { DA_SESSAO_DE_FORA, acharPrograma, montarComando } from './comando.ts';
import type { Ambiente, Comando } from './comando.ts';

/** Vai na linha de comando: sem aspas, %, ^, &, |, <, >, ! nem quebra de linha (montarComando recusa). */
export const INSTRUCAO_CODEX = 'Você responde dúvidas rápidas na tela de conversa de um aplicativo de computador. Responda no idioma da '
  + 'pergunta, de forma direta e curta, em Markdown, sem HTML e sem imagens. Você só conversa e pesquisa na internet: não lê nem altera '
  + 'arquivos, não executa comandos, não usa outras ferramentas e não vê a tela da pessoa. Pesquise quando a resposta depender de '
  + 'informação recente e mostre o endereço das fontes.';

/** Ferramentas de comando, arquivo, imagem, agentes e o que roda fora da pergunta. Não o code_mode_host: nele vive a pesquisa. */
const DESLIGADAS = [
  'shell_tool', 'unified_exec', 'view_image', 'image_generation', 'multi_agent', 'multi_agent_v2', 'hooks', 'plugins', 'apps',
  'browser_use', 'browser_use_external', 'computer_use', 'in_app_browser', 'memories', 'goals', 'sleep_tool', 'tool_suggest',
  'skill_mcp_dependency_install', 'shell_snapshot', 'daemon_auto_start', 'daemon_updates', 'remote_plugin', 'workspace_dependencies',
  'tool_call_mcp_elicitation', 'unbounded_connection_retries',
];

/**
 * --ignore-user-config deixa de fora a configuração, o MCP e os ganchos da pessoa e mantém o login dela; --ephemeral não grava a
 * sessão; read-only com approval_policy=never recusa escrever sem perguntar. O "-" final: a pergunta vem toda pela entrada.
 * A pasta é a de trabalho do processo (a neutra), e não -C: nenhum caminho na linha de comando.
 */
export const ARGUMENTOS_CODEX: readonly string[] = [
  'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check',
  '--sandbox', 'read-only', '--color', 'never',
  '-c', 'approval_policy=never', '-c', 'web_search=live', '-c', 'project_doc_max_bytes=0',
  '-c', 'skills.bundled.enabled=false', '-c', 'skills.include_instructions=false',
  '-c', 'history.persistence=none', '-c', 'analytics.enabled=false', '-c', 'feedback.enabled=false',
  '-c', 'check_for_update_on_startup=false', '-c', 'model_reasoning_summary=auto',
  '-c', `developer_instructions=${INSTRUCAO_CODEX}`,
  ...DESLIGADAS.flatMap((f) => ['--disable', f]),
  '-',
];

const INSTRUCAO_AVULSA_CODEX = 'Você escreve a mensagem de um commit git a partir das mudanças que recebe. Responda só com a mensagem. '
  + 'Você não usa ferramentas: não lê nem altera arquivos, não executa comandos e não pesquisa na internet.';

/** A pergunta avulsa (a mensagem do commit): como a do Chat, mas sem a pesquisa na internet e com a instrução dela. */
export const ARGUMENTOS_AVULSOS_CODEX: readonly string[] = ARGUMENTOS_CODEX.map((a) => (a === 'web_search=live' ? 'web_search=disabled'
  : a === `developer_instructions=${INSTRUCAO_CODEX}` ? `developer_instructions=${INSTRUCAO_AVULSA_CODEX}` : a));

/** A medida: os nomes das opções desligadas mudam de uma versão para outra. */
export const VERSAO_MINIMA_CODEX = '0.175.0';

export function versaoServeCodex(versao: string): boolean {
  return versao.localeCompare(VERSAO_MINIMA_CODEX, 'en', { numeric: true }) >= 0;
}

export const acharCodex = (env: Ambiente = process.env): string | null => acharPrograma('codex', env);

/** O codex.cmd do npm chama o node, que chama o codex.exe: o mesmo cuidado do Claude com o cmd.exe. */
export const montarComandoCodex = (caminho: string, args: readonly string[], env: Ambiente): Comando =>
  montarComando(caminho, args, env, 'TERMINAL_IA_CODEX');

/** Variáveis que o Codex põe nos processos que abre: existem aqui se o app foi aberto de dentro dele. */
const DO_CODEX_DE_FORA = /^CODEX_(SANDBOX\w*|THREAD_ID)$/i;

/** `dados`: pasta do app para os bancos que o Codex grava (CODEX_SQLITE_HOME); sem ela, iriam para a pasta do Codex da pessoa. */
export function ambienteDoCodex(env: Ambiente, dados: string): Ambiente {
  const limpo = Object.fromEntries(Object.entries(env).filter(([k]) => !DA_SESSAO_DE_FORA.test(k) && !DO_CODEX_DE_FORA.test(k)
    && !/^(CODEX_SQLITE_HOME|RUST_LOG|NoDefaultCurrentDirectoryInExePath)$/i.test(k)));
  return { ...limpo, NoDefaultCurrentDirectoryInExePath: '1', CODEX_SQLITE_HOME: dados, RUST_LOG: 'error' };
}
