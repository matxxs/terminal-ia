// O que o git escreve, lido sem rodar nada (src/main/git/saidas.ts): o status com nomes difíceis, renomeado, copiado, conflito, lista
// cortada e registro incompleto; o ramo que chega numa junção e o aviso dos commits que ficaram para trás.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commitsParaTras, interpretarStatus, nomesInvalidos, ramoQueChega } from '../src/main/git/saidas.ts';
import { MAX_MUDANCAS } from '../src/shared/git.ts';

const H = 'a'.repeat(40), Z = '0'.repeat(40);
const comum = (xy: string, caminho: string): string => `1 ${xy} N... 100644 100644 100644 ${H} ${Z} ${caminho}`;
const renomeado = (xy: string, novo: string, velho: string): string => `2 ${xy} N... 100644 100644 100644 ${H} ${H} R100 ${novo}\0${velho}`;
const conflito = (xy: string, caminho: string, sub = 'N...'): string => `u ${xy} ${sub} 100644 100644 100644 100644 ${H} ${H} ${H} ${caminho}`;
const ler = (registros: string[], prefixo = '') => interpretarStatus(`${registros.join('\0')}\0`, prefixo);
const marcas = (s: ReturnType<typeof ler>): string[] => s.mudancas.map((m) => `${m.marca}${m.parcial ? ' parcial' : ''}${m.fixo ? ` ${m.fixo}` : ''}${m.naoAcompanhado ? ' novo' : ''} ${m.caminho}`);

test('cabeçalho do status: ramo, servidor e contas; fora de um ramo; sem commit ainda; linha que não se entende', () => {
  const cab = (oid: string, head: string, ...resto: string[]) => ler([`# branch.oid ${oid}`, `# branch.head ${head}`, ...resto]);
  const limpo = { mudancas: [], cortado: false, invalidos: [], conflitos: [] };
  assert.deepEqual(cab(H, 'feature/desconto à vista', '# branch.upstream origin/main', '# branch.ab +3 -12'),
    { ramo: 'feature/desconto à vista', cabeca: H, servidor: 'origin/main', temCommit: true, puxar: 12, enviar: 3, ...limpo });
  assert.deepEqual(cab(H, '(detached)'), { ramo: null, cabeca: H, servidor: null, temCommit: true, puxar: 0, enviar: 0, ...limpo });
  assert.deepEqual(cab('(initial)', 'main'), { ramo: 'main', cabeca: null, servidor: null, temCommit: false, puxar: 0, enviar: 0, ...limpo });
  assert.deepEqual(cab('torto', 'main', '# branch.ab ? ?', '# stash 2'), { ramo: 'main', cabeca: null, servidor: null, temCommit: true, puxar: 0, enviar: 0, ...limpo });
  assert.deepEqual(interpretarStatus('', ''), { ramo: null, cabeca: null, servidor: null, temCommit: true, puxar: 0, enviar: 0, ...limpo });
});

test('mudanças: alterado, novo, apagado, parcial, renomeado (o nome antigo sai) e copiado (o original fica); nomes com espaço e acento', () => {
  assert.deepEqual(marcas(ler([
    comum('.M', 'src/Vendas/Preço à vista.pas'), comum('M.', 'a b  c.txt'), comum('MM', 'os dois.txt'), comum('A.', 'novo.txt'), comum('AM', 'novo e mudado.txt'),
    comum('AD', 'novo e apagado.txt'), comum('.D', 'sumiu.txt'), comum('D.', 'saiu.txt'),
    renomeado('R.', 'nome novo.txt', 'nome velho.txt'), renomeado('RM', 'novo e mexido.txt', 'velho 2.txt'), renomeado('RD', 'novo que sumiu.txt', 'velho 3.txt'),
    renomeado('C.', 'cópia.txt', 'original.txt'), '? sem git.txt', '! ignorado.txt',
  ])), [
    'M src/Vendas/Preço à vista.pas', 'M a b  c.txt', 'M parcial os dois.txt', 'A novo.txt', 'A parcial novo e mudado.txt', 'D sumiu.txt', 'D saiu.txt',
    'A nome novo.txt', 'D nome velho.txt', 'A parcial novo e mexido.txt', 'D velho 2.txt', 'D velho 3.txt', 'A cópia.txt', 'A novo sem git.txt',
  ]);
});

test('só a pasta do projeto, a partir dela; repositório de dentro e arquivo tirado do git ficam fixos, uma vez cada um', () => {
  const s = ler([
    comum('.M', 'fora.txt'), comum('.M', 'src/a.ts'), comum('D.', 'src/tirado.ts'), '? src/lib/', '? src/tirado.ts', '? srcx/b.ts',
    renomeado('R.', 'src/entrou.ts', 'estava fora.ts'), renomeado('R.', 'saiu daqui.ts', 'src/saiu.ts'),
  ], 'src/');
  assert.deepEqual(marcas(s), ['M a.ts', 'D tirado tirado.ts', 'A repositorio novo lib', 'A entrou.ts', 'D saiu.ts']);
  assert.deepEqual(marcas(ler(['? x.ts', comum('DM', 'x.ts')])), ['D tirado x.ts'], 'na outra ordem, e sem a parte no índice');
});

