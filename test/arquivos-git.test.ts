import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARGS_SEGUROS, acharGit, criarExecutorGit, interpretarStatus, lerStatus, marcaDoStatus, versaoNoCommit,
} from '../src/main/arquivos/git-status.ts';

// Nenhum teste roda o git de verdade: o "git" aqui é o node com test/apoio/git-falso.mjs.
const GIT_FALSO = fileURLToPath(new URL('./apoio/git-falso.mjs', import.meta.url));
const temp = mkdtempSync(path.join(tmpdir(), 'arquivos-git '));
after(() => { rmSync(temp, { recursive: true, force: true }); });

let n = 0;
/** Executor de verdade (execFile, tempo limite), com o git falso respondendo `respostas`. */
function gitFalso(respostas: unknown[], tempoMs = 5000) {
  const dir = path.join(temp, `c${++n}`);
  mkdirSync(dir);
  const log = path.join(dir, 'log.jsonl');
  const cenario = path.join(dir, 'cenario.json');
  writeFileSync(cenario, JSON.stringify({ respostas, log }));
  const exec = criarExecutorGit(process.execPath, [GIT_FALSO], tempoMs, { ...process.env, GIT_FALSO: cenario });
  const chamadas = (): { args: string[]; pasta: string; env: string }[] => {
    try { return readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
  };
  return { exec, chamadas };
}

test('marcas do status: M alterado, A novo (sem commit ou ainda não acompanhado); apagado e ignorado não aparecem', () => {
  const casos: [string, string | null][] = [
    [' M', 'M'], ['M ', 'M'], ['MM', 'M'], ['T ', 'M'], ['R ', 'M'], ['RM', 'M'],
    ['??', 'A'], ['A ', 'A'], ['AM', 'A'], [' A', 'A'], ['C ', 'A'],
    ['UU', 'C'], ['AA', 'C'], ['DD', 'C'], ['AU', 'C'], ['UA', 'C'], ['UD', 'C'], ['DU', 'C'],
    [' D', null], ['D ', null], ['AD', null], ['MD', null], ['!!', null],
  ];
  for (const [xy, marca] of casos) assert.equal(marcaDoStatus(xy), marca, xy);
});

test('status -z: nomes com espaço e acento, sem aspas; renomeado traz o caminho antigo; só o que é de dentro do projeto', () => {
  const saida = [
    ' M src/Vendas/uPedido.pas', '?? scripts/pedidos novos.sql', 'A  docs/Relatório de Ação.md', 'R  src/Novo.pas', 'src/Velho.pas',
    ' D src/apagado.pas', '?? "aspas".txt', 'M  outro/fora.pas', '',
  ].join('\0');
  const raiz = interpretarStatus(saida, '');
  assert.deepEqual([...raiz], [
    ['src/Vendas/uPedido.pas', { marca: 'M', origem: null }],
    ['scripts/pedidos novos.sql', { marca: 'A', origem: null }],
    ['docs/Relatório de Ação.md', { marca: 'A', origem: null }],
    ['src/Novo.pas', { marca: 'M', origem: 'src/Velho.pas' }],
    ['"aspas".txt', { marca: 'A', origem: null }],
    ['outro/fora.pas', { marca: 'M', origem: null }],
  ]);
  // projeto numa subpasta do repositório: os caminhos ficam a partir dela, e o resto sai
  assert.deepEqual([...interpretarStatus(saida, 'src/')].map(([c]) => c), ['Vendas/uPedido.pas', 'Novo.pas']);
});

test('acharGit: só git.exe de pastas absolutas e locais do PATH, nunca .cmd, nem pasta relativa ou de rede', () => {
  const existe = new Set(['C:\\Git\\cmd\\git.exe', 'D:\\outro\\git.exe', 'C:\\shim\\git.cmd']);
  const achar = (p: string): string | null => acharGit({ Path: p }, 'win32', (c) => existe.has(c));
  assert.equal(achar('C:\\shim;.;C:\\Git\\cmd;D:\\outro'), 'C:\\Git\\cmd\\git.exe');
  assert.equal(achar('.;relativa;\\\\servidor\\git;C:\\shim'), null);
  assert.equal(achar('"C:\\Git\\cmd"'), 'C:\\Git\\cmd\\git.exe');
  assert.equal(acharGit({}, 'win32', () => true), null);
});

test('executor: argumentos seguros antes de tudo, sem trava opcional, na pasta pedida; falha vira null e demora, "demorou"', async () => {
  const { exec, chamadas } = gitFalso([
    { args: ['rev-parse', '--show-prefix'], saida: 'sub/\n' },
    { args: ['falha'], codigo: 1, saida: 'x' },
    { args: ['devagar'], demora: 3000, saida: 'tarde' },
  ], 10_000);
  const r = await exec(['rev-parse', '--show-prefix'], temp, 1000);
  assert.ok(r instanceof Uint8Array);
  assert.equal(new TextDecoder().decode(r), 'sub/\n');
  assert.equal(await exec(['falha'], temp, 1000), null);
  assert.equal(await exec(['nada', 'disso'], temp, 1000), null, 'fora de um repositório (128)');
  // o executor espera até 10 s; este pedido, só 1 s: sem o tempo do pedido, viria "tarde" depois de 3 s
  const t0 = Date.now();
  assert.equal(await exec(['devagar'], temp, 1000, 1000), 'demorou');
  assert.ok(Date.now() - t0 < 2900, 'parado no tempo limite do pedido');
  const c = chamadas();
  assert.ok(c.every((x) => ARGS_SEGUROS.every((a, i) => x.args[i] === a) && x.env === '0' && path.resolve(x.pasta) === path.resolve(temp)), JSON.stringify(c));
});

test('executor: saída maior que o limite vira null (o arquivo do commit grande demais não é comparado)', async () => {
  const { exec } = gitFalso([{ args: ['cat-file', 'blob', 'HEAD:a.txt'], saida: 'x'.repeat(5000) }]);
  assert.equal(await exec(['cat-file', 'blob', 'HEAD:a.txt'], temp, 1000), null);
  assert.equal((await exec(['cat-file', 'blob', 'HEAD:a.txt'], temp, 10_000))?.length, 5000);
});

test('lerStatus e versaoNoCommit: só comandos de leitura, e o caminho a partir da raiz do repositório', async () => {
  const { exec, chamadas } = gitFalso([
    { args: ['rev-parse', '--show-prefix'], saida: 'app/\n' },
    { args: ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all', '--', '.'], saida: ' M app/uPedido.pas\0?? app/novo.sql\0' },
    { args: ['cat-file', 'blob', 'HEAD:app/uPedido.pas'], base64: Buffer.from([0x63, 0x61, 0x66, 0xe9]).toString('base64') },
  ]);
  const st = await lerStatus(exec, temp);
  assert.ok(st !== null && st !== 'demorou');
  assert.deepEqual([st.prefixo, [...st.marcas]], ['app/', [['uPedido.pas', { marca: 'M', origem: null }], ['novo.sql', { marca: 'A', origem: null }]]]);
  assert.deepEqual([...(await versaoNoCommit(exec, temp, 'app/uPedido.pas', 1000))!], [0x63, 0x61, 0x66, 0xe9]);
  const comandos = chamadas().map((x) => x.args[ARGS_SEGUROS.length]);
  assert.deepEqual(comandos, ['rev-parse', 'status', 'cat-file']);
});

test('sem repositório: lerStatus devolve null; o status que passa do tempo, "demorou"', async () => {
  const { exec } = gitFalso([]);
  assert.equal(await lerStatus(exec, temp), null);
  const devagar = gitFalso([
    { args: ['rev-parse', '--show-prefix'], saida: '\n' },
    { args: ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all', '--', '.'], demora: 3000, saida: '' },
  ], 5000);
  assert.equal(await lerStatus(devagar.exec, temp, 300), 'demorou');
});
