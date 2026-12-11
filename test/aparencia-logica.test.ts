import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITE_AUTOR, LIMITE_IMPORTACAO, LIMITE_TEMAS_PESSOAIS, PONTOS, desserializarPessoais, escolherTemaAtivo,
  filtrarTemas, formatarRazao, interpretarImportacao, nivelContraste, normalizarBusca, origemEAutor, razaoDoTexto, textoContraste,
  variaveisDaPrevia,
} from '../src/renderer/telas/aparencia-logica.ts';
import { readFileSync } from 'node:fs';
import { temaXterm } from '../src/renderer/componentes/xterm-tema.ts';
import { derivar } from '../src/renderer/tema-derivado.ts';
import { lerTokenDe } from '../src/renderer/tema.ts';
import { TEMAS, achados, razaoContraste } from '../src/shared/temas.ts';
import type { Tema } from '../src/shared/temas.ts';

const grafite = TEMAS.find((t) => t.id === 'grafite')!;
const novo = (extra: Partial<Tema> = {}): Tema => ({ ...grafite, id: 'meu-tema', nome: 'Meu Tema', autor: 'Ana', ...extra });

test('normalizarBusca ignora acento, caixa e espaços das pontas', () => {
  assert.equal(normalizarBusca('  CATPPUCCÍN  '), 'catppuccin');
  assert.equal(normalizarBusca('Gruvbox'), 'gruvbox');
});

test('filtrarTemas por modo', () => {
  const todos = [...TEMAS, novo({ id: 'imp-claro', escuro: false })];
  assert.equal(filtrarTemas(todos, 'todos', '').length, 14);
  assert.ok(filtrarTemas(todos, 'escuros', '').every((t) => t.escuro));
  assert.deepEqual(filtrarTemas(todos, 'claros', '').map((t) => t.id),
    ['claro', 'solarized-light', 'github-light', 'catppuccin-latte', 'imp-claro']);
});

test('busca por nome e por autor, sem acento e sem caixa, combinada com o modo', () => {
  const todos = [...TEMAS, novo({ id: 'cafe', nome: 'Café Escuro', autor: 'José Antônio' })];
  const ids = (modo: 'todos' | 'escuros' | 'claros', busca: string): string[] => filtrarTemas(todos, modo, busca).map((t) => t.id);
  assert.deepEqual(ids('todos', 'CAFE'), ['cafe']);
  assert.deepEqual(ids('todos', 'antonio'), ['cafe']);
  assert.deepEqual(ids('todos', 'schoonover'), ['solarized-dark', 'solarized-light']); // autor
  assert.deepEqual(ids('claros', 'ethan'), ['solarized-light']);
  assert.deepEqual(ids('todos', 'catppuccin'), ['catppuccin-mocha', 'catppuccin-latte']);
  assert.deepEqual(ids('escuros', 'light'), []);
  assert.equal(ids('todos', '   ').length, 14);
});

test('nível do contraste: AAA a partir de 7, AA a partir de 4,5', () => {
  assert.equal(nivelContraste(21), 'AAA');
  assert.equal(nivelContraste(7), 'AAA');
  assert.equal(nivelContraste(6.99), 'AA');
  assert.equal(nivelContraste(4.5), 'AA');
  assert.equal(nivelContraste(4.49), 'baixo');
});

test('razão com uma casa e vírgula, sem arredondar para cima (6,99 não vira 7,0 ao lado de AA)', () => {
  assert.equal(formatarRazao(7), '7,0:1');
  assert.equal(formatarRazao(6.99), '6,9:1');
  assert.equal(formatarRazao(4.499), '4,4:1');
  assert.equal(formatarRazao(12.39), '12,3:1');
  assert.equal(formatarRazao(21), '21,0:1');
});

