import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trecho } from '../src/shared/arquivos.ts';
import { trechosDaDiferenca, trechosDeArquivoNovo } from '../src/shared/diff-linhas.ts';

/** Desfaz os trechos no texto de agora: tem de dar o do commit. */
function desfazer(novas: readonly string[], trechos: readonly Trecho[] | null): string[] {
  assert.ok(trechos !== null, 'dentro do limite de mudanças');
  const r: string[] = [];
  let i = 0;
  for (const t of trechos) {
    while (i < t.linha) r.push(novas[i++]!);
    r.push(...t.antigas);
    i += t.novas;
  }
  while (i < novas.length) r.push(novas[i++]!);
  return r;
}

const linhas = (t: string): string[] => t.split('|');

test('iguais: nenhum trecho', () => {
  assert.deepEqual(trechosDaDiferenca(linhas('a|b|c'), linhas('a|b|c')), []);
  assert.deepEqual(trechosDaDiferenca([], []), []);
});

test('linha nova no meio', () => {
  assert.deepEqual(trechosDaDiferenca(linhas('a|b|c'), linhas('a|b|x|c')), [{ linha: 2, novas: 1, antigas: [] }]);
});

test('linha alterada: a versão antiga vem junto, no lugar dela', () => {
  assert.deepEqual(trechosDaDiferenca(linhas('a|b|c'), linhas('a|B|c')), [{ linha: 1, novas: 1, antigas: ['b'] }]);
});

test('linha apagada: o texto dela fica no lugar em que estava', () => {
  assert.deepEqual(trechosDaDiferenca(linhas('a|b|c|d'), linhas('a|d')), [{ linha: 1, novas: 0, antigas: ['b', 'c'] }]);
});

test('o exemplo do desenho: um comentário novo e, mais abaixo, uma linha alterada com duas novas depois', () => {
  const antes = ['public', 'function Total: Currency;', 'for I := 0 to FItens.Count - 1 do', 'Result := Result + TItem(FItens[I]).Valor;', 'end;'];
  const agora = ['public', '// soma os itens, já com o desconto à vista', 'function Total: Currency;', 'for I := 0 to FItens.Count - 1 do',
    'Result := Result + TItem(FItens[I]).Valor * 0.95;', 'if Result = 0 then', "raise Exception.Create('Pedido sem itens válidos');", 'end;'];
  const t = trechosDaDiferenca(antes, agora);
  assert.deepEqual(t, [
    { linha: 1, novas: 1, antigas: [] },
    { linha: 4, novas: 3, antigas: ['Result := Result + TItem(FItens[I]).Valor;'] },
  ]);
  assert.deepEqual(desfazer(agora, t), antes);
});

test('no começo e no fim do arquivo', () => {
  assert.deepEqual(trechosDaDiferenca(linhas('a|b'), linhas('x|a|b|y')), [{ linha: 0, novas: 1, antigas: [] }, { linha: 3, novas: 1, antigas: [] }]);
  assert.deepEqual(trechosDaDiferenca(linhas('a|b|c'), linhas('b')), [{ linha: 0, novas: 0, antigas: ['a'] }, { linha: 1, novas: 0, antigas: ['c'] }]);
  assert.deepEqual(trechosDaDiferenca([], linhas('a|b')), [{ linha: 0, novas: 2, antigas: [] }]);
  assert.deepEqual(trechosDaDiferenca(linhas('a|b'), []), [{ linha: 0, novas: 0, antigas: ['a', 'b'] }]);
});

test('linhas repetidas: o menor número de mudanças, e desfazer volta ao commit', () => {
  const antes = linhas('x|y|x|y|x|z|x');
  const agora = linhas('x|x|y|x|z|z|x|w');
  const t = trechosDaDiferenca(antes, agora);
  assert.deepEqual(desfazer(agora, t), antes);
  const mudancas = t!.reduce((n, x) => n + x.novas + x.antigas.length, 0);
  assert.equal(mudancas, 3); // a maior parte comum tem 6 linhas (x x y x z x): 7 + 8 - 2 × 6
});

test('mudanças demais (passam do limite): null, e nenhuma linha igual é marcada como alterada', () => {
  const antes = Array.from({ length: 300 }, (_v, i) => `a${i}`);
  const agora = ['igual', ...Array.from({ length: 300 }, (_v, i) => `b${i}`), 'fim'];
  assert.equal(trechosDaDiferenca(['igual', ...antes, 'fim'], agora, 50), null);
  // linhas iguais no meio de muitas mudanças: antes viravam "alteradas" num trecho só
  const meio = Array.from({ length: 200 }, (_v, i) => (i % 2 ? `igual${i}` : `velha${i}`));
  assert.equal(trechosDaDiferenca(meio, meio.map((l) => l.replace('velha', 'nova')), 50), null);
  // dentro do limite, a mesma conta sai linha a linha
  assert.equal(trechosDaDiferenca(meio, meio.map((l) => l.replace('velha', 'nova')))?.length, 100);
});

test('arquivo grande com uma mudança só é rápido (começo e fim iguais saem antes)', () => {
  const antes = Array.from({ length: 20_000 }, (_v, i) => `linha ${i}`);
  const agora = [...antes];
  agora[10_000] = 'mudou';
  const t0 = performance.now();
  assert.deepEqual(trechosDaDiferenca(antes, agora), [{ linha: 10_000, novas: 1, antigas: ['linha 10000'] }]);
  assert.ok(performance.now() - t0 < 200);
});

test('mudanças espalhadas por um arquivo grande: desfazer sempre volta ao commit', () => {
  let s = 7;
  const sorte = (): number => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (let rodada = 0; rodada < 30; rodada++) {
    const antes = Array.from({ length: 400 }, () => `l${Math.floor(sorte() * 40)}`);
    const agora = antes.flatMap((l) => { const r = sorte(); return r < 0.05 ? [] : r < 0.1 ? [l, 'novo'] : r < 0.15 ? ['trocada'] : [l]; });
    assert.deepEqual(desfazer(agora, trechosDaDiferenca(antes, agora)), antes, String(rodada));
  }
});

test('arquivo novo: todas as linhas num trecho', () => {
  assert.deepEqual(trechosDeArquivoNovo(3), [{ linha: 0, novas: 3, antigas: [] }]);
  assert.deepEqual(trechosDeArquivoNovo(0), []);
});
