import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { interpretarHead, lerRamoGit } from '../src/main/git.ts';

const SHA = '0123456789abcdef0123456789abcdef01234567';

function pastaTemp(): string {
  return mkdtempSync(join(tmpdir(), 'tia-git-'));
}

test('interpretarHead: ref de ramo, ref fora de heads, SHA destacado e lixo', () => {
  assert.equal(interpretarHead('ref: refs/heads/main\n'), 'main');
  assert.equal(interpretarHead('ref: refs/heads/feature/x\r\n'), 'feature/x');
  assert.equal(interpretarHead('ref: refs/remotes/origin/dev'), 'refs/remotes/origin/dev');
  assert.equal(interpretarHead(SHA + '\n'), '0123456');
  assert.equal(interpretarHead(SHA.toUpperCase()), '0123456');
  assert.equal(interpretarHead(''), null);
  assert.equal(interpretarHead('qualquer coisa'), null);
  assert.equal(interpretarHead('ref:'), null);
});

test('lerRamoGit: pasta .git com HEAD apontando para um ramo', () => {
  const p = pastaTemp();
  try {
    mkdirSync(join(p, '.git'));
    writeFileSync(join(p, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    assert.equal(lerRamoGit(p), 'main');
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('lerRamoGit: HEAD destacado devolve o SHA curto de 7', () => {
  const p = pastaTemp();
  try {
    mkdirSync(join(p, '.git'));
    writeFileSync(join(p, '.git', 'HEAD'), SHA + '\n');
    assert.equal(lerRamoGit(p), '0123456');
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('lerRamoGit: .git como arquivo (worktree) segue o gitdir relativo e o absoluto', () => {
  const p = pastaTemp();
  try {
    const projeto = join(p, 'projeto');
    const real = join(p, 'repo', '.git', 'worktrees', 'projeto');
    mkdirSync(projeto, { recursive: true });
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, 'HEAD'), 'ref: refs/heads/v2\n');
    writeFileSync(join(projeto, '.git'), 'gitdir: ../repo/.git/worktrees/projeto\n');
    assert.equal(lerRamoGit(projeto), 'v2');
    writeFileSync(join(projeto, '.git'), `gitdir: ${real}\n`);
    assert.equal(lerRamoGit(projeto), 'v2');
    writeFileSync(join(projeto, '.git'), 'sem a linha esperada\n');
    assert.equal(lerRamoGit(projeto), null);
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('lerRamoGit: sem .git, sem HEAD ou pasta inexistente devolve null', () => {
  const p = pastaTemp();
  try {
    assert.equal(lerRamoGit(p), null);
    mkdirSync(join(p, '.git'));
    assert.equal(lerRamoGit(p), null); // .git sem HEAD
    assert.equal(lerRamoGit(join(p, 'nao-existe')), null);
  } finally { rmSync(p, { recursive: true, force: true }); }
});
