import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Resp } from '../src/shared/api.ts';
import type { LeituraArquivo, ListaPasta, MudancaArquivos, ResultadoFiltro } from '../src/shared/arquivos.ts';
import { resolverNoProjeto } from '../src/main/arquivos/confinar.ts';
import { TEMPO_STATUS_MS, type ExecutorGit } from '../src/main/arquivos/git-status.ts';
import { registrarIpcArquivos } from '../src/main/arquivos/ipc.ts';
import { FS_DE_VERDADE, filtrarArvore, listarPasta, type FsLeitura, type LimitesFiltro } from '../src/main/arquivos/listar.ts';
import { CANAL_MUDOU, QUIETO_MS, criarServicoArquivos, observarPasta, type DepsArquivos, type Dono, type Observar } from '../src/main/arquivos/servico.ts';

// Uma pasta de projeto de mentira, criada aqui, com uma pasta "de fora" ao lado. Nenhum repositório de verdade, nenhum git.
const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'arquivos-servico ')));
const proj = path.join(temp, 'projeto');
const fora = path.join(temp, 'fora');
const CP1252 = Buffer.from([0x75, 0x6e, 0x69, 0x74, 0x20, 0x41, 0xe7, 0xe3, 0x6f, 0x3b, 0x0d, 0x0a, 0x2f, 0x2f, 0x20, 0xe9, 0x0d, 0x0a]); // "unit Ação;\r\n// é\r\n"
let linkDeArquivo = false;

function escrever(rel: string, conteudo: string | Buffer): void {
  const c = path.join(proj, rel);
  mkdirSync(path.dirname(c), { recursive: true });
  writeFileSync(c, conteudo);
}

