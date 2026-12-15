import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicarOrdem, destinoDoArraste, incluirPasta, lerGrupoAberto, lerOrdem, moverPara, moverUm, ordenarPorNome, perguntaPastaSumida, perguntaRemover, semPasta,
  textoPosicao, vizinhaAoRemover,
} from '../src/renderer/telas/pastas-logica.ts';

const p = (id: number, nome = `p${id}`, caminho = `C:\\projetos\\${nome}`) => ({ id, nome, caminho, ultimoUso: 0 });
const ids = (l: readonly { id: number }[]): number[] => l.map((x) => x.id);
/** Como vem do banco: a usada por último primeiro. */
const doBanco = [p(4), p(2), p(9), p(1)];

test('sem ordem gravada: a ordem de hoje (a do banco), sem mudar nada', () => {
  assert.deepEqual(ids(aplicarOrdem(doBanco, null)), [4, 2, 9, 1]);
  assert.deepEqual(ids(aplicarOrdem(doBanco, [])), [4, 2, 9, 1]);
});

test('ordem gravada: as pastas nela vêm primeiro, na ordem dela', () => {
  assert.deepEqual(ids(aplicarOrdem(doBanco, [1, 9, 2, 4])), [1, 9, 2, 4]);
  assert.deepEqual(ids(aplicarOrdem(doBanco, [9, 4])), [9, 4, 2, 1], 'as que faltam vão para o fim, na ordem do banco');
});

test('ids que não existem mais são ignorados', () => {
  assert.deepEqual(ids(aplicarOrdem(doBanco, [7, 1, 3, 9, 8])), [1, 9, 4, 2]);
  assert.deepEqual(ids(aplicarOrdem([], [1, 2])), []);
});

test('valor gravado: só uma lista de ids inteiros vale; repetidos e lixo saem', () => {
  assert.deepEqual(lerOrdem([3, 1, 2]), [3, 1, 2]);
  assert.deepEqual(lerOrdem([3, 1, 3, 2, 1]), [3, 1, 2]);
  assert.deepEqual(lerOrdem([3, '1', 2.5, null, -1, 0, 2]), [3, 2]);
  for (const v of [null, undefined, 'x', 7, { ids: [1] }]) assert.equal(lerOrdem(v), null, String(v));
});

test('grupo de pastas: aberto, a menos que esteja gravado fechado', () => {
  assert.equal(lerGrupoAberto(false), false);
  for (const v of [true, null, undefined, 'false', 0]) assert.equal(lerGrupoAberto(v), true, String(v));
});

test('pasta nova entra no fim; a que já está na lista fica no lugar dela, com os dados novos', () => {
  const lista = [p(4), p(2), p(9)];
  assert.deepEqual(ids(incluirPasta(lista, p(5))), [4, 2, 9, 5]);
  const renomeada = incluirPasta(lista, { ...p(2), ultimoUso: 50 });
  assert.deepEqual([ids(renomeada), renomeada[1]!.ultimoUso], [[4, 2, 9], 50]);
});

test('subir e descer uma posição; na ponta, a mesma lista', () => {
  const lista = [p(1), p(2), p(3)];
  assert.deepEqual(ids(moverUm(lista, 2, -1)), [2, 1, 3]);
  assert.deepEqual(ids(moverUm(lista, 2, 1)), [1, 3, 2]);
  assert.equal(moverUm(lista, 1, -1), lista);
  assert.equal(moverUm(lista, 3, 1), lista);
  assert.equal(moverUm(lista, 8, 1), lista, 'id que não está na lista');
});

test('mover para uma posição: o resto anda junto; fora da faixa, vai para a ponta', () => {
  const lista = [p(1), p(2), p(3), p(4)];
  assert.deepEqual(ids(moverPara(lista, 1, 2)), [2, 3, 1, 4]);
  assert.deepEqual(ids(moverPara(lista, 4, 0)), [4, 1, 2, 3]);
  assert.deepEqual(ids(moverPara(lista, 2, 99)), [1, 3, 4, 2]);
  assert.deepEqual(ids(moverPara(lista, 3, -5)), [3, 1, 2, 4]);
  assert.equal(moverPara(lista, 2, 1), lista, 'já está lá');
});

test('arrastar: a linha vai para onde o ponteiro passou do meio das outras', () => {
  const meios = [20, 60, 100, 140]; // o meio de cada linha, de cima para baixo; a arrastada é a 1 (meio em 60)
  assert.equal(destinoDoArraste(meios, 1, 10), 0);
  assert.equal(destinoDoArraste(meios, 1, 30), 1, 'passou do meio da de cima: fica logo abaixo dela');
  assert.equal(destinoDoArraste(meios, 1, 99), 1, 'ainda não passou do meio da de baixo');
  assert.equal(destinoDoArraste(meios, 1, 101), 2);
  assert.equal(destinoDoArraste(meios, 1, 500), 3);
  assert.equal(destinoDoArraste([], 0, 5), 0);
});

