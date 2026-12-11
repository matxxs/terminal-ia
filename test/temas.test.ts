import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AZUL_MAGENTA, CORES_TEMA, ID_PADRAO, TEMA_PADRAO, TEMAS, razaoContraste, validarTema, achados, falhasContraste,
} from '../src/shared/temas.ts';
import { ID_PADRAO as ID_PADRAO_TELA } from '../src/renderer/telas/aparencia-logica.ts';

test('razaoContraste conhecida', () => {
  assert.ok(Math.abs(razaoContraste('#000000', '#ffffff') - 21) < 0.01);
  assert.ok(Math.abs(razaoContraste('#777777', '#ffffff') - 4.48) < 0.05);
});
test('os 13 temas: o Clássico primeiro e depois os 12 do desenho, na ordem dele, com autor e modo', () => {
  assert.deepEqual(TEMAS.map((t) => `${t.nome} | ${t.escuro ? 'Escuro' : 'Claro'} | ${t.autor}`), [
    'Clássico | Escuro | Cores do Terminal IA 0.1',
    'Grafite | Escuro | Feito para o Terminal IA', 'Claro | Claro | Feito para o Terminal IA', 'Dracula | Escuro | Zeno Rocha',
    'Nord | Escuro | Arctic Ice Studio', 'Tokyo Night | Escuro | enkia', 'Catppuccin Mocha | Escuro | Catppuccin',
    'One Dark | Escuro | Atom', 'Gruvbox Dark | Escuro | Pavel Pertsev', 'Solarized Dark | Escuro | Ethan Schoonover',
    'Solarized Light | Claro | Ethan Schoonover', 'GitHub Light | Claro | GitHub Primer', 'Catppuccin Latte | Claro | Catppuccin',
  ]);
  assert.equal(new Set(TEMAS.map((t) => t.id)).size, 13);
  assert.equal(TEMAS[0]!.id, 'classico');
  for (const t of TEMAS) assert.equal(validarTema(t).ok, true, t.id);
  assert.deepEqual(Object.keys(AZUL_MAGENTA).sort(), TEMAS.map((t) => t.id).sort());
});
test('Clássico: as cores do Terminal IA 0.1; só a borda dos campos clareou (mesma matiz e saturação) até 3:1', () => {
  const c = TEMAS.find((t) => t.id === 'classico')!;
  assert.deepEqual(Object.fromEntries(CORES_TEMA.map((k) => [k, c[k]])), {
    fundo: '#0e1015', painel: '#151821', principal: '#1c202b', borda: '#262b38',
    bordaCampo: '#5d6a8a', // era #343b4d (1,46:1 sobre o principal)
    texto: '#dfe3ec', suave: '#8b93a7', acento: '#6ea8fe', acentoTexto: '#6ea8fe', sobreAcento: '#08121f',
    verde: '#4ade80', amarelo: '#fbbf24', vermelho: '#f87171',
  });
  assert.deepEqual(AZUL_MAGENTA.classico, ['#6ea8fe', '#c084fc']);
  assert.ok(razaoContraste('#343b4d', c.principal) < 3); // por isso a borda dos campos mudou
  assert.ok(razaoContraste(c.bordaCampo, c.principal) >= 3 && razaoContraste(c.bordaCampo, c.painel) >= 3);
});
test('o tema padrão (primeira abertura, tokens.css e fundo da janela) é o Clássico', () => {
  assert.equal(ID_PADRAO, 'classico');
  assert.equal(ID_PADRAO_TELA, ID_PADRAO);
  assert.equal(TEMA_PADRAO, TEMAS[0]);
  assert.equal(TEMA_PADRAO.id, ID_PADRAO);
  const main = readFileSync(new URL('../src/main/main.ts', import.meta.url), 'utf8');
  assert.match(main, /backgroundColor: TEMA_PADRAO\.fundo\b/);
  assert.doesNotMatch(main, /backgroundColor: '#/);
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
