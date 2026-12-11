import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ListaPasta } from '../src/shared/arquivos.ts';
import {
  acaoDaTecla, avisosDeCorte, fecharPasta, indiceDoCaminho, linhasVisiveis, pastasVisiveis,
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
