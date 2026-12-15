// Pastas que levam às mudanças (painel Arquivos): a marca e a contagem de cada pasta de cima, o conflito com marca própria, a
// lista do botão "Só alterados" e a árvore dele. A parte do main roda com o git de verdade em repositório temporário
// (test/apoio/git-real.ts: configuração isolada, nada da pessoa).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ListaAlterados, MarcaGit } from '../src/shared/arquivos.ts';
import { aparecePeloPainel, pastasComMudancas, textoMudadosDentro } from '../src/shared/arquivos.ts';
import { criarExecutorGit, interpretarStatus, lerStatus } from '../src/main/arquivos/git-status.ts';
import { listarPasta } from '../src/main/arquivos/listar.ts';
import { criarServicoArquivos } from '../src/main/arquivos/servico.ts';
import { arvoreDeAlterados, revelarPasta, type LinhaArvore } from '../src/renderer/arquivos/arvore-logica.ts';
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
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'uPedido')), ['src/ M3', '  Vendas/ M2', '    uPedido.pas A']);
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'leia')), ['docs/ C1', '  Leia-me.md C'], 'sem acento nem maiúscula');
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'não existe')), []);
  assert.deepEqual(ver(arvoreDeAlterados([], {}, '')), []);
});

test('Só alterados junto com o filtro: a pasta do caminho mudado cujo nome combina também é achada (pastas primeiro)', () => {
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'PEDIDO')), [
    'src/ M3', '  Vendas/ M2', '    Pedidos/ M1', '    uPedido.pas A',
  ], 'a pasta Pedidos combina e vem antes do arquivo uPedido.pas');
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'vend')), ['src/ M3', '  Vendas/ M2'], 'só a pasta, sem arquivo que combine');
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'DOCS')), ['docs/ C1']);
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'sr')), ['src/ M3']);
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'vend', new Set(['src/Vendas']))), ['src/ M3', '  Vendas/ M2']);
});

test('revelar pasta: abre a pasta e todas as de cima, sem fechar as que já estavam abertas', () => {
  const abertas = new Set(['docs', 'src/Outra']);
  revelarPasta(abertas, 'src/Vendas/Pedidos');
  assert.deepEqual([...abertas].sort(), ['docs', 'src', 'src/Outra', 'src/Vendas', 'src/Vendas/Pedidos']);
  revelarPasta(abertas, 'src');
  assert.equal(abertas.size, 5, 'já aberta: nada muda');
  const raiz = new Set<string>();
  revelarPasta(raiz, 'docs');
  assert.deepEqual([...raiz], ['docs']);
  // o mesmo para o conjunto das fechadas do "Só alterados": tirar a pasta e as de cima
  const fechadas = new Set(['src', 'src/Vendas', 'docs']);
  revelarPasta(fechadas, 'src/Vendas', 'fechar');
  assert.deepEqual([...fechadas], ['docs']);
});

test('Só alterados: a pasta que a pessoa fechou fica fechada (aria-expanded falso), sem o que tem dentro; as outras seguem abertas', () => {
  const l = arvoreDeAlterados(ALT, PASTAS, '', new Set(['src/Vendas', 'docs']));
  assert.deepEqual(ver(l), ['docs/ C1', 'src/ M3', '  Vendas/ M2', '  uMain.pas M', 'raiz.txt A']);
  assert.deepEqual(l.filter((x) => x.pasta).map((x) => [x.caminho, x.aberta]), [['docs', false], ['src', true], ['src/Vendas', false]]);
  // a de dentro de uma fechada continua lembrada: abrir a de fora a mostra fechada como estava
  const r = arvoreDeAlterados(ALT, PASTAS, '', new Set(['src/Vendas/Pedidos', 'src']));
  assert.deepEqual(ver(r), ['docs/ C1', '  Leia-me.md C', 'src/ M3', 'raiz.txt A']);
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, '', new Set(['src/Vendas/Pedidos']))),
    ['docs/ C1', '  Leia-me.md C', 'src/ M3', '  Vendas/ M2', '    Pedidos/ M1', '    uPedido.pas A', '  uMain.pas M', 'raiz.txt A']);
  // com o filtro também
  assert.deepEqual(ver(arvoreDeAlterados(ALT, PASTAS, 'PEDIDO', new Set(['src/Vendas']))), ['src/ M3', '  Vendas/ M2']);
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
  const s = criarServicoArquivos({ caminhoDoProjeto: (id) => raizes.get(id) ?? null, git: () => git, mostrarNaPasta: () => {}, abrirPasta: async () => '' });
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

