// O painel Commit sem DOM: a árvore das mudanças com as marcações (inclusive a parcial), os textos e a junção.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alternar, arvoreDasMudancas, contasDoRamo, escolhaDoConflito, linhasDasMudancas, marcacaoDe, NOME_CONFLITO, NOME_FIXO, NOME_MUDANCA, NOTA_PARCIAL,
  PERGUNTA_JUNTAR, perguntaEnviar, perguntaPublicar, remotoPadrao, rotuloDoBotao, rotuloDoRamo, temParcialMarcado, TEXTO_COMMIT_BLOQUEADO, textoConcluir,
  commitBloqueado, textoDaNotaDoCommit, textoDoCommit, textoDoRamo, textoParou, textoRecusados, vaoNoCommit,
} from '../src/renderer/git/commit-logica.ts';
import { faixasDoConflito, marcarConflitos, textoDosConflitos } from '../src/renderer/git/conflito-logica.ts';
import { textoNomesInvalidos, TEXTO_NOMES_NAO_CONFERIDOS } from '../src/shared/git.ts';
import type { EstadoGit, Mudanca } from '../src/shared/git.ts';

const MUDANCAS: Mudanca[] = [
  { caminho: 'src/vendas/pedido.ts', marca: 'M' },
  { caminho: 'src/vendas/desconto.ts', marca: 'A' },
  { caminho: 'src/util.ts', marca: 'D' },
  { caminho: 'leia-me.md', marca: 'M' },
  { caminho: 'docs/x.md', marca: 'A' },
];

test('árvore: pastas primeiro, cada uma com o que mudou dentro, e todas abertas', () => {
  const a = arvoreDasMudancas(MUDANCAS);
  const linhas = linhasDasMudancas(a, new Set(), new Set());
  assert.deepEqual(linhas.map((l) => `${'  '.repeat(l.nivel - 1)}${l.nome}${l.pasta ? '/' : ` ${l.mudanca}`} ${l.marcacao}`), [
    'docs/ sim', '  x.md A sim',
    'src/ sim', '  vendas/ sim', '    desconto.ts A sim', '    pedido.ts M sim', '  util.ts D sim',
    'leia-me.md M sim',
  ]);
  assert.deepEqual([linhas[2]!.posicao, linhas[2]!.irmaos], [2, 3]);
  // Fechar uma pasta esconde o que está dentro.
  assert.deepEqual(linhasDasMudancas(a, new Set(['src']), new Set()).map((l) => l.caminho), ['docs', 'docs/x.md', 'src', 'leia-me.md']);
});

test('marcar: começa tudo marcado; uma parte de uma pasta é "misto"; marcar a pasta põe tudo de dentro', () => {
  const a = arvoreDasMudancas(MUDANCAS);
  const fora = new Set<string>();
  assert.deepEqual(vaoNoCommit(MUDANCAS, fora), MUDANCAS.map((m) => m.caminho));
  alternar(a, 'src/vendas/pedido.ts', false, fora);
  assert.equal(marcacaoDe(a, 'src/vendas/pedido.ts', false, fora), 'nao');
  assert.equal(marcacaoDe(a, 'src/vendas', true, fora), 'misto');
  assert.equal(marcacaoDe(a, 'src', true, fora), 'misto');
  assert.equal(marcacaoDe(a, 'docs', true, fora), 'sim');
  // Pasta em parte: marcar põe tudo.
  alternar(a, 'src', true, fora);
  assert.equal(marcacaoDe(a, 'src', true, fora), 'sim');
  assert.deepEqual([...fora], []);
  // Pasta inteira: desmarcar tira tudo.
  alternar(a, 'src', true, fora);
  assert.equal(marcacaoDe(a, 'src', true, fora), 'nao');
  assert.equal(marcacaoDe(a, 'src/vendas', true, fora), 'nao');
  assert.deepEqual(vaoNoCommit(MUDANCAS, fora), ['leia-me.md', 'docs/x.md']);
  // O que sumiu das mudanças não conta; o que apareceu entra marcado.
  assert.deepEqual(vaoNoCommit([...MUDANCAS.slice(3), { caminho: 'novo.txt', marca: 'A' }], fora), ['leia-me.md', 'docs/x.md', 'novo.txt']);
});

