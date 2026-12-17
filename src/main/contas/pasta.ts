// A pasta de cada conta extra e o ambiente em que a IA abre nela. A Principal não tem pasta: é o login que a pessoa já usa fora do app.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ehPrincipal, ID_CONTA_EXTRA, temContas, type Conta, type IaComConta } from '../../shared/contas.ts';
import type { TipoCli } from '../../shared/eventos.ts';

/**
 * O que aponta a IA para a pasta da conta. O Claude guarda o login do Console sem chave fora de CLAUDE_CONFIG_DIR, numa pasta que seria
 * uma só para todas as contas: a de perfis da Anthropic.
 */
const DA_PASTA: Readonly<Record<IaComConta, (pasta: string) => { [k: string]: string }>> = {
  claude: (pasta) => ({ CLAUDE_CONFIG_DIR: pasta, ANTHROPIC_CONFIG_DIR: path.join(pasta, 'anthropic') }),
  codex: (pasta) => ({ CODEX_HOME: pasta }),
};
/**
 * Numa conta extra, quem decide é o login dela. Estas famílias têm o que passa na frente dele (chaves, perfis), manda o uso para outro
 * lugar (provedores, endereços) ou junta as contas (pastas). Por família, e não por nome: as IAs criam nomes novos a cada versão.
 */
const FAMILIAS_DE_LOGIN = ['ANTHROPIC_', 'OPENAI_', 'CODEX_', 'CLAUDE_CODE_USE_', 'CLAUDE_CODE_OAUTH_'];
/** Destas famílias, mas sem relação com login. */
const SEM_LOGIN: ReadonlySet<string> = new Set(['CODEX_CA_CERTIFICATE', 'CLAUDE_CODE_USE_POWERSHELL_TOOL']);
function decideAConta(variavel: string): boolean {
  const nome = variavel.toUpperCase(); // no Windows o nome da variável não diferencia maiúsculas
  return nome === 'CLAUDE_CONFIG_DIR' || (!SEM_LOGIN.has(nome) && FAMILIAS_DE_LOGIN.some((f) => nome.startsWith(f)));
}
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
 * O ambiente da IA nesta conta. `pasta` null (a Principal): a cópia do ambiente, igual. Com pasta: sai o que decidiria a conta no
 * lugar do login dela, e entra a pasta.
 */
export function ambienteDaConta(base: NodeJS.ProcessEnv, ia: TipoCli, pasta: string | null): { [k: string]: string } {
  const env = { ...base } as { [k: string]: string };
  if (pasta === null) return env;
  if (!temContas(ia) || !path.isAbsolute(pasta)) throw new Error('Conta inválida'); // pasta vazia abriria a Principal
  for (const k of Object.keys(env)) if (decideAConta(k)) delete env[k];
  return Object.assign(env, DA_PASTA[ia](pasta));
}