test('git de verdade: GIT_DIR e companhia no ambiente da pessoa não levam o painel nem o "Desfazer" a outro repositório', COM_GIT, async (t) => {
  const r = montarRepos(t);
  const outro = r.clonar('outro');
  r.escrever(outro, 'leia-me.txt', 'do outro\ndois\ntrês\n');
  r.git(outro, 'commit', '-qam', 'Do outro');
  r.escrever(r.pasta, 'leia-me.txt', 'mudado aqui\ndois\ntrês\n');
  const doutro = { GIT_DIR: path.join(outro, '.git'), GIT_INDEX_FILE: path.join(outro, '.git', 'index') };
  for (const env of [doutro, { ...doutro, GIT_WORK_TREE: outro }]) { // como num gancho do git, e com a pasta de trabalho também
    const git = criarExecutorGit(GIT!, [], 20_000, { ...r.env, ...env });
    const s = criarServicoArquivos({ caminhoDoProjeto: () => r.pasta, git: () => git, mostrarNaPasta: () => {}, abrirPasta: async () => '' });
    const l = await s.ler(1, 'leia-me.txt', true);
    assert.ok(l.ok && l.dados.tipo === 'texto' && l.dados.versao !== null);
    assert.deepEqual([l.dados.marca, l.dados.trechos], ['M', [{ linha: 0, novas: 1, antigas: ['um'] }]]);
    const d = await s.desfazer(1, 'leia-me.txt', l.dados.versao, [{ trecho: l.dados.trechos![0]!, unidades: null }]);
    assert.ok(d.ok, JSON.stringify(d));
    assert.equal(r.ler(r.pasta, 'leia-me.txt'), 'um\ndois\ntrês\n', 'o último commit deste projeto');
    r.escrever(r.pasta, 'leia-me.txt', 'mudado aqui\ndois\ntrês\n');
  }
});

test('git de verdade: arquivo em conflito só ASCII que ganha acento: o HEAD decide a codificação (Windows-1252), sem perguntar', COM_GIT, async (t) => {
  const r = montarRepos(t);
  const { writeFileSync: gravarBytes, readFileSync: lerBytes } = await import('node:fs');
  gravarBytes(path.join(r.pasta, 'conf.xyz'), Buffer.from('base\n'));
  r.git(r.pasta, 'add', '-A'); r.git(r.pasta, 'commit', '-qm', 'base');
  r.git(r.pasta, 'switch', '-qc', 'feat');
  gravarBytes(path.join(r.pasta, 'conf.xyz'), Buffer.from('feat\n'));
  r.git(r.pasta, 'commit', '-qam', 'feat');
  r.git(r.pasta, 'switch', '-q', 'main');
  gravarBytes(path.join(r.pasta, 'conf.xyz'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a])); // "café" em Windows-1252, no HEAD
  r.git(r.pasta, 'commit', '-qam', 'main');
  try { r.git(r.pasta, 'merge', 'feat'); } catch { /* conflito */ }
  gravarBytes(path.join(r.pasta, 'conf.xyz'), Buffer.from('cafe\n')); // resolvido à mão, ainda só ASCII e ainda em conflito
  const git = criarExecutorGit(GIT!, [], 20_000, r.env);
  const s = criarServicoArquivos({ caminhoDoProjeto: () => r.pasta, git: () => git, mostrarNaPasta: () => {}, abrirPasta: async () => '' });
  const lido = await s.ler(1, 'conf.xyz', true);
  assert.ok(lido.ok && lido.dados.tipo === 'texto' && lido.dados.marca === 'C' && lido.dados.versao !== null);
  const g = await s.gravar(1, 'conf.xyz', 'café\n', lido.dados.versao, { lida: 'ASCII', escolha: null });
  assert.ok(g.ok, JSON.stringify(g));
  assert.equal(g.dados.codificacao, 'Windows-1252');
  assert.deepEqual([...lerBytes(path.join(r.pasta, 'conf.xyz'))], [0x63, 0x61, 0x66, 0xe9, 0x0a]);
});

