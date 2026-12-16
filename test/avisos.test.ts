// Os avisos no canto da tela (componentes/avisos.ts): quanto tempo cada um fica, e o que não se soma a si mesmo.
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

let naTela: Item[] = [];
class Item {
  textContent = '';
  className = '';
  setAttribute(): void {}
  remove(): void { naTela = naTela.filter((x) => x !== this); }
}
(globalThis as unknown as Record<string, unknown>).document = {
  getElementById: () => ({ append: (x: Item) => { naTela.push(x); } }),
  createElement: () => new Item(),
};
const { avisar } = await import('../src/renderer/componentes/avisos.ts');
const textos = (): string[] => naTela.map((x) => x.textContent);
beforeEach(() => { naTela = []; mock.timers.enable({ apis: ['setTimeout'] }); });
afterEach(() => { mock.timers.reset(); });

// os dois textos como o main os escreve (test/arquivos-gravar-disco.test.ts confere)
const SEM_COPIA = 'Não foi possível gravar: o disco está cheio. O arquivo pode ter ficado incompleto, e não deu para guardar o que ele tinha antes.';
const copiaEm = (n: number): string => `Não foi possível gravar o arquivo. O arquivo pode ter ficado incompleto. O que ele tinha antes está guardado em D:\\c\\${n} a.ts`;

test('o aviso comum sai em 8 s; o de que o arquivo pode ter ficado incompleto, com ou sem a cópia, fica 30 s', () => {
  const VOLTOU = 'Não foi possível gravar: o disco está cheio. O arquivo continua como estava.';
  assert.ok(copiaEm(1).length < 160 && SEM_COPIA.length < 160, 'não é o tamanho que conta');
  for (const x of [VOLTOU, SEM_COPIA, copiaEm(1), `a.ts não foi salvo. ${SEM_COPIA}`]) avisar(x, 'erro');
  mock.timers.tick(7999);
  assert.equal(naTela.length, 4);
  mock.timers.tick(1);
  assert.deepEqual(textos(), [SEM_COPIA, copiaEm(1), `a.ts não foi salvo. ${SEM_COPIA}`]);
  mock.timers.tick(21_999);
  assert.equal(naTela.length, 3);
  mock.timers.tick(1);
  assert.deepEqual(textos(), []);
});

test('com a mesma chave, o aviso novo toma o lugar do que está na tela, com o tempo inteiro; sem chave, ou com outra, soma', () => {
  for (const n of [1, 2, 3]) { avisar(copiaEm(n), 'erro', 'a.ts'); mock.timers.tick(1000); }
  assert.deepEqual(textos(), [copiaEm(3)]);
  avisar(copiaEm(4), 'erro', 'b.ts');
  avisar(copiaEm(5), 'erro');
  avisar(copiaEm(5), 'erro');
  assert.deepEqual(textos(), [copiaEm(3), copiaEm(4), copiaEm(5), copiaEm(5)]);
  mock.timers.tick(28_999); // os 30 s do primeiro e do segundo já passaram: não levam o terceiro junto, nem a vez dele de sair
  assert.deepEqual(textos(), [copiaEm(3), copiaEm(4), copiaEm(5), copiaEm(5)]);
  avisar(copiaEm(6), 'erro', 'a.ts');
  assert.deepEqual(textos(), [copiaEm(4), copiaEm(5), copiaEm(5), copiaEm(6)]);
  mock.timers.tick(30_000);
  assert.deepEqual(textos(), []);
  avisar(copiaEm(7), 'erro', 'a.ts'); // o de antes já saiu: este entra
  assert.deepEqual(textos(), [copiaEm(7)]);
});