test('mudanças fixas (repositório dentro da pasta, tirado do git): aparecem, não se marcam e não vão no commit', () => {
  const ms: Mudanca[] = [
    { caminho: 'src/a.ts', marca: 'M', parcial: true },
    { caminho: 'src/b.ts', marca: 'D', fixo: 'tirado' },
    { caminho: 'vendor/lib', marca: 'A', fixo: 'repositorio' },
    { caminho: 'novo.txt', marca: 'A' },
  ];
  const a = arvoreDasMudancas(ms);
  const fora = new Set<string>();
  const linhas = linhasDasMudancas(a, new Set(), fora);
  assert.deepEqual(linhas.map((l) => [l.caminho, l.marcacao, l.fixo]), [
    ['src', 'sim', null], ['src/a.ts', 'sim', null], ['src/b.ts', 'fixo', 'tirado'], ['vendor', 'fixo', null], ['vendor/lib', 'fixo', 'repositorio'],
    ['novo.txt', 'sim', null],
  ]);
  assert.deepEqual(vaoNoCommit(ms, fora), ['src/a.ts', 'novo.txt']);
  // Marcar o fixo, ou a pasta só dele, não faz nada; a pasta com parte fixa marca só o resto.
  alternar(a, 'src/b.ts', false, fora);
  alternar(a, 'vendor', true, fora);
  assert.deepEqual([...fora], []);
  alternar(a, 'src', true, fora);
  assert.deepEqual([...fora], ['src/a.ts']);
  assert.equal(marcacaoDe(a, 'src', true, fora), 'nao');
  // A nota da parte no índice: só com um arquivo parcial marcado.
  assert.equal(temParcialMarcado(ms, fora), false);
  fora.clear();
  assert.equal(temParcialMarcado(ms, fora), true);
  assert.equal(NOTA_PARCIAL, 'Arquivos marcados entram inteiros, como estão na pasta.');
  assert.deepEqual(NOME_FIXO, { repositorio: 'repositório dentro da pasta', tirado: 'tirado do git — faça o commit pelo terminal' });
  // Nome que o Windows não aceita: o commit pelo painel o apagaria (o mesmo texto da recusa do main).
  assert.equal(textoRecusados(1), 'Há 1 arquivo com nome que o Windows não aceita neste repositório; um commit pelo painel o apagaria. '
    + 'Faça este commit pelo terminal (git add e git commit, sem nomes de arquivo).');
  assert.equal(textoRecusados(1), textoNomesInvalidos(1));
  assert.equal(textoRecusados(1_200), 'Há 1.200 arquivos com nome que o Windows não aceita neste repositório; um commit pelo painel os apagaria. '
    + 'Faça este commit pelo terminal (git add e git commit, sem nomes de arquivo).');
  assert.equal(TEXTO_COMMIT_BLOQUEADO, 'Commit só pelo terminal');
});

test('nomes não conferidos (ls-tree falhou): a nota diz isso antes do botão e o commit fica parado, como com nome inválido', () => {
  assert.equal(TEXTO_NOMES_NAO_CONFERIDOS, 'Não deu para conferir os nomes dos arquivos deste repositório; faça este commit pelo terminal.');
  assert.equal(commitBloqueado({ recusados: 0 }), false);
  assert.equal(commitBloqueado(null), false);
  assert.equal(commitBloqueado({ recusados: 2 }), true);
  assert.equal(commitBloqueado({ recusados: 0, nomesNaoConferidos: true }), true);
  assert.equal(textoDaNotaDoCommit({ recusados: 0 }), '');
  assert.equal(textoDaNotaDoCommit({ recusados: 0, nomesNaoConferidos: true }), TEXTO_NOMES_NAO_CONFERIDOS);
  // com nome inválido conhecido, vale o aviso dos nomes
  assert.equal(textoDaNotaDoCommit({ recusados: 1, nomesNaoConferidos: true }), textoNomesInvalidos(1));
});

test('conflito que não é de texto: o rótulo da linha e as escolhas, com o nome de cada ramo', () => {
  assert.equal(NOME_CONFLITO.binario, 'binário — escolha um lado');
  assert.equal(NOME_CONFLITO.apagado, 'apagado de um lado');
  assert.equal(NOME_CONFLITO.submodulo, 'submódulo — resolva pelo terminal');
  const bin = escolhaDoConflito({ caminho: 'img.bin', pronto: false, tipo: 'binario' }, 'main', 'feature/x')!;
  assert.deepEqual(bin.opcoes, [
    { valor: 'seu', rotulo: 'Ficar com a versão de main' }, { valor: 'chega', rotulo: 'Ficar com a de feature/x' },
    { valor: 'manter', rotulo: 'Usar o arquivo como está na pasta' },
  ]);
  const ap = escolhaDoConflito({ caminho: 'a.ts', pronto: false, tipo: 'apagado', apagou: 'chega' }, 'main', 'feature/x')!;
  assert.equal(ap.texto[0], 'feature/x apagou este arquivo e main o mudou.');
  assert.deepEqual(ap.opcoes.map((o) => [o.valor, o.rotulo]), [['manter', 'Manter o arquivo'], ['apagar', 'Apagar o arquivo']]);
  assert.equal(escolhaDoConflito({ caminho: 'b.ts', pronto: false, tipo: 'apagado', apagou: 'seu' }, 'main', 'x')!.texto[0], 'main apagou este arquivo e x o mudou.');
  assert.equal(escolhaDoConflito({ caminho: 'mod', pronto: false, tipo: 'submodulo' }, 'main', 'x'), null);
  assert.equal(escolhaDoConflito({ caminho: 'a.ts', pronto: false }, 'main', 'x'), null);
});

