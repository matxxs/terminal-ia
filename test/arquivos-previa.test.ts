import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montarVista, linhaDoArquivo, textoDoRodape } from '../src/renderer/arquivos/linhas-logica.ts';
import { posDoLugar } from '../src/renderer/arquivos/edicao-logica.ts';
import { comoAbrir, estadoDaAba, rotuloDaAbaArquivo } from '../src/renderer/arquivos/previa-logica.ts';

const abas = [
  { id: 'arq1', caminho: 'src/a.pas', fixa: true },
  { id: 'arq2', caminho: 'src/b.pas', fixa: false },
];

test('abrir pela árvore, como no VS Code: um clique mostra na pré-visualização (troca a que havia); clique duplo ou Enter fixam', () => {
  // o arquivo já tem aba: um clique só a mostra; clique duplo fixa a pré-visualização dele, ou só mostra a fixa
  assert.deepEqual(comoAbrir(abas, 'arq2', 'src/a.pas', false), { tipo: 'mostrar', id: 'arq1' });
  assert.deepEqual(comoAbrir(abas, 'arq2', 'src/a.pas', true), { tipo: 'mostrar', id: 'arq1' });
  assert.deepEqual(comoAbrir(abas, 'arq2', 'src/b.pas', false), { tipo: 'mostrar', id: 'arq2' });
  assert.deepEqual(comoAbrir(abas, 'arq2', 'src/b.pas', true), { tipo: 'fixar', id: 'arq2' });
  // outro arquivo: um clique troca o da pré-visualização (uma só por vez); sem ela, abre uma
  assert.deepEqual(comoAbrir(abas, 'arq2', 'src/c.pas', false), { tipo: 'trocar', id: 'arq2' });
  assert.deepEqual(comoAbrir(abas.slice(0, 1), null, 'src/c.pas', false), { tipo: 'nova', fixa: false });
  // Enter (ou o duplo que não veio de um clique antes): uma aba fixa nova, e a pré-visualização de outro fica
  assert.deepEqual(comoAbrir(abas, 'arq2', 'src/c.pas', true), { tipo: 'nova', fixa: true });
  assert.deepEqual(comoAbrir([], 'arq9', 'src/c.pas', false), { tipo: 'nova', fixa: false }, 'a pré-visualização lembrada já não existe');
});

test('estado da aba: pré-visualização, só leitura (fixa sem poder editar), editando, não salvo', () => {
  assert.equal(estadoDaAba({ fixa: false, editando: false, naoSalvo: false }), 'previa');
  assert.equal(estadoDaAba({ fixa: true, editando: false, naoSalvo: false }), 'lendo');
  assert.equal(estadoDaAba({ fixa: true, editando: true, naoSalvo: false }), 'editando');
  assert.equal(estadoDaAba({ fixa: true, editando: true, naoSalvo: true }), 'nao-salvo');
});

test('nome e dica da aba: o estado vai no texto (o itálico da pré-visualização não é o único sinal)', () => {
  assert.deepEqual(rotuloDaAbaArquivo('uPedido.pas', 'src/Vendas/uPedido.pas', 'previa'),
    { rotulo: 'uPedido.pas, pré-visualização', dica: 'src/Vendas/uPedido.pas (pré-visualização)' });
  assert.deepEqual(rotuloDaAbaArquivo('uPedido.pas', 'src/Vendas/uPedido.pas', 'lendo'),
    { rotulo: 'uPedido.pas, só leitura', dica: 'src/Vendas/uPedido.pas (só leitura)' });
  assert.deepEqual(rotuloDaAbaArquivo('a.ts', 'a.ts', 'editando'), { rotulo: 'a.ts, editando', dica: 'a.ts (editando)' });
  assert.deepEqual(rotuloDaAbaArquivo('a.ts', 'a.ts', 'nao-salvo'), { rotulo: 'a.ts, não salvo', dica: 'a.ts (não salvo)' });
});

test('rodapé lendo: a pré-visualização diz que é e como editar (só se o arquivo edita); a aba fixa sem poder editar, só leitura', () => {
  assert.equal(textoDoRodape('Pascal', 'Windows-1252', 214, 'edita'), 'Pascal · Windows-1252 · pré-visualização · 214 linhas · clique duplo ou Enter edita');
  assert.equal(textoDoRodape('SQL', 'UTF-8', 10240, 'so-leitura'), 'SQL · UTF-8 · pré-visualização · 10.240 linhas');
  assert.equal(textoDoRodape('SQL', 'UTF-8', 10240, 'nao'), 'SQL · UTF-8 · só leitura · 10.240 linhas');
  assert.equal(textoDoRodape('Texto simples', 'ASCII', 1), 'Texto simples · ASCII · só leitura · 1 linha', 'sem dizer: fixa');
});

test('clique duplo na pré-visualização: a linha do arquivo da linha da vista; a versão anterior e a apagada levam à de baixo', () => {
  // 0 igual, 1 anterior da 1, 2 alterada (1), 3 nova (2), 4 igual (3), 5 apagada, 6 igual (4), 7 apagada no fim
  const v = montarVista(5, [{ linha: 1, novas: 2, antigas: ['velha'] }, { linha: 4, novas: 0, antigas: ['saiu'] }, { linha: 5, novas: 0, antigas: ['fim'] }]);
  assert.deepEqual(v.linhas.map((l) => l.atual), [0, null, 1, 2, 3, null, 4, null]);
  assert.deepEqual(linhaDoArquivo(v.linhas, 0), { linha: 0, exata: true });
  assert.deepEqual(linhaDoArquivo(v.linhas, 1), { linha: 1, exata: false }, 'a versão anterior: a alterada, logo abaixo');
  assert.deepEqual(linhaDoArquivo(v.linhas, 2), { linha: 1, exata: true });
  assert.deepEqual(linhaDoArquivo(v.linhas, 3), { linha: 2, exata: true });
  assert.deepEqual(linhaDoArquivo(v.linhas, 5), { linha: 4, exata: false }, 'a apagada: a de baixo');
  assert.deepEqual(linhaDoArquivo(v.linhas, 7), { linha: 4, exata: false }, 'a apagada do fim: a última');
  assert.deepEqual(linhaDoArquivo(v.linhas, 99), { linha: 4, exata: false }, 'depois do fim: a última');
  assert.deepEqual(linhaDoArquivo(v.linhas, -3), { linha: 0, exata: false }, 'acima da primeira (o respiro do alto): a primeira, sem a coluna');
  assert.equal(linhaDoArquivo([], 0), null);
  assert.deepEqual(linhaDoArquivo(montarVista(0, [{ linha: 0, novas: 0, antigas: ['tudo saiu'] }]).linhas, 0), { linha: 0, exata: false });
});

test('o cursor no editor pela linha e coluna: sem passar do fim da linha nem do texto', () => {
  const texto = 'abc\n\tdef\n\nxy';
  const linhas = texto.split('\n');
  const inicios = [0, 4, 9, 10];
  assert.equal(posDoLugar(linhas, inicios, 0, 2), 2);
  assert.equal(posDoLugar(linhas, inicios, 1, 3), 7);
  assert.equal(texto.slice(posDoLugar(linhas, inicios, 1, 1)), 'def\n\nxy');
  assert.equal(posDoLugar(linhas, inicios, 1, 99), 8, 'coluna além do fim: o fim da linha');
  assert.equal(posDoLugar(linhas, inicios, 2, 5), 9, 'linha vazia');
  assert.equal(posDoLugar(linhas, inicios, 9, 1), 11, 'linha além do fim: a última');
  assert.equal(posDoLugar(linhas, inicios, -1, -1), 0);
});
