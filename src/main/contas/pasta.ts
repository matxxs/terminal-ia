// A pasta de cada conta extra e o ambiente em que a IA abre nela. A Principal não tem pasta: é o login que a pessoa já usa fora do app.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ehPrincipal, ID_CONTA_EXTRA, temContas, type Conta, type IaComConta } from '../../shared/contas.ts';
import type { TipoCli } from '../../shared/eventos.ts';

const VARIAVEL_DA_PASTA: Readonly<Record<IaComConta, string>> = { claude: 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME' };
/** Numa conta extra, quem decide é o login dela: isto passaria na frente dele, mandaria o uso para outro lugar ou apontaria para outra conta. */
const FORA_DA_CONTA: ReadonlySet<string> = new Set([
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'ANTHROPIC_BASE_URL', 'OPENAI_BASE_URL',
  'CLAUDE_CONFIG_DIR', 'CODEX_HOME',
]);
/** O login fica no arquivo da pasta, e não no cofre do Windows, onde as contas poderiam se misturar. */
const CONFIG_DO_CODEX = 'cli_auth_credentials_store = "file"\n';

/** `<raiz>/contas/<ia>-<id>`, com `raiz` sendo a pasta de dados do app; null: a Principal. Lança se o id não é de conta desta IA. */
export function pastaDaConta(raiz: string, conta: Pick<Conta, 'id' | 'ia'>): string | null {
  if (ehPrincipal(conta)) return null;
  if (!temContas(conta.ia) || !ID_CONTA_EXTRA.test(conta.id)) throw new Error('Conta inválida');
  return path.join(raiz, 'contas', `${conta.ia}-${conta.id}`);
}

/** A mesma pasta, criada se faltar (o Codex não abre sem ela). Lança se não der para criar. */
export function garantirPasta(raiz: string, conta: Pick<Conta, 'id' | 'ia'>): string | null {
  const pasta = pastaDaConta(raiz, conta);
  if (pasta === null) return null;
  mkdirSync(pasta, { recursive: true });
  if (conta.ia === 'codex') criarConfigDoCodex(path.join(pasta, 'config.toml'));
  return pasta;
}

function criarConfigDoCodex(arquivo: string): void {
  try {
    writeFileSync(arquivo, CONFIG_DO_CODEX, { flag: 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return;
    rmSync(arquivo, { force: true }); // disco cheio: um arquivo pela metade contaria como pronto na próxima vez
    throw e;
  }
}

/**
 * O ambiente da IA nesta conta. `pasta` null (a Principal): a cópia do ambiente, igual. Com pasta: sai o que passaria na frente do
 * login dela, sem diferenciar maiúsculas (no Windows o nome da variável não diferencia, mas esta cópia sim), e entra a pasta.
 */
export function ambienteDaConta(base: NodeJS.ProcessEnv, ia: TipoCli, pasta: string | null): { [k: string]: string } {
  const env = { ...base } as { [k: string]: string };
  if (pasta === null) return env;
  if (!temContas(ia) || !path.isAbsolute(pasta)) throw new Error('Conta inválida'); // pasta vazia abriria a Principal
  for (const k of Object.keys(env)) if (FORA_DA_CONTA.has(k.toUpperCase())) delete env[k];
  env[VARIAVEL_DA_PASTA[ia]] = pasta;
  return env;
}