test('contraste do cartão: a menor razão do texto nas três superfícies, a mesma regra de achados', () => {
  for (const t of TEMAS) {
    const menor = Math.min(...[t.fundo, t.painel, t.principal].map((s) => razaoContraste(t.texto, s)));
    assert.equal(razaoDoTexto(t), menor, t.id);
    assert.equal(textoContraste(t), `Contraste do texto ${formatarRazao(menor)} · ${nivelContraste(menor)}`, t.id);
    assert.doesNotMatch(textoContraste(t), /baixo/, t.id);
  }
  assert.equal(textoContraste(novo({ texto: '#000000' })), 'Contraste do texto 1,2:1 · baixo');
});

test('prévia do cartão: superfícies na ordem do desenho', () => {
  const v = variaveisDaPrevia(grafite);
  assert.deepEqual([v['--t-lateral'], v['--t-previa-corpo'], v['--t-previa-terminal']], [grafite.painel, grafite.principal, grafite.fundo]);
  const claro = TEMAS.find((t) => t.id === 'claro')!;
  const c = variaveisDaPrevia(claro);
  assert.deepEqual([c['--t-lateral'], c['--t-previa-corpo'], c['--t-previa-terminal']], [claro.fundo, claro.painel, claro.principal]);
});

// No terminal deste tema, o magenta calculado não teria contraste e é clareado: o cartão tem de mostrar o clareado.
const limite = novo({ vermelho: '#e05c5c', acentoTexto: '#3c96ff', fundo: '#1e1f23', painel: '#1e1f23', principal: '#1e1f23' });

test('os 6 pontos: o acento e as cores que o terminal usa de fato, cada uma no seu lugar', () => {
  assert.deepEqual(PONTOS, ['acento', 'verde', 'vermelho', 'amarelo', 'azul', 'magenta']); // ordem do desenho
  assert.deepEqual(achados(limite), []);
  for (const t of [...TEMAS, limite]) {
    const v = variaveisDaPrevia(t);
    const x = temaXterm(lerTokenDe(t), !t.escuro);
    assert.deepEqual(PONTOS.map((c) => v[`--t-ponto-${c}`]), [t.acento, x.green, x.red, x.yellow, x.blue, x.magenta], t.id);
    assert.deepEqual([x.green, x.red, x.yellow], [t.verde, t.vermelho, t.amarelo], t.id);
  }
  assert.notEqual(variaveisDaPrevia(limite)['--t-ponto-magenta'], derivar(limite)['--magenta']); // clareado
  const css = readFileSync(new URL('../src/renderer/app.css', import.meta.url), 'utf8');
  for (const c of PONTOS) assert.ok(css.includes(`.ap-ponto-${c} { background: var(--t-ponto-${c}); }`), c);
  assert.deepEqual(['ok', 'erro'].map((l) => new RegExp(`\\n\\.pv-linha-${l} \\{ color: var\\((--[\\w-]+)\\)`).exec(css)?.[1]), ['--t-ponto-verde', '--t-ponto-vermelho']);
});

