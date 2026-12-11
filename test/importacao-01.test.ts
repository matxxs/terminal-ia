// Pastas do Terminal IA 0.1.9 trazidas na primeira abertura (src/main/importacao-01.ts), com um banco do 0.1 falso numa
// pasta temporária: o de verdade (%APPDATA%\terminal-ia) nunca é tocado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { CHAVE_IMPORTACAO, importarPastas01, registrarIpcImportacao } from '../src/main/importacao-01.ts';

const SCHEMA_01 = `create table projects (
  id integer primary key autoincrement, name text not null, path text not null unique, color text not null default '#6ea8fe',
  sort_order integer not null default 0, archived integer not null default 0, created_at text not null, updated_at text not null)`;

interface Linha01 { name: string; path: string; sort?: number; archived?: number }

function montar() {
  const raiz = mkdtempSync(path.join(tmpdir(), 'tia-importacao-'));
  const pasta = (nome: string): string => { const p = path.join(raiz, 'projetos', nome); mkdirSync(p, { recursive: true }); return p; };
  const dir01 = path.join(raiz, 'appdata', 'terminal-ia');
  mkdirSync(dir01, { recursive: true });
  const banco01 = path.join(dir01, 'terminal-ia.db');
  const banco = new Banco(path.join(raiz, 'v2.db'));
  const logs: string[] = [];
  return { raiz, pasta, dir01, banco01, banco, logs, log: (m: string) => { logs.push(m); }, fim: () => { banco.fechar(); rmSync(raiz, { recursive: true, force: true }); } };
}

/** Banco do 0.1 como o 0.1.9 deixa: WAL e fechado direito. */
function criar01(arquivo: string, linhas: Linha01[]): void {
  const db = new DatabaseSync(arquivo);
  db.exec('pragma journal_mode = WAL');
  db.exec(SCHEMA_01);
  const ins = db.prepare("insert into projects(name, path, sort_order, archived, created_at, updated_at) values (?, ?, ?, ?, 'x', 'x')");
  for (const l of linhas) ins.run(l.name, l.path, l.sort ?? 0, l.archived ?? 0);
  db.close();
}

/** Cada arquivo da pasta do 0.1, com o hash do conteúdo. */
function fotoDaPasta(dir: string): Record<string, string> {
  return Object.fromEntries(readdirSync(dir).sort().map((f) => [f, createHash('sha256').update(readFileSync(path.join(dir, f))).digest('hex')]));
}

const projetos = (b: Banco) => b.listarProjetos().map((p) => ({ nome: p.nome, caminho: p.caminho }));

test('sem banco do 0.1: grava a marca com zero e não procura de novo', (t) => {
  const m = montar();
  t.after(m.fim);
  assert.deepEqual(importarPastas01(m.banco, m.banco01, 1000, m.log), { quando: 1000, importadas: 0, ignoradas: 0 });
  assert.deepEqual(m.banco.obterConfig(CHAVE_IMPORTACAO, null), { quando: 1000, importadas: 0, ignoradas: 0 });
  criar01(m.banco01, [{ name: 'Alfa', path: m.pasta('alfa') }]);
  assert.equal(importarPastas01(m.banco, m.banco01, 2000, m.log), null, 'já feita: não roda outra vez');
  assert.deepEqual(projetos(m.banco), []);
});

test('traz as pastas não arquivadas na ordem do 0.1 (sort_order, depois nome), com o nome do 0.1; as que não passam contam como ignoradas', (t) => {
  const m = montar();
  t.after(m.fim);
  const [alfa, beta, gama, delta, eps] = ['alfa', 'beta', 'gama', 'delta', 'eps'].map(m.pasta) as [string, string, string, string, string];
  criar01(m.banco01, [
    { name: 'Beta do 0.1', path: beta, sort: 20 },
    { name: 'Zeta', path: eps, sort: 10 },
    { name: 'Alfa do 0.1', path: alfa, sort: 10 },
    { name: 'Arquivada', path: gama, archived: 1 },
    { name: 'Sumiu', path: path.join(m.raiz, 'nao-existe'), sort: 1 },
    { name: 'Rede', path: '\\\\servidor\\pasta', sort: 2 },
    { name: 'Relativa', path: 'projetos\\alfa', sort: 3 },
    { name: '   ', path: delta, sort: 30 },
  ]);
  const r = importarPastas01(m.banco, m.banco01, 50_000, m.log);
  assert.deepEqual(r, { quando: 50_000, importadas: 4, ignoradas: 3 });
  assert.deepEqual(m.banco.obterConfig(CHAVE_IMPORTACAO, null), r);
  // O v2 ordena por último uso: a primeira do 0.1 fica com o mais recente.
  assert.deepEqual(projetos(m.banco), [
    { nome: 'Alfa do 0.1', caminho: alfa }, { nome: 'Zeta', caminho: eps }, { nome: 'Beta do 0.1', caminho: beta }, { nome: 'delta', caminho: delta },
  ]);
  assert.deepEqual(m.banco.listarProjetos().map((p) => p.ultimoUso), [50_000, 49_999, 49_998, 49_997]);
  assert.equal(importarPastas01(m.banco, m.banco01, 60_000, m.log), null);
});

