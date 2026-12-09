import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { acharNoPath, comandoPadrao } from '../src/main/clis.ts';

test('acharNoPath encontra executável pelo PATH e PATHEXT', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'cli-'));
  writeFileSync(path.join(d, 'claude.cmd'), '');
  const r = acharNoPath('claude', { PATH: d, PATHEXT: '.EXE;.CMD' }, 'win32');
  assert.equal(r, path.join(d, 'claude.cmd'));
  assert.equal(acharNoPath('codex', { PATH: d, PATHEXT: '.EXE;.CMD' }, 'win32'), null);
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
