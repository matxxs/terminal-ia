import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CORES_TEMA, TEMAS, razaoContraste, validarTema, achados, falhasContraste } from '../src/shared/temas.ts';

test('razaoContraste conhecida', () => {
  assert.ok(Math.abs(razaoContraste('#000000', '#ffffff') - 21) < 0.01);
  assert.ok(Math.abs(razaoContraste('#777777', '#ffffff') - 4.48) < 0.05);
});
test('os 12 temas do desenho, na ordem dele, com autor e modo', () => {
  assert.deepEqual(TEMAS.map((t) => `${t.nome} | ${t.escuro ? 'Escuro' : 'Claro'} | ${t.autor}`), [
    'Grafite | Escuro | Padrão do app', 'Claro | Claro | Padrão do app', 'Dracula | Escuro | Zeno Rocha',
    'Nord | Escuro | Arctic Ice Studio', 'Tokyo Night | Escuro | enkia', 'Catppuccin Mocha | Escuro | Catppuccin',
    'One Dark | Escuro | Atom', 'Gruvbox Dark | Escuro | Pavel Pertsev', 'Solarized Dark | Escuro | Ethan Schoonover',
    'Solarized Light | Claro | Ethan Schoonover', 'GitHub Light | Claro | GitHub Primer', 'Catppuccin Latte | Claro | Catppuccin',
  ]);
  assert.equal(new Set(TEMAS.map((t) => t.id)).size, 12);
  assert.equal(TEMAS[0]!.id, 'grafite');
  for (const t of TEMAS) assert.equal(validarTema(t).ok, true, t.id);
});
test('falhasContraste traz os dados que achados escreve em texto', () => {
  assert.equal(CORES_TEMA.length, 13);
  assert.deepEqual(falhasContraste(TEMAS[0]!), []);
  const ruim = { ...TEMAS[0]!, sobreAcento: TEMAS[0]!.acento };
  assert.deepEqual(falhasContraste(ruim), [{ cor: 'sobreAcento', sobre: 'acento', razao: 1, minimo: 4.5 }]);
  assert.deepEqual(achados(ruim), ['sobreAcento sobre acento: 1.00 (mínimo 4.5)']);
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

test('achados confere texto, suave, acentoTexto e as cores de status também sobre o fundo', () => {
  // Fundo claro o bastante para o texto claro falhar nele, mas painel e principal continuam escuros.
  const t = { ...TEMAS[0]!, fundo: '#b0b3ba' };
  const a = achados(t);
  for (const k of ['texto', 'suave', 'acentoTexto', 'verde', 'amarelo', 'vermelho']) {
    assert.ok(a.some((x) => x.startsWith(`${k} sobre fundo:`)), `${k}: ${a.join('; ')}`);
  }
  assert.equal(a.some((x) => / sobre (painel|principal):/.test(x)), false);
});

test('Claro: amarelo ajustado passa sobre fundo, painel e principal', () => {
  const claro = TEMAS.find((x) => x.id === 'claro')!;
  for (const k of ['fundo', 'painel', 'principal'] as const) {
    assert.ok(razaoContraste(claro.amarelo, claro[k]) >= 4.5, `${k} ${razaoContraste(claro.amarelo, claro[k]).toFixed(2)}`);
  }
});

test('JSON de exemplo do checklist: o válido passa na regra de contraste, o inválido não', () => {
  const md = readFileSync(new URL('../docs/superpowers/etapa-a-checklist.md', import.meta.url), 'utf8');
  const bloco = /```json\s*([\s\S]*?)```/.exec(md);
  assert.ok(bloco, 'bloco json no checklist');
  const valido = JSON.parse(bloco[1]!) as Record<string, unknown>;
  const r = validarTema(valido);
  assert.equal(r.ok, true, r.ok ? '' : r.erro);
  const invalido = validarTema({ ...valido, id: 'baixo-contraste', texto: '#33343a', suave: '#34353b' });
  assert.equal(invalido.ok, false);
});

test('validarTema rejeita nome só com espaços', async () => {
  const { validarTema, TEMAS } = await import('../src/shared/temas.ts');
  assert.equal(validarTema({ ...TEMAS[0]!, id: 'novo-tema', nome: '   ' }).ok, false);
});
