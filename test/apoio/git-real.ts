// Apoio dos testes do git do painel Commit: o git de verdade, só em repositórios de uma pasta temporária, com um repositório
// "bare" na mesma pasta fazendo o papel do servidor. Nada de rede e nada da pessoa: a configuração global aponta para um
// arquivo do teste, a do sistema fica de fora, HOME e USERPROFILE são uma pasta do teste e o git nunca pergunta nada. O git
// não sobe acima da pasta temporária (GIT_CEILING_DIRECTORIES), então nunca acha o .git deste repositório.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { acharGit } from '../../src/main/arquivos/git-status.ts';
import { criarRodarGit, type RodarGit } from '../../src/main/git/executor.ts';

/** O git do PATH, ou null (o teste é pulado). */
export const GIT = acharGit();

export interface Repos {
  base: string;
  env: Record<string, string>;
  /** O "servidor": repositório bare. */
  servidor: string;
  /** A cópia da pessoa, com um commit e ligada ao servidor (origin/main). */
  pasta: string;
  rodar: RodarGit;
  /** git direto, para o teste preparar ou conferir (nunca o código do app). */
  git: (cwd: string, ...args: string[]) => string;
  escrever: (pasta: string, relativo: string, texto: string) => void;
  ler: (pasta: string, relativo: string) => string;
  /** Outra cópia do servidor (outra pessoa enviando commits). */
  clonar: (nome: string) => string;
}

export function montarRepos(t: TestContext): Repos {
  assert.ok(GIT, 'sem git');
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'tia-git-')));
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const casa = path.join(base, 'casa');
  mkdirSync(casa);
  const config = path.join(base, 'gitconfig');
  writeFileSync(config, '[user]\n\tname = Pessoa Teste\n\temail = pessoa@teste.invalid\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n[advice]\n\tdetachedHead = false\n');
  const semGit = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => v !== undefined && !/^GIT_/i.test(k) && !/^(HOME|USERPROFILE|XDG_CONFIG_HOME)$/i.test(k))) as Record<string, string>;
  const env: Record<string, string> = {
    ...semGit, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1', HOME: casa, USERPROFILE: casa, GIT_TERMINAL_PROMPT: '0',
    GIT_CEILING_DIRECTORIES: path.dirname(base), LC_ALL: 'C', LANGUAGE: 'C',
  };
  const git = (cwd: string, ...args: string[]): string => {
    assert.ok(path.resolve(cwd).startsWith(base), 'git do teste só roda na pasta temporária');
    return execFileSync(GIT, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  };
  const escrever = (pasta: string, relativo: string, texto: string): void => {
    const c = path.join(pasta, ...relativo.split('/'));
    mkdirSync(path.dirname(c), { recursive: true });
    writeFileSync(c, texto);
  };
  const ler = (pasta: string, relativo: string): string => readFileSync(path.join(pasta, ...relativo.split('/')), 'utf8');
  const servidor = path.join(base, 'servidor.git');
  git(base, 'init', '-q', '--bare', '-b', 'main', servidor);
  const pasta = path.join(base, 'projeto');
  git(base, 'clone', '-q', servidor, pasta);
  escrever(pasta, 'leia-me.txt', 'um\ndois\ntrês\n');
  escrever(pasta, 'src/a.ts', 'export const a = 1;\n');
  escrever(pasta, 'src/b.ts', 'export const b = 2;\n');
  git(pasta, 'add', '-A');
  git(pasta, 'commit', '-q', '-m', 'Primeiro');
  git(pasta, 'push', '-q', '-u', 'origin', 'main');
  const clonar = (nome: string): string => {
    const c = path.join(base, nome);
    git(base, 'clone', '-q', servidor, c);
    return c;
  };
  return { base, env, servidor, pasta, rodar: criarRodarGit(GIT, env), git, escrever, ler, clonar };
}