test('pasta que já está no v2 (mesmo com outra caixa de letra) fica como está e não conta', (t) => {
  const m = montar();
  t.after(m.fim);
  const alfa = m.pasta('Alfa');
  const beta = m.pasta('beta');
  const antes = m.banco.adicionarProjeto(alfa, 10);
  criar01(m.banco01, [{ name: 'Outro nome', path: alfa.toLowerCase(), sort: 1 }, { name: 'Beta', path: beta, sort: 2 }, { name: 'Alfa de novo', path: alfa, sort: 3 }]);
  assert.deepEqual(importarPastas01(m.banco, m.banco01, 9_000, m.log), { quando: 9_000, importadas: 1, ignoradas: 0 });
  assert.deepEqual(m.banco.listarProjetos(), [{ id: antes.id + 1, caminho: beta, nome: 'Beta', ultimoUso: 9_000 }, antes]);
});

test('nunca escreve na pasta do 0.1, e lê o que ainda está só no WAL (o 0.1 fechou sem checkpoint)', (t) => {
  const m = montar();
  t.after(m.fim);
  const alfa = m.pasta('alfa');
  // Um processo à parte grava e sai sem fechar: as linhas ficam só no -wal.
  const escritor = `const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(process.argv[1]);
    db.exec('pragma journal_mode = WAL'); db.exec('pragma wal_autocheckpoint = 0'); db.exec(process.argv[2]);
    db.prepare("insert into projects(name, path, sort_order, created_at, updated_at) values ('Alfa', ?, 1, 'x', 'x')").run(process.argv[3]);
    process.exit(0);`;
  const p = spawnSync(process.execPath, ['-e', escritor, m.banco01, SCHEMA_01, alfa], { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  const antes = fotoDaPasta(m.dir01);
  assert.ok(Object.keys(antes).includes('terminal-ia.db-wal'), JSON.stringify(Object.keys(antes)));
  assert.deepEqual(importarPastas01(m.banco, m.banco01, 5_000, m.log), { quando: 5_000, importadas: 1, ignoradas: 0 });
  assert.deepEqual(projetos(m.banco), [{ nome: 'Alfa', caminho: alfa }]);
  assert.deepEqual(fotoDaPasta(m.dir01), antes, 'nenhum arquivo novo nem byte mudado na pasta do 0.1');

  const n = montar(); // fechado direito (sem -wal nem -shm): também não aparece arquivo novo
  t.after(n.fim);
  criar01(n.banco01, [{ name: 'Beta', path: n.pasta('beta') }]);
  const antesN = fotoDaPasta(n.dir01);
  assert.deepEqual(Object.keys(antesN), ['terminal-ia.db']);
  assert.equal(importarPastas01(n.banco, n.banco01, 1, n.log)?.importadas, 1);
  assert.deepEqual(fotoDaPasta(n.dir01), antesN);
});

test('banco do 0.1 que existe mas não abre: não grava a marca e tenta de novo na próxima abertura', (t) => {
  const m = montar();
  t.after(m.fim);
  writeFileSync(m.banco01, 'isto não é um banco do SQLite, é só texto qualquer com tamanho suficiente para o cabeçalho');
  assert.equal(importarPastas01(m.banco, m.banco01, 1_000, m.log), null);
  assert.equal(m.banco.obterConfig(CHAVE_IMPORTACAO, null), null);
  assert.ok(m.logs.some((l) => l.includes('0.1')), m.logs.join('\n'));
  rmSync(m.banco01);
  mkdirSync(m.banco01); // uma pasta no lugar do arquivo
  assert.equal(importarPastas01(m.banco, m.banco01, 1_500, m.log), null);
  rmSync(m.banco01, { recursive: true });
  criar01(m.banco01, [{ name: 'Alfa', path: m.pasta('alfa') }]);
  assert.deepEqual(importarPastas01(m.banco, m.banco01, 2_000, m.log), { quando: 2_000, importadas: 1, ignoradas: 0 });
});

test('falha no meio da gravação no v2: nada entra e a marca não fica, para tentar de novo', (t) => {
  const m = montar();
  t.after(m.fim);
  criar01(m.banco01, [{ name: 'Alfa', path: m.pasta('alfa') }, { name: 'Beta', path: m.pasta('beta') }]);
  const original = m.banco.salvarConfig.bind(m.banco);
  m.banco.salvarConfig = () => { throw new Error('disco cheio'); };
  assert.equal(importarPastas01(m.banco, m.banco01, 1_000, m.log), null);
  m.banco.salvarConfig = original;
  assert.deepEqual(projetos(m.banco), []);
  assert.equal(m.banco.obterConfig(CHAVE_IMPORTACAO, null), null);
  assert.equal(importarPastas01(m.banco, m.banco01, 2_000, m.log)?.importadas, 2);
});

test('canal importacao:pendente: devolve quantas vieram nesta abertura uma vez só, e só para a página da janela', async () => {
  const handlers = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
  const pagina = {};
  let pendentes = 3;
  registrarIpcImportacao({ handle: (c, fn) => { handlers.set(c, fn); } }, () => ({ isDestroyed: () => false, webContents: pagina }),
    () => { const n = pendentes; pendentes = 0; return n; });
  const h = handlers.get('importacao:pendente')!;
  assert.deepEqual(await h({ sender: {} }), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(await h({ sender: pagina }, 1), { ok: false, erro: 'Pedido inválido.' });
  assert.equal(pendentes, 3);
  assert.deepEqual(await h({ sender: pagina }), { ok: true, dados: 3 });
  assert.deepEqual(await h({ sender: pagina }), { ok: true, dados: 0 });
});
