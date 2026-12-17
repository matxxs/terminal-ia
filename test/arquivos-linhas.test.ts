import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trechosDaDiferenca, trechosDeArquivoNovo } from '../src/shared/diff-linhas.ts';
import {
  avisosDaLeitura, faixasDaRegua, leitorDe, linhasDoTexto, montarVista, partesDoTitulo, polegarDaRegua, tamanho, textoDoRodape, textoDosTrechos, topoPeloArraste,
  topoPeloTrilho, trechoVizinho, type Vista,
} from '../src/renderer/arquivos/linhas-logica.ts';

/** Como a aba mostra: margem (número ou −) e o texto. */
function desenhar(v: Vista, atuais: string[]): string[] {
  const m = { '': ' ', nova: '+', alterada: '~', apagada: '−' };
  return v.linhas.map((l) => `${m[l.tipo]}${l.atual === null ? '  ' : String(l.atual + 1).padStart(2)} ${l.atual === null ? l.antiga : atuais[l.atual]}`);
}

test('mudanças como o TortoiseGit: nova, alterada com a anterior logo acima e apagada no lugar, sem número', () => {
  const antes = ['unit uPedido;', 'begin', '  Result := 0;', '  Gravar;', 'end.'];
  const depois = ['unit uPedido;', '// soma', 'begin', '  Result := 1;', 'end.'];
  const v = montarVista(depois.length, trechosDaDiferenca(antes, depois));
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
  // o leitor de tela: a versão anterior de uma linha alterada não é uma linha apagada
  assert.deepEqual(v.linhas.map(leitorDe), ['', 'linha nova', '', 'versão anterior da linha 4', 'linha alterada', 'linha apagada', '']);
  // na régua, cada marca fica onde a linha está no texto rolado: 10 px de respiro em cima e embaixo, 21 px por linha
  const total = 10 + 7 * 21 + 10;
  assert.deepEqual(faixasDaRegua(v.linhas, { altura: 21, margem: 10 }).map((f) => [f.tipo, Math.round(f.inicio * total), Math.round(f.tamanho * total)]),
    [['nova', 31, 21], ['apagada', 73, 21], ['alterada', 94, 21], ['apagada', 115, 21]]);
});

test('régua: o polegar mede a parte à vista e anda com a rolagem; tudo cabendo, não há polegar', () => {
  const m = { topo: 0, total: 10_000, visivel: 500, trilho: 400 };
  assert.deepEqual(polegarDaRegua(m), { inicio: 0, tamanho: 24 }, 'nunca menor que 24 px');
  assert.deepEqual(polegarDaRegua({ ...m, total: 1000 }), { inicio: 0, tamanho: 200 });
  assert.deepEqual(polegarDaRegua({ ...m, total: 1000, topo: 250 }), { inicio: 100, tamanho: 200 });
  assert.deepEqual(polegarDaRegua({ ...m, total: 1000, topo: 500 }), { inicio: 200, tamanho: 200 }, 'no fim, encostado embaixo');
  assert.deepEqual(polegarDaRegua({ ...m, topo: 9500 }), { inicio: 376, tamanho: 24 });
  assert.equal(polegarDaRegua({ ...m, total: 500 }), null);
  assert.equal(polegarDaRegua({ ...m, trilho: 0 }), null, 'aba escondida');
  // topo fora dos limites (a rolagem elástica) não tira o polegar do trilho
  assert.deepEqual(polegarDaRegua({ ...m, total: 1000, topo: 900 }), { inicio: 200, tamanho: 200 });
});

test('régua: clicar no trilho põe o meio do polegar ali; arrastar o polegar rola na mesma proporção', () => {
  const m = { topo: 0, total: 1000, visivel: 500, trilho: 400 }; // polegar de 200 px, curso de 200 px para 500 px de rolagem
  assert.equal(topoPeloTrilho(300, m), 500);
  assert.equal(topoPeloTrilho(200, m), 250);
  assert.equal(topoPeloTrilho(10, m), 0, 'perto do começo: o começo');
  assert.equal(topoPeloTrilho(399, m), 500, 'perto do fim: o fim');
  assert.equal(topoPeloArraste(0, 100, m), 250);
  assert.equal(topoPeloArraste(250, -40, m), 150);
  assert.equal(topoPeloArraste(250, 1000, m), 500);
  assert.equal(topoPeloArraste(250, -1000, m), 0);
  assert.equal(topoPeloTrilho(300, { ...m, total: 400 }), 0, 'sem o que rolar');
  assert.equal(topoPeloArraste(0, 50, { ...m, total: 400 }), 0);
});

test('régua: trilho do tamanho do polegar (24 px ou menos) com texto para rolar: clicar e arrastar não mexem na rolagem', () => {
  const m = { topo: 3000, total: 10_000, visivel: 500, trilho: 20 }; // o polegar ocupa o trilho inteiro: não tem para onde andar
  assert.deepEqual(polegarDaRegua(m), { inicio: 0, tamanho: 20 });
  assert.equal(topoPeloTrilho(15, m), 3000, 'fica onde está, não volta ao começo');
  assert.equal(topoPeloTrilho(2, { ...m, trilho: 24 }), 3000);
  assert.equal(topoPeloArraste(3000, 10, m), 3000);
  assert.equal(topoPeloArraste(3000, -10, { ...m, trilho: 24 }), 3000);
  assert.equal(topoPeloArraste(1200, 30, m), 1200, 'do lugar onde o arraste começou');
});