test('textos do commit e do ramo', () => {
  assert.equal(textoDoCommit(0), 'Marque o que vai no commit');
  assert.equal(textoDoCommit(1), 'Commit de 1 arquivo');
  assert.equal(textoDoCommit(5), 'Commit de 5 arquivos');
  assert.equal(rotuloDoBotao(5), 'Commit, 5 arquivos mudados');
  assert.equal(rotuloDoBotao(1), 'Commit, 1 arquivo mudado');
  assert.equal(rotuloDoBotao(0), 'Commit');
  assert.deepEqual(NOME_MUDANCA, { M: 'alterado', A: 'novo', D: 'apagado' });
  const e: EstadoGit = {
    repositorio: true, ramo: 'main', servidor: 'origin/main', temRemoto: true, remotos: ['origin'], puxar: 2, enviar: 1, mudancas: [], cortado: false,
    recusados: 0, juncao: null,
  };
  assert.equal(textoDoRamo(e), 'main ↓2 ↑1');
  assert.equal(textoDoRamo({ ...e, puxar: 0, enviar: 0 }), 'main');
  assert.equal(textoDoRamo({ ...e, ramo: null }), 'fora de um ramo');
  assert.equal(rotuloDoRamo(e), 'Ramo main, 2 commits para puxar, 1 para enviar: menu do ramo');
  assert.equal(contasDoRamo(e), '2 commits para puxar · 1 para enviar');
  assert.equal(contasDoRamo({ ...e, puxar: 0, enviar: 1 }), '1 commit para enviar');
  assert.equal(contasDoRamo({ ...e, puxar: 0, enviar: 0 }), 'Em dia com o servidor');
  assert.equal(contasDoRamo({ ...e, servidor: null }), 'Ainda não está no servidor');
  assert.equal(contasDoRamo({ ...e, servidor: null, temRemoto: false }), 'O projeto não tem servidor');
  assert.equal(perguntaEnviar(3, 'origin/main'), 'Enviar 3 commits para origin/main?');
  assert.equal(perguntaPublicar('feature/x', 'origin'), 'Publicar o ramo feature/x em origin?');
  assert.equal(remotoPadrao(['backup', 'origin']), 'origin');
  assert.equal(remotoPadrao(['servidor']), 'servidor');
  assert.equal(remotoPadrao(['backup', 'servidor']), null, 'a pessoa escolhe');
  assert.equal(remotoPadrao([]), null);
  assert.equal(PERGUNTA_JUNTAR, 'Seu ramo e o do servidor mudaram. Juntar agora?');
  assert.equal(textoParou(2), 'A junção parou: 2 arquivos com conflito');
  assert.equal(textoConcluir(0), 'Concluir a junção');
  assert.equal(textoConcluir(1), 'Concluir a junção (falta 1 arquivo)');
  assert.equal(textoConcluir(3), 'Concluir a junção (faltam 3 arquivos)');
});

test('conflito: cada lado marcado e com nome; sem marcas, nada', () => {
  const linhas = ['a', '<<<<<<< HEAD', 'meu 1', 'meu 2', '=======', 'deles', '>>>>>>> feature/desconto', 'b',
    '<<<<<<< HEAD', 'x', '||||||| base', 'antes', '=======', 'y', '>>>>>>> feature/desconto'];
  const c = marcarConflitos(linhas, { seu: 'main', chega: 'feature/desconto' })!;
  assert.deepEqual(c.inicios, [1, 8]);
  assert.deepEqual(c.partes.map((p) => p?.parte ?? '-'), ['-', 'marca', 'seu', 'seu', 'marca', 'chega', 'marca', '-', 'marca', 'seu', 'marca', 'base', 'marca', 'chega', 'marca']);
  assert.deepEqual(c.partes.map((p) => p?.rotulo ?? null).filter(Boolean),
    ['o seu: main', 'o que chega: feature/desconto', 'fim do conflito', 'o seu: main', 'antes dos dois lados', 'o que chega: feature/desconto', 'fim do conflito']);
  assert.equal(c.partes[2]!.leitor, 'o seu');
  assert.equal(c.partes[5]!.leitor, 'o que chega');
  const faixas = faixasDoConflito(c.partes, { altura: 10, margem: 5 });
  assert.deepEqual(faixas.map((f) => f.tipo), ['seu', 'chega', 'seu', 'base', 'chega']);
  assert.deepEqual([faixas[0]!.inicio, faixas[0]!.tamanho], [(5 + 2 * 10) / 160, 20 / 160]); // 15 linhas: 2 × 5 + 15 × 10
  assert.equal(textoDosConflitos(2), '2 conflitos neste arquivo');
  assert.equal(textoDosConflitos(1), '1 conflito neste arquivo');
  assert.equal(marcarConflitos(['nada', '======='], { seu: 'a', chega: 'b' }), null);
  assert.equal(marcarConflitos(['<<<<<<<< oito'], { seu: 'a', chega: 'b' }), null);
});
