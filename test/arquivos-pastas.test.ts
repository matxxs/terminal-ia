// Pastas que levam às mudanças (painel Arquivos): a marca e a contagem de cada pasta de cima, o conflito com marca própria, a
// lista do botão "Só alterados" e a árvore dele. A parte do main roda com o git de verdade em repositório temporário
// (test/apoio/git-real.ts: configuração isolada, nada da pessoa).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ListaAlterados, MarcaGit } from '../src/shared/arquivos.ts';
import { aparecePeloPainel, pastasComMudancas, textoMudadosDentro } from '../src/shared/arquivos.ts';
import { criarExecutorGit, lerStatus } from '../src/main/arquivos/git-status.ts';
import { listarPasta } from '../src/main/arquivos/listar.ts';
import { criarServicoArquivos } from '../src/main/arquivos/servico.ts';
import { arvoreDeAlterados, type LinhaArvore } from '../src/renderer/arquivos/arvore-logica.ts';
import { GIT, montarRepos } from './apoio/git-real.ts';

const m = (...pares: [string, MarcaGit][]): Map<string, { marca: MarcaGit; contagem: number }> => pastasComMudancas(pares);

test('pasta: a marca e a contagem chegam a todas as pastas de cima, em qualquer profundidade', () => {
  const r = m(['a/b/c/d.pas', 'M'], ['a/b/e.pas', 'M'], ['a/f.pas', 'A'], ['raiz.txt', 'A']);
  assert.deepEqual([...r].sort(([x], [y]) => x.localeCompare(y)), [
    ['a', { marca: 'M', contagem: 3 }], ['a/b', { marca: 'M', contagem: 2 }], ['a/b/c', { marca: 'M', contagem: 1 }],
  ]);
  assert.equal(r.has(''), false, 'arquivo na raiz não marca pasta nenhuma');
});

test('pasta: a cor é a da mudança de maior prioridade (conflito vence alterado, que vence novo), em qualquer ordem', () => {
  const todas: MarcaGit[][] = [['A', 'M', 'C'], ['C', 'M', 'A'], ['M', 'C', 'A'], ['A', 'C', 'M']];
  for (const ordem of todas) assert.equal(m(...ordem.map((x, i) => [`p/q/${i}.txt`, x] as [string, MarcaGit])).get('p')!.marca, 'C', ordem.join());
  assert.equal(m(['p/1', 'A'], ['p/2', 'M']).get('p')!.marca, 'M');
  assert.equal(m(['p/1', 'A'], ['p/q/2', 'A']).get('p')!.marca, 'A');
  // a pasta de baixo não herda do irmão: só vê o que tem dentro
  const r = m(['p/q/1', 'A'], ['p/2', 'C']);
  assert.deepEqual([r.get('p'), r.get('p/q')], [{ marca: 'C', contagem: 2 }, { marca: 'A', contagem: 1 }]);
});

test('pasta: o que o painel não mostra (node_modules, .git, nome inválido no Windows) não conta', () => {
  assert.deepEqual([...m(['node_modules/x/y.js', 'A'], ['src/dist/z.js', 'M'], ['src/aux .txt', 'A'])], [], 'tudo escondido ou inválido');
  assert.equal(aparecePeloPainel('src/Vendas/a.pas'), true);
  assert.equal(aparecePeloPainel('dist/a.js'), false);
  assert.equal(m(['src/bin/a.exe', 'M'], ['src/b.pas', 'M']).get('src')!.contagem, 1);
});

test('texto do leitor de tela: singular e plural', () => {
  assert.equal(textoMudadosDentro(1), '1 arquivo mudado dentro');
  assert.equal(textoMudadosDentro(3), '3 arquivos mudados dentro');
  assert.equal(textoMudadosDentro(0), '0 arquivos mudados dentro');
});

test('listarPasta: cada subpasta recebe { marca, contagem }; arquivo recebe só a marca', async () => {
  const pastas = pastasComMudancas([['src/Vendas/uPedido.pas', 'M'], ['src/Vendas/uNovo.pas', 'A']]);
  const { mkdtempSync, mkdirSync, rmSync, realpathSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const raiz = realpathSync(mkdtempSync(path.join(tmpdir(), 'arq-pastas ')));
  try {
    mkdirSync(path.join(raiz, 'src', 'Vendas'), { recursive: true });
    mkdirSync(path.join(raiz, 'docs'));
    writeFileSync(path.join(raiz, 'leia-me.md'), 'x');
    const r = await listarPasta(raiz, raiz, '', new Map(), { pastas });
    assert.deepEqual(r.entradas.map((e) => [e.nome, e.mudados]), [['docs', null], ['src', { marca: 'M', contagem: 2 }], ['leia-me.md', null]]);
    const d = await listarPasta(raiz, raiz, '', null);
    assert.deepEqual(d.entradas.map((e) => e.mudados), [null, null, null], 'sem git, sem marcas nas pastas');
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

// ---------- a árvore do "Só alterados" (sem DOM) ----------
const ALT = [
  { caminho: 'src/Vendas/Pedidos/uItem.pas', marca: 'M' as const }, { caminho: 'src/Vendas/uPedido.pas', marca: 'A' as const },
  { caminho: 'src/uMain.pas', marca: 'M' as const }, { caminho: 'docs/Leia-me.md', marca: 'C' as const }, { caminho: 'raiz.txt', marca: 'A' as const },
];
const PASTAS = Object.fromEntries(pastasComMudancas(ALT.map((i) => [i.caminho, i.marca] as const)));
const ver = (l: LinhaArvore[]): string[] =>
  l.map((x: LinhaArvore) => `${'  '.repeat(x.nivel - 1)}${x.nome}${x.pasta ? `/ ${x.mudados!.marca}${x.mudados!.contagem}` : ` ${x.marca}`}`);

test('Só alterados: só as pastas que levam a arquivos mudados e esses arquivos, tudo aberto, pastas primeiro', () => {
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, '')), [
    'docs/ C1', '  Leia-me.md C',
    'src/ M3', '  Vendas/ M2', '    Pedidos/ M1', '      uItem.pas M', '    uPedido.pas A', '  uMain.pas M',
    'raiz.txt A',
  ]);
  const l = arvoreDeAlterados(ALT, PASTAS, '');
  assert.ok(l.filter((x) => x.pasta).every((x) => x.aberta && !x.carregando));
  assert.deepEqual(l.filter((x) => x.nome === 'Vendas').map((x) => [x.nivel, x.posicao, x.irmaos]), [[2, 1, 2]]);
});

test('Só alterados junto com o filtro por nome: ficam os arquivos que combinam e o caminho até eles', () => {
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'PEDIDO')), ['src/ M3', '  Vendas/ M2', '    uPedido.pas A']);
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'leia')), ['docs/ C1', '  Leia-me.md C'], 'sem acento nem maiúscula');
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'não existe')), []);
  assert.deepEqual(ver(arvoreDeAlterados([], {}, '')), []);
});