test('arquivo novo: todas as linhas novas, um trecho; sem mudanças: só o arquivo como está', () => {
  const a = montarVista(3, trechosDeArquivoNovo(3));
  assert.deepEqual([a.linhas.map((l) => l.tipo), a.inicios], [['nova', 'nova', 'nova'], [0]]);
  assert.deepEqual(montarVista(2, null).linhas.map((l) => l.atual), [0, 1]);
  // trecho que não bate com o arquivo (ele mudou de novo): mostra o arquivo como está, sem perder linha
  assert.deepEqual(montarVista(2, [{ linha: 5, novas: 1, antigas: [] }]).linhas.map((l) => l.atual), [0, 1]);
  assert.deepEqual(montarVista(0, [{ linha: 0, novas: 0, antigas: ['a', 'b'] }]).linhas.map((l) => l.antiga), ['a', 'b']);
});

test('próxima e anterior: a partir da linha atual; depois da última e antes da primeira, nada (sem dar a volta)', () => {
  const inicios = [3, 10, 40];
  assert.equal(trechoVizinho(inicios, -1, 1), 0);
  assert.equal(trechoVizinho(inicios, 3, 1), 1);
  assert.equal(trechoVizinho(inicios, 40, 1), null);
  assert.equal(trechoVizinho(inicios, 10, -1), 0);
  assert.equal(trechoVizinho(inicios, 41, -1), 2);
  assert.equal(trechoVizinho(inicios, 3, -1), null);
  assert.equal(trechoVizinho(inicios, -1, -1), null);
  assert.equal(trechoVizinho([], 0, 1), null);
});

test('textos: trechos, rodapé, tamanhos, avisos de arquivo grande e caminho do cabeçalho', () => {
  assert.equal(textoDosTrechos('M', [{ linha: 1, novas: 1, antigas: [] }, { linha: 4, novas: 1, antigas: ['x'] }]), '2 trechos desde o último commit');
  assert.equal(textoDosTrechos('M', [{ linha: 1, novas: 1, antigas: [] }]), '1 trecho desde o último commit');
  assert.equal(textoDosTrechos('A', [{ linha: 0, novas: 3, antigas: [] }]), 'Arquivo novo desde o último commit');
  assert.equal(textoDosTrechos(null, null), null);
  // sem trecho nenhum, o que mudou não aparece nas linhas: fim de linha, BOM, codificação, modo, a quebra do fim
  assert.equal(textoDosTrechos('M', []), 'Só mudou o fim de linha, a codificação ou o modo do arquivo');
  assert.equal(textoDosTrechos('M', null), null);
  assert.equal(textoDoRodape('Pascal', 'Windows-1252', 214), 'Pascal · Windows-1252 · só leitura · 214 linhas');
  assert.equal(textoDoRodape('Texto simples', 'UTF-8', 1), 'Texto simples · UTF-8 · só leitura · 1 linha');
  assert.equal(textoDoRodape('SQL', 'UTF-8 com BOM', 20000), 'SQL · UTF-8 com BOM · só leitura · 20.000 linhas');
  assert.equal(textoDoRodape('PowerShell', 'UTF-16', 3), 'PowerShell · UTF-16 · só leitura · 3 linhas');
  assert.deepEqual([tamanho(800), tamanho(1), tamanho(1536), tamanho(200 * 1024), tamanho(1024 * 1024), tamanho(3.45 * 1024 * 1024)],
    ['800 bytes', '1 byte', '1,5 KB', '200 KB', '1,0 MB', '3,5 MB']);
  const base = { tipo: 'texto', texto: '', codificacao: 'UTF-8', marca: null, trechos: null, git: 'sim', demais: false, versao: null, quebra: null, bloqueio: null } as const;
  // por que não dá para editar nem desfazer: a aba diz
  const SO = 'Não dá para editar nem desfazer mudanças: o arquivo está marcado como somente leitura no Windows.';
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: null, bloqueio: SO }, 3), [SO]);
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: { bytesLidos: 1048000, bytesTotal: 3617587 }, marca: 'M' }, 10240), [
    'Arquivo grande: aqui está só o começo, até a linha 10.240 (1.023 KB de 3,4 MB).',
    'Num arquivo grande, as mudanças desde o último commit não aparecem.',
  ]);
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: null, marca: 'M' }, 3), ['Não deu para comparar com o último commit: a versão de lá é grande demais ou não é texto.']);
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: null }, 3), []);
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: null, marca: 'M', demais: true }, 3), ['Mudanças demais para marcar linha a linha.']);
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: null, marca: 'M', git: 'lendo' }, 3), [], 'as mudanças ainda vêm');
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: null, git: 'demorou' }, 3), ['O git demorou demais para responder: as marcas e as mudanças desde o último commit não aparecem.']);
  assert.deepEqual(avisosDaLeitura({ ...base, cortado: null, git: 'nao' }, 3), []);
  assert.deepEqual(partesDoTitulo('src/Vendas/uPedido.pas'), { pastas: ['src', 'Vendas'], nome: 'uPedido.pas' });
  assert.deepEqual(partesDoTitulo('README.md'), { pastas: [], nome: 'README.md' });
});

test('linhas do texto lido: CRLF, LF e CR valem como quebra, e a do fim não é uma linha a mais', () => {
  assert.deepEqual(linhasDoTexto('a\r\nção\n\rb'), ['a', 'ção', '', 'b']);
  assert.deepEqual(linhasDoTexto('a\r\nb\r\n'), ['a', 'b']);
  assert.deepEqual(linhasDoTexto('a\n\n'), ['a', ''], 'só a última quebra');
  assert.deepEqual([linhasDoTexto(''), linhasDoTexto('\n')], [[], ['']]);
});