test('conflito sem o arquivo na pasta (só o DD) não conta na pasta nem em "Só alterados"; os que existem contam', () => {
  // só o DD (apagado dos dois lados) não existe na pasta: o UD (apagado só por eles) fica com a nossa versão
  const saida = ['DD src/a/ambos.pas', 'UD src/a/nosso.pas', 'DU src/a/deles.pas', 'UU src/a/dois.pas', 'AA src/b/novo.pas', ''].join('\0');
  const marcas = interpretarStatus(saida, '');
  assert.deepEqual([...marcas].map(([c, i]) => `${c} ${i.marca}`), ['src/a/nosso.pas C', 'src/a/deles.pas C', 'src/a/dois.pas C', 'src/b/novo.pas C']);
  assert.deepEqual([...pastasComMudancas([...marcas].map(([c, i]) => [c, i.marca] as const))].map(([p, m]) => `${p} ${m.contagem}`).sort(), ['src 4', 'src/a 3', 'src/b 1']);
});

test('git de verdade: DD (apagado dos dois lados) fica de fora; UD e DU, que existem na pasta, contam', COM_GIT, async (t) => {
  const r = montarRepos(t);
  const corpo = (n: string): string => Array.from({ length: 20 }, (_v, i) => `${n} linha ${i}`).join('\n') + '\n';
  r.escrever(r.pasta, 'p/dd.txt', corpo('dd')); r.escrever(r.pasta, 'p/ud.txt', 'ud\n'); r.escrever(r.pasta, 'p/du.txt', 'du\n');
  r.git(r.pasta, 'add', '-A'); r.git(r.pasta, 'commit', '-qm', 'base');
  r.git(r.pasta, 'switch', '-qc', 'feat');
  r.git(r.pasta, 'mv', 'p/dd.txt', 'p/dd-feat.txt'); r.git(r.pasta, 'rm', '-q', 'p/ud.txt'); r.escrever(r.pasta, 'p/du.txt', 'du feat\n');
  r.git(r.pasta, 'add', '-A'); r.git(r.pasta, 'commit', '-qm', 'feat');
  r.git(r.pasta, 'switch', '-q', 'main');
  r.git(r.pasta, 'mv', 'p/dd.txt', 'p/dd-main.txt'); r.escrever(r.pasta, 'p/ud.txt', 'ud main\n'); r.git(r.pasta, 'rm', '-q', 'p/du.txt');
  r.git(r.pasta, 'add', '-A'); r.git(r.pasta, 'commit', '-qm', 'main');
  try { r.git(r.pasta, 'merge', 'feat'); } catch { /* conflitos */ }
  const bruto = r.git(r.pasta, 'status', '--porcelain=v1');
  assert.match(bruto, /^DD p\/dd\.txt$/m); assert.match(bruto, /^UD p\/ud\.txt$/m); assert.match(bruto, /^DU p\/du\.txt$/m);
  const st = await lerStatus(criarExecutorGit(GIT!, [], 20_000, r.env), r.pasta);
  assert.ok(st && st !== 'demorou');
  assert.equal(st.marcas.has('p/dd.txt'), false, 'DD: o arquivo não existe na pasta');
  assert.equal(st.marcas.get('p/ud.txt')?.marca, 'C');
  assert.equal(st.marcas.get('p/du.txt')?.marca, 'C');
  assert.equal(st.pastas.get('p')?.contagem, [...st.marcas.keys()].filter((c) => c.startsWith('p/')).length);
});

test('Só alterados sem repositório (ou sem git): lista vazia com o estado, para a tela esconder o botão', async () => {
  const s = criarServicoArquivos({ caminhoDoProjeto: () => process.cwd(), git: () => null, mostrarNaPasta: () => {}, abrirPasta: async () => '' });
  const r = await s.alterados(1, true);
  assert.ok(r.ok);
  assert.deepEqual([r.dados.itens, r.dados.git], [[], 'nao']);
});
