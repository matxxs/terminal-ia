// Erro do git na tela: um resumo em português e, logo abaixo, o texto original do git.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumirErro } from '../src/main/git/erros.ts';
import type { RespostaGit } from '../src/main/git/executor.ts';

const resp = (erro: string, extra: Partial<RespostaGit> = {}): RespostaGit => ({ ok: false, codigo: 1, saida: '', erro, demorou: false, ...extra });

test('os erros comuns viram um resumo em português, com o texto do git no detalhe', () => {
  const casos: [string, string, RegExp][] = [
    ['enviar', "fatal: Authentication failed for 'https://github.com/x/y.git/'", /login uma vez pelo git/],
    ['buscar', 'fatal: could not read Username for \'https://github.com\': terminal prompts disabled', /login uma vez pelo git/],
    ['buscar', 'git@github.com: Permission denied (publickey).\r\nfatal: Could not read from remote repository.', /login uma vez pelo git/],
    ['buscar', "fatal: unable to access 'https://github.com/x/': Could not resolve host: github.com", /falar com o servidor/],
    ['enviar', ' ! [rejected]        HEAD -> main (non-fast-forward)\nerror: failed to push some refs', /Puxe antes de enviar/],
    ['enviar', ' ! [rejected]        HEAD -> main (fetch first)', /Puxe antes de enviar/],
    ['puxar', 'fatal: Not possible to fast-forward, aborting.', /servidor mudaram/],
    ['trocar', 'error: Your local changes to the following files would be overwritten by checkout:\n\ta.txt', /mudanças sem commit/],
    ['commit', '*** Please tell me who you are.\n\nRun\n\n  git config --global user.email', /nome e e-mail/],
    ['commit', 'fatal: Unable to create \'C:/x/.git/index.lock\': File exists.', /Outro programa está usando o git/],
    ['criar', "fatal: a branch named 'main' already exists", /Já existe um ramo/],
    ['criar', "fatal: 'a..b' is not a valid branch name", /nome de ramo/],
    ['commit', 'lint falhou: z.txt', /commit não foi feito/],
    ['enviar', 'pre-push: testes falharam', /envio não foi feito/],
  ];
  for (const [op, texto, esperado] of casos) {
    const r = resumirErro(op as Parameters<typeof resumirErro>[0], resp(texto));
    assert.match(r.erro, esperado, texto);
    assert.equal(r.detalhe, texto.trim(), 'o texto original, como veio');
    assert.equal(r.ok, false);
  }
});

test('commit e concluir a junção: o texto de um gancho do projeto não vira erro de rede, de login nem de ramo', () => {
  const dosGanchos = [
    'Error: connect ECONNREFUSED 127.0.0.1:5432\nConnection refused', 'ERROR:  relation "clientes" already exists', 'API respondeu HTTP 401',
    'Permission denied (publickey).', 'git diff: unknown revision origin/main', 'error: Your local changes to the following files would be overwritten by merge',
    'your branch has no upstream branch', 'No such remote: origin', 'fatal: not a git repository (or any of the parent directories): .git', '[rejected] versão velha',
  ];
  for (const texto of dosGanchos) {
    assert.match(resumirErro('commit', resp(texto)).erro, /^O commit não foi feito\. .*checagens do projeto/, texto);
    assert.match(resumirErro('concluir', resp(texto)).erro, /^A junção não foi concluída\. .*checagens do projeto/, texto);
    assert.equal(resumirErro('commit', resp(texto)).detalhe, texto);
  }
  // o que o próprio git diz ao fazer um commit continua reconhecido
  const doGit: [string, RegExp][] = [
    ['*** Please tell me who you are.', /nome e e-mail/], ["fatal: Unable to create 'C:/x/.git/index.lock': File exists.", /Outro programa está usando o git/],
    ['error: Committing is not possible because you have unmerged files.', /arquivos com conflito/], ['nothing to commit, working tree clean', /Não há o que pôr no commit/],
    ["fatal: pathspec 'x.txt' did not match any files", /arquivos marcados não está mais lá/],
  ];
  for (const [texto, esperado] of doGit) for (const op of ['commit', 'concluir'] as const) assert.match(resumirErro(op, resp(texto)).erro, esperado, `${op}: ${texto}`);
  // nas outras operações, nada muda
  assert.match(resumirErro('publicar', resp('Connection refused')).erro, /falar com o servidor/);
  assert.match(resumirErro('juntar', resp('merge: x - not something we can merge')).erro, /Ramo não encontrado/);
  assert.match(resumirErro('estado', resp('fatal: not a git repository')).erro, /não é um repositório git/);
});

test('sem texto no stderr, usa o da saída; demorou e git ausente têm resumo próprio', () => {
  assert.equal(resumirErro('commit', resp('', { saida: 'nothing to commit, working tree clean\n' })).detalhe, 'nothing to commit, working tree clean');
  assert.match(resumirErro('buscar', resp('', { demorou: true, codigo: null })).erro, /demorou demais/);
  const sem = resumirErro('estado', resp('', { codigo: null }));
  assert.match(sem.erro, /git/);
  assert.equal(sem.detalhe, undefined);
});

test('o detalhe muito grande é cortado', () => {
  const r = resumirErro('commit', resp('x'.repeat(50_000)));
  assert.ok((r.detalhe?.length ?? 0) <= 8_100);
});
