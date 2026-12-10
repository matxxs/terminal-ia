import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GRUPOS_CORES, avaliar, gerarId, mudarCor, normalizarHex, rascunhoDe, rascunhoMudou, temaDoRascunho, trocarBase,
} from '../src/renderer/telas/editor-tema-logica.ts';
import { interpretarImportacao } from '../src/renderer/telas/aparencia-logica.ts';
import { CORES_TEMA, TEMAS, falhasContraste, razaoContraste } from '../src/shared/temas.ts';

const grafite = TEMAS[0]!;
const nord = TEMAS.find((t) => t.id === 'nord')!;

test('o editor mostra as 13 cores, uma vez cada, com nomes compreensíveis e distintos', () => {
  const cores = GRUPOS_CORES.flatMap((g) => g.cores);
  assert.deepEqual(cores.map((c) => c.cor).sort(), [...CORES_TEMA].sort());
  assert.equal(new Set(cores.map((c) => c.rotulo)).size, 13);
  assert.ok(cores.some((c) => c.cor === 'texto' && c.rotulo === 'Texto'));
  assert.ok(cores.some((c) => c.cor === 'fundo' && c.rotulo === 'Fundo do terminal'));
  assert.deepEqual(GRUPOS_CORES.map((g) => g.titulo), ['Superfícies', 'Texto', 'Destaque', 'Cores do terminal']);
  for (const c of cores) assert.doesNotMatch(c.rotulo, /[a-z][A-Z]/, c.rotulo); // nada de nome de campo
});

test('normalizarHex aceita com ou sem #, maiúsculas e espaços; recusa o resto', () => {
  assert.equal(normalizarHex('#1E1F23'), '#1e1f23');
  assert.equal(normalizarHex(' 1e1f23 '), '#1e1f23');
  for (const ruim of ['', '#', '#12345', '#1234567', 'azul', '#12345g', '##123456', '#abc']) assert.equal(normalizarHex(ruim), null, ruim);
});

test('rascunho começa igual ao tema de base e sem nome', () => {
  const r = rascunhoDe(nord);
  assert.equal(r.nome, '');
  assert.equal(r.escuro, true);
  for (const c of CORES_TEMA) assert.equal(r.cores[c], nord[c]);
  assert.equal(rascunhoMudou(r, nord), false);
  assert.equal(rascunhoDe(nord, nord.nome).nome, 'Nord');
});

test('mudanças não salvas: nome, modo, cor ou cor pela metade; voltar ao valor de antes não conta', () => {
  const r = rascunhoDe(nord);
  assert.equal(rascunhoMudou({ ...r, nome: 'Meu' }, nord), true);
  assert.equal(rascunhoMudou({ ...r, nome: '   ' }, nord), false);
  assert.equal(rascunhoMudou({ ...r, escuro: false }, nord), true);
  const cor = mudarCor(r, 'texto', '#FFFFFF');
  assert.equal(cor.cores.texto, '#ffffff');
  assert.equal(rascunhoMudou(cor, nord), true);
  assert.equal(rascunhoMudou(mudarCor(cor, 'texto', nord.texto), nord), false);
  assert.equal(rascunhoMudou(mudarCor(r, 'texto', '#ff'), nord), true);
  // Editando um tema próprio, o nome de partida é o dele.
  assert.equal(rascunhoMudou(rascunhoDe(nord, 'Nord'), nord, 'Nord'), false);
  assert.equal(rascunhoMudou(rascunhoDe(nord, 'Nord 2'), nord, 'Nord'), true);
});

test('cor fora do formato: a última válida continua valendo e o campo fica pendente', () => {
  const r = mudarCor(rascunhoDe(nord), 'acento', 'azul');
  assert.equal(r.cores.acento, nord.acento);
  assert.deepEqual(r.invalidas, ['acento']);
  assert.deepEqual(mudarCor(r, 'acento', '#zz').invalidas, ['acento']); // não repete
  assert.deepEqual(mudarCor(r, 'acento', '#88c0d0').invalidas, []);
});

test('trocar a base leva as cores e o modo e mantém o nome', () => {
  const claro = TEMAS[1]!;
  const r = trocarBase({ ...mudarCor(rascunhoDe(nord), 'texto', '#12'), nome: 'Meu' }, claro);
  assert.equal(r.nome, 'Meu');
  assert.equal(r.escuro, false);
  assert.equal(r.cores.fundo, claro.fundo);
  assert.deepEqual(r.invalidas, []);
});

test('avaliar: diz o que falta para salvar, numa frase', () => {
  const r = rascunhoDe(grafite);
  assert.equal(avaliar(r).motivo, 'Para salvar, falta dar um nome ao tema.');
  const ok = { ...r, nome: 'Meu' };
  assert.equal(avaliar(ok).motivo, null);
  assert.deepEqual(avaliar(ok).falhas, []);
  assert.equal(avaliar(mudarCor(ok, 'texto', '#1')).motivo, 'Para salvar, falta corrigir 1 cor fora do formato #rrggbb.');
  assert.equal(avaliar(mudarCor(ok, 'sobreAcento', grafite.acento)).motivo, 'Para salvar, falta acertar o contraste de 1 cor (Texto sobre o destaque).');
  const tudo = mudarCor(mudarCor(mudarCor(mudarCor(r, 'texto', '#333333'), 'suave', '#333333'), 'verde', 'x'), 'amarelo', 'x');
  assert.equal(avaliar(tudo).motivo,
    'Para salvar, falta dar um nome ao tema, corrigir 2 cores fora do formato #rrggbb e acertar o contraste de 2 cores (Texto, Texto secundário).');
  const muitas = mudarCor(mudarCor(tudo, 'verde', '#333333'), 'amarelo', '#333333');
  assert.equal(avaliar({ ...muitas, nome: 'Meu' }).motivo, // só as 3 primeiras: a lista completa está ao lado
    'Para salvar, falta acertar o contraste de 4 cores (Texto, Texto secundário, Verde…).');
});