// ---------- git de verdade ----------
const COM_GIT = { skip: GIT ? false : 'sem git no PATH', timeout: 120_000 };

test('git de verdade: pasta fechada com arquivo alterado três níveis abaixo leva a marca e a contagem; conflito vira C', COM_GIT, async (t) => {
  const r = montarRepos(t);
  r.escrever(r.pasta, 'a/b/c/fundo.pas', 'um\n');
  r.escrever(r.pasta, 'a/b/outro.pas', 'um\n');
  r.escrever(r.pasta, 'conf.txt', 'base\n');
  r.git(r.pasta, 'add', '-A');
  r.git(r.pasta, 'commit', '-qm', 'base');
  // alterado, novo e (em outro ramo) conflito
  r.git(r.pasta, 'switch', '-qc', 'feat');
  r.escrever(r.pasta, 'conf.txt', 'feat\n');
  r.git(r.pasta, 'commit', '-qam', 'feat');
  r.git(r.pasta, 'switch', '-q', 'main');
  r.escrever(r.pasta, 'conf.txt', 'main\n');
  r.git(r.pasta, 'commit', '-qam', 'main');
  try { r.git(r.pasta, 'merge', 'feat'); } catch { /* conflito: é o que se quer */ }
  r.escrever(r.pasta, 'a/b/c/fundo.pas', 'dois\n');
  r.escrever(r.pasta, 'a/b/c/novo.pas', 'novo\n');
  r.escrever(r.pasta, 'node_modules/p/x.js', 'x\n'); // não aparece: não conta
  const git = criarExecutorGit(GIT!, [], 20_000, r.env);
  const st = await lerStatus(git, r.pasta);
  assert.ok(st && st !== 'demorou');
  assert.equal(st.marcas.get('conf.txt')!.marca, 'C');
  assert.deepEqual(st.marcas.get('a/b/c/fundo.pas')!.marca, 'M');
  // a pasta "a" (fechada): 2 arquivos três níveis abaixo (um alterado, um novo)
  assert.deepEqual(st.pastas.get('a'), { marca: 'M', contagem: 2 });
  assert.deepEqual(st.pastas.get('a/b/c'), { marca: 'M', contagem: 2 });
  assert.equal(st.pastas.has('node_modules'), false);

  const raizes = new Map([[1, r.pasta]]);
  const s = criarServicoArquivos({ caminhoDoProjeto: (id) => raizes.get(id) ?? null, git: () => git, mostrarNaPasta: () => {} });
  const lista = await s.listar(1, '', true);
  assert.ok(lista.ok);
  assert.deepEqual(lista.dados.entradas.filter((e) => e.pasta).map((e) => [e.nome, e.mudados]), [['a', { marca: 'M', contagem: 2 }], ['src', null]]);
  assert.equal(lista.dados.entradas.find((e) => e.nome === 'conf.txt')!.marca, 'C');
  const alt = await s.alterados(1, true);
  assert.ok(alt.ok);
  const d: ListaAlterados = alt.dados;
  assert.deepEqual(d.itens, [
    { caminho: 'a/b/c/fundo.pas', marca: 'M' }, { caminho: 'a/b/c/novo.pas', marca: 'A' }, { caminho: 'conf.txt', marca: 'C' },
  ]);
  assert.deepEqual([d.cortado, d.git, d.pastas.a], [false, 'sim', { marca: 'M', contagem: 2 }]);
});

test('Só alterados sem repositório (ou sem git): lista vazia com o estado, para a tela esconder o botão', async () => {
  const s = criarServicoArquivos({ caminhoDoProjeto: () => process.cwd(), git: () => null, mostrarNaPasta: () => {} });
  const r = await s.alterados(1, true);
  assert.ok(r.ok);
  assert.deepEqual([r.dados.itens, r.dados.git], [[], 'nao']);
});
