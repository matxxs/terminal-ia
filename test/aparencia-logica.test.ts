import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITE_IMPORTACAO, desserializarImportados, escolherTemaAtivo, filtrarTemas, interpretarImportacao,
  normalizarBusca, serializarImportados,
} from '../src/renderer/telas/aparencia-logica.ts';
import { TEMAS } from '../src/shared/temas.ts';
import type { Tema } from '../src/shared/temas.ts';

const grafite = TEMAS.find((t) => t.id === 'grafite')!;
const novo = (extra: Partial<Tema> = {}): Tema => ({ ...grafite, id: 'meu-tema', nome: 'Meu Tema', autor: 'Ana', ...extra });

test('normalizarBusca ignora acento, caixa e espaços das pontas', () => {
  assert.equal(normalizarBusca('  CATPPUCCÍN  '), 'catppuccin');
  assert.equal(normalizarBusca('Gruvbox'), 'gruvbox');
});

test('filtrarTemas por modo', () => {
  const imp = novo({ id: 'imp-claro', escuro: false });
  const todos = [...TEMAS, imp];
  const ids = new Set(['imp-claro']);
  assert.equal(filtrarTemas(todos, ids, 'todos', '').length, 11);
  assert.ok(filtrarTemas(todos, ids, 'escuros', '').every((t) => t.escuro));
  assert.ok(filtrarTemas(todos, ids, 'claros', '').every((t) => !t.escuro));
  assert.equal(filtrarTemas(todos, ids, 'claros', '').length, 4);
  assert.deepEqual(filtrarTemas(todos, ids, 'importados', '').map((t) => t.id), ['imp-claro']);
});

test('filtrarTemas por busca sem acento e sem caixa, combinada com o modo', () => {
  const todos = [...TEMAS, novo({ id: 'cafe', nome: 'Café Escuro' })];
  const ids = new Set<string>();
  assert.deepEqual(filtrarTemas(todos, ids, 'todos', 'CAFE').map((t) => t.id), ['cafe']);
  assert.deepEqual(filtrarTemas(todos, ids, 'todos', 'solarized').map((t) => t.id), ['solarized-light']);
  assert.deepEqual(filtrarTemas(todos, ids, 'escuros', 'light'), []);
  assert.equal(filtrarTemas(todos, ids, 'todos', '   ').length, 11);
});

test('interpretarImportacao aceita tema válido', () => {
  const r = interpretarImportacao(JSON.stringify(novo()), TEMAS);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.tema.id, 'meu-tema');
});

test('interpretarImportacao rejeita JSON inválido, não objeto e arquivo grande', () => {
  const a = interpretarImportacao('{ não é json', TEMAS);
  assert.equal(a.ok, false);
  if (!a.ok) assert.match(a.erros[0]!, /JSON/);
  const b = interpretarImportacao('[1,2]', TEMAS);
  assert.equal(b.ok, false);
  const c = interpretarImportacao(' '.repeat(LIMITE_IMPORTACAO + 1), TEMAS);
  assert.equal(c.ok, false);
  if (!c.ok) assert.match(c.erros[0]!, /64 KB/);
});

test('interpretarImportacao lista todos os campos ausentes', () => {
  const r = interpretarImportacao(JSON.stringify({ id: 'x', nome: 'X', fundo: '#000000' }), TEMAS);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.ok(r.erros.length >= 10, r.erros.join('|'));
    assert.ok(r.erros.some((e) => e.includes('id')));
    assert.ok(r.erros.some((e) => e.includes('autor')));
    assert.ok(r.erros.some((e) => e.includes('acento')));
  }
});

test('interpretarImportacao lista todas as falhas de contraste', () => {
  const r = interpretarImportacao(JSON.stringify(novo({ texto: '#2c2d31', suave: '#2c2d31', verde: '#323338' })), TEMAS);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.ok(r.erros.length >= 3, r.erros.join('|'));
    assert.ok(r.erros.some((e) => e.includes('texto sobre painel')));
    assert.ok(r.erros.some((e) => e.includes('suave sobre painel')));
  }
});

test('interpretarImportacao rejeita id que colide com embutido ou importado, sem sobrescrever', () => {
  const a = interpretarImportacao(JSON.stringify(novo({ id: 'dracula' })), TEMAS);
  assert.equal(a.ok, false);
  if (!a.ok) assert.match(a.erros[0]!, /Já existe/);
  const b = interpretarImportacao(JSON.stringify(novo()), [...TEMAS, novo()]);
  assert.equal(b.ok, false);
});