test('nome que o Windows não aceita, de qualquer pasta, fica de fora e é contado uma vez; também o novo já apagado e o em conflito', () => {
  const s = ler([
    comum('.M', 'aux.txt'), '? aux.txt', comum('AD', 'fora/con'), '? com "aspas".txt', '? duas\nlinhas.txt', conflito('UU', 'nul'), '? src/bom.ts', comum('AD', 'bom e apagado.ts'),
  ], 'src/');
  assert.deepEqual([marcas(s), s.invalidos], [['A novo bom.ts'], ['aux.txt', 'fora/con', 'com "aspas".txt', 'duas\nlinhas.txt', 'nul']]);
  assert.deepEqual(nomesInvalidos(['a.ts', 'b/aux .txt', '', 'x\ny', 'ação.ts', ''].join('\0')), ['b/aux .txt', 'x\ny']);
});

test('conflitos: o caminho da raiz, o tipo dos dois lados e o submódulo; não entram nas mudanças', () => {
  const s = ler([conflito('UU', 'src/Preço à vista.pas'), conflito('DU', 'x.txt'), conflito('AA', 'lib', 'S...')], 'src/');
  assert.deepEqual([s.mudancas, s.conflitos], [[], [
    { caminho: 'src/Preço à vista.pas', xy: 'UU', submodulo: false }, { caminho: 'x.txt', xy: 'DU', submodulo: false }, { caminho: 'lib', xy: 'AA', submodulo: true },
  ]]);
});

test('registro incompleto (saída cortada no meio) não vira mudança, e o que veio antes dele vale', () => {
  for (const cortado of ['1 .M N... 100644', '2 R. N... 100644', 'u UU N... 100644', '1', '']) {
    assert.deepEqual(marcas(interpretarStatus(`${comum('.M', 'a.ts')}\0${cortado}`, '')), ['M a.ts'], cortado);
  }
  const inteiro = renomeado('R.', 'novo.ts', 'velho.ts');
  assert.deepEqual(marcas(interpretarStatus(inteiro.slice(0, inteiro.indexOf('\0')), '')), ['A novo.ts'], 'sem o nome antigo');
});

test('mais mudanças do que a lista mostra: corta e diz, mas os nomes inválidos do resto contam', () => {
  const muitas = Array.from({ length: MAX_MUDANCAS }, (_, i) => `? a${i}.ts`);
  assert.deepEqual([ler(muitas).mudancas.length, ler(muitas).cortado], [MAX_MUDANCAS, false]);
  const s = ler([...muitas, '? mais um.ts', '? aux.txt', '? a0.ts']);
  assert.deepEqual([s.mudancas.length, s.cortado, s.invalidos], [MAX_MUDANCAS, true, ['aux.txt']]);
});

test('o ramo que chega, pela mensagem da junção; do servidor, o nome do servidor', () => {
  assert.equal(ramoQueChega("Merge branch 'feature/desconto' into main\n\n# Conflicts:\n", 'origin/main'), 'feature/desconto');
  assert.equal(ramoQueChega("Merge remote-tracking branch 'origin/x'\r\n", null), 'origin/x');
  assert.equal(ramoQueChega("Merge branch 'main' of https://exemplo.invalid/r", 'origin/main'), 'origin/main');
  assert.equal(ramoQueChega("Merge branch 'main' of https://exemplo.invalid/r", null), 'main');
  assert.equal(ramoQueChega("Merge commit 'abc1234'", null), 'abc1234');
  for (const outra of ['', 'Junção minha', "\nMerge branch 'x'"]) assert.equal(ramoQueChega(outra, 'origin/main'), null);
});

test('commits que ficaram para trás: quantos e o mais recente', () => {
  const aviso = (n: string, linhas: string): string => `Warning: you are leaving ${n} behind, not connected to\nany of your branches:\n\n${linhas}\nIf you want to keep it`;
  assert.deepEqual(commitsParaTras(aviso('1 commit', '  1a2b3c4 Um commit\n')), { quantos: 1, commit: '1a2b3c4' });
  assert.deepEqual(commitsParaTras(aviso('12 commits', '  1a2b3c4 O último\n  5d6e7f8 O de antes\n ... and 10 more.\n')), { quantos: 12, commit: '1a2b3c4' });
  assert.deepEqual(commitsParaTras('you are leaving 2 commits behind'), { quantos: 2, commit: null });
  assert.equal(commitsParaTras("Switched to branch 'main'"), null);
});
