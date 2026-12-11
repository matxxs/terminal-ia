import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Resp } from '../src/shared/api.ts';
import type { LeituraArquivo, ListaPasta, MudancaArquivos, ResultadoFiltro } from '../src/shared/arquivos.ts';
import { resolverNoProjeto } from '../src/main/arquivos/confinar.ts';
import type { ExecutorGit } from '../src/main/arquivos/git-status.ts';
import { registrarIpcArquivos } from '../src/main/arquivos/ipc.ts';
import { CANAL_MUDOU, criarServicoArquivos, observarPasta, type DepsArquivos, type Dono, type Observar } from '../src/main/arquivos/servico.ts';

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
  const s = criarServicoArquivos({
    caminhoDoProjeto: (id) => (id === 1 ? proj : id === 2 ? path.join(temp, 'sumiu') : null),
    git: () => gitEm(REPO), mostrarNaPasta: (c) => { mostrados.push(c); }, ...o,
  });
  return { s, mostrados };
}
const dados = <T>(r: Resp<T>): T => { assert.ok(r.ok, JSON.stringify(r)); return r.dados; };

test('árvore: pastas primeiro, sem diferenciar acentos; escondidas numa linha; junção para fora não aparece', async () => {
  const { s } = servico();
  const raiz: ListaPasta = dados(await s.listar(1, ''));
  assert.deepEqual(raiz.entradas.map((e) => `${e.pasta ? 'pasta' : 'arq'} ${e.nome}${e.marca ? ' ' + e.marca : ''}`), [
    'pasta fontes', 'pasta scripts', 'pasta src', 'arq Ação.txt', 'arq build.cmd', 'arq logo.png', 'arq README.md',
  ]);
  assert.deepEqual(raiz.escondidas, ['.git', 'bin', 'node_modules']);
  assert.equal(raiz.git, true);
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
  const r: LeituraArquivo = dados(await s.ler(1, 'src/Vendas/uCliente.pas'));
  assert.deepEqual(r, { tipo: 'texto', texto: 'unit Ação;\r\n// é\r\n', codificacao: 'Windows-1252', cortado: null, marca: null, trechos: null });
});

test('ler: alterado (M) vem com os trechos desde o último commit; novo (A), com todas as linhas novas', async () => {
  const { s } = servico();
  const m = dados(await s.ler(1, 'src/Vendas/uPedido.pas'));
  assert.ok(m.tipo === 'texto');
  assert.deepEqual([m.marca, m.trechos], ['M', [{ linha: 2, novas: 1, antigas: [] }, { linha: 4, novas: 0, antigas: ['begin'] }]]);
  const a = dados(await s.ler(1, 'scripts/pedidos.sql'));
  assert.ok(a.tipo === 'texto');
  assert.deepEqual([a.marca, a.trechos], ['A', [{ linha: 0, novas: 1, antigas: [] }]]);
});

test('sem git (ou fora de um repositório): sem marcas, sem legenda e sem erro', async () => {
  for (const git of [() => null, () => gitEm({})]) {
    const { s } = servico({ git });
    const l = dados(await s.listar(1, 'src/Vendas'));
    assert.deepEqual([l.git, l.entradas.map((e) => e.marca)], [false, [null, null]]);
    const r = dados(await s.ler(1, 'src/Vendas/uPedido.pas'));
    assert.ok(r.tipo === 'texto' && r.marca === null && r.trechos === null);
  }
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
  const r: ResultadoFiltro = dados(await s.filtrar(1, 'PEDIDO'));
  assert.deepEqual(r, { itens: [{ caminho: 'scripts/pedidos.sql', marca: 'A' }, { caminho: 'src/Vendas/uPedido.pas', marca: 'M' }], incompleto: false });
  assert.deepEqual(dados(await s.filtrar(1, 'acao')).itens.map((i) => i.caminho), ['Ação.txt']);
  assert.deepEqual(dados(await s.filtrar(1, 'segredo')).itens, []);
  assert.deepEqual(dados(await s.filtrar(1, '   ')), { itens: [], incompleto: false });
  const pouco = criarServicoArquivos({ caminhoDoProjeto: () => proj, git: () => null, mostrarNaPasta: () => {}, limitesFiltro: { resultados: 1, pastas: 100, tempoMs: 2000 } });
  assert.deepEqual(dados(await pouco.filtrar(1, 'pedido')), { itens: [{ caminho: 'scripts/pedidos.sql', marca: null }], incompleto: true });
  assert.deepEqual(await s.filtrar(1, 'x'.repeat(201)), { ok: false, erro: 'Texto do filtro grande demais.' });
});

