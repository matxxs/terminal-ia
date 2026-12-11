// Nomes que o Windows não aceita, comparados com o git de verdade: o que o git do Windows recusa no índice (e, por isso, apaga
// num commit parcial) tem de ser recusado por partesDoCaminho. Nome reservado vale também com espaços antes do ponto ou do fim
// ("aux .txt"): o git os recusa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partesDoCaminho } from '../src/shared/arquivos.ts';
import { nomesInvalidos } from '../src/main/git/servico.ts';
import { GIT, montarRepos } from './apoio/git-real.ts';

const SEM_GIT = { skip: GIT ? false : 'sem git no PATH', timeout: 120_000 };
const RECUSADOS = ['aux .txt', 'AUX  .md', 'con .', 'nul.tar.gz', 'com1 .x', 'aux.txt', 'aux', 'lpt9 .a.b', 'prn   .a.b', 'conin$ .x', 'dir/aux .txt', 'aux .txt/f'];
const ACEITOS = ['auxiliar.txt', 'auxx .txt', 'aux x.txt', 'com10 .x', 'x .txt', 'a. b', 'ok.txt', 'src/conta/a.ts'];

test('nome reservado do Windows, com ou sem espaços antes da extensão, não é caminho de arquivo', () => {
  for (const n of RECUSADOS) assert.equal(partesDoCaminho(n), null, n);
  for (const n of ACEITOS) assert.deepEqual(partesDoCaminho(n), n.split('/'), n);
  assert.deepEqual(nomesInvalidos(['aux .txt', 'src/a.ts', 'AUX  .md'].join('\0') + '\0'), ['aux .txt', 'AUX  .md']);
});

test('git do Windows: tudo o que ele recusa no índice partesDoCaminho também recusa; o que ele aceita não vira falso alarme', SEM_GIT, (t) => {
  const c = montarRepos(t);
  const blob = c.git(c.pasta, 'rev-parse', 'HEAD:leia-me.txt').trim();
  const recusadoPeloGit = (nome: string): boolean => {
    try { c.git(c.pasta, 'update-index', '--add', '--cacheinfo', `100644,${blob},${nome}`); return false; } catch { return true; }
  };
  for (const n of RECUSADOS) assert.equal(recusadoPeloGit(n), true, `git: ${n}`);
  for (const n of ACEITOS) assert.equal(recusadoPeloGit(n), false, `git: ${n}`);
});
