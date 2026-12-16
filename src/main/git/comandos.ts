// Toda linha de comando do git que o app monta para o painel Commit e o menu do ramo está aqui: listas fixas e valores já
// conferidos pelo serviço. Caminhos vão depois de "--" ou num arquivo (--pathspec-from-file), sempre literais
// (--literal-pathspecs: "[x].ts" é o arquivo, nunca um padrão); nomes de ramo, depois de --end-of-options. Nada aqui força,
// pula as checagens do projeto, desfaz à força, limpa a pasta, apaga ramo ou reescreve o histórico: permitido() recusa, e
// test/git-comandos.test.ts confere cada lista. As exceções vão num formato só: checkout e rm, para escolher o lado de um
// conflito (um arquivo, depois de "--"), ls-tree, para ler os nomes do HEAD, e config, para ler nomes de opções do puxar.
import { partesDoCaminho } from '../../shared/arquivos.ts';

/** Antes de qualquer comando: o git não grava o índice por conta própria nem roda programa da configuração do repositório
 * (fsmonitor), e os caminhos saem como estão. */
export const ARGS_GLOBAIS: readonly string[] = [
  '--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '-c', 'color.ui=false',
];

/** Os únicos comandos do git que o app roda. */
export const PERMITIDOS: readonly string[] = [
  'rev-parse', 'status', 'for-each-ref', 'remote', 'check-ref-format', 'diff', 'log', 'fmt-merge-msg',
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
  if (comando === 'ls-tree') return arvoreDoCommit(args.slice(i));
  if (comando === 'config') return args.length - i === OPCOES_DO_PUXAR.length && OPCOES_DO_PUXAR.every((a, k) => args[i + k] === a);
  const exato = FORMATOS_EXATOS[comando ?? ''];
  if (exato) return formatoExato(args.slice(i), exato);
  if (comando === undefined || !PERMITIDOS.includes(comando) || COMANDOS_PROIBIDOS.includes(comando)) return false;
  const fim = args.indexOf('--');
  const opcoes = fim < 0 ? args : args.slice(0, fim);
  if (opcoes.some((a) => a.startsWith('-') && (OPCOES_PROIBIDAS.includes(a) || PROIBIDA_POR_PREFIXO.test(a)))) return false;
  if (comando === 'push' && fim >= 0 && args.slice(fim + 1).some((a) => a.startsWith('+') || a.startsWith(':'))) return false;
  return true;
}

/**
 * checkout e rm, proibidos em qualquer outro formato: `checkout --ours|--theirs -- <arquivo>` (fica com um lado do conflito) e
 * `rm --quiet -- <arquivo>` (apaga o arquivo do conflito). Um arquivo só, um caminho relativo de verdade (nada de "." ou "..").
 */
const FORMATOS_EXATOS: Readonly<Record<string, readonly string[]>> = { checkout: ['--ours', '--theirs'], rm: ['--quiet'] };
/**
 * ls-tree só nesta lista, com um commit pelo hash: os nomes de todos os arquivos dele. O -r do ls-tree é recursivo (no pull, -r
 * seria rebase, e continua proibido).
 */
const ARVORE: readonly string[] = ['ls-tree', '-r', '-z', '--name-only', '--full-tree'];
/** config só nesta lista, que lê: os nomes das opções da pessoa que podem pedir o `git pull` inteiro. */
const OPCOES_DO_PUXAR: readonly string[] = ['config', '--name-only', '--get-regexp',
  '^(pull[.]|submodule[.]recurse$|merge[.](log|summary)$|branch[.].*[.]mergeoptions$)'];