test('ordenar por nome: sem diferenciar maiúsculas e acentos; números em ordem de número', () => {
  const lista = [p(1, 'Zeta'), p(2, 'ábaco'), p(3, 'Beta'), p(4, 'abelha'), p(5, 'pasta10'), p(6, 'pasta2'), p(7, 'Éden'), p(8, 'edital')];
  assert.deepEqual(ordenarPorNome(lista).map((x) => x.nome), ['ábaco', 'abelha', 'Beta', 'Éden', 'edital', 'pasta2', 'pasta10', 'Zeta']);
});

test('ordenar por nome: nomes iguais (pastas de mesmo nome em lugares diferentes) desempatam pelo caminho', () => {
  const lista = [p(1, 'api', 'D:\\api'), p(2, 'API', 'C:\\api'), p(3, 'Api', 'C:\\outro\\api')];
  assert.deepEqual(ids(ordenarPorNome(lista)), [2, 3, 1]);
  assert.deepEqual(ids(lista), [1, 2, 3], 'não muda a lista recebida');
});

test('remover: a pasta sai da ordem gravada; sem ordem gravada, continua sem', () => {
  assert.deepEqual(semPasta([4, 2, 9], 2), [4, 9]);
  assert.deepEqual(semPasta([4, 9], 2), [4, 9]);
  assert.equal(semPasta(null, 2), null);
});

test('depois de remover, o foco vai para a pasta de baixo; na última, para a de cima; sem nenhuma, para nada', () => {
  assert.equal(vizinhaAoRemover([1, 2, 3], 2), 3);
  assert.equal(vizinhaAoRemover([1, 2, 3], 3), 2);
  assert.equal(vizinhaAoRemover([1], 1), null);
  assert.equal(vizinhaAoRemover([1, 2], 7), null);
});

test('leitor de tela: o nome e a posição nova', () => {
  assert.equal(textoPosicao('aurora-studio', 1, 3), 'aurora-studio, 2 de 3');
});

test('pergunta de remover, sem terminais: só que os arquivos ficam', () => {
  assert.deepEqual(perguntaRemover('api-pedidos', 0, 0), {
    titulo: 'Remover "api-pedidos" do Terminal IA?',
    texto: ['A pasta e os arquivos dela continuam no seu computador.'],
  });
});

test('pergunta de remover, com terminais: quantos fecham e, se houver, quantos estão trabalhando', () => {
  const linha = (n: number, ocupados: number): string | undefined => perguntaRemover('x', n, ocupados).texto[1];
  assert.equal(linha(3, 2), 'Os 3 terminais abertos nela serão fechados (2 estão trabalhando agora), e as abas salvas dessa pasta somem.');
  assert.equal(linha(3, 1), 'Os 3 terminais abertos nela serão fechados (1 está trabalhando agora), e as abas salvas dessa pasta somem.');
  assert.equal(linha(3, 0), 'Os 3 terminais abertos nela serão fechados, e as abas salvas dessa pasta somem.');
  assert.equal(linha(1, 0), 'O terminal aberto nela será fechado, e a aba salva dessa pasta some.');
  assert.equal(linha(1, 1), 'O terminal aberto nela será fechado (ele está trabalhando agora), e a aba salva dessa pasta some.');
  assert.equal(perguntaRemover('x', 2, 2).texto[0], 'A pasta e os arquivos dela continuam no seu computador.');
});

test('pergunta de remover, sem poder conferir os terminais: diz isso, e nunca que não há nenhum', () => {
  assert.deepEqual(perguntaRemover('x', null, 0).texto,
    ['A pasta e os arquivos dela continuam no seu computador.', 'Não foi possível conferir os terminais desta pasta.']);
});

test('pergunta da pasta que não responde: o caminho, o disco ou a rede fora e o que seria perdido', () => {
  const perda = (terminais: number, conversas: number): string | undefined => perguntaPastaSumida('E:\\dev', { terminais, conversas }).texto[1];
  assert.deepEqual(perguntaPastaSumida('E:\\dev', { terminais: 3, conversas: 2 }), {
    titulo: 'Pasta não encontrada',
    texto: ['A pasta E:\\dev não foi encontrada. Ela pode estar num disco ou numa unidade de rede que está desconectada.',
      'Se você a remover do app, 3 terminais e 2 conversas serão perdidos.'],
  });
  assert.equal(perda(1, 1), 'Se você a remover do app, 1 terminal e 1 conversa serão perdidos.');
  assert.equal(perda(2, 0), 'Se você a remover do app, 2 terminais serão perdidos.');
  assert.equal(perda(1, 0), 'Se você a remover do app, 1 terminal será perdido.');
  assert.equal(perguntaPastaSumida('E:\\dev', null).texto[1],
    'Não foi possível conferir os terminais desta pasta. Se você a remover do app, os terminais e as conversas dela serão perdidos.');
});
