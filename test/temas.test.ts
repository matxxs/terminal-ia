import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEMAS, razaoContraste, validarTema, achados } from '../src/shared/temas.ts';

test('razaoContraste conhecida', () => {
  assert.ok(Math.abs(razaoContraste('#000000', '#ffffff') - 21) < 0.01);
  assert.ok(Math.abs(razaoContraste('#777777', '#ffffff') - 4.48) < 0.05);
});
test('10 temas embutidos, ids únicos, grafite primeiro', () => {
  assert.equal(TEMAS.length, 10);
  assert.equal(new Set(TEMAS.map((t) => t.id)).size, 10);
  assert.equal(TEMAS[0]!.id, 'grafite');
  assert.ok(TEMAS.some((t) => !t.escuro) && TEMAS.some((t) => t.escuro));
});
for (const t of TEMAS) {
  test(`contraste AA no tema ${t.id}`, () => assert.deepEqual(achados(t), []));
}
test('validarTema aceita um tema completo e rejeita hex inválido ou campo ausente', () => {
  assert.equal(validarTema({ ...TEMAS[0]!, id: 'meu' }).ok, true);
  assert.equal(validarTema({ ...TEMAS[0]!, acento: 'azul' }).ok, false);
  const { fundo: _f, ...semFundo } = TEMAS[0]!;
  assert.equal(validarTema(semFundo).ok, false);
  assert.equal(validarTema('x').ok, false);
});
test('validarTema reprova tema importado com contraste ruim', () => {
  const r = validarTema({ ...TEMAS[0]!, id: 'ruim', texto: '#3a3b40' });
  assert.equal(r.ok, false);
});

test('validarTema rejeita nome só com espaços', async () => {
  const { validarTema, TEMAS } = await import('../src/shared/temas.ts');
  assert.equal(validarTema({ ...TEMAS[0]!, id: 'novo-tema', nome: '   ' }).ok, false);
});