test('mostrar na pasta: o caminho real, de dentro do projeto; o que não existe não vai ao Explorador', async () => {
  const { s, mostrados } = servico();
  assert.deepEqual(await s.mostrarNaPasta(1, 'logo.png'), { ok: true, dados: null });
  assert.deepEqual(await s.mostrarNaPasta(1, 'sumiu.png'), { ok: false, erro: 'Esse arquivo não existe mais.' });
  assert.deepEqual(mostrados, [path.join(proj, 'logo.png')]);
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
  await s.listar(1, '');
  await s.listar(1, 'src');
  assert.equal(chamadas.filter((c) => c === STATUS).length, 1, 'com vigia, o status fica guardado');
  v.abertas[0]!.mudar('src\\Vendas\\uPedido.pas');
  v.abertas[0]!.mudar('node_modules\\pacote\\pedido.js');
  v.abertas[0]!.mudar('.git\\index');
  v.abertas[0]!.mudar('src\\Vendas\\uPedido.pas');
  await esperar(120);
  const esperado = { projetoId: 1, caminhos: ['src/Vendas/uPedido.pas'], git: true };
  assert.deepEqual([a.recebidas, b.recebidas], [[esperado], [esperado]]);
  await s.listar(1, '');
  assert.equal(chamadas.filter((c) => c === STATUS).length, 2, 'depois da mudança, o status é lido de novo');
  // desligar: só quando todos que ligaram desligam
  await s.vigiar(a.dono, 1, false);
  await s.vigiar(b.dono, 1, false);
  assert.equal(v.abertas[0]!.fechada, false);
  await s.vigiar(a.dono, 1, false);
  assert.deepEqual([v.abertas[0]!.fechada, s.vigiando()], [true, []]);
});

test('vigia: a página que some, o projeto que sai do app e a pasta apagada param a vigia', async () => {
  const v = vigiaFalsa();
  const { s } = servico({ observar: v.observar, esperaMs: 20 });
  const a = donoFalso();
  await s.vigiar(a.dono, 1, true);
  s.soltarDono(a.dono);
  assert.equal(v.abertas[0]!.fechada, true);
  await s.vigiar(a.dono, 1, true);
  s.esquecerProjeto(1);
  assert.equal(v.abertas[1]!.fechada, true);
  await s.vigiar(a.dono, 1, true);
  v.abertas[2]!.falhar();
  await esperar(60);
  assert.deepEqual([v.abertas[2]!.fechada, a.recebidas], [true, [{ projetoId: 1, caminhos: null, git: false }]]);
  a.destruir();
  v.abertas[2]!.mudar('README.md');
  await esperar(60);
  assert.equal(a.recebidas.length, 1, 'página destruída não recebe');
  assert.deepEqual(await s.vigiar(a.dono, 9, true), { ok: false, erro: 'Projeto não encontrado.' });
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
  assert.deepEqual([...canais.keys()].sort(), ['arquivos:filtrar', 'arquivos:ler', 'arquivos:listar', 'arquivos:mostrarNaPasta', 'arquivos:vigiar']);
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
  assert.deepEqual(await pedir('filtrar', pagina, 1, 5), { ok: false, erro: 'Texto do filtro inválido.' });
  assert.deepEqual(await pedir('vigiar', pagina, 1, 'sim'), { ok: false, erro: 'Valor inválido.' });
  assert.deepEqual(await pedir('vigiar', pagina, 1, true), { ok: true, dados: null });
  assert.deepEqual(s.vigiando(), [1]);
  pagina.emit('did-navigate'); // recarregou
  assert.deepEqual([s.vigiando(), v.abertas[0]!.fechada], [[], true]);
  await pedir('vigiar', pagina, 1, true);
  pagina.emit('destroyed');
  assert.deepEqual(s.vigiando(), []);
});
