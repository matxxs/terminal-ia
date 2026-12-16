import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { acharGit } from '../src/main/arquivos/git-status.ts';
import { acharClaude } from '../src/main/chat/comando.ts';
import { acharNoPath, acharSemTravar, comandoPadrao, detectarClis, pastasDoPath, type Disco } from '../src/main/clis.ts';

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
test('acharSemTravar acha o mesmo que acharNoPath, vários de uma vez e com o app andando', async (t) => {
  const d = mkdtempSync(path.join(tmpdir(), 'cli-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const pasta = (nome: string, ...arquivos: string[]): string => { const p = path.join(d, nome); mkdirSync(p); for (const a of arquivos) writeFileSync(path.join(p, a), ''); return p; };
  const a = pasta('a', 'claude', 'GEMINI.CMD');
  mkdirSync(path.join(a, 'codex.exe')); // uma pasta com o nome do programa não é ele
  const b = pasta('b', 'claude.cmd', 'claude.exe', 'codex.cmd');
  const env = { PATH: [path.join(d, 'não existe'), a, path.join(b, 'claude.exe'), b, pasta('c', 'claude.exe', 'gemini.cmd', 'codex.exe')].join(';'), PATHEXT: '.EXE;.CMD' };
  const nomes = ['claude', 'codex', 'gemini', 'opencode', 'claude.cmd'] as const;
  let andou = false;
  setImmediate(() => { andou = true; });
  const achados = await acharSemTravar(nomes, env, 'win32');
  assert.ok(andou, 'o app não espera parado');
  assert.deepEqual(achados, new Map(nomes.map((n) => [n, acharNoPath(n, env, 'win32')])));
  assert.equal(achados.get('claude'), path.join(b, 'claude.exe'));
});
const sempre = <T>(): Promise<T> => new Promise(() => {}); // o disco que não responde
const ehArq = { isFile: () => true };
const uma = (disco: Disco, PATH: string, prazo: number, ...nomes: string[]): Promise<Map<string, string | null>> =>
  acharSemTravar(nomes.length ? nomes : ['claude'], { PATH, PATHEXT: '.EXE' }, 'win32', disco, prazo);
/** Para o app por `ms`, sem deixar nada andar. */
const parar = (ms: number): void => { for (const ate = performance.now() + ms; performance.now() < ate;); };

test('unidade que não responde: o que foi achado nas outras vale, e do resto não se diz que não há', async () => {
  const disco: Disco = {
    stat: (p) => (/^q:/i.test(p) ? sempre() : Promise.resolve(ehArq)),
    readdir: () => Promise.resolve(['claude.exe']),
  };
  assert.deepEqual(await uma(disco, 'q:\\rede;r:\\um', 60, 'claude', 'codex'), new Map([['claude', 'r:\\um\\claude.exe']]));
  assert.deepEqual(await uma(disco, 'r:\\um', 60, 'claude', 'codex'), new Map([['claude', 'r:\\um\\claude.exe'], ['codex', null]]), 'todas responderam: não há');
});
test('o prazo vale para cada pergunta ao disco: a pasta ou o arquivo que trava não segura a lista, nem é perguntado outra vez', async () => {
  for (const [onde, letra] of [['pasta', 's'], ['arquivo', 't']] as const) {
    const presas: string[] = [];
    const presa = <T>(p: string): Promise<T> => { presas.push(p); return sempre(); };
    const disco: Disco = {
      stat: (p) => (onde === 'arquivo' && p.endsWith('.exe') && p.startsWith(letra) ? presa(p) : Promise.resolve(ehArq)),
      readdir: (p) => (onde === 'pasta' && p.startsWith(letra) ? presa(p) : Promise.resolve(p.startsWith(letra) ? ['claude.exe'] : ['codex.exe'])),
    };
    const t0 = Date.now();
    for (let n = 0; n < 2; n++) {
      const achados = await uma(disco, `${letra}:\\um;${letra}:\\dois;r:\\um`, n ? 60_000 : 60, 'claude', 'codex');
      assert.deepEqual(achados, new Map([['codex', 'r:\\um\\codex.exe']]), onde);
    }
    assert.ok(Date.now() - t0 < 20_000);
    assert.equal(presas.length, 1, 'cada pergunta presa ocupa uma das 4 que o Node faz ao mesmo tempo');
  }
});
test('o tempo em que o app ficou parado não conta no prazo', async () => {
  let responder = (): void => {};
  const disco: Disco = { stat: (p) => (p === 'u:\\' ? new Promise((r) => { responder = () => { r(ehArq); }; }) : Promise.resolve(ehArq)), readdir: () => Promise.resolve(['claude.exe']) };
  const achados = uma(disco, 'u:\\um', 1_000);
  parar(1_100);
  setTimeout(responder, 20);
  assert.deepEqual(await achados, new Map([['claude', 'u:\\um\\claude.exe']]));
});
test('a resposta que já chegou e ainda não foi lida vale, mesmo com o prazo vencido', async () => {
  let responder = (): void => {};
  const disco: Disco = { stat: (p) => (p === 'v:\\' ? new Promise((r) => { responder = () => { r(ehArq); }; }) : Promise.resolve(ehArq)), readdir: () => Promise.resolve(['claude.exe']) };
  assert.deepEqual(await uma(disco, 'v:\\um', 30), new Map());
  setImmediate(responder);
  assert.deepEqual(await uma(disco, 'v:\\um', 30), new Map([['claude', 'v:\\um\\claude.exe']]));
});
test('detectarClis com uma unidade que não responde: as achadas valem, e das outras diz que está em dúvida', { skip: process.platform !== 'win32' }, async (t) => {
  const d = mkdtempSync(path.join(tmpdir(), 'cli-'));
  t.after(() => { rmSync(d, { recursive: true, force: true }); });
  const unidades = `w:\\rede;${d}`;
  const real: Disco = { stat: (p) => (p.startsWith('w:') ? sempre() : stat(p)), readdir };
  writeFileSync(path.join(d, 'claude.exe'), '');
  const detectar = async (PATH: string) => (await detectarClis({ PATH, PATHEXT: '.EXE' }, real, 60)).map((c) => [c.tipo, c.caminho, c.emDuvida]);
  const claude = ['claude', path.join(d, 'claude.exe'), false];
  assert.deepEqual(await detectar(unidades), [claude, ['codex', null, true], ['gemini', null, true], ['opencode', null, true]]);
  assert.deepEqual(await detectar(d), [claude, ['codex', null, false], ['gemini', null, false], ['opencode', null, false]], 'todas responderam: não há');
  for (const n of ['codex', 'gemini', 'opencode']) writeFileSync(path.join(d, `${n}.exe`), '');
  assert.deepEqual((await detectar(unidades)).map(([, caminho, emDuvida]) => [caminho !== null, emDuvida]), Array(4).fill([true, false]));
});
test('a unidade que não respondeu só é perguntada de novo quando responder', async () => {
  const perguntas: string[] = [];
  let voltar = (): void => {};
  const disco: Disco = {
    stat: (p) => {
      perguntas.push(p);
      if (/^y:/i.test(p)) return new Promise((r) => { voltar = () => { r({ isFile: () => true }); }; });
      return Promise.resolve({ isFile: () => true });
    },
    readdir: (p) => { perguntas.push(p); return Promise.resolve(/codex/.test(p) ? ['codex.exe'] : ['claude.exe']); },
  };
  const env = { PATH: 'Y:\\rede;x:\\um;Y:\\outra;X:\\codex', PATHEXT: '.EXE' };
  const achar = async (prazo: number): Promise<(string | null)[]> => [...(await acharSemTravar(['claude', 'codex'], env, 'win32', disco, prazo)).values()];
  const daX = ['x:\\um\\claude.exe', 'X:\\codex\\codex.exe'];
  assert.deepEqual(await Promise.all([achar(60), achar(60)]), [daX, daX]);
  const t0 = Date.now();
  assert.deepEqual(await achar(60_000), daX, 'já passou do prazo dela: não espera outra vez');
  assert.ok(Date.now() - t0 < 20_000);
  assert.deepEqual(perguntas.filter((p) => /^y:/i.test(p)), ['y:\\'], 'cada pergunta sem resposta ocupa o Node por uns 20 s');
  voltar();
  await new Promise((r) => { setImmediate(r); });
  disco.stat = () => Promise.resolve({ isFile: () => true });
  assert.deepEqual(await achar(60_000), ['Y:\\rede\\claude.exe', 'X:\\codex\\codex.exe'], 'voltou: vale a ordem do PATH');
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
