import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as nodePty from '@lydell/node-pty';

// Verificação 2 do spec: o argumento --settings, com espaço no caminho, chega intacto ao processo
// lançado pelo node-pty, seja por um shim .cmd (como os do npm) ou por um executável nativo.
const WIN = process.platform === 'win32';
const BARRA_INVERTIDA = 'C:\\Users\\Ana Souza\\AppData\\Roaming\\terminal-ia-v2\\hooks\\claude-settings.json';
const BARRA_NORMAL = 'C:/Users/Ana Souza/AppData/Roaming/terminal-ia-v2/hooks/claude-settings.json';
const ESPERADO = ['--settings', BARRA_INVERTIDA, '--outro', BARRA_NORMAL];
const ECO = "require('fs').writeFileSync(require('path').join(__dirname, 'argv.json'), JSON.stringify(process.argv.slice(2)))";

function rodar(arquivo: string, args: string[], cwd: string, vivos: ReturnType<typeof nodePty.spawn>[]): Promise<number> {
  return new Promise((resolve) => {
    const p = nodePty.spawn(arquivo, args, { name: 'xterm-256color', cols: 120, rows: 10, cwd, env: process.env as Record<string, string> });
    vivos.push(p);
    p.onData(() => {});
    p.onExit((e) => resolve(e.exitCode));
  });
}

test('shim .cmd repassa --settings com espaço e barras intactos', { skip: !WIN, timeout: 20000 }, async () => {
  const vivos: ReturnType<typeof nodePty.spawn>[] = [];
  const dir = mkdtempSync(join(tmpdir(), 'shim com espaco '));
  try {
    writeFileSync(join(dir, 'eco.cjs'), ECO);
    writeFileSync(join(dir, 'claude.cmd'), '@echo off\r\nnode "%~dp0eco.cjs" %*\r\n');
    assert.equal(await rodar(join(dir, 'claude.cmd'), ESPERADO, dir, vivos), 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'argv.json'), 'utf8')), ESPERADO);
  } finally {
    for (const p of vivos) { try { p.kill(); } catch { /* já saiu */ } }
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); // não esconde o erro do teste
  }
});

test('executável nativo (.exe) recebe --settings com espaço e barras intactos', { skip: !WIN, timeout: 20000 }, async () => {
  const vivos: ReturnType<typeof nodePty.spawn>[] = [];
  const dir = mkdtempSync(join(tmpdir(), 'exe com espaco '));
  try {
    writeFileSync(join(dir, 'eco.cjs'), ECO);
    assert.equal(await rodar(process.execPath, [join(dir, 'eco.cjs'), ...ESPERADO], dir, vivos), 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'argv.json'), 'utf8')), ESPERADO);
  } finally {
    for (const p of vivos) { try { p.kill(); } catch { /* já saiu */ } }
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); // não esconde o erro do teste
  }
});
