// Como o Chat chama o Claude Code: qual programa, com quais opções (fixas) e em que ambiente.
import { acharNoPath } from '../clis.ts';
import { abrirFilho, doSistema, matarArvore, variavel } from './filho.ts';
import type { Ambiente } from './filho.ts';

export type { Ambiente };
/** `literal`: os argumentos já estão escritos como o cmd.exe espera, sem as aspas do Node. */
export interface Comando { arquivo: string; args: string[]; literal: boolean; env: Ambiente }

const INSTRUCAO = 'Você responde dúvidas rápidas na tela de conversa de um aplicativo de computador. Responda no idioma da pergunta, '
  + 'de forma direta e curta, em Markdown, sem HTML e sem imagens. Você só conversa e pesquisa na internet com WebSearch: não lê nem '
  + 'altera arquivos, não executa comandos e não vê a tela da pessoa. Pesquise quando a resposta depender de informação recente e '
  + 'mostre o endereço das fontes.';

/**
 * --safe-mode deixa de fora ganchos, plugins, MCP, memória, CLAUDE.md, habilidades e comandos da pessoa e mantém o login e o
 * modelo padrão dela. Não é `--setting-sources ""`: medido no 2.1.341, isso troca o modelo e ainda carrega a memória.
 * --tools é o que existe; --allowedTools dispensa a pergunta de permissão; dontAsk nega o resto sem perguntar.
 */
export const ARGUMENTOS: readonly string[] = [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose',
  '--no-session-persistence', '--safe-mode', '--strict-mcp-config', '--disable-slash-commands',
  '--tools', 'WebSearch', '--allowedTools', 'WebSearch', '--permission-mode', 'dontAsk',
  '--system-prompt', INSTRUCAO,
];

const INSTRUCAO_AVULSA = 'Você escreve a mensagem de um commit git a partir das mudanças que recebe. Responda só com a mensagem. Você '
  + 'não usa ferramentas: não lê nem altera arquivos, não executa comandos e não pesquisa na internet.';

/**
 * A pergunta avulsa (a mensagem do commit): o mesmo isolamento do Chat, sem nenhuma ferramenta (nem a pesquisa: as mudanças do
 * projeto não saem numa busca) e uma volta só. `--tools ""` (dois argumentos, o segundo vazio) é a forma documentada de "nenhuma
 * ferramenta"; montarComando o leva pelo .cmd do npm como "".
 */
export const ARGUMENTOS_AVULSOS: readonly string[] = [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose',
  '--no-session-persistence', '--safe-mode', '--strict-mcp-config', '--disable-slash-commands',
  '--tools', '', '--permission-mode', 'dontAsk', '--max-turns', '1',
  '--system-prompt', INSTRUCAO_AVULSA,
];

/** Primeira com `client_composed` (ver protocolo.ts): antes dela, um "@arquivo" na pergunta iria para o Claude com o conteúdo. */
export const VERSAO_MINIMA = '2.1.280';

export function versaoServe(versao: string): boolean {
  return versao.localeCompare(VERSAO_MINIMA, 'en', { numeric: true }) >= 0;
}

/** Entrada relativa do PATH (".", "bin", "C:bin", "\bin") depende da pasta atual e não vale. */
export function acharPrograma(nome: string, env: Ambiente = process.env): string | null {
  if (process.platform !== 'win32') return acharNoPath(nome, env, process.platform);
  const pastas = (variavel(env, 'PATH') ?? '').split(';').map((d) => d.trim().replace(/^"(.*)"$/, '$1'))
    .filter((d) => /^([a-z]:[\\/]|\\\\)/i.test(d));
  return acharNoPath(nome, { PATH: pastas.join(';'), PATHEXT: '.EXE;.CMD;.BAT' }, 'win32');
}

export const acharClaude = (env: Ambiente = process.env): string | null => acharPrograma('claude', env);

