// Erro do git na tela: um resumo em português (erro) e, logo abaixo, o texto original do git (detalhe). As mensagens do git
// vêm em inglês (LC_ALL=C, executor.ts); o que não se reconhece ganha o resumo da operação.
import type { RespostaGit } from './executor.ts';

export type OperacaoGit = 'estado' | 'buscar' | 'puxar' | 'enviar' | 'publicar' | 'commit' | 'ramos' | 'trocar' | 'criar' | 'juntar' | 'desfazer' | 'concluir' | 'sugerir'
  | 'escolher';
export interface ErroGit { ok: false; erro: string; detalhe?: string; codigo?: 'cancelado' }

const MAX_DETALHE = 8000;

const LOGIN = 'O servidor pediu login. Faça o login uma vez pelo git (por exemplo, rodando git fetch num terminal) e tente de novo.';
/**
 * No commit e ao concluir a junção, quem fala no stderr costuma ser um gancho do projeto (um teste com "Connection refused", um lint com
 * "already exists"), e não o git: só valem os padrões com `true`, do que o próprio git diz ao fazer um commit.
 */
const COM_GANCHOS: readonly OperacaoGit[] = ['commit', 'concluir'];
/**
 * Um commit parado no tempo limite quase sempre deixa a trava do git. O app não a apaga: um gancho que escapou, ou outro git, pode
 * ainda estar usando o índice.
 */
const COMMIT_PARADO = 'O git demorou demais e foi parado. Se a próxima tentativa disser que o git está travado, confira que nenhum git está rodando e apague o arquivo index.lock da pasta .git.';
/** A trava de que o git reclama, a partir da .git: index.lock, HEAD.lock, refs/heads/x.lock. Fora dela (o composer.lock de um gancho), não é do git. */
const NOME_DA_TRAVA = /Unable to create '[^']*?[/\\]\.git[/\\]([^']+\.lock)'/i;
/** Do mais específico ao mais geral. `true`: vale também no commit (COM_GANCHOS). */
const CONHECIDOS: [RegExp, string, true?][] = [
  [/Authentication failed|could not read (Username|Password)|terminal prompts disabled|Permission denied \(publickey|Logon failed|HTTP (Basic: Access denied|401|403)|returned error: 40[13]|invalid credentials/i, LOGIN],
  [/Could not resolve host|unable to access|Connection (refused|timed out|reset)|Failed to connect|Network is unreachable|Could not read from remote repository|early EOF|unexpected disconnect/i,
    'Não deu para falar com o servidor. Confira a internet e o endereço do servidor e tente de novo.'],
  [/\[rejected\]|non-fast-forward|\(fetch first\)|Updates were rejected/i, 'O servidor tem commits que você ainda não tem. Puxe antes de enviar.'],
  [/Not possible to fast-forward|Diverging branches|have diverged/i, 'Seu ramo e o do servidor mudaram.'],
  [/would be overwritten by|Your local changes to the following files|untracked working tree files would be/i,
    'Há mudanças sem commit que seriam sobrescritas. Faça o commit delas antes.'],
  [/Please tell me who you are|Author identity unknown|unable to auto-detect email address|empty ident name/i,
    'O git não sabe seu nome e e-mail. Configure uma vez pelo git (git config --global user.name e user.email) e tente de novo.', true],
  [/index\.lock|Unable to create '.*\.lock'|Another git process seems to be running/i,
    'O git deste projeto está travado: outro programa está usando, ou um git foi parado no meio. Espere um pouco e tente de novo. Se continuar, confira que nenhum git está rodando e apague o arquivo index.lock da pasta .git.', true],
  [/a branch named '.*' already exists|already exists/i, 'Já existe um ramo com esse nome.'],
  [/is not a valid branch name|not a valid branch name/i, 'Esse nome de ramo não vale no git. Evite espaços, "..", "~", "^", ":" e "?".'],
  [/There is no tracking information|has no upstream branch|no upstream configured/i, 'Este ramo ainda não está no servidor.'],
  [/No configured push destination|does not appear to be a git repository|No such remote|no remote repository specified/i,
    'O projeto não tem servidor configurado.'],
  [/not a git repository/i, 'Esta pasta não é um repositório git.'],
  [/unmerged files|unresolved conflict|You have not concluded your merge/i, 'Ainda há arquivos com conflito.', true],
  [/nothing to commit|no changes added to commit|nothing added to commit/i, 'Não há o que pôr no commit.', true],
  [/refusing to merge unrelated histories/i, 'Os dois ramos não têm nada em comum; o app não junta ramos assim.'],
  [/invalid reference|not something we can merge|unknown revision/i, 'Ramo não encontrado.'],
  [/pathspec '.*' did not match/i, 'Um dos arquivos marcados não está mais lá. Confira as mudanças e tente de novo.', true],
];

/** Quando o texto do git não diz nada que o app conheça. */
const DA_OPERACAO: Record<OperacaoGit, string> = {
  estado: 'Não deu para ler o git deste projeto.',
  buscar: 'Não deu para buscar novidades no servidor.',
  puxar: 'Não deu para puxar.',
  enviar: 'O envio não foi feito. O git ou as checagens do projeto recusaram; veja a mensagem do git abaixo.',
  publicar: 'O ramo não foi publicado. O git ou as checagens do projeto recusaram; veja a mensagem do git abaixo.',
  commit: 'O commit não foi feito. O git ou as checagens do projeto recusaram; veja a mensagem do git abaixo.',
  ramos: 'Não deu para ler os ramos.',
  trocar: 'Não deu para trocar de ramo.',
  criar: 'Não deu para criar o ramo.',
  juntar: 'Não deu para juntar o ramo.',
  desfazer: 'Não deu para desfazer a junção.',
  concluir: 'A junção não foi concluída. O git ou as checagens do projeto recusaram; veja a mensagem do git abaixo.',
  sugerir: 'Não deu para ler as mudanças marcadas.',
  escolher: 'A escolha não foi aplicada. Veja a mensagem do git abaixo.',
};

/** O texto do git como veio (stderr, ou a saída se o stderr veio vazio), cortado se for enorme. */
export function textoDoGit(r: RespostaGit): string {
  const t = (r.erro.trim() || r.saida.trim());
  return t.length > MAX_DETALHE ? `${t.slice(0, MAX_DETALHE)}\n…` : t;
}

export function resumirErro(op: OperacaoGit, r: RespostaGit): ErroGit {
  const detalhe = textoDoGit(r);
  const com = (erro: string): ErroGit => (detalhe ? { ok: false, erro, detalhe } : { ok: false, erro });
  const comGanchos = COM_GANCHOS.includes(op);
  if (r.demorou) return com(comGanchos ? COMMIT_PARADO : 'O git demorou demais e foi parado. Tente de novo.');
  if (r.codigo === null && !detalhe) return { ok: false, erro: 'Não deu para rodar o git. Confira se ele está instalado.' };
  for (const [padrao, texto, noCommit] of CONHECIDOS) {
    if ((noCommit || !comGanchos) && padrao.test(detalhe)) return com(texto.replace('index.lock', (a) => NOME_DA_TRAVA.exec(detalhe)?.[1] ?? a));
  }
  return com(DA_OPERACAO[op]);
}