before(() => {
  mkdirSync(fora);
  writeFileSync(path.join(fora, 'segredo.txt'), 'não pode ser lido');
  escrever('src/Vendas/uPedido.pas', 'unit uPedido;\ninterface\n// novo\nimplementation\nend.\n');
  escrever('src/Vendas/uCliente.pas', CP1252);
  escrever('src/Banco/vendas.sql', 'select 1 from dual;\n');
  escrever('scripts/pedidos.sql', 'create table pedidos (id number);\n');
  escrever('README.md', '# Vendas\n');
  escrever('Ação.txt', 'acentos\n');
  escrever('build.cmd', '@echo off\n'); // arquivo com nome de pasta escondida: aparece
  escrever('logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]));
  escrever('bin/app.exe', Buffer.from([0x4d, 0x5a, 0]));
  escrever('node_modules/pacote/pedido.js', 'x');
  escrever('.git/HEAD', 'ref: refs/heads/main\n');
  escrever('src/__history/uPedido.pas.~1~', 'antigo');
  symlinkSync(fora, path.join(proj, 'atalho'), 'junction'); // junção: não precisa de privilégio no Windows
  symlinkSync(path.join(proj, 'src'), path.join(proj, 'fontes'), 'junction');
  try { symlinkSync(path.join(fora, 'segredo.txt'), path.join(proj, 'link.txt'), 'file'); linkDeArquivo = true; } catch { /* sem o modo de desenvolvedor */ }
});
after(() => { rmSync(temp, { recursive: true, force: true }); });

/** Git de mentira em processo (o executor de verdade é testado em arquivos-git.test.ts). */
function gitEm(respostas: Record<string, string | Buffer>, chamadas: string[] = []): ExecutorGit {
  return async (args) => {
    chamadas.push(args.join(' '));
    const r = respostas[args.join(' ')];
    return r === undefined ? null : new Uint8Array(Buffer.from(r));
  };
}
const STATUS = 'status --porcelain=v1 -z --untracked-files=all --ignore-submodules=all -- .';
const REPO = {
  'rev-parse --show-prefix': '\n',
  [STATUS]: ' M src/Vendas/uPedido.pas\0?? scripts/pedidos.sql\0 M atalho/segredo.txt\0',
  'cat-file blob HEAD:src/Vendas/uPedido.pas': 'unit uPedido;\ninterface\nimplementation\nbegin\nend.\n',
};

function servico(o: Partial<DepsArquivos> = {}) {
  const mostrados: string[] = [];
  const abertas: string[] = [];
  const s = criarServicoArquivos({
    caminhoDoProjeto: (id) => (id === 1 ? proj : id === 2 ? path.join(temp, 'sumiu') : null),
    git: () => gitEm(REPO), mostrarNaPasta: (c) => { mostrados.push(c); }, abrirPasta: async (c) => { abertas.push(c); return ''; }, ...o,
  });
  return { s, mostrados, abertas };
}
const dados = <T>(r: Resp<T>): T => { assert.ok(r.ok, JSON.stringify(r)); return r.dados; };

test('árvore: pastas primeiro, sem diferenciar acentos; escondidas numa linha; junção para fora não aparece', async () => {
  const { s } = servico();
  const raiz: ListaPasta = dados(await s.listar(1, '', true));
  assert.deepEqual(raiz.entradas.map((e) => `${e.pasta ? 'pasta' : 'arq'} ${e.nome}${e.marca ? ' ' + e.marca : ''}`), [
    'pasta fontes', 'pasta scripts', 'pasta src', 'arq Ação.txt', 'arq build.cmd', 'arq logo.png', 'arq README.md',
  ]);
  assert.deepEqual([raiz.escondidas, raiz.total], [['.git', 'bin', 'node_modules'], 7]);
  assert.equal(raiz.git, 'sim');
  const vendas = dados(await s.listar(1, 'src/Vendas'));
  assert.deepEqual(vendas.entradas.map((e) => [e.nome, e.marca]), [['uCliente.pas', null], ['uPedido.pas', 'M']]);
  assert.deepEqual(dados(await s.listar(1, 'scripts')).entradas.map((e) => e.marca), ['A']);
  assert.deepEqual(dados(await s.listar(1, 'src')).escondidas, ['__history']);
});

test('confinamento: "..", absoluto, outra unidade, rede, barra invertida, fluxo alternativo e nome reservado são recusados', async () => {
  const { s } = servico();
  for (const c of ['..', '../fora', 'src/../../fora', 'C:/Windows', 'C:\\Windows', '/Windows', 'D:/x', '//servidor/pasta', '\\\\?\\C:\\x',
    'src\\Vendas', 'README.md:segredo', 'con', 'src/NUL.txt', 'src/', '/src', './src', 'src/.', 'a\u0000b', 'README.md ', 'README.md.']) {
    for (const r of [await s.listar(1, c), await s.ler(1, c), await s.mostrarNaPasta(1, c)]) {
      assert.deepEqual(r, { ok: false, erro: 'Caminho inválido.' }, JSON.stringify(c));
    }
  }
});

test('confinamento: o que passa por uma junção ou link para fora conta como fora, e nada lá é lido', async () => {
  const { s, mostrados } = servico();
  const FORA = { ok: false, erro: 'Esse caminho fica fora da pasta do projeto.' };
  assert.deepEqual(await s.listar(1, 'atalho'), FORA);
  assert.deepEqual(await s.ler(1, 'atalho/segredo.txt'), FORA);
  assert.deepEqual(await s.mostrarNaPasta(1, 'atalho/segredo.txt'), FORA);
  if (linkDeArquivo) assert.deepEqual(await s.ler(1, 'link.txt'), FORA);
  assert.deepEqual(mostrados, []);
  // junção para dentro: vale, e o caminho real fica dentro
  const r = dados(await s.ler(1, 'fontes/Vendas/uCliente.pas'));
  assert.ok(r.tipo === 'texto' && r.texto.startsWith('unit Ação;'));
  const res = await resolverNoProjeto(proj, 'fontes/Vendas');
  assert.deepEqual(res, { ok: true, caminho: path.join(proj, 'src', 'Vendas') });
});

test('ler: Windows-1252 com acentos certos; sem marca, sem trechos', async () => {
  const { s } = servico();
  const r: LeituraArquivo = dados(await s.ler(1, 'src/Vendas/uCliente.pas', true));
  assert.deepEqual(r, { tipo: 'texto', texto: 'unit Ação;\r\n// é\r\n', codificacao: 'Windows-1252', cortado: null, marca: null, trechos: null, git: 'sim', demais: false,
    versao: createHash('sha256').update(CP1252).digest('hex'), quebra: 'CRLF', bloqueio: null });
});

test('ler: alterado (M) vem com os trechos desde o último commit; novo (A), com todas as linhas novas', async () => {
  const { s } = servico();
  const m = dados(await s.ler(1, 'src/Vendas/uPedido.pas', true));
  assert.ok(m.tipo === 'texto');
  assert.deepEqual([m.marca, m.trechos, m.git], ['M', [{ linha: 2, novas: 1, antigas: [] }, { linha: 4, novas: 0, antigas: ['begin'] }], 'sim']);
  const a = dados(await s.ler(1, 'scripts/pedidos.sql'));
  assert.ok(a.tipo === 'texto');
  assert.deepEqual([a.marca, a.trechos, a.git], ['A', [{ linha: 0, novas: 1, antigas: [] }], 'sim'], 'o arquivo novo não precisa do git para os trechos');
});

test('sem git (ou fora de um repositório): sem marcas, sem legenda e sem erro', async () => {
  for (const git of [() => null, () => gitEm({})]) {
    const { s } = servico({ git });
    const l = dados(await s.listar(1, 'src/Vendas', true));
    assert.deepEqual([l.git, l.entradas.map((e) => e.marca)], ['nao', [null, null]]);
    const r = dados(await s.ler(1, 'src/Vendas/uPedido.pas'));
    assert.ok(r.tipo === 'texto' && r.marca === null && r.trechos === null && r.git === 'nao');
  }
});

/** Git que responde como REPO, mas o status leva `demoraMs` (ou passa do tempo, com 'demorou'). */
function gitDevagar(demoraMs: number | 'demorou', respostas: Record<string, string> = REPO, chamadas: string[] = []): ExecutorGit {
  const rapido = gitEm(respostas, chamadas);
  return async (args, pasta, max) => {
    if (args[0] !== 'status') return rapido(args, pasta, max);
    if (demoraMs === 'demorou') { chamadas.push(args.join(' ')); return 'demorou'; }
    await esperar(demoraMs);
    return rapido(args, pasta, max);
  };
}

test('git devagar (repositório grande): listar e ler não esperam por ele; com esperar, as marcas e os trechos chegam', async () => {
  const { s } = servico({ git: () => gitDevagar(2500) });
  const t0 = performance.now();
  const l = dados(await s.listar(1, 'src/Vendas'));
  const r = dados(await s.ler(1, 'src/Vendas/uPedido.pas'));
  assert.ok(performance.now() - t0 < 2000, 'sem esperar o status');
  assert.deepEqual([l.git, l.entradas.map((e) => e.marca)], ['lendo', [null, null]]);
  assert.ok(r.tipo === 'texto' && r.texto.startsWith('unit uPedido;') && r.git === 'lendo' && r.trechos === null);
  const l2 = dados(await s.listar(1, 'src/Vendas', true));
  assert.deepEqual([l2.git, l2.entradas.map((e) => e.marca)], ['sim', [null, 'M']]);
  // com o status já lido, o arquivo alterado vem com a marca e pede a comparação, que só sai esperando
  const r2 = dados(await s.ler(1, 'src/Vendas/uPedido.pas'));
  assert.ok(r2.tipo === 'texto' && r2.marca === 'M' && r2.git === 'lendo' && r2.trechos === null);
  const r3 = dados(await s.ler(1, 'src/Vendas/uPedido.pas', true));
  assert.ok(r3.tipo === 'texto' && r3.git === 'sim' && r3.trechos?.length === 2);
});

test('git que passa do tempo: "demorou", sem marcas, em vez de sumir com elas calado', async () => {
  const { s } = servico({ git: () => gitDevagar('demorou') });
  const l = dados(await s.listar(1, 'src/Vendas', true));
  assert.deepEqual([l.git, l.entradas.map((e) => e.marca)], ['demorou', [null, null]]);
  const r = dados(await s.ler(1, 'src/Vendas/uPedido.pas', true));
  assert.ok(r.tipo === 'texto' && r.git === 'demorou' && r.marca === null);
  // a versão do commit que demora: o arquivo diz que o git demorou
  const lento = { ...REPO };
  const s2 = servico({ git: () => async (args, pasta, max) => (args[0] === 'cat-file' ? 'demorou' : gitEm(lento)(args, pasta, max)) }).s;
  const m = dados(await s2.ler(1, 'src/Vendas/uPedido.pas', true));
  assert.ok(m.tipo === 'texto' && m.marca === 'M' && m.git === 'demorou' && m.trechos === null);
});

test('o status guardado vence em 10 s mesmo com vigia (a pasta .git pode ficar fora), e quem vigia é avisado se as marcas mudaram', async () => {
  let relogio = 1_000_000;
  const chamadas: string[] = [];
  const respostas: Record<string, string> = { ...REPO };
  const v = vigiaFalsa();
  const { s } = servico({ observar: v.observar, agora: () => relogio, git: () => gitEm(respostas, chamadas) });
  const a = donoFalso();
  await s.vigiar(a.dono, 1, true);
  await s.listar(1, '', true);
  relogio += 9000;
  await s.listar(1, '');
  assert.equal(chamadas.filter((c) => c === STATUS).length, 1, 'dentro dos 10 s, guardado');
  // um commit em outra pasta: nada chega à vigia, mas depois de 10 s o status é relido
  respostas[STATUS] = '?? scripts/pedidos.sql\0';
  relogio += 2000;
  const l = dados(await s.listar(1, 'src/Vendas'));
  assert.deepEqual(l.entradas.map((e) => e.marca), [null, 'M'], 'enquanto relê, vale o que se tinha');
  for (let i = 0; i < 40 && a.recebidas.length === 0; i++) await esperar(10);
  assert.equal(chamadas.filter((c) => c === STATUS).length, 2);
  assert.deepEqual(a.recebidas, [{ projetoId: 1, caminhos: [], git: true }]);
  assert.deepEqual(dados(await s.listar(1, 'src/Vendas')).entradas.map((e) => e.marca), [null, null]);
  s.parar();
});

test('mudanças demais para marcar linha a linha: nenhum trecho (nada de linha igual marcada como alterada) e o aviso', async () => {
  const antes = Array.from({ length: 1400 }, (_v, i) => (i % 2 ? `igual ${i}` : `velha ${i}`));
  escrever('muitas.txt', antes.map((l) => l.replace('velha', 'nova')).join('\n') + '\n');
  const respostas = { ...REPO, [STATUS]: ' M muitas.txt\0', 'cat-file blob HEAD:muitas.txt': antes.join('\n') + '\n' };
  const { s } = servico({ git: () => gitEm(respostas) });
  const r = dados(await s.ler(1, 'muitas.txt', true));
  rmSync(path.join(proj, 'muitas.txt'));
  assert.ok(r.tipo === 'texto');
  assert.deepEqual([r.marca, r.trechos, r.demais, r.git], ['M', null, true, 'sim']);
});

test('arquivo novo (A) grande, que veio só o começo: todas as linhas mostradas são novas', async () => {
  escrever('dados/novo-grande.sql', 'insert into t values (1);\n'.repeat(45_000)); // 1,2 MB
  const respostas = { ...REPO, [STATUS]: '?? dados/novo-grande.sql\0' };
  const { s } = servico({ git: () => gitEm(respostas) });
  const r = dados(await s.ler(1, 'dados/novo-grande.sql', true));
  rmSync(path.join(proj, 'dados'), { recursive: true, force: true });
  assert.ok(r.tipo === 'texto' && r.cortado !== null);
  assert.deepEqual([r.marca, r.trechos], ['A', [{ linha: 0, novas: r.texto.replace(/\n$/, '').split('\n').length, antigas: [] }]]);
});

test('pasta enorme: só as primeiras (pastas primeiro), com o total para a tela dizer que há mais', async () => {
  const { s } = servico({ limitePasta: 3 });
  const l = dados(await s.listar(1, ''));
  assert.deepEqual([l.entradas.map((e) => e.nome), l.total], [['fontes', 'scripts', 'src'], 7]);
});

/** Disco de verdade, mas `nuvem` faz de conta que é um ponto de nova análise que não é link (OneDrive, só na nuvem). */
function fsComNuvem(nuvem: string[], lstatDiz: Record<string, boolean> = {}): FsLeitura {
  const nome = (c: string): string => path.basename(c);
  return {
    ...FS_DE_VERDADE,
    readdir: async (p) => (await FS_DE_VERDADE.readdir(p)).map((d) => (nuvem.includes(d.name)
      ? { name: d.name, isDirectory: () => false, isFile: () => false, isSymbolicLink: () => true } : d)),
    readlink: async (c) => {
      if (nuvem.includes(nome(c))) throw Object.assign(new Error('não é link'), { code: 'EINVAL' });
      return FS_DE_VERDADE.readlink(c);
    },
    lstat: async (c) => (nome(c) in lstatDiz ? { isSymbolicLink: () => lstatDiz[nome(c)]! } : FS_DE_VERDADE.lstat(c)),
  };
}

test('o Windows dá como link o arquivo do OneDrive (ponto de nova análise): ele aparece e é achado, se ficar dentro do projeto', async () => {
  const fs = fsComNuvem(['README.md', 'scripts', 'atalho']);
  const l = await listarPasta(proj, proj, '', null, { fs });
  assert.deepEqual(l.entradas.map((e) => `${e.pasta ? 'pasta' : 'arq'} ${e.nome}`), [
    'pasta fontes', 'pasta scripts', 'pasta src', 'arq Ação.txt', 'arq build.cmd', 'arq logo.png', 'arq README.md',
  ], 'a junção para fora (atalho) continua de fora: o lstat diz que ela é link');
  assert.deepEqual((await filtrarArvore(proj, 'readme', null, undefined, undefined, fs)).itens.map((i) => i.caminho), ['README.md']);
  assert.deepEqual((await filtrarArvore(proj, 'pedidos', null, undefined, undefined, fs)).itens.map((i) => i.caminho), ['scripts/pedidos.sql']);
  // mesmo se o lstat disser que não é link, o caminho real de fora não entra
  const mentira = fsComNuvem(['atalho'], { atalho: false });
  assert.ok(!(await listarPasta(proj, proj, '', null, { fs: mentira })).entradas.some((e) => e.nome === 'atalho'));
  assert.deepEqual((await filtrarArvore(proj, 'segredo', null, undefined, undefined, mentira)).itens, []);
});

test('ler: binário, apagado, pasta, projeto que sumiu e projeto que não existe', async () => {
  const { s } = servico();
  assert.deepEqual(dados(await s.ler(1, 'logo.png')), { tipo: 'binario', bytesTotal: 12 });
  assert.deepEqual(dados(await s.ler(1, 'src/Vendas/naoExiste.pas')), { tipo: 'ausente' });
  assert.deepEqual(await s.ler(1, 'src'), { ok: false, erro: 'Isso não é um arquivo.' });
  assert.deepEqual(await s.ler(2, 'README.md'), { ok: false, erro: 'A pasta do projeto não existe mais.' });
  assert.deepEqual(await s.ler(9, 'README.md'), { ok: false, erro: 'Projeto não encontrado.' });
  assert.deepEqual(await s.listar(1, 'src/Sumiu'), { ok: false, erro: 'Essa pasta não existe mais.' });
});

test('filtro: em toda a árvore, sem diferenciar maiúsculas e acentos; sem as escondidas e sem seguir junções', async () => {
  const { s } = servico();
  await s.listar(1, '', true); // o filtro não espera o git: usa as marcas que já se tem
  const r: ResultadoFiltro = dados(await s.filtrar(1, 'PEDIDO'));
  assert.deepEqual(r, { itens: [{ caminho: 'scripts/pedidos.sql', marca: 'A' }, { caminho: 'src/Vendas/uPedido.pas', marca: 'M' }], incompleto: false });
  assert.deepEqual(dados(await s.filtrar(1, 'acao')).itens.map((i) => i.caminho), ['Ação.txt']);
  assert.deepEqual(dados(await s.filtrar(1, 'segredo')).itens, []);
  assert.deepEqual(dados(await s.filtrar(1, '   ')), { itens: [], incompleto: false });
  const pouco = criarServicoArquivos({ caminhoDoProjeto: () => proj, git: () => null, mostrarNaPasta: () => {}, abrirPasta: async () => '', limitesFiltro: { resultados: 1, pastas: 100, tempoMs: 2000 } });
  assert.deepEqual(dados(await pouco.filtrar(1, 'pedido')), { itens: [{ caminho: 'scripts/pedidos.sql', marca: null }], incompleto: true, soLimite: true });
  assert.deepEqual(await s.filtrar(1, 'x'.repeat(201)), { ok: false, erro: 'Texto do filtro grande demais.' });
});

test('filtro: acha também as pastas pelo nome (sem acento e sem maiúsculas), com pasta: true, antes dos arquivos', async () => {
  const { s } = servico();
  await s.listar(1, '', true);
  const r: ResultadoFiltro = dados(await s.filtrar(1, 'VENDAS'));
  assert.deepEqual(r, { itens: [{ caminho: 'src/Vendas', marca: null, pasta: true }, { caminho: 'src/Banco/vendas.sql', marca: null }], incompleto: false });
  assert.ok(!('pasta' in r.itens[1]!), 'o arquivo continua sem o campo pasta');
  assert.deepEqual(dados(await s.filtrar(1, 'bãnco')).itens, [{ caminho: 'src/Banco', marca: null, pasta: true }], 'sem acento nem maiúscula');
  // as pastas vêm todas antes dos arquivos, mesmo que o caminho do arquivo viesse antes na ordem alfabética
  const ordem = dados(await s.filtrar(1, 's')).itens.map((i) => `${i.pasta ? 'pasta' : 'arq'} ${i.caminho}`);
  const primeiroArquivo = ordem.findIndex((x) => x.startsWith('arq'));
  assert.ok(primeiroArquivo > 0 && ordem.slice(primeiroArquivo).every((x) => x.startsWith('arq')), ordem.join(' | '));
  assert.ok(ordem.includes('pasta scripts') && ordem.includes('pasta src'));
});

test('filtro: pasta escondida (node_modules, .git, __history) e junção não aparecem, nem o que há dentro delas', async () => {
  const { s } = servico();
  assert.deepEqual(dados(await s.filtrar(1, 'node_modules')).itens, []);
  assert.deepEqual(dados(await s.filtrar(1, 'pacote')).itens, [], 'dentro da escondida nem se procura');
  assert.deepEqual(dados(await s.filtrar(1, '.git')).itens, []);
  assert.deepEqual(dados(await s.filtrar(1, '__history')).itens, []);
  assert.deepEqual(dados(await s.filtrar(1, 'atalho')).itens, [], 'a junção para fora não é achada');
  assert.ok(!dados(await s.filtrar(1, 'fontes')).itens.some((i) => i.pasta), 'a junção para dentro também é pulada');
});

test('filtro: pasta que não se deixa ler é pulada e a busca diz que ficou incompleta; a que sumiu no meio, não', async () => {
  const semLer = (codigo: string): FsLeitura => ({
    ...FS_DE_VERDADE,
    readdir: async (p) => { if (path.basename(p) === 'Banco') throw Object.assign(new Error(codigo), { code: codigo }); return FS_DE_VERDADE.readdir(p); },
  });
  const achar = async (fs: FsLeitura, termo: string) => { const r = dados(await servico({ fs }).s.filtrar(1, termo)); return [r.itens.map((i) => i.caminho), r.incompleto]; };
  for (const codigo of ['EPERM', 'EACCES', 'EBUSY']) {
    assert.deepEqual(await achar(semLer(codigo), 'vendas'), [['src/Vendas'], true], codigo);
    assert.deepEqual(await achar(semLer(codigo), 'nada com este nome'), [[], true], codigo);
  }
  assert.deepEqual(await achar(semLer('ENOENT'), 'vendas'), [['src/Vendas'], false]);
});

test('filtro incompleto: diz quando o motivo foi só a quantidade de resultados; com pasta que não se deixa ler, pastas demais ou tempo, não', async () => {
  const achar = async (limites: LimitesFiltro, fs?: FsLeitura) => {
    const s = criarServicoArquivos({ caminhoDoProjeto: () => proj, git: () => null, mostrarNaPasta: () => {}, abrirPasta: async () => '', limitesFiltro: limites, fs });
    const r = dados(await s.filtrar(1, 's'));
    return [r.itens.length, r.incompleto, r.soLimite ?? false];
  };
  const folga = { resultados: 100, pastas: 100, tempoMs: 60_000 };
  const total = (await achar(folga))[0] as number;
  assert.ok(total > 2);
  assert.deepEqual(await achar(folga), [total, false, false]);
  assert.deepEqual(await achar({ ...folga, resultados: 2 }), [2, true, true], 'só a quantidade');
  const semLer = (nome: string): FsLeitura => ({
    ...FS_DE_VERDADE,
    readdir: async (p) => { if (path.basename(p) === nome) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return FS_DE_VERDADE.readdir(p); },
  });
  const semScripts = await achar(folga, semLer('scripts'));
  assert.deepEqual(semScripts.slice(1), [true, false], 'a pasta que não se deixou ler');
  assert.deepEqual(await achar({ ...folga, resultados: (semScripts[0] as number) - 1 }, semLer('scripts')), [(semScripts[0] as number) - 1, true, false], 'as duas coisas');
  assert.deepEqual((await achar({ ...folga, pastas: 1 })).slice(1), [true, false], 'pastas demais');
  assert.deepEqual((await achar({ ...folga, tempoMs: -1 })).slice(1), [true, false], 'o tempo');
});

test('filtro: o limite de resultados vale para pastas e arquivos juntos, depois de ordenar (as pastas ficam)', async () => {
  const limite = (n: number) => criarServicoArquivos({ caminhoDoProjeto: () => proj, git: () => null, mostrarNaPasta: () => {}, abrirPasta: async () => '', limitesFiltro: { resultados: n, pastas: 100, tempoMs: 2000 } });
  const todos = dados(await limite(100).filtrar(1, 's')).itens;
  assert.ok(todos.filter((i) => i.pasta).length >= 2 && todos.some((i) => !i.pasta));
  const dois = dados(await limite(2).filtrar(1, 's')).itens;
  assert.deepEqual(dois, todos.slice(0, 2));
  assert.ok(dois.every((i) => i.pasta === true), 'cortou depois de ordenar: sobram as pastas');
});

test('mostrar na pasta: o caminho real, de dentro do projeto; o que não existe não vai ao Explorador', async () => {
  const { s, mostrados } = servico();
  assert.deepEqual(await s.mostrarNaPasta(1, 'logo.png'), { ok: true, dados: null });
  assert.deepEqual(await s.mostrarNaPasta(1, 'sumiu.png'), { ok: false, erro: 'Esse arquivo não existe mais.' });
  assert.deepEqual(mostrados, [path.join(proj, 'logo.png')]);
});

test('abrir no Explorador: a pasta abre a pasta, o arquivo abre a pasta com ele selecionado, "" é a raiz; nunca abre um arquivo', async () => {
  const { s, mostrados, abertas } = servico();
  const OK = { ok: true, dados: null };
  assert.deepEqual(await s.abrirNoExplorador(1, 'src/Vendas'), OK);
  assert.deepEqual([abertas, mostrados], [[path.join(proj, 'src', 'Vendas')], []]);
  assert.deepEqual(await s.abrirNoExplorador(1, 'logo.png'), OK);
  assert.deepEqual([abertas.length, mostrados], [1, [path.join(proj, 'logo.png')]], 'arquivo: openPath nunca é chamado');
  assert.deepEqual(await s.abrirNoExplorador(1, ''), OK);
  assert.deepEqual(abertas, [path.join(proj, 'src', 'Vendas'), proj]);
});

test('abrir no Explorador: o que não existe, o que fica fora e o erro do Windows', async () => {
  const { s, mostrados, abertas } = servico();
  assert.deepEqual(await s.abrirNoExplorador(1, 'sumiu.png'), { ok: false, erro: 'Esse arquivo ou pasta não existe mais.' });
  assert.deepEqual(await s.abrirNoExplorador(2, ''), { ok: false, erro: 'A pasta do projeto não existe mais.' });
  assert.deepEqual(await s.abrirNoExplorador(1, '../fora'), { ok: false, erro: 'Caminho inválido.' });
  assert.deepEqual(await s.abrirNoExplorador(1, 'atalho'), { ok: false, erro: 'Esse caminho fica fora da pasta do projeto.' });
  assert.deepEqual(await s.abrirNoExplorador(1, 'atalho/segredo.txt'), { ok: false, erro: 'Esse caminho fica fora da pasta do projeto.' });
  assert.deepEqual([abertas, mostrados], [[], []]);
  const { s: ruim } = servico({ abrirPasta: async () => 'Acesso negado' });
  assert.deepEqual(await ruim.abrirNoExplorador(1, 'src'), { ok: false, erro: 'Não foi possível abrir a pasta no Explorador.' });
});

/** Tudo o que há na pasta: caminho, tamanho, data de modificação e conteúdo. */
function retrato(pasta: string): string[] {
  return (readdirSync(pasta, { recursive: true, encoding: 'utf8' }) as string[]).sort().map((r) => {
    const c = path.join(pasta, r);
    const st = statSync(c, { throwIfNoEntry: false });
    if (!st) return `${r} (link)`;
    return `${r} ${st.isDirectory() ? 'pasta' : st.size + ' ' + createHash('sha1').update(readFileSync(c)).digest('hex')} ${st.mtimeMs}`;
  });
}

test('nada é gravado: depois de listar, procurar, ler tudo, mostrar na pasta e vigiar, a pasta do projeto e a de fora estão iguais', async () => {
  const antes = [retrato(proj), retrato(fora)];
  const { s } = servico();
  const dono: Dono = { send: () => {}, isDestroyed: () => false };
  await s.vigiar(dono, 1, true);
  const pastas = [''];
  for (let i = 0; i < pastas.length; i++) {
    const l = await s.listar(1, pastas[i]!);
    if (!l.ok) continue;
    for (const e of l.dados.entradas) {
      const c = pastas[i] ? `${pastas[i]}/${e.nome}` : e.nome;
      if (e.pasta) pastas.push(c); else { await s.ler(1, c); await s.mostrarNaPasta(1, c); }
    }
  }
  assert.ok(pastas.length >= 6, pastas.join());
  for (const t of ['pedido', 'a', 'segredo']) await s.filtrar(1, t);
  for (const c of ['atalho/segredo.txt', 'link.txt', '../fora/segredo.txt']) await s.ler(1, c);
  await s.vigiar(dono, 1, false);
  s.parar();
  assert.deepEqual([retrato(proj), retrato(fora)], antes);
});

/** Vigia de mentira: o teste diz quando a pasta muda. */
function vigiaFalsa() {
  const abertas: { raiz: string; mudar: (n: string | null) => void; falhar: () => void; fechada: boolean }[] = [];
  const observar: Observar = (raiz, mudar, falhar) => {
    const v = { raiz, mudar, falhar, fechada: false };
    abertas.push(v);
    return { fechar: () => { v.fechada = true; } };
  };
  return { observar, abertas };
}
const esperar = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
function donoFalso() {
  const recebidas: MudancaArquivos[] = [];
  let destruido = false;
  const dono: Dono = { send: (canal, m) => { assert.equal(canal, CANAL_MUDOU); recebidas.push(m as MudancaArquivos); }, isDestroyed: () => destruido };
  return { dono, recebidas, destruir: () => { destruido = true; } };
}

test('vigia: uma por projeto; as mudanças de uma leva chegam juntas, sem as das pastas escondidas, e o git é relido', async () => {
  const chamadas: string[] = [];
  const v = vigiaFalsa();
  const { s } = servico({ observar: v.observar, esperaMs: 40, git: () => gitEm(REPO, chamadas) });
  const a = donoFalso();
  const b = donoFalso();
  await s.vigiar(a.dono, 1, true);
  await s.vigiar(a.dono, 1, true); // o painel e uma aba do mesmo projeto
  await s.vigiar(b.dono, 1, true);
  assert.deepEqual([v.abertas.length, v.abertas[0]!.raiz, s.vigiando()], [1, proj, [1]]);
  await s.listar(1, '', true);
  await s.listar(1, 'src');
  assert.equal(chamadas.filter((c) => c === STATUS).length, 1, 'com vigia, o status fica guardado');
  v.abertas[0]!.mudar('src\\Vendas\\uPedido.pas');
  v.abertas[0]!.mudar('node_modules\\pacote\\pedido.js');
  v.abertas[0]!.mudar('.git\\index');
  v.abertas[0]!.mudar('src\\Vendas\\uPedido.pas');
  await esperar(120);
  const esperado = { projetoId: 1, caminhos: ['src/Vendas/uPedido.pas'], git: true };
  assert.deepEqual([a.recebidas, b.recebidas], [[esperado], [esperado]]);
  await s.listar(1, '', true);
  assert.equal(chamadas.filter((c) => c === STATUS).length, 2, 'depois da mudança, o status é lido de novo');
  assert.equal(a.recebidas.length, 1, 'as mesmas marcas: nenhum aviso a mais');
  // desligar: só quando todos que ligaram desligam
  await s.vigiar(a.dono, 1, false);
  await s.vigiar(b.dono, 1, false);
  assert.equal(v.abertas[0]!.fechada, false);
  await s.vigiar(a.dono, 1, false);
  assert.deepEqual([v.abertas[0]!.fechada, s.vigiando()], [true, []]);
});

test('vigia: o arquivo aberto de uma pasta escondida (pelo painel Commit) avisa quando muda; o resto da pasta, não', async () => {
  const v = vigiaFalsa();
  const { s } = servico({ observar: v.observar, esperaMs: 0 });
  const a = donoFalso();
  escrever('bin/Config.ini', 'x=1\n');
  await s.vigiar(a.dono, 1, true);
  const mudar = async (...nomes: string[]): Promise<MudancaArquivos[]> => {
    a.recebidas.length = 0;
    for (const n of nomes) v.abertas[0]!.mudar(n);
    await esperar(30);
    return [...a.recebidas];
  };
  try {
    assert.deepEqual(await mudar('bin\\Config.ini'), [], 'ainda fechado');
    assert.ok((await s.ler(1, 'bin/Config.ini')).ok);
    assert.deepEqual(await mudar('bin\\app.exe', 'bin\\sub\\Config.ini', 'node_modules\\pacote\\pedido.js'), [], 'os outros da pasta');
    // com o caminho que a página abriu, mesmo que o Windows diga com outras maiúsculas
    for (const nome of ['bin\\Config.ini', 'BIN\\config.INI']) {
      assert.deepEqual(await mudar('bin\\app.exe', nome, 'bin\\app.pdb'), [{ projetoId: 1, caminhos: ['bin/Config.ini'], git: false }], nome);
    }
    // apagado e criado de novo por uma compilação: a aba continua aberta
    rmSync(path.join(proj, 'bin/Config.ini'));
    assert.deepEqual(dados(await s.ler(1, 'bin/Config.ini')), { tipo: 'ausente' });
    assert.equal((await mudar('bin\\Config.ini')).length, 1);
    s.esquecerArquivo(1, 'bin/Config.ini');
    assert.deepEqual(await mudar('bin\\Config.ini'), [], 'a aba fechou');
  } finally {
    rmSync(path.join(proj, 'bin/Config.ini'), { force: true });
    s.parar();
  }
});

test('arquivo aberto com dois nomes (o Windows não diferencia maiúsculas): fechar uma aba deixa a outra salvar; fechar as duas, não', { skip: process.platform !== 'win32' }, async () => {
  const { s } = servico();
  escrever('docs/dois.txt', 'um\n');
  const salvar = async (texto: string): Promise<Resp<unknown>> => {
    const versao = createHash('sha256').update(readFileSync(path.join(proj, 'docs/dois.txt'))).digest('hex');
    return s.gravar(1, 'docs/dois.txt', texto, versao, { lida: 'ASCII', escolha: null });
  };
  try {
    for (const nome of ['docs/dois.txt', 'DOCS/Dois.txt']) assert.ok((await s.ler(1, nome)).ok);
    s.esquecerArquivo(1, 'DOCS/Dois.txt');
    assert.ok((await salvar('dois\n')).ok);
    s.esquecerArquivo(1, 'docs/dois.txt');
    assert.deepEqual(await salvar('três\n'), { ok: false, erro: 'Esse arquivo não está aberto no app.' });
  } finally {
    rmSync(path.join(proj, 'docs/dois.txt'), { force: true });
  }
});

test('vigia: a página que some e o projeto que sai do app param a vigia; a que falha avisa a tela e é tentada de novo', async () => {
  const v = vigiaFalsa();
  const { s } = servico({ observar: v.observar, esperaMs: 20, retentarMs: 40 });
  const a = donoFalso();
  assert.deepEqual(await s.vigiar(a.dono, 1, true), { ok: true, dados: true });
  s.soltarDono(a.dono);
  assert.equal(v.abertas[0]!.fechada, true);
  await s.vigiar(a.dono, 1, true);
  s.esquecerProjeto(1);
  assert.equal(v.abertas[1]!.fechada, true);
  await s.vigiar(a.dono, 1, true);
  // a pasta ficou inacessível: a tela relê, sabe que a atualização automática parou, e a vigia volta quando der
  v.abertas[2]!.falhar();
  assert.deepEqual([v.abertas[2]!.fechada, a.recebidas, s.vigiando()], [true, [{ projetoId: 1, caminhos: null, git: false, vigia: false }], []]);
  v.abertas[2]!.mudar('README.md'); // o observador velho não conta mais
  for (let i = 0; i < 30 && v.abertas.length < 4; i++) await esperar(10);
  assert.deepEqual([v.abertas.length, s.vigiando()], [4, [1]]);
  assert.deepEqual(a.recebidas, [{ projetoId: 1, caminhos: null, git: false, vigia: false }, { projetoId: 1, caminhos: null, git: false, vigia: true }]);
  a.destruir();
  v.abertas[3]!.mudar('README.md');
  await esperar(60);
  assert.equal(a.recebidas.length, 2, 'página destruída não recebe');
  assert.deepEqual(await s.vigiar(a.dono, 9, true), { ok: false, erro: 'Projeto não encontrado.' });
  s.parar();
});

test('vigia que não abre: vigiar diz false (a tela avisa), e ela é tentada de novo até abrir', async () => {
  const v = vigiaFalsa();
  let falhas = 2;
  const observar: Observar = (raiz, mudar, falhar) => {
    if (falhas-- > 0) throw new Error('EPERM');
    return v.observar(raiz, mudar, falhar);
  };
  const { s } = servico({ observar, retentarMs: 20 });
  const a = donoFalso();
  assert.deepEqual(await s.vigiar(a.dono, 1, true), { ok: true, dados: false });
  assert.deepEqual(await s.vigiar(donoFalso().dono, 1, true), { ok: true, dados: false }, 'a segunda página também sabe');
  for (let i = 0; i < 30 && s.vigiando().length === 0; i++) await esperar(10);
  assert.deepEqual([s.vigiando(), a.recebidas], [[1], [{ projetoId: 1, caminhos: null, git: false, vigia: true }]]);
  s.parar();
});

test('vigia de verdade (fs.watch recursivo): uma mudança numa subpasta chega, e parar fecha', async () => {
  const pasta = path.join(temp, 'vigiada');
  mkdirSync(path.join(pasta, 'sub'), { recursive: true });
  const recebidos: (string | null)[] = [];
  const o = observarPasta(pasta, (n) => { recebidos.push(n); }, () => {});
  await esperar(100);
  writeFileSync(path.join(pasta, 'sub', 'novo.txt'), 'x');
  for (let i = 0; i < 60 && !recebidos.some((r) => r?.replace(/\\/g, '/') === 'sub/novo.txt'); i++) await esperar(50);
  o.fechar();
  assert.ok(recebidos.some((r) => r?.replace(/\\/g, '/') === 'sub/novo.txt'), JSON.stringify(recebidos));
});

test('IPC: só a página da janela do app; projeto, caminho e argumentos conferidos; a página que some solta as vigias', async () => {
  const canais = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
  const pagina = Object.assign(new EventEmitter(), { send: () => {}, isDestroyed: () => false });
  let janela: { isDestroyed(): boolean; webContents: unknown } | null = { isDestroyed: () => false, webContents: pagina };
  const v = vigiaFalsa();
  const { s } = servico({ observar: v.observar });
  registrarIpcArquivos({ handle: (c, f) => { canais.set(c, f); } }, s, () => janela);
  assert.deepEqual([...canais.keys()].sort(), ['arquivos:abrirNoExplorador', 'arquivos:alterados', 'arquivos:desfazer', 'arquivos:esquecer', 'arquivos:filtrar', 'arquivos:gravar', 'arquivos:ler',
    'arquivos:listar', 'arquivos:mostrarNaPasta', 'arquivos:trazerDeVolta', 'arquivos:vigiar']);
  const pedir = (canal: string, sender: unknown, ...a: unknown[]): unknown => canais.get(`arquivos:${canal}`)!({ sender }, ...a);
  assert.equal(((await pedir('listar', pagina, 1, '')) as Resp<ListaPasta>).ok, true);
  const INVALIDA = { ok: false, erro: 'Janela inválida.' };
  assert.deepEqual(await pedir('ler', {}, 1, 'README.md'), INVALIDA);
  janela = { isDestroyed: () => true, webContents: pagina };
  assert.deepEqual(await pedir('ler', pagina, 1, 'README.md'), INVALIDA);
  janela = null;
  assert.deepEqual(await pedir('ler', pagina, 1, 'README.md'), INVALIDA);
  janela = { isDestroyed: () => false, webContents: pagina };
  assert.deepEqual(await pedir('ler', pagina, '1', 'README.md'), { ok: false, erro: 'Projeto inválido.' });
  assert.deepEqual(await pedir('ler', pagina, 1.5, 'README.md'), { ok: false, erro: 'Projeto inválido.' });
  assert.deepEqual(await pedir('ler', pagina, 1, ''), { ok: false, erro: 'Caminho inválido.' });
  assert.deepEqual(await pedir('ler', pagina, 1, { toString: () => 'README.md' }), { ok: false, erro: 'Caminho inválido.' });
  assert.deepEqual(await pedir('ler', pagina, 1, 'README.md', 'extra'), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await pedir('ler', pagina, 1, 'README.md', true, false), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await pedir('listar', pagina, 1, '', 1), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await pedir('mostrarNaPasta', pagina, 1, 'README.md', true), { ok: false, erro: 'Pedido inválido.' }, 'só listar e ler esperam o git');
  assert.deepEqual(await pedir('abrirNoExplorador', pagina, 1, ''), { ok: true, dados: null }, '"" é a raiz do projeto');
  assert.deepEqual(await pedir('abrirNoExplorador', pagina, 1, 'src'), { ok: true, dados: null });
  assert.deepEqual(await pedir('abrirNoExplorador', {}, 1, 'src'), INVALIDA);
  assert.deepEqual(await pedir('abrirNoExplorador', pagina, '1', 'src'), { ok: false, erro: 'Projeto inválido.' });
  assert.deepEqual(await pedir('abrirNoExplorador', pagina, 1, '../fora'), { ok: false, erro: 'Caminho inválido.' });
  assert.deepEqual(await pedir('abrirNoExplorador', pagina, 1, 'src', true), { ok: false, erro: 'Pedido inválido.' });
  assert.equal(((await pedir('ler', pagina, 1, 'README.md', true)) as Resp<LeituraArquivo>).ok, true);
  assert.equal(((await pedir('listar', pagina, 1, 'src', false)) as Resp<ListaPasta>).ok, true);
  assert.deepEqual(await pedir('filtrar', pagina, 1, 5), { ok: false, erro: 'Texto do filtro inválido.' });
  assert.deepEqual(await pedir('vigiar', pagina, 1, 'sim'), { ok: false, erro: 'Valor inválido.' });
  assert.deepEqual(await pedir('vigiar', pagina, 1, true), { ok: true, dados: true });
  assert.deepEqual(s.vigiando(), [1]);
  pagina.emit('did-navigate'); // recarregou
  assert.deepEqual([s.vigiando(), v.abertas[0]!.fechada], [[], true]);
  await pedir('vigiar', pagina, 1, true);
  pagina.emit('destroyed');
  assert.deepEqual(s.vigiando(), []);
});

test('o git do app mudou o projeto (commit, puxar, trocar de ramo): as marcas são relidas e quem vigia é avisado', async () => {
  const chamadas: string[] = [];
  const v = vigiaFalsa();
  const { s } = servico({ observar: v.observar, esperaMs: 40, git: () => gitEm(REPO, chamadas) });
  const a = donoFalso();
  await s.vigiar(a.dono, 1, true);
  await s.listar(1, '', true);
  s.gitMudou(1);
  s.gitMudou(7); // sem vigia: ninguém a avisar
  assert.deepEqual(a.recebidas, [{ projetoId: 1, caminhos: null, git: true }]);
  await s.listar(1, '', true);
  assert.equal(chamadas.filter((c) => c === STATUS).length, 2, 'o status guardado ficou velho');
  await s.vigiar(a.dono, 1, false);
});

// ---------- mudança no meio do `git status`: o que começou antes dela não vale como o de agora ----------
/** Git com o status na mão do teste: cada `git status` espera `responder`. A ordem é do teste, sem esperar o relógio. */
function gitNaMao() {
  const abertos: ((r: string | null | 'demorou') => void)[] = [];
  let pedidos = 0;
  const rapido = gitEm(REPO);
  const git: ExecutorGit = (args, pasta, max) => {
    if (args[0] !== 'status') return rapido(args, pasta, max);
    pedidos++;
    return new Promise((f) => { abertos.push((r) => { f(r === null || r === 'demorou' ? r : new Uint8Array(Buffer.from(r))); }); });
  };
  /** Espera o `git status` de número `n` (desde o começo) ser pedido. */
  const comecou = async (n: number): Promise<void> => {
    const fim = Date.now() + 10_000;
    while (pedidos < n) { assert.ok(Date.now() < fim, `o git status ${n} não começou`); await new Promise(setImmediate); }
  };
  return { git, comecou, pedidos: () => pedidos, responder: (r: string | null | 'demorou') => { abertos.shift()!(r); } };
}
/** Deixa correr o que já está na fila (promessas e o disco), para provar que nada mais acontece. */
const assentar = async (): Promise<void> => { for (let i = 0; i < 50; i++) await new Promise(setImmediate); };
const VELHO = ' M src/Vendas/uPedido.pas\0';
const NOVO = ' M src/Vendas/uPedido.pas\0 M src/Vendas/uCliente.pas\0';
const vendas = (l: ListaPasta): (string | null)[] => l.entradas.map((e) => e.marca); // uCliente.pas, uPedido.pas
const SO_MARCAS = { projetoId: 1, caminhos: [], git: true };

/** O serviço com uma página vigiando e o status VELHO já lido: o ponto de partida dos testes abaixo. */
async function comStatusLido(o: Partial<DepsArquivos> = {}) {
  const g = gitNaMao();
  const v = vigiaFalsa();
  const a = donoFalso();
  const { s } = servico({ observar: v.observar, esperaMs: 0, git: () => g.git, ...o });
  await s.vigiar(a.dono, 1, true);
  const primeira = s.listar(1, '', true);
  await g.comecou(1);
  g.responder(VELHO);
  await primeira;
  /** Um arquivo mudou no disco: a vigia avisa a página. */
  const mudarNoDisco = async (): Promise<void> => {
    const antes = a.recebidas.length;
    v.abertas[0]!.mudar('src\\Vendas\\uCliente.pas');
    const fim = Date.now() + 10_000;
    while (a.recebidas.length === antes) { assert.ok(Date.now() < fim, 'a vigia não avisou'); await new Promise(setImmediate); }
  };
  return { ...g, s, a, v, mudarNoDisco };
}
/** Com as mudanças que não param: três leituras de `statusMs`, cada uma com uma mudança no meio (`log.txt`), e a última diz `ultima`. */
async function ateOLimite(t: TestContext, ultima: string, statusMs = 0) {
  let relogio = 0;
  let raizes = 0;
  const g = await comStatusLido({ agora: () => relogio, caminhoDoProjeto: (id) => { raizes++; return id === 1 ? proj : null; } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  /** `log.txt` mudou, e a vigia já avisou (esperaMs 0). */
  const gravar = (): void => { g.v.abertas.at(-1)!.mudar('log.txt'); t.mock.timers.tick(1); };
  gravar();
  const l = g.s.listar(1, 'src/Vendas', true);
  for (const n of [2, 3, 4]) {
    await g.comecou(n);
    gravar();
    relogio += statusMs;
    g.responder(n === 4 ? ultima : VELHO);
  }
  const resposta = dados(await l);
  await assentar();
  /** Os avisos de que só as marcas mudaram (o do gitMudou é outro: caminhos null). */
  const marcas = (): MudancaArquivos[] => g.a.recebidas.filter((m) => m.git && m.caminhos !== null);
  return { ...g, resposta, gravar, marcas, raizes: () => raizes, passar: (ms: number) => { t.mock.timers.tick(ms); } };
}

test('mudança no meio do git status: ele é lido de novo, e todos os que esperavam recebem o novo', async () => {
  const g = await comStatusLido();
  await g.mudarNoDisco();
  const antesDaMudanca = g.s.listar(1, 'src/Vendas', true);
  await g.comecou(2);
  await g.mudarNoDisco(); // com o status 2 em andamento
  const depois = [g.s.listar(1, 'src/Vendas', true), g.s.listar(1, 'src/Vendas', true)];
  const alterados = g.s.alterados(1, true);
  await assentar();
  g.responder(VELHO); // começou antes da mudança: não a viu
  await g.comecou(3);
  g.responder(NOVO);
  for (const l of [antesDaMudanca, ...depois]) assert.deepEqual([dados(await l).git, vendas(dados(await l))], ['sim', ['M', 'M']]);
  assert.deepEqual(dados(await alterados).itens.map((i) => i.caminho), ['src/Vendas/uCliente.pas', 'src/Vendas/uPedido.pas']);
  // a leitura nova vale: ninguém lê outra vez
  assert.deepEqual(vendas(dados(await g.s.listar(1, 'src/Vendas', true))), ['M', 'M']);
  assert.equal(g.pedidos(), 3);
  g.s.parar();
});

test('mudança no meio do git status pedido por trás (a tela não espera): quem vigia é avisado das marcas novas', async () => {
  const g = await comStatusLido();
  await g.mudarNoDisco();
  assert.deepEqual(vendas(dados(await g.s.listar(1, 'src/Vendas'))), [null, 'M'], 'vão as que se tem');
  await g.comecou(2);
  await g.mudarNoDisco();
  await g.s.listar(1, 'src/Vendas'); // a tela relê com as de antes, e não pede mais
  const avisos = g.a.recebidas.length;
  g.responder(VELHO);
  await g.comecou(3);
  assert.equal(g.a.recebidas.length, avisos, 'a velha, igual à de antes, não diz nada de novo');
  g.responder(NOVO);
  await assentar();
  assert.deepEqual(g.a.recebidas.slice(avisos), [SO_MARCAS]);
  assert.deepEqual(vendas(dados(await g.s.listar(1, 'src/Vendas'))), ['M', 'M']);
  assert.equal(g.pedidos(), 3);
  g.s.parar();
});

test('mudança no meio do git status e a leitura nova igual à anterior: vale como a de agora, sem aviso a mais', async () => {
  const g = await comStatusLido();
  await g.mudarNoDisco();
  const l = g.s.listar(1, 'src/Vendas', true);
  await g.comecou(2);
  await g.mudarNoDisco();
  const avisos = g.a.recebidas.length;
  g.responder(VELHO);
  await g.comecou(3);
  g.responder(VELHO);
  assert.deepEqual(vendas(dados(await l)), [null, 'M']);
  await g.s.listar(1, 'src/Vendas', true);
  await assentar();
  assert.deepEqual([g.pedidos(), g.a.recebidas.length], [3, avisos]);
  g.s.parar();
});

test('o git do app muda o projeto no meio do git status (o commit terminou): ele é lido de novo', async () => {
  const g = await comStatusLido();
  g.s.gitMudou(1);
  const l = g.s.listar(1, 'src/Vendas', true);
  await g.comecou(2);
  g.s.gitMudou(1);
  g.responder(VELHO);
  await g.comecou(3);
  g.responder('');
  assert.deepEqual(vendas(dados(await l)), [null, null], 'depois do commit, sem marcas');
  assert.equal(g.pedidos(), 3);
  g.s.parar();
});

test('mudança também no meio da releitura: lê mais uma vez', async () => {
  const g = await comStatusLido();
  g.s.gitMudou(1);
  const l = g.s.listar(1, 'src/Vendas', true);
  await g.comecou(2);
  g.s.gitMudou(1);
  g.responder(VELHO);
  await g.comecou(3);
  g.s.gitMudou(1);
  g.responder(VELHO);
  await g.comecou(4);
  g.responder(NOVO);
  assert.deepEqual(vendas(dados(await l)), ['M', 'M']);
  assert.equal(g.pedidos(), 4);
  g.s.parar();
});

test('mudanças que não param: as releituras têm limite e quem espera recebe a última; com a pasta quieta, o status é lido mais uma vez', async (t) => {
  // o dobro do status, se ele demora, até 15 s: o do computador que dormiu no meio da leitura "leva" horas
  for (const [statusMs, quieto] of [[0, QUIETO_MS], [900, QUIETO_MS], [4000, 8000], [8 * 3_600_000, 15_000]] as const) {
    const g = await ateOLimite(t, VELHO, statusMs);
    assert.deepEqual(vendas(g.resposta), [null, 'M']);
    // cada mudança adia a leitura, também a que o git do app fez
    for (let i = 0; i < 6; i++) { g.passar(quieto - 10); if (i % 2) g.s.gitMudou(1); else g.gravar(); }
    g.passar(quieto - 2);
    await assentar();
    assert.equal(g.pedidos(), 4, 'com mudanças, e sem ninguém pedir, para por aí');
    g.passar(2);
    await g.comecou(5);
    assert.deepEqual(g.marcas(), [], 'um aviso antes da hora faria a aba aberta jogar fora os trechos que mostra');
    g.responder(NOVO);
    await assentar();
    assert.deepEqual(g.marcas(), [SO_MARCAS], 'as marcas mudaram: a tela relê');
    assert.deepEqual(vendas(dados(await g.s.listar(1, 'src/Vendas'))), ['M', 'M']);
    g.passar(10 * quieto);
    await assentar();
    assert.deepEqual([g.pedidos(), g.marcas().length], [5, 1]);
    g.s.parar();
    t.mock.timers.reset();
  }
});

test('com a pasta quieta, a leitura que diz as mesmas marcas não mexe na tela', async (t) => {
  const g = await ateOLimite(t, VELHO);
  g.passar(QUIETO_MS);
  await g.comecou(5);
  g.responder(VELHO);
  await assentar();
  g.passar(10 * QUIETO_MS);
  await assentar();
  assert.deepEqual([g.pedidos(), g.marcas()], [5, []]);
  g.s.parar();
});

test('marcas novas na última leitura permitida: a leitura seguinte avisa, mesmo sem a pasta ficar quieta', async (t) => {
  const g = await ateOLimite(t, NOVO);
  assert.deepEqual(vendas(g.resposta), ['M', 'M']);
  assert.deepEqual(g.marcas(), []);
  // outro pedido, com a gravação sem parar: as marcas são as mesmas da última leitura, mas a tela ainda não soube delas
  await g.s.listar(1, '');
  await g.comecou(5);
  g.gravar();
  g.responder(NOVO);
  await g.comecou(6);
  assert.deepEqual(g.marcas(), [SO_MARCAS]);
  g.responder(NOVO);
  await assentar();
  g.passar(10 * QUIETO_MS);
  assert.deepEqual([g.pedidos(), g.marcas()], [6, [SO_MARCAS]], 'avisada uma vez; a leitura sem mudança no meio dispensa a da pasta quieta');
  g.s.parar();
});

test('a leitura que espera a pasta ficar quieta é solta quando o projeto fecha ou sai do app', async (t) => {
  for (const sair of ['desligar', 'pagina', 'esquecer', 'parar'] as const) {
    const g = await ateOLimite(t, VELHO);
    if (sair === 'desligar') await g.s.vigiar(g.a.dono, 1, false);
    else if (sair === 'pagina') g.s.soltarDono(g.a.dono);
    else if (sair === 'esquecer') g.s.esquecerProjeto(1);
    else g.s.parar();
    await g.s.vigiar(g.a.dono, 1, true); // aberto de novo: a leitura da vez anterior apareceria aqui
    const antes = g.raizes();
    g.passar(10 * QUIETO_MS);
    await assentar();
    assert.deepEqual([g.marcas(), g.pedidos(), g.raizes() - antes], [[], 4, 0], `${sair}: nada lido, nem o timer disparou`);
    g.s.parar();
    t.mock.timers.reset();
  }
});

/**
 * A aba de um arquivo alterado, como em vista-arquivo.ts: relê a cada aviso que a toca (todo `git: true` toca) e descarta a leitura
 * que ainda esperava. Os trechos só vêm da leitura que espera o git.
 */
function abaFalsa(ler: (esperar: boolean) => Promise<Resp<LeituraArquivo>>) {
  const aba = { trechos: null as number | null, descartadas: 0 };
  let pedido = 0;
  const carregar = async (esperar = false): Promise<void> => {
    const meu = ++pedido;
    const r = dados(await ler(esperar));
    if (meu !== pedido) { aba.descartadas++; return; }
    assert.ok(r.tipo === 'texto');
    aba.trechos = r.trechos?.length ?? null;
    if (!esperar && r.git === 'lendo') void carregar(true);
  };
  const recebidas: MudancaArquivos[] = [];
  const dono: Dono = { send: (_canal, m) => { recebidas.push(m as MudancaArquivos); if ((m as MudancaArquivos).git) void carregar(); }, isDestroyed: () => false };
  return { aba, dono, recebidas, abrir: () => { void carregar(); } };
}

/** Com o relógio simulado parado, deixa terminar o que está lendo o disco, demore quanto demorar (a máquina pode estar ocupada). */
async function discoParado(): Promise<void> {
  for (let parado = 0; parado < 2; parado++) {
    await new Promise(setImmediate);
    if (process.getActiveResourcesInfo().some((r) => /^(FSReq|CloseReq)/.test(r))) parado = -1;
  }
}
/** `demorou`: o primeiro `git status` passa do tempo limite. */
interface Gravacoes { statusMs: number; duraMs: number; pausa: () => number; criando?: boolean; demorou?: boolean }
/**
 * A aba de um arquivo alterado aberta enquanto algo grava na pasta (a cada `pausa()` ms, por `duraMs`), com um `git status` que leva
 * `statusMs` e diz o que havia quando começou. A última gravação altera mais um arquivo, e a pasta fica quieta.
 */
async function simularAba(t: TestContext, { statusMs, duraMs, pausa, criando = false, demorou = false }: Gravacoes) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let relogio = 0;
  let lidos = 0;
  let marcas = VELHO;
  const rapido = gitEm(REPO);
  const git: ExecutorGit = (args, pasta, max) => {
    if (args[0] !== 'status') return rapido(args, pasta, max);
    lidos++;
    const r = new Uint8Array(Buffer.from(marcas));
    if (demorou && lidos === 1) return new Promise((f) => { setTimeout(() => { f('demorou'); }, TEMPO_STATUS_MS); });
    return new Promise((f) => { setTimeout(() => { f(r); }, statusMs); });
  };
  const v = vigiaFalsa();
  const { s } = servico({ observar: v.observar, git: () => git, agora: () => relogio });
  const { aba, dono, recebidas, abrir } = abaFalsa((esperar) => s.ler(1, 'src/Vendas/uPedido.pas', esperar));
  const passo = async (): Promise<void> => { relogio += 100; t.mock.timers.tick(100); await discoParado(); };
  await s.vigiar(dono, 1, true);
  abrir();
  let primeira = Infinity;
  let aVista = 0;
  const pausas: number[] = [];
  for (let proxima = 0; relogio < duraMs;) {
    if (relogio >= proxima) {
      if (criando) marcas += `?? novo-${relogio}.txt\0`;
      v.abertas[0]!.mudar(criando ? `novo-${relogio}.txt` : 'log.txt');
      pausas.push(pausa());
      proxima += pausas.at(-1)!;
    }
    await passo();
    if (aba.trechos === 2) { aVista += 100; primeira = Math.min(primeira, relogio); }
  }
  const espera = Math.max(QUIETO_MS, 2 * statusMs);
  const gravando = { primeira, aVista: aVista / (duraMs - primeira + 100), lidos, quietas: pausas.filter((p) => p >= espera).length };
  recebidas.length = 0;
  marcas = NOVO;
  v.abertas[0]!.mudar('src\\Vendas\\uCliente.pas');
  while (!recebidas.some((m) => m.git) && relogio < duraMs + 60_000) await passo();
  const soube = relogio - duraMs;
  await s.listar(1, 'src/Vendas'); // como o painel, que pede a cada mudança
  for (let i = 0; i < 300; i++) await passo();
  const depois = { trechos: aba.trechos, lidos: lidos - gravando.lidos, avisos: recebidas.filter((m) => m.git).length };
  const noPainel = vendas(dados(await s.listar(1, 'src/Vendas')));
  s.parar();
  return { gravando, soube, noPainel, depois };
}
/** Pausas de 0,5 a 5 s, sempre as mesmas. */
function irregular(semente = 1): () => number {
  let n = semente;
  return () => { n = (n * 1_103_515_245 + 12_345) % 2 ** 31; return 500 + Math.floor((n / 2 ** 31) * 46) * 100; };
}

for (const [caso, g] of Object.entries<Gravacoes>({
  'sem parar, num arquivo só; status de 2 s': { statusMs: 2000, duraMs: 20_000, pausa: () => 100 },
  'sem parar, criando arquivos (as marcas mudam a cada leitura); status de 2 s': { statusMs: 2000, duraMs: 20_000, pausa: () => 100, criando: true },
  'a cada 2,5 s; status de 4 s': { statusMs: 4000, duraMs: 60_000, pausa: () => 2500 },
  'a cada 4 s; status de 4 s': { statusMs: 4000, duraMs: 60_000, pausa: () => 4000 },
  'de 0,5 a 5 s; status de 5 s': { statusMs: 5000, duraMs: 180_000, pausa: irregular() },
  'a cada 2,5 s; status de 2 s': { statusMs: 2000, duraMs: 60_000, pausa: () => 2500 },
  'de 0,5 a 5 s, criando arquivos, com pausas em que a pasta fica quieta; status de 2 s': { statusMs: 2000, duraMs: 180_000, pausa: irregular(), criando: true },
})) {
  test(`gravação ${caso}: a aba do arquivo alterado recebe os trechos e fica com eles, o git status não roda sem parar, e depois tudo fica em dia`, async (t) => {
    const r = await simularAba(t, g);
    const medido = JSON.stringify(r);
    // as três leituras do primeiro pedido e, a cada pausa do dobro do status (quase nunca há uma), no máximo outras três
    assert.ok(r.gravando.lidos <= 3 * (1 + r.gravando.quietas), medido);
    assert.equal(r.gravando.quietas > 0, caso.includes('quieta'), medido);
    assert.ok(r.gravando.primeira <= 3 * g.statusMs + 500, medido);
    assert.ok(r.gravando.aVista >= 0.8, medido);
    // a marca da última gravação aparece sem ninguém pedir: a espera da pasta quieta e mais um status. (Se uma pausa já deixou o
    // status em dia, só a aba está aberta e ninguém mostra a marca: ela vem quando o painel pede.)
    if (r.gravando.quietas === 0) assert.ok(r.soube <= Math.max(QUIETO_MS, 2 * g.statusMs) + g.statusMs + 500, medido);
    assert.deepEqual([r.noPainel, r.depois], [['M', 'M'], { trechos: 2, lidos: 1, avisos: 1 }], medido);
  });
}

for (const statusMs of [300, 2000]) {
  test(`git status que passa do tempo com gravação no meio, e depois leva ${statusMs / 1000} s: gravando a cada 30 s, os trechos aparecem e ficam`, async (t) => {
    let gravacoes = 0;
    const r = await simularAba(t, { statusMs, duraMs: 180_000, pausa: () => (gravacoes++ === 0 ? 10_000 : 30_000), demorou: true });
    const medido = JSON.stringify(r);
    assert.ok(r.gravando.primeira <= TEMPO_STATUS_MS + 15_000 + statusMs + 500, medido);
    assert.ok(r.gravando.aVista >= 0.8, medido);
  });
}

test('releitura demorada: as marcas que já chegaram aparecem (com o aviso), sem esperar pela última', async () => {
  const g = gitNaMao();
  const a = donoFalso();
  const { s } = servico({ observar: vigiaFalsa().observar, git: () => g.git });
  await s.vigiar(a.dono, 1, true);
  assert.equal(dados(await s.listar(1, 'src/Vendas')).git, 'lendo');
  await g.comecou(1);
  s.gitMudou(1);
  a.recebidas.length = 0;
  g.responder(VELHO);
  await g.comecou(2);
  assert.deepEqual(a.recebidas, [SO_MARCAS]);
  const l = dados(await s.listar(1, 'src/Vendas'));
  assert.deepEqual([l.git, vendas(l)], ['sim', [null, 'M']]);
  g.responder(VELHO);
  await assentar();
  assert.deepEqual([g.pedidos(), a.recebidas.length], [2, 1], 'a última, igual, não avisa de novo');
  s.parar();
});

test('projeto que sai do app no meio do git status, com mudança: a resposta vem, sem reler nem avisar', async () => {
  for (const sair of ['esquecer', 'fechar'] as const) {
    const g = await comStatusLido();
    g.s.gitMudou(1);
    const l = g.s.listar(1, 'src/Vendas', true);
    await g.comecou(2);
    g.s.gitMudou(1);
    g.a.recebidas.length = 0;
    if (sair === 'esquecer') g.s.esquecerProjeto(1); else await g.s.vigiar(g.a.dono, 1, false);
    g.responder(NOVO);
    assert.deepEqual(vendas(dados(await l)), ['M', 'M']);
    await assentar();
    assert.deepEqual([g.pedidos(), g.a.recebidas], [2, []], sair);
    g.s.parar();
  }
});

test('git status que falha no meio de uma mudança é lido de novo (a pasta acabou de virar um repositório)', async () => {
  const g = await comStatusLido();
  g.s.gitMudou(1);
  const l = g.s.listar(1, 'src/Vendas', true);
  await g.comecou(2);
  g.s.gitMudou(1);
  g.a.recebidas.length = 0;
  g.responder(null);
  await g.comecou(3);
  const enquanto = dados(await g.s.listar(1, 'src/Vendas'));
  assert.deepEqual([enquanto.git, vendas(enquanto), g.a.recebidas], ['sim', [null, 'M'], []], 'as marcas da tela não somem por uma falha no meio');
  g.responder(NOVO);
  assert.deepEqual([dados(await l).git, vendas(dados(await l))], ['sim', ['M', 'M']]);
  g.s.parar();
});

test('git status que passa do tempo no meio de uma mudança: a tela sabe na hora (sem outra espera), e ele é lido de novo com a pasta quieta', async (t) => {
  const g = await comStatusLido({ agora: () => 0 });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  g.s.gitMudou(1);
  const l = g.s.listar(1, 'src/Vendas', true);
  await g.comecou(2);
  g.s.gitMudou(1);
  g.a.recebidas.length = 0;
  g.responder('demorou');
  assert.equal(dados(await l).git, 'demorou');
  await assentar();
  assert.deepEqual([g.pedidos(), g.a.recebidas], [2, []]);
  t.mock.timers.tick(QUIETO_MS);
  await g.comecou(3);
  assert.deepEqual(g.a.recebidas, []);
  // demorou de novo, com outra mudança no meio: nada mudou na tela, e ele é lido outra vez quando a pasta se aquieta
  g.s.gitMudou(1);
  g.a.recebidas.length = 0;
  g.responder('demorou');
  await assentar();
  assert.deepEqual([g.pedidos(), g.a.recebidas], [3, []]);
  t.mock.timers.tick(QUIETO_MS);
  await g.comecou(4);
  g.responder(NOVO);
  await assentar();
  assert.deepEqual(g.a.recebidas, [SO_MARCAS]);
  assert.deepEqual(vendas(dados(await g.s.listar(1, 'src/Vendas', true))), ['M', 'M']);
  assert.equal(g.pedidos(), 4);
  g.s.parar();
});