/**
 * O Node não abre .cmd direto, e o cmd.exe interpretaria caracteres do caminho (%, &, ^). Por isso o caminho vai numa
 * variável, que ele troca uma vez só, entre aspas; os argumentos são do app e recusam o que ele interpretaria. O argumento vazio
 * vai como "" (o %* do .cmd o repassa assim, e o node o lê como vazio); direto (.exe), o Node já o põe entre aspas.
 */
export function montarComando(caminho: string, args: readonly string[], env: Ambiente, nomeVariavel: string = 'TERMINAL_IA_CLAUDE'): Comando {
  if (!/\.(cmd|bat)$/i.test(caminho)) return { arquivo: caminho, args: [...args], literal: false, env };
  const escritos = args.map((a) => {
    if (a === '') return '""';
    if (/["%^&|<>!\r\n]|\\$/.test(a)) throw new Error('Argumento que o cmd.exe interpretaria.');
    return /^[\w.,:-]+$/.test(a) ? a : `"${a}"`;
  });
  return {
    arquivo: doSistema('cmd.exe', env), literal: true, env: { ...env, [nomeVariavel]: caminho },
    args: ['/d', '/v:off', '/s', '/c', `""%${nomeVariavel}%" ${escritos.join(' ')}"`],
  };
}

/** Variáveis que o Claude Code põe nos processos que abre: existem aqui se o app foi aberto de dentro dele. */
export const DA_SESSAO_DE_FORA = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|AI_AGENT|ELECTRON_RUN_AS_NODE|CLAUDE_CODE_(ENTRYPOINT|EXECPATH|(CHILD|SESSION|MESSAGING|STARTER)_.*))$/i;

export function ambienteDoChat(env: Ambiente = process.env): Ambiente {
  const limpo = Object.fromEntries(Object.entries(env).filter(([k]) => !DA_SESSAO_DE_FORA.test(k)));
  return {
    // O padrão é de 10 tentativas, com minutos de espera em cada uma. Com 30 s sem nenhum byte (na API direta, vale também para o
    // começo da resposta), uma conexão morta ainda tem uma segunda chance antes do limite de silêncio do Chat (servico.ts).
    CLAUDE_CODE_MAX_RETRIES: '3',
    CLAUDE_BYTE_STREAM_IDLE_TIMEOUT_MS: '30000',
    // Este limita a resposta inteira no pedido sem stream, que o Claude Code faz depois de uma sobrecarga: menor, corta resposta boa.
    API_TIMEOUT_MS: '300000',
    ...limpo,
    NoDefaultCurrentDirectoryInExePath: '1',
    // Reforço documentado do --safe-mode e do --strict-mcp-config.
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
    // Sem o pedido extra ao modelo que dá nome à sessão.
    CLAUDE_CODE_DISABLE_TERMINAL_TITLE: '1',
  };
}

/** Versão ("2.1.341") ou null se o programa não responde em `limite` ms ou não diz. */
export function lerVersao(c: Comando, pasta: string, limite: number = 10_000, desistir?: AbortSignal): Promise<string | null> {
  return new Promise((pronto) => {
    if (desistir?.aborted) { pronto(null); return; }
    let saida = '';
    try {
      const f = abrirFilho(c, pasta);
      const fim = (): void => { clearTimeout(relogio); desistir?.removeEventListener('abort', matar); pronto(/\b\d+\.\d+\.\d+\b/.exec(saida)?.[0] ?? null); };
      const matar = (): void => { void matarArvore(f).then(() => { f.stdout.destroy(); fim(); }); };
      const relogio = setTimeout(matar, limite);
      desistir?.addEventListener('abort', matar, { once: true });
      f.once('error', fim);
      f.once('close', fim);
      f.stdout.on('data', (d: Buffer) => { if (saida.length < 4096) saida += d.toString('latin1'); });
      f.stderr.resume();
      f.stdin.on('error', () => {});
      f.stdin.end();
    } catch {
      pronto(null);
    }
  });
}
