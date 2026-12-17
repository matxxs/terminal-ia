import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ListaPasta } from '../src/shared/arquivos.ts';
import {
  acaoDaTecla, avisosDeCorte, fecharPasta, indiceDoCaminho, linhasDaBusca, linhasVisiveis, pastasVisiveis, textoDaBusca, textoDosAlterados, type ResultadoDaBusca,
} from '../src/renderer/arquivos/arvore-logica.ts';

const lista = (...nomes: string[]): ListaPasta => ({
  entradas: nomes.map((n) => ({ nome: n.replace(/[/*]$/, ''), pasta: n.endsWith('/'), marca: n.endsWith('*') ? 'M' : null, mudados: null })),
  total: nomes.length, escondidas: [], git: 'sim',
});

test('árvore: só as pastas abertas mostram o que têm; a aberta que ainda não chegou fica "carregando"', () => {
  const listas = new Map([['', lista('src/', 'docs/', 'README.md')], ['src', lista('Vendas/', 'main.pas*')], ['src/Vendas', lista('uPedido.pas*')]]);
  const ver = (abertas: string[]): string[] => linhasVisiveis(listas, new Set(abertas)).map((l) =>
    `${'  '.repeat(l.nivel - 1)}${l.pasta ? (l.aberta ? 'v ' : '> ') : ''}${l.nome}${l.marca ? ' ' + l.marca : ''}${l.carregando ? ' …' : ''}`);
  assert.deepEqual(ver([]), ['> src', '> docs', 'README.md']);
  assert.deepEqual(ver(['src', 'src/Vendas', 'docs']), ['v src', '  v Vendas', '    uPedido.pas M', '  main.pas M', 'v docs …', 'README.md']);
  assert.deepEqual(ver(['src/Vendas']), ['> src', '> docs', 'README.md'], 'a de dentro só aparece com a de fora aberta');
  const abertas = new Set(['src', 'src/Vendas', 'srcx']);
  fecharPasta(abertas, 'src');
  assert.deepEqual([...abertas], ['srcx']);
});

test('árvore: a posição entre as irmãs e quantas são (aria-posinset e aria-setsize) vêm de uma passada só', () => {
  const listas = new Map([['', lista('src/', 'docs/', 'README.md')], ['src', lista('Vendas/', 'main.pas*')], ['src/Vendas', lista('uPedido.pas*')]]);
  const l = linhasVisiveis(listas, new Set(['src', 'src/Vendas']));
  assert.deepEqual(l.map((x) => `${x.nome} ${x.posicao}/${x.irmaos}`), ['src 1/3', 'Vendas 1/2', 'uPedido.pas 1/1', 'main.pas 2/2', 'docs 2/3', 'README.md 3/3']);
  assert.deepEqual(pastasVisiveis(l), ['', 'src', 'src/Vendas']);
});

test('pasta com 20 mil arquivos: as linhas, as posições e as pastas à vista saem em tempo linear (antes, mais de 1 s)', () => {
  const grande = (n: number): Map<string, ListaPasta> => {
    const nomes = Array.from({ length: n }, (_v, i) => `arquivo${i}.pas`);
    return new Map([['', lista('src/', 'README.md')], ['src', lista('grande/', ...nomes.slice(0, 50))], ['src/grande', lista(...nomes)]]);
  };
  const medir = (n: number): number => {
    const listas = grande(n);
    const t0 = performance.now();
    const l = linhasVisiveis(listas, new Set(['src', 'src/grande']));
    pastasVisiveis(l);
    indiceDoCaminho(l, `src/grande/arquivo${n - 1}.pas`);
    const ms = performance.now() - t0;
    assert.equal(l.length, n + 53);
    assert.deepEqual([l[n + 1]!.posicao, l[n + 1]!.irmaos], [n, n]);
    return ms;
  };
  medir(2000); // aquece
  const t20 = Math.min(medir(20_000), medir(20_000), medir(20_000)); // a melhor de 3: os outros testes rodam juntos
  assert.ok(t20 < 150, `20 mil linhas em ${t20.toFixed(1)} ms`);
});

test('pasta cortada (enorme): o aviso diz quantas aparecem de quantas, e que o filtro acha o resto', () => {
  const corte = (n: number, total: number): ListaPasta => ({ ...lista(...Array.from({ length: n }, (_v, i) => `a${i}`)), total });
  const listas = new Map([['', corte(3, 3)], ['src', corte(2000, 25_300)], ['docs', corte(2, 2)]]);
  assert.deepEqual(avisosDeCorte(listas, ['', 'src', 'docs', 'sumiu']), ['Em src: mostrando 2.000 de 25.300. Use o filtro para achar o resto.']);
  assert.deepEqual(avisosDeCorte(new Map([['', corte(2000, 2001)]]), ['']), ['Mostrando 2.000 de 2.001. Use o filtro para achar o resto.']);
});

test('árvore com o teclado: setas, Home, End, Enter e espaço como numa árvore do Windows', () => {
  const listas = new Map([['', lista('src/', 'README.md')], ['src', lista('Vendas/', 'main.pas')], ['src/Vendas', lista('uPedido.pas')]]);
  const l = linhasVisiveis(listas, new Set(['src']));
  // 0 src (aberta) · 1 Vendas (fechada) · 2 main.pas · 3 README.md
  assert.deepEqual(acaoDaTecla(l, 0, 'ArrowDown'), { tipo: 'focar', indice: 1 });
  assert.deepEqual(acaoDaTecla(l, 3, 'ArrowDown'), { tipo: 'focar', indice: 3 });
  assert.deepEqual(acaoDaTecla(l, 0, 'ArrowUp'), { tipo: 'focar', indice: 0 });
  assert.deepEqual(acaoDaTecla(l, 2, 'Home'), { tipo: 'focar', indice: 0 });
  assert.deepEqual(acaoDaTecla(l, 0, 'End'), { tipo: 'focar', indice: 3 });
  assert.deepEqual(acaoDaTecla(l, 1, 'ArrowRight'), { tipo: 'abrir', indice: 1 });
  assert.deepEqual(acaoDaTecla(l, 0, 'ArrowRight'), { tipo: 'focar', indice: 1 }, 'aberta: vai ao primeiro filho');
  assert.deepEqual(acaoDaTecla(l, 2, 'ArrowRight'), { tipo: 'focar', indice: 2 });
  assert.deepEqual(acaoDaTecla(l, 0, 'ArrowLeft'), { tipo: 'fechar', indice: 0 });
  assert.deepEqual(acaoDaTecla(l, 2, 'ArrowLeft'), { tipo: 'focar', indice: 0 }, 'volta à pasta de cima');
  assert.deepEqual(acaoDaTecla(l, 3, 'ArrowLeft'), { tipo: 'focar', indice: 3 });
  assert.deepEqual(acaoDaTecla(l, 1, 'Enter'), { tipo: 'abrir', indice: 1 });
  assert.deepEqual(acaoDaTecla(l, 0, ' '), { tipo: 'fechar', indice: 0 });
  assert.deepEqual(acaoDaTecla(l, 2, 'Enter'), { tipo: 'ativar', indice: 2 });
  assert.equal(acaoDaTecla(l, 2, 'a'), null);
  assert.equal(indiceDoCaminho(l, 'src/main.pas'), 2);
  assert.equal(indiceDoCaminho(l, 'src/Vendas/sumiu.pas'), 1, 'sumiu: a pasta dele');
  assert.equal(indiceDoCaminho(l, 'outra/coisa'), 0);
});

test('busca: os achados viram uma lista plana, com a pasta de cada um ao lado do nome; a pasta achada é marcada', () => {
  const l = linhasDaBusca([{ caminho: 'src/Vendas', marca: null, pasta: true }, { caminho: 'src/Vendas/uPedido.pas', marca: 'M' }, { caminho: 'README.md', marca: null }]);
  const comum = { nivel: 1, aberta: false, carregando: false, irmaos: 3 };
  assert.deepEqual(l, [
    { ...comum, caminho: 'src/Vendas', nome: 'Vendas', pasta: true, marca: null, posicao: 1, sub: 'src', achada: true },
    { ...comum, caminho: 'src/Vendas/uPedido.pas', nome: 'uPedido.pas', pasta: false, marca: 'M', posicao: 2, sub: 'src/Vendas' },
    { ...comum, caminho: 'README.md', nome: 'README.md', pasta: false, marca: null, posicao: 3 },
  ]);
});

const achados = (n: number, incompleto = false, soLimite?: true): ResultadoDaBusca => ({
  itens: linhasDaBusca(Array.from({ length: n }, (_v, i) => ({ caminho: `a${i}`, marca: null }))), incompleto, ...(soLimite ? { soLimite } : {}),
});

test('nota da busca: nada achado, parou antes do fim, só os primeiros; com a lista completa, nada a dizer', () => {
  assert.deepEqual([achados(0), achados(0, true), achados(1, true), achados(4, true), achados(200, true, true), achados(4)].map((r) => textoDaBusca(r, ' ped ')), [
    'Nada com “ped” no nome.', 'A procura parou antes de olhar todas as pastas e não achou “ped” até ali.',
    'Mostrando 1 resultado. A procura parou antes de olhar todas as pastas.', 'Mostrando 4 resultados. A procura parou antes de olhar todas as pastas.',
    'Mostrando os primeiros 200 resultados.', '',
  ]);
});

test('nota de "Só alterados": carregando, git que demorou, nada mudado (com e sem filtro) e lista cortada', () => {
  const alterados = (n: number, git: 'sim' | 'demorou' = 'sim') => ({ itens: Array.from({ length: n }, (_v, i) => ({ caminho: `a${i}`, marca: 'M' as const })), cortado: false, pastas: {}, git });
  assert.equal(textoDosAlterados(null, null, ''), 'Carregando…');
  assert.equal(textoDosAlterados(alterados(0, 'demorou'), achados(0), 'x'), 'O git demorou para responder. Tente de novo daqui a pouco.');
  assert.equal(textoDosAlterados(alterados(0), achados(0), '  '), 'Nenhum arquivo mudado.');
  assert.equal(textoDosAlterados(alterados(3), achados(0), 'x '), 'Nenhum arquivo mudado com “x” no nome.');
  assert.equal(textoDosAlterados(alterados(5000), achados(5100, true), ''), 'Mostrando os primeiros 5.000 arquivos mudados.');
  assert.equal(textoDosAlterados(alterados(3), achados(4), ''), '');
});
