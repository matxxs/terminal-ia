import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { acharGit } from '../src/main/arquivos/git-status.ts';
import { acharClaude } from '../src/main/chat/comando.ts';
import { acharNoPath, comandoPadrao, pastasDoPath } from '../src/main/clis.ts';

test('acharNoPath encontra executável pelo PATH e PATHEXT', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'cli-'));
  writeFileSync(path.join(d, 'claude.cmd'), '');
  const r = acharNoPath('claude', { PATH: d, PATHEXT: '.EXE;.CMD' }, 'win32');
  assert.equal(r, path.join(d, 'claude.cmd'));
  assert.equal(acharNoPath('codex', { PATH: d, PATHEXT: '.EXE;.CMD' }, 'win32'), null);
});
test('pasta do PATH entre aspas vale; entrada que depende da pasta atual, não: a lista de CLIs, o Chat e o git acham o mesmo', { skip: process.platform !== 'win32' }, (t) => {
  const d = mkdtempSync(path.join(tmpdir(), 'cli-'));
  const antes = process.cwd();
  t.after(() => { process.chdir(antes); rmSync(d, { recursive: true, force: true }); });
  const boa = path.join(d, 'com espaço');
  mkdirSync(path.join(d, 'bin'));
  mkdirSync(boa);
  for (const p of [d, path.join(d, 'bin'), boa]) for (const n of ['claude.exe', 'git.exe']) writeFileSync(path.join(p, n), '');
  process.chdir(d);
  const achar = (PATH: string): (string | null)[] =>
    [acharNoPath('claude', { PATH, PATHEXT: '.EXE;.CMD' }, 'win32'), acharClaude({ PATH }), acharGit({ PATH }, 'win32')];
  const relativas = `.;bin;.\\bin;${d.slice(0, 2)}bin;${path.join(d, 'bin').slice(2)}; ;%NADA%\\bin`;
  assert.deepEqual(achar(relativas), [null, null, null]);
  assert.deepEqual(achar(`${relativas}; "${boa}" `), [path.join(boa, 'claude.exe'), path.join(boa, 'claude.exe'), path.join(boa, 'git.exe')]);
});
test('pastasDoPath: no Windows, a partir da unidade ou de rede; fora dele, a partir de "/"', () => {
  assert.deepEqual(pastasDoPath({ Path: 'C:\\a;"D:/b c";\\\\servidor\\x;;.;C:x;\\y;/z' }, 'win32'), ['C:\\a', 'D:/b c', '\\\\servidor\\x']);
  assert.deepEqual(pastasDoPath({ PATH: '/usr/bin:.::bin:/opt/x' }, 'linux'), ['/usr/bin', '/opt/x']);
  assert.deepEqual(pastasDoPath({}, 'win32'), []);
});
test('comandoPadrao do terminal comum por plataforma', () => {
  assert.equal(comandoPadrao('comum', 'win32', {}), 'powershell.exe');
  assert.equal(comandoPadrao('comum', 'linux', { SHELL: '/bin/zsh' }), '/bin/zsh');
  assert.equal(comandoPadrao('claude', 'win32', {}), 'claude');
});
test('no win32 o arquivo sem extensão (shim npm) é ignorado', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'cli-'));
  writeFileSync(path.join(d, 'claude'), '');
  writeFileSync(path.join(d, 'claude.cmd'), '');
  writeFileSync(path.join(d, 'codex'), '');
  const env = { PATH: d, PATHEXT: '.EXE;.CMD' };
  assert.equal(acharNoPath('claude', env, 'win32'), path.join(d, 'claude.cmd'));
  assert.equal(acharNoPath('codex', env, 'win32'), null);
});
test('no linux o nome sem extensão é encontrado', { skip: process.platform === 'win32' }, () => {
  const d = mkdtempSync(path.join(tmpdir(), 'cli-'));
  writeFileSync(path.join(d, 'codex'), '');
  assert.equal(acharNoPath('codex', { PATH: d }, 'linux'), path.join(d, 'codex'));
});