const HASH = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
function arvoreDoCommit(resto: readonly string[]): boolean {
  return resto.length === ARVORE.length + 1 && ARVORE.every((a, k) => resto[k] === a) && HASH.test(resto[ARVORE.length] ?? '');
}
function formatoExato(resto: readonly string[], opcoes: readonly string[]): boolean {
  const [, opcao, separador, caminho] = resto;
  return resto.length === 4 && opcoes.includes(opcao ?? '') && separador === '--' && Boolean(partesDoCaminho(caminho)?.length);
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
  /** O puxar num comando só, para os casos raros que não se dividem (servico.ts, baixarEJuntar). */
  puxar: (): string[] => ['pull', '--ff-only', '--no-rebase'],
  /** Depois da pergunta: junta os dois lados num commit de junção, nunca rebase. --ff desfaz um pull.ff=only da pessoa. */
  puxarJuntando: (): string[] => ['pull', '--no-rebase', '--ff', '--no-edit'],
  /**
   * O puxar dividido, com o mesmo resultado: baixar (a rede, que dá para cancelar) e juntar o que chegou (grava os arquivos).
   * --no-auto-gc: a limpeza do git, que o fim da junção também faz, não gasta o tempo da rede nem é cancelada no meio.
   * `chegou`: os commits, pelo hash. O FETCH_HEAD pode ser de outro servidor na primeira linha, e outro git pode reescrevê-lo.
   */
  baixar: (): string[] => ['fetch', '--no-auto-gc'],
  avancar: (chegou: string): string[] => ['merge', '--ff-only', chegou],
  juntarBaixado: (arquivoMensagem: string, chegou: string): string[] => ['merge', '--no-edit', '--ff', `--file=${arquivoMensagem}`, chegou],
  /** A mensagem que o git pull daria à junção ("Merge branch 'main' of …"), a partir de uma cópia do FETCH_HEAD: pelo hash, sairia outra. */
  mensagemDoPuxar: (arquivoChegou: string): string[] => ['fmt-merge-msg', `--file=${arquivoChegou}`],
  /** Três linhas, lidas juntas: o commit de agora, a árvore de arquivos dele e o ramo ("HEAD", fora de um). */
  ondeEsta: (): string[] => ['rev-parse', 'HEAD', 'HEAD^{tree}', '--symbolic-full-name', 'HEAD'],
  /** O que o baixar trouxe, uma linha por ramo do servidor. */
  ondeBaixou: (): string[] => ['rev-parse', '--git-path', 'FETCH_HEAD'],
  opcoesDoPuxar: (): string[] => [...OPCOES_DO_PUXAR],
  /** Sai alguma coisa: o índice está com conflito (de um stash pop, por exemplo). */
  conflitosNoIndice: (): string[] => ['diff', '--cached', '--name-only', '--diff-filter=U', '--no-ext-diff'],
  /** Sai alguma coisa: o commit `de` tem o que o `outro` não tem. */
  soDeUm: (de: string, outro: string): string[] => ['log', '--max-count=1', '--format=%H', `${outro}..${de}`],
  /** O ramo daqui pelo nome (não o HEAD, que pode ter mudado desde a leitura do estado). */
  enviar: (remoto: string, ramo: string, refRemota: string): string[] => ['push', '--', remoto, `${ramoLocal(ramo)}:${refRemota}`],
  publicar: (remoto: string, ramo: string): string[] => ['push', '--set-upstream', '--', remoto, `${ramoLocal(ramo)}:${ramoLocal(ramo)}`],
  /** Os caminhos vêm num arquivo, separados por NUL: nenhuma lista estoura a linha de comando. */
  adicionar: (arquivoCaminhos: string): string[] => ['add', '--all', ...lista(arquivoCaminhos)],
  /** Só os caminhos da lista entram, com a mensagem do arquivo como está. */
  commit: (arquivoMensagem: string, arquivoCaminhos: string): string[] =>
    ['commit', '--cleanup=verbatim', `--file=${arquivoMensagem}`, ...lista(arquivoCaminhos)],
  trocar: (ramo: string): string[] => ['switch', '--no-guess', '--end-of-options', ramo],
  /** Ramo que só existe no servidor ("origin/x"): cria o daqui, com o mesmo nome, ligado a ele. */
  trocarParaRemoto: (remoto: string): string[] => ['switch', '--track', '--end-of-options', remoto],
  criar: (ramo: string): string[] => ['switch', `--create=${ramo}`],
  /**
   * `ref` completo (refs/heads/x ou refs/remotes/origin/x): uma etiqueta com o mesmo nome nunca entra no lugar do ramo. Com o
   * nome completo, a mensagem do git sairia "Merge branch 'refs/heads/x'"; por isso vai a mensagem de sempre (`mensagem`).
   */
  juntar: (ref: string, mensagem: string): string[] => ['merge', '--no-edit', '-m', mensagem, '--end-of-options', ref],
  desfazerJuncao: (): string[] => ['merge', '--abort'],
  /** O commit da junção, com a mensagem que o git preparou. */
  concluirJuncao: (): string[] => ['commit', '--no-edit'],
  /**
   * O que vai no commit da junção, conferido: sai "arquivo:linha: leftover conflict marker" para cada marca que sobrou, com o
   * caminho a partir da raiz. --no-relative: com diff.relative=true na configuração da pessoa, só a pasta do projeto seria vista.
   */
  conferirIndice: (): string[] => ['diff', '--cached', '--check', '--no-relative', '--no-color', '--no-ext-diff'],
  /** Os nomes de todos os arquivos do commit (o HEAD, pelo hash), do repositório inteiro (de qualquer subpasta), separados por NUL. */
  arvore: (commit: string): string[] => [...ARVORE, commit],
  /** Conflito sem marcas (binário): fica com a versão de um lado. Depois, marcarResolvido. */
  ficarCom: (lado: 'ours' | 'theirs', caminho: string): string[] => ['checkout', `--${lado}`, '--', caminho],
  /** O arquivo do conflito, como está na pasta, passa a ser o resolvido. */
  marcarResolvido: (caminho: string): string[] => ['add', '--', caminho],
  /** Conflito de apagado de um lado: apagar o arquivo (da pasta e do índice). */
  apagar: (caminho: string): string[] => ['rm', '--quiet', '--', caminho],
} as const;

export type NomeComando = keyof typeof GIT;
