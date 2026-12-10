import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkSeguro } from '../src/main/chat/ipc.ts';
import { analisar, enderecoSeguro, textoPlano } from '../src/renderer/componentes/markdown.ts';
import { MAX_LINK, lerLink } from '../src/shared/link.ts';

const comTamanho = (n: number): string => 'https://a.com/'.padEnd(n, 'x');
/** Os endereços que viraram link na resposta. */
const links = (t: string): string[] => [...JSON.stringify(analisar(t, false)).matchAll(/"tipo":"link","url":"([^"]*)"/g)].map((m) => m[1]!);

test('o que vira link na tela é o que o main abre', () => {
  for (const cru of ['https://a.com', 'HTTP://Exemplo.com/ação', 'https://bücher.de/x?y#z', 'http://127.0.0.1:3000/', 'http:/a.com', 'https://', 'https://u@a.com', 'https://u:s@a.com', 'https://a.com/\u0001', 'javascript:alert(1)', 'file:///c:/x', 'a.com', '']) {
    const u = lerLink(cru);
    assert.deepEqual([enderecoSeguro(cru), linkSeguro(cru)], [u && { url: u.href, host: u.host }, u?.href ?? null], cru);
    if (u) assert.equal(linkSeguro(u.href), u.href, 'a tela manda o endereço já normalizado');
  }
});

test('endereço que o Windows não abriria, de tão comprido, aparece como texto', () => {
  const [cabe, passa] = [comTamanho(MAX_LINK), comTamanho(MAX_LINK + 1)];
  for (const [antes, depois] of [['[a](', ')'], ['![a](', ')'], ['<', '>'], ['veja ', ' aqui']] as const) {
    assert.deepEqual(links(antes + cabe + depois), [cabe], antes);
    assert.deepEqual(links(antes + passa + depois), [], antes);
    assert.equal(textoPlano(analisar(antes + passa + depois, false)), antes + passa + depois, 'inteiro, à vista');
  }
  assert.deepEqual([linkSeguro(cabe), linkSeguro(passa)], [cabe, null]);
});

test('o tamanho do link é o do endereço que se abre, e não o do que foi escrito', () => {
  const acentos = `https://a.com/${'ç'.repeat(400)}`; // cada ç vira %C3%A7
  assert.deepEqual([links(`[a](${acentos})`), linkSeguro(acentos)], [[], null]);
  const voltas = `https://a.com/${'b/../'.repeat(2000)}c`;
  assert.deepEqual([links(`[a](${voltas})`), links(`<${voltas}>`), linkSeguro(voltas)], [['https://a.com/c'], ['https://a.com/c'], 'https://a.com/c']);
});