test('interpretarImportacao rejeita id fora do padrão', () => {
  const r = interpretarImportacao(JSON.stringify(novo({ id: '../x<script>' })), TEMAS);
  assert.equal(r.ok, false);
});

test('escolherTemaAtivo resolve por id e cai para grafite', () => {
  const imp = novo();
  const todos = [...TEMAS, imp];
  assert.equal(escolherTemaAtivo('meu-tema', todos).id, 'meu-tema');
  assert.equal(escolherTemaAtivo('nord', todos).id, 'nord');
  assert.equal(escolherTemaAtivo('sumiu', todos).id, 'grafite');
  assert.equal(escolherTemaAtivo(42, todos).id, 'grafite');
  assert.equal(escolherTemaAtivo(undefined, TEMAS).id, 'grafite');
});

test('serializar e desserializar importados descarta inválidos, repetidos e colisões', () => {
  const bom = novo();
  const dado = serializarImportados([bom]);
  const lista = [...dado, { id: 'x' }, null, 'texto', { ...bom, id: 'grafite' }, { ...bom }, { ...bom, id: 'ruim', texto: '#2c2d31' }];
  const r = desserializarImportados(lista);
  assert.deepEqual(r.temas.map((t) => t.id), ['meu-tema']);
  assert.equal(r.descartados, 6);
  assert.deepEqual(desserializarImportados(undefined), { temas: [], descartados: 0 });
  assert.deepEqual(desserializarImportados('lixo'), { temas: [], descartados: 0 });
  assert.deepEqual(desserializarImportados(JSON.stringify([bom])).temas, [bom]);
});

import { LIMITE_AUTOR, LIMITE_TEMAS_IMPORTADOS, executarRemocao } from '../src/renderer/telas/aparencia-logica.ts';

const falhaNa = (n: number, chamadas: string[]) => async (chave: string): Promise<boolean> => {
  chamadas.push(chave);
  return chamadas.length !== n;
};

test('remoção do tema ativo: primeira gravação falha, nada muda', async () => {
  const c: string[] = [];
  const r = await executarRemocao(true, falhaNa(1, c), []);
  assert.deepEqual(c, ['temas.importados']);
  assert.deepEqual(r, { removido: false, grafiteAplicado: false, temaGravado: false });
});

test('remoção do tema ativo: segunda gravação falha, lista removida e grafite aplicado', async () => {
  const c: string[] = [];
  const r = await executarRemocao(true, falhaNa(2, c), []);
  assert.deepEqual(c, ['temas.importados', 'tema']);
  assert.deepEqual(r, { removido: true, grafiteAplicado: true, temaGravado: false });
});

test('remoção do tema ativo: tudo certo grava lista e depois o tema', async () => {
  const c: string[] = [];
  const r = await executarRemocao(true, falhaNa(99, c), []);
  assert.deepEqual(c, ['temas.importados', 'tema']);
  assert.deepEqual(r, { removido: true, grafiteAplicado: true, temaGravado: true });
});

test('remoção de tema não ativo grava só a lista', async () => {
  const c: string[] = [];
  const r = await executarRemocao(false, falhaNa(99, c), []);
  assert.deepEqual(c, ['temas.importados']);
  assert.deepEqual(r, { removido: true, grafiteAplicado: false, temaGravado: true });
});

test('importação: limite de temas, autor longo, nome só com espaços e vírgula decimal', () => {
  const muitos = Array.from({ length: LIMITE_TEMAS_IMPORTADOS }, (_, i) => novo({ id: `imp-${i}` }));
  const a = interpretarImportacao(JSON.stringify(novo({ id: 'extra' })), [...TEMAS, ...muitos]);
  assert.equal(a.ok, false);
  if (!a.ok) assert.match(a.erros[0]!, /50 temas/);
  const b = interpretarImportacao(JSON.stringify(novo({ autor: 'a'.repeat(LIMITE_AUTOR + 1) })), TEMAS);
  assert.equal(b.ok, false);
  if (!b.ok) assert.ok(b.erros.some((e) => e.includes('"autor"')));
  const c = interpretarImportacao(JSON.stringify(novo({ nome: '   ' })), TEMAS);
  assert.equal(c.ok, false);
  const d = interpretarImportacao(JSON.stringify(novo({ texto: '#2c2d31' })), TEMAS);
  assert.equal(d.ok, false);
  if (!d.ok) assert.ok(d.erros.every((e) => !/\d\.\d/.test(e)), d.erros.join('|'));
});

test('tema armazenado com nome só de espaços é descartado', () => {
  assert.equal(desserializarImportados([{ ...novo(), nome: '  ' }]).descartados, 1);
});