test('avaliar: uma linha por cor com contraste baixo, em português, com a razão e o mínimo', () => {
  const r = mudarCor({ ...rascunhoDe(grafite), nome: 'Meu' }, 'texto', '#808080');
  const [f, ...resto] = avaliar(r).falhas;
  assert.equal(resto.length, 0);
  assert.equal(f!.cor, 'texto');
  assert.equal(f!.rotulo, 'Texto');
  assert.equal(f!.detalhe, '4,1:1 no fundo do terminal, 3,4:1 nos cartões e 3,1:1 no fundo da tela; o mínimo é 4,5:1');
  const borda = avaliar(mudarCor(r, 'bordaCampo', grafite.painel)).falhas.find((x) => x.cor === 'bordaCampo')!;
  assert.match(borda.detalhe, /^1,0:1 nos cartões e 1,\d:1 no fundo da tela; o mínimo é 3:1$/);
  const sobre = avaliar(mudarCor(r, 'sobreAcento', grafite.acento)).falhas.find((x) => x.cor === 'sobreAcento')!;
  assert.equal(sobre.detalhe, '1,0:1 na cor de destaque; o mínimo é 4,5:1');
});

test('menor razão de cada cor de texto, para mostrar ao lado do campo', () => {
  const { razoes } = avaliar(rascunhoDe(grafite));
  assert.deepEqual(Object.keys(razoes).sort(), ['acentoTexto', 'amarelo', 'bordaCampo', 'sobreAcento', 'suave', 'texto', 'verde', 'vermelho']);
  assert.ok(Math.abs(razoes.texto! - Math.min(...[grafite.fundo, grafite.painel, grafite.principal].map((x) => razaoContraste(grafite.texto, x)))) < 1e-9);
});

test('id gerado do nome: minúsculas, sem acento, de 2 a 32 caracteres e nunca repetido', () => {
  const usados = new Set(TEMAS.map((t) => t.id));
  assert.equal(gerarId('Céu de Brasília', usados), 'ceu-de-brasilia');
  assert.equal(gerarId('  -- Olá,  mundo! -- ', usados), 'ola-mundo');
  assert.equal(gerarId('Nord', usados), 'nord-2');
  assert.equal(gerarId('Nord', new Set([...usados, 'nord-2'])), 'nord-3');
  assert.equal(gerarId('X', usados), 'tema-x');
  assert.equal(gerarId('日本', usados), 'tema');
  assert.equal(gerarId('日本', new Set(['tema'])), 'tema-2');
  const longo = gerarId('a'.repeat(40), usados);
  assert.equal(longo.length, 32);
  assert.equal(gerarId('a'.repeat(40), new Set([longo])), 'a'.repeat(30) + '-2');
  for (const n of ['Nord', 'X', '日本', 'a'.repeat(40), `${'a'.repeat(31)} b`]) assert.match(gerarId(n, usados), /^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$/, n);
});

test('só vira tema o que passa na validação da importação', () => {
  const r = { ...rascunhoDe(grafite), nome: '  Meu   tema ' };
  const ok = temaDoRascunho(r, 'meu-tema', 'Ana Souza');
  assert.ok(ok.ok);
  assert.deepEqual([ok.tema.id, ok.tema.nome, ok.tema.autor, ok.tema.proprio], ['meu-tema', 'Meu tema', 'Ana Souza', true]);
  assert.equal(interpretarImportacao(JSON.stringify(ok.tema), TEMAS).ok, true);
  assert.equal(temaDoRascunho({ ...r, nome: ' ' }, 'meu-tema', 'Ana').ok, false);
  assert.equal(temaDoRascunho(mudarCor(r, 'texto', '#333333'), 'meu-tema', 'Ana').ok, false);
  assert.equal(temaDoRascunho(mudarCor(r, 'texto', 'x'), 'meu-tema', 'Ana').ok, false); // cor pela metade não salva a anterior
  const semNome = temaDoRascunho(r, 'meu-tema', '');
  assert.ok(semNome.ok && semNome.tema.autor === 'Você');
});

test('motivo vazio e tema aceito andam juntos para qualquer cor trocada', () => {
  const base = { ...rascunhoDe(grafite), nome: 'Meu' };
  for (const cor of CORES_TEMA) {
    for (const hex of ['#000000', '#808080', '#ffffff', 'x']) {
      const r = mudarCor(base, cor, hex);
      assert.equal(avaliar(r).motivo === null, temaDoRascunho(r, 'meu', 'Ana').ok, `${cor} ${hex}`);
    }
  }
  assert.equal(falhasContraste(grafite).length, 0);
});
