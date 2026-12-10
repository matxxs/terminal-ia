import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIMITE_NOME_RAMO, caminhoDeRede, interpretarHead, lerRamoGit } from '../src/main/git.ts';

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

test('interpretarHead limita o nome do ramo a 80 caracteres, com reticências', () => {
  assert.equal(LIMITE_NOME_RAMO, 80);
  const exato = 'a'.repeat(80);
  assert.equal(interpretarHead(`ref: refs/heads/${exato}`), exato);
  const longo = interpretarHead(`ref: refs/heads/${'b'.repeat(5000)}`)!;
  assert.equal(longo, 'b'.repeat(80) + '…');
  assert.equal(Array.from(longo).length, 81);
  assert.equal(interpretarHead(`ref: refs/tags/${'c'.repeat(200)}`), `refs/tags/${'c'.repeat(70)}…`);
});

test('caminhoDeRede: UNC com barras normais ou invertidas e caminhos de dispositivo', () => {
  for (const p of ['//host/share/x', '\\\\host\\share\\x', '\\\\?\\C:\\x', '//?/C:/x', '\\\\.\\pipe\\x', '/\\host\\x']) {
    assert.equal(caminhoDeRede(p), true, p);
  }
  for (const p of ['C:\\x\\.git', '../repo/.git/worktrees/p', 'repo/.git', '/home/x/.git', 'C:/x']) {
    assert.equal(caminhoDeRede(p), false, p);
  }
});

test('lerRamoGit: pasta .git com HEAD apontando para um ramo', async () => {
  const p = pastaTemp();
  try {
    mkdirSync(join(p, '.git'));
    writeFileSync(join(p, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    assert.equal(await lerRamoGit(p), 'main');
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('lerRamoGit: HEAD destacado devolve o SHA curto de 7', async () => {
  const p = pastaTemp();
  try {
    mkdirSync(join(p, '.git'));
    writeFileSync(join(p, '.git', 'HEAD'), SHA + '\n');
    assert.equal(await lerRamoGit(p), '0123456');
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('lerRamoGit: .git como arquivo (worktree) segue o gitdir relativo e o absoluto local', async () => {
  const p = pastaTemp();
  try {
    const projeto = join(p, 'projeto');
    const real = join(p, 'repo', '.git', 'worktrees', 'projeto');
    mkdirSync(projeto, { recursive: true });
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, 'HEAD'), 'ref: refs/heads/v2\n');
    writeFileSync(join(projeto, '.git'), 'gitdir: ../repo/.git/worktrees/projeto\n');
    assert.equal(await lerRamoGit(projeto), 'v2');
    writeFileSync(join(projeto, '.git'), `gitdir: ${real}\n`);
    assert.equal(await lerRamoGit(projeto), 'v2');
    writeFileSync(join(projeto, '.git'), 'sem a linha esperada\n');
    assert.equal(await lerRamoGit(projeto), null);
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('lerRamoGit: gitdir de rede ou de dispositivo é recusado sem acessar o caminho ("sem git")', async () => {
  const p = pastaTemp();
  try {
    const projeto = join(p, 'projeto');
    const real = join(p, 'repo');
    mkdirSync(projeto, { recursive: true });
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, 'HEAD'), 'ref: refs/heads/v2\n');
    // \\?\<pasta local real>: seria lido sem a regra (o HEAD existe); a regra recusa antes de qualquer acesso.
    for (const gitdir of [`\\\\?\\${real}`, '//servidor-tia.invalid/share/x', '\\\\servidor-tia.invalid\\share\\x']) {
      writeFileSync(join(projeto, '.git'), `gitdir: ${gitdir}\n`);
      assert.equal(await lerRamoGit(projeto), null, gitdir);
    }
    // a própria pasta do projeto em rede também não é lida
    assert.equal(await lerRamoGit('\\\\servidor-tia.invalid\\share\\projeto'), null);
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('lerRamoGit: sem .git, sem HEAD ou pasta inexistente devolve null', async () => {
  const p = pastaTemp();
  try {
    assert.equal(await lerRamoGit(p), null);
    mkdirSync(join(p, '.git'));
    assert.equal(await lerRamoGit(p), null); // .git sem HEAD
    assert.equal(await lerRamoGit(join(p, 'nao-existe')), null);
  } finally { rmSync(p, { recursive: true, force: true }); }
});
