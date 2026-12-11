// Toda linha de comando do git que o app monta para o painel Commit e o menu do ramo está aqui: listas fixas e valores já
// conferidos pelo serviço. Caminhos vão depois de "--" ou num arquivo (--pathspec-from-file), sempre literais
// (--literal-pathspecs: "[x].ts" é o arquivo, nunca um padrão). Nada aqui força, pula as checagens do projeto, desfaz à força,
// limpa a pasta, apaga ramo ou reescreve o histórico: permitido() recusa, e test/git-comandos.test.ts confere cada lista.

/** Antes de qualquer comando: o git não grava o índice por conta própria nem roda programa da configuração do repositório
 * (fsmonitor), e os caminhos saem como estão. */
export const ARGS_GLOBAIS: readonly string[] = [
  '--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-c', 'color.ui=false',
];

/** Os únicos comandos do git que o app roda. */
export const PERMITIDOS: readonly string[] = [
  'rev-parse', 'status', 'for-each-ref', 'remote', 'check-ref-format', 'diff', 'log',
  'fetch', 'pull', 'push', 'add', 'commit', 'switch', 'merge',
];

/** Opções que nunca entram (a regra do desenho): forçar, pular as checagens do projeto, desfazer à força, apagar ramo, rebase. */
export const OPCOES_PROIBIDAS: readonly string[] = [
  '--force', '--force-with-lease', '--force-if-includes', '-f', '--no-verify', '-n', '--hard', '--amend', '--delete', '-d', '-D',
  '--mirror', '--rebase', '-r', '--prune', '--discard-changes', '--allow-unrelated-histories',
];
/** Comandos que nunca rodam: limpar a pasta, rebase, reset, descartar mudanças, apagar ramo, reescrever o histórico. */
export const COMANDOS_PROIBIDOS: readonly string[] = [
  'clean', 'rebase', 'reset', 'restore', 'checkout', 'stash', 'branch', 'filter-branch', 'filter-repo', 'replace', 'update-ref', 'reflog', 'gc',
];
export const PROIBIDOS: readonly string[] = [...OPCOES_PROIBIDAS, ...COMANDOS_PROIBIDOS];
const PROIBIDA_POR_PREFIXO = /^--(force|no-verify|hard|delete|mirror|amend)|^--rebase(=|$)/;

/**
 * A lista pode ir para o git: o comando é um dos permitidos, nenhuma opção é proibida (nem as que começam por "--force") e nada
 * de refspec que força ("+ref") ou apaga (":ref"). Opções globais (como ARGS_GLOBAIS) podem vir antes do comando.
 */
export function permitido(args: readonly string[]): boolean {
  let i = 0;
  while (i < args.length && args[i] !== '--' && (args[i]!.startsWith('-') || args[i - 1] === '-c')) i++;
  const comando = args[i];
  if (comando === undefined || !PERMITIDOS.includes(comando) || COMANDOS_PROIBIDOS.includes(comando)) return false;
  const fim = args.indexOf('--');
  const opcoes = fim < 0 ? args : args.slice(0, fim);
  if (opcoes.some((a) => a.startsWith('-') && (OPCOES_PROIBIDAS.includes(a) || PROIBIDA_POR_PREFIXO.test(a)))) return false;
  if (comando === 'push' && fim >= 0 && args.slice(fim + 1).some((a) => a.startsWith('+') || a.startsWith(':'))) return false;
  return true;
}

const ramoLocal = (ramo: string): string => `refs/heads/${ramo}`;
const lista = (arquivo: string): string[] => [`--pathspec-from-file=${arquivo}`, '--pathspec-file-nul'];

/** Os comandos, por nome. Os valores (ramo, remoto, arquivos) já vêm conferidos pelo serviço. */
export const GIT = {
  /** A pasta do repositório e o caminho da pasta do projeto dentro dele ("src/", ou vazio na raiz). */
  raiz: (): string[] => ['rev-parse', '--show-toplevel', '--show-prefix'],
  temCommit: (): string[] => ['rev-parse', '-q', '--verify', 'HEAD'],
  juntando: (): string[] => ['rev-parse', '-q', '--verify', 'MERGE_HEAD'],
  mensagemDaJuncao: (): string[] => ['rev-parse', '--git-path', 'MERGE_MSG'],
  /** Mudanças da pasta do projeto, com cada arquivo novo em separado. */
  status: (): string[] => ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--ignore-submodules=all', '--', '.'],
  /** O repositório inteiro: trocar de ramo ou juntar mexe em tudo, não só na pasta do projeto. */
  statusRepo: (): string[] => ['status', '--porcelain=v2', '-z', '--untracked-files=normal', '--ignore-submodules=all'],
  remotos: (): string[] => ['remote'],
  ramos: (): string[] => ['for-each-ref', '--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)', 'refs/heads', 'refs/remotes'],
  validarRamo: (ramo: string): string[] => ['check-ref-format', '--branch', ramo],
  /** Os títulos dos últimos commits: a IA segue o jeito do projeto. */
  recentes: (): string[] => ['log', '--max-count=8', '--format=%s'],
  diferenca: (caminhos: readonly string[]): string[] => ['diff', '--no-color', '--no-ext-diff', '--no-textconv', 'HEAD', '--', ...caminhos],
  buscar: (): string[] => ['fetch', '--quiet'],
  puxar: (): string[] => ['pull', '--ff-only', '--no-rebase'],
  /** Depois da pergunta: junta os dois lados num commit de junção, nunca rebase. --ff desfaz um pull.ff=only da pessoa. */
  puxarJuntando: (): string[] => ['pull', '--no-rebase', '--ff', '--no-edit'],
  enviar: (remoto: string, refRemota: string): string[] => ['push', '--', remoto, `HEAD:${refRemota}`],
  publicar: (remoto: string, ramo: string): string[] => ['push', '--set-upstream', '--', remoto, `${ramoLocal(ramo)}:${ramoLocal(ramo)}`],
  /** Os caminhos vêm num arquivo, separados por NUL: nenhuma lista estoura a linha de comando. */
  adicionar: (arquivoCaminhos: string): string[] => ['add', '--all', ...lista(arquivoCaminhos)],
  /** Só os caminhos da lista entram, com a mensagem do arquivo como está. */
  commit: (arquivoMensagem: string, arquivoCaminhos: string): string[] =>
    ['commit', '--cleanup=verbatim', `--file=${arquivoMensagem}`, ...lista(arquivoCaminhos)],
  trocar: (ramo: string): string[] => ['switch', '--no-guess', ramo],
  /** Ramo que só existe no servidor ("origin/x"): cria o daqui, com o mesmo nome, ligado a ele. */
  trocarParaRemoto: (remoto: string): string[] => ['switch', '--track', remoto],
  criar: (ramo: string): string[] => ['switch', '--create', ramo],
  juntar: (ramo: string): string[] => ['merge', '--no-edit', ramo],
  desfazerJuncao: (): string[] => ['merge', '--abort'],
  /** O commit da junção, com a mensagem que o git preparou. */
  concluirJuncao: (): string[] => ['commit', '--no-edit'],
} as const;

export type NomeComando = keyof typeof GIT;
