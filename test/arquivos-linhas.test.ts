import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ListaPasta } from '../src/shared/arquivos.ts';
import { trechosDaDiferenca, trechosDeArquivoNovo } from '../src/shared/diff-linhas.ts';
import {
  avisosDaLeitura, faixasDaRegua, montarVista, partesDoTitulo, tamanho, textoDoRodape, textoDosTrechos, trechoVizinho, type Vista,
} from '../src/renderer/arquivos/linhas-logica.ts';
import { acaoDaTecla, fecharPasta, indiceDoCaminho, linhasVisiveis } from '../src/renderer/arquivos/arvore-logica.ts';

/** Como a aba mostra: margem (número ou −) e o texto. */
function desenhar(v: Vista, atuais: string[]): string[] {
  const m = { '': ' ', nova: '+', alterada: '~', apagada: '−' };
  return v.linhas.map((l) => `${m[l.tipo]}${l.atual === null ? '  ' : String(l.atual + 1).padStart(2)} ${l.atual === null ? l.antiga : atuais[l.atual]}`);
}

test('mudanças como o TortoiseGit: nova, alterada com a anterior logo acima e apagada no lugar, sem número', () => {
  const antes = ['unit uPedido;', 'begin', '  Result := 0;', '  Gravar;', 'end.'];
  const depois = ['unit uPedido;', '// soma', 'begin', '  Result := 1;', 'end.'];
  const v = montarVista(depois.length, trechosDaDiferenca(antes, depois), true);
  assert.deepEqual(desenhar(v, depois), [
    '  1 unit uPedido;',
    '+ 2 // soma',
    '  3 begin',
    '−     Result := 0;',
    '~ 4   Result := 1;',
    '−     Gravar;',
    '  5 end.',
  ]);
  assert.deepEqual(v.inicios, [1, 3]);
  assert.deepEqual(faixasDaRegua(v.linhas).map((f) => [f.tipo, f.inicio * 7, f.tamanho * 7]),
    [['nova', 1, 1], ['apagada', 3, 1], ['alterada', 4, 1], ['apagada', 5, 1]]);
});

test('arquivo novo: todas as linhas novas, um trecho; "Mostrar mudanças" desligado: só o arquivo como está', () => {
  const a = montarVista(3, trechosDeArquivoNovo(3), true);
  assert.deepEqual([a.linhas.map((l) => l.tipo), a.inicios], [['nova', 'nova', 'nova'], [0]]);
  const sem = montarVista(5, [{ linha: 1, novas: 1, antigas: ['x'] }], false);
  assert.deepEqual([sem.linhas.map((l) => `${l.tipo}${l.atual}`), sem.inicios], [['0', '1', '2', '3', '4'], []]);
  assert.deepEqual(montarVista(2, null, true).linhas.map((l) => l.atual), [0, 1]);
  // trecho que não bate com o arquivo (ele mudou de novo): mostra o arquivo como está, sem perder linha
  assert.deepEqual(montarVista(2, [{ linha: 5, novas: 1, antigas: [] }], true).linhas.map((l) => l.atual), [0, 1]);
  assert.deepEqual(montarVista(0, [{ linha: 0, novas: 0, antigas: ['a', 'b'] }], true).linhas.map((l) => l.antiga), ['a', 'b']);
});

test('próxima e anterior: a partir da linha atual, voltando ao outro extremo', () => {
  const inicios = [3, 10, 40];
  assert.equal(trechoVizinho(inicios, -1, 1), 0);
  assert.equal(trechoVizinho(inicios, 3, 1), 1);
  assert.equal(trechoVizinho(inicios, 40, 1), 0);
  assert.equal(trechoVizinho(inicios, 10, -1), 0);
  assert.equal(trechoVizinho(inicios, 3, -1), 2);
  assert.equal(trechoVizinho(inicios, -1, -1), 2);
  assert.equal(trechoVizinho([], 0, 1), null);
});

test('textos: trechos, rodapé, tamanhos, avisos de arquivo grande e caminho do cabeçalho', () => {
  assert.equal(textoDosTrechos('M', [{ linha: 1, novas: 1, antigas: [] }, { linha: 4, novas: 1, antigas: ['x'] }]), '2 trechos desde o último commit');
  assert.equal(textoDosTrechos('M', [{ linha: 1, novas: 1, antigas: [] }]), '1 trecho desde o último commit');
  assert.equal(textoDosTrechos('A', [{ linha: 0, novas: 3, antigas: [] }]), 'Arquivo novo desde o último commit');
  assert.equal(textoDosTrechos(null, null), null);
  assert.equal(textoDoRodape('Pascal', 'Windows-1252', 214), 'Pascal · Windows-1252 · só leitura · 214 linhas');
  assert.equal(textoDoRodape('Texto simples', 'UTF-8', 1), 'Texto simples · UTF-8 · só leitura · 1 linha');
  assert.equal(textoDoRodape('SQL', 'UTF-8 com BOM', 20000), 'SQL · UTF-8 com BOM · só leitura · 20.000 linhas');
  assert.deepEqual([tamanho(800), tamanho(1), tamanho(1536), tamanho(200 * 1024), tamanho(1024 * 1024), tamanho(3.45 * 1024 * 1024)],
    ['800 bytes', '1 byte', '1,5 KB', '200 KB', '1,0 MB', '3,5 MB']);
  const base = { tipo: 'texto', texto: '', codificacao: 'UTF-8', marca: null, trechos: null } as const;
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: { bytesLidos: 1048000, bytesTotal: 3617587 }, marca: 'M' }, 10240), [
    'Arquivo grande: aqui está só o começo, até a linha 10.240 (1.023 KB de 3,4 MB).',
    'Num arquivo grande, as mudanças desde o último commit não aparecem.',
  ]);
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: null, marca: 'M' }, 3), ['Não deu para comparar com o último commit: a versão de lá é grande demais ou não é texto.']);
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: null }, 3), []);
  assert.deepEqual(partesDoTitulo('src/Vendas/uPedido.pas'), { pastas: ['src', 'Vendas'], nome: 'uPedido.pas' });
  assert.deepEqual(partesDoTitulo('README.md'), { pastas: [], nome: 'README.md' });
});

const lista = (...nomes: string[]): ListaPasta => ({
  entradas: nomes.map((n) => ({ nome: n.replace(/[/*]$/, ''), pasta: n.endsWith('/'), marca: n.endsWith('*') ? 'M' : null })),
  escondidas: [], git: true,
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