test('a prévia só define variáveis --t-*: pintar um cartão nunca muda o app', () => {
  for (const k of Object.keys(variaveisDaPrevia(grafite))) assert.match(k, /^--t-[a-zA-Z-]+$/);
  const css = readFileSync(new URL('../src/renderer/app.css', import.meta.url), 'utf8');
  const usadas = new Set([...css.matchAll(/var\((--t-[\w-]+)/g)].map((m) => m[1]!));
  assert.deepEqual([...usadas].filter((k) => !(k in variaveisDaPrevia(grafite))), []); // e define todas as que o CSS usa
});

test('linha do autor: origem e autor; sem autor, nada de "por" solto', () => {
  assert.equal(origemEAutor('Ana'), 'por Ana · ');
  assert.equal(origemEAutor('Ana', 'Importado'), 'Importado · por Ana · ');
  for (const vazio of ['', '   ', '\u200b']) {
    assert.equal(origemEAutor(vazio), '');
    assert.equal(origemEAutor(vazio, 'Importado'), 'Importado · ');
  }
});

test('importar: nome só com caracteres invisíveis é recusado; o que já estava salvo continua', () => {
  const r = interpretarImportacao(JSON.stringify(novo({ nome: '\u200b\u3164' })), TEMAS);
  assert.ok(!r.ok && /"nome"/.test(r.erros[0]!));
  assert.equal(desserializarPessoais([novo({ nome: '\u200b' })]).temas.length, 1); // abrir o app não apaga tema de ninguém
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

test('arquivo importado não se declara criado pelo usuário', () => {
  const r = interpretarImportacao(JSON.stringify({ ...novo(), proprio: true }), TEMAS);
  assert.ok(r.ok && !('proprio' in r.tema));
});

test('interpretarImportacao rejeita id fora do padrão', () => {
  const r = interpretarImportacao(JSON.stringify(novo({ id: '../x<script>' })), TEMAS);
  assert.equal(r.ok, false);
});

test('escolherTemaAtivo resolve por id e cai para o Clássico', () => {
  const imp = novo();
  const todos = [...TEMAS, imp];
  assert.equal(escolherTemaAtivo('meu-tema', todos).id, 'meu-tema');
  assert.equal(escolherTemaAtivo('nord', todos).id, 'nord');
  assert.equal(escolherTemaAtivo('grafite', todos).id, 'grafite'); // quem escolheu o Grafite continua com ele
  assert.equal(escolherTemaAtivo('sumiu', todos).id, 'classico');
  assert.equal(escolherTemaAtivo(42, todos).id, 'classico');
  assert.equal(escolherTemaAtivo(undefined, TEMAS).id, 'classico');
});

test('lista salva: descarta inválidos e repetidos, mantém a marca de tema próprio', () => {
  const bom = novo();
  const meu = { ...novo({ id: 'feito-aqui' }), proprio: true };
  const r = desserializarPessoais([bom, meu, { id: 'x' }, null, 'texto', { ...bom }, { ...bom, id: 'ruim', texto: '#2c2d31' }]);
  assert.deepEqual(r.temas, [bom, meu]);
  assert.equal(r.descartados, 5);
  assert.equal(r.renomeados.size, 0);
  for (const v of [undefined, null, 'lixo', 3, {}]) assert.deepEqual(desserializarPessoais(v).temas, []);
  assert.deepEqual(desserializarPessoais(JSON.stringify([bom])).temas, [bom]);
  assert.deepEqual(desserializarPessoais([{ ...bom, proprio: 'sim' }]).temas, [bom]); // só true marca
});

test('importado antes com o id de um tema que agora vem no app: fica, com outro id', () => {
  // Quem importou um "solarized-dark" na versão de 10 temas não pode perdê-lo na de 12.
  const r = desserializarPessoais([novo({ id: 'solarized-dark', nome: 'Meu Solarized' }), novo({ id: 'solarized-dark-2' })]);
  assert.equal(r.descartados, 0);
  assert.deepEqual(r.temas.map((t) => [t.id, t.nome]), [['solarized-dark-3', 'Meu Solarized'], ['solarized-dark-2', 'Meu Tema']]);
  assert.deepEqual([...r.renomeados], [['solarized-dark', 'solarized-dark-3']]);
});

test('importação: limite de temas, autor longo, nome só com espaços e vírgula decimal', () => {
  const muitos = Array.from({ length: LIMITE_TEMAS_PESSOAIS }, (_, i) => novo({ id: `imp-${i}` }));
  const a = interpretarImportacao(JSON.stringify(novo({ id: 'extra' })), [...TEMAS, ...muitos]);
  assert.equal(a.ok, false);
  if (!a.ok) assert.match(a.erros[0]!, /50 temas importados ou criados/);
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
  assert.equal(desserializarPessoais([{ ...novo(), nome: '  ' }]).descartados, 1);
});
