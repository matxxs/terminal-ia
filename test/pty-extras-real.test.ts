import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { GerenciadorPty } from '../src/main/pty-manager.ts';

// PTY de verdade: o GerenciadorPty lança um script node pequeno que grava process.argv e as variáveis.
// Prova que os argumentos extras chegam intactos, seja por um .exe nativo ou por um shim .cmd do npm.
const WIN = process.platform === 'win32';
const ECO = "const fs=require('fs'),p=require('path');fs.writeFileSync(p.join(__dirname,'saida.json'),JSON.stringify({argv:process.argv.slice(2),ia:process.env.TERMINAL_IA_TERMINAL_ID,ia2:process.env.TERMINAL_IA_CAMINHO}))";
const CAMINHO = 'C:\\Users\\Ana Souza (açaí)\\App & Co\\100%\\x^y\\settings.json';
const SEGUROS = ['--settings', CAMINHO.replace('100%', '100'), '--outro', 'C:/pasta com espaço/ç.json', 'a&b', '^caret', "simples'", '(par)', 'a|b', 'a>b', 'a,b;c=d', 'barra\\', 'c:\\x y\\', ''];
const ARGS = [...SEGUROS, '100%', '%PATH%', 'aspas"duplas', 'a "b"'];

function rodar(dir: string, comando: string, argsAntes: string[], lista: string[] = ARGS): Promise<{ argv: string[]; ia: string; ia2: string }> {
  return new Promise((resolve, reject) => {
    const g = new GerenciadorPty(() => {}, () => {}, {
      resolverComando: () => comando,
      extrasClaude: (c) => ({ args: [...argsAntes, ...lista], env: { TERMINAL_IA_TERMINAL_ID: c.terminalId, TERMINAL_IA_CAMINHO: CAMINHO } }),
      aoTerminalEncerrado: () => {
        clearTimeout(t);
        try {
          resolve(JSON.parse(readFileSync(join(dir, 'saida.json'), 'utf8')));
        } catch (e) { reject(e); } finally { g.encerrarTodos(); }
      },
    });
    // Rejeita ANTES de encerrar: encerrarTodos() dispara aoTerminalEncerrado, que resolveria a promessa e esconderia o prazo estourado.
    const t = setTimeout(() => { reject(new Error('timeout')); g.encerrarTodos(); }, 15000);
    g.criar({ id: 'real1', tipo: 'claude', cwd: dir, cols: 120, rows: 10 });
  });
}

test('PTY real: .exe nativo recebe os argumentos intactos', { skip: !WIN, timeout: 20000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pty real exe '));
  try {
    writeFileSync(join(dir, 'eco.cjs'), ECO);
    const r = await rodar(dir, process.execPath, [join(dir, 'eco.cjs')]);
    assert.deepEqual(r.argv, ARGS);
    assert.equal(r.ia, 'real1');
    assert.equal(r.ia2, CAMINHO);
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); }
});

function shim(): string {
  return mkdtempSync(join(tmpdir(), 'pty real cmd '));
}

test('PTY real: shim .cmd do npm recebe argumentos com metacaracteres do cmd intactos', { skip: !WIN, timeout: 20000 }, async () => {
  const dir = shim();
  try {
    writeFileSync(join(dir, 'eco.cjs'), ECO);
    writeFileSync(join(dir, 'claude.cmd'), '@echo off\r\nnode "%~dp0eco.cjs" %*\r\n');
    const r = await rodar(dir, join(dir, 'claude.cmd'), [], SEGUROS);
    assert.deepEqual(r.argv, SEGUROS);
    assert.equal(r.ia, 'real1');
    assert.equal(r.ia2, CAMINHO);
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); }
});

test('PTY real: shim .cmd com aspas ou % no argumento abre sem extras e nada é executado pelo cmd', { skip: !WIN, timeout: 20000 }, async () => {
  const dir = shim();
  try {
    writeFileSync(join(dir, 'eco.cjs'), ECO);
    writeFileSync(join(dir, 'claude.cmd'), '@echo off\r\nnode "%~dp0eco.cjs" %*\r\n');
    const r = await rodar(dir, join(dir, 'claude.cmd'), [], ['x"&echo>canario.txt&"y', '%PATH%']);
    assert.deepEqual(r.argv, []);
    assert.equal(r.ia, undefined);
    assert.equal(existsSync(join(dir, 'canario.txt')), false);
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); }
});
