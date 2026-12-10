import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { modeloClis } from '../src/renderer/telas/boas-vindas-modelo.ts';
import { opcoesNovoTerminal } from '../src/renderer/telas/terminais-logica.ts';
import { detectarClis } from '../src/main/clis.ts';
import { MAX_NOME_TERMINAL, ROTULO_CLI, nomeExibicao, partesTitulo, sanitizarNomeTerminal, tituloExibicao } from '../src/shared/nome-terminal.ts';

test('rótulos das CLIs (nome padrão do terminal e do grupo na barra lateral)', () => {
  assert.deepEqual(ROTULO_CLI, { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', comum: 'Terminal' });
});

test('sanitizarNomeTerminal apara, tira controles e quebras de linha e junta espaços', () => {
  assert.deepEqual(sanitizarNomeTerminal('  revisor de PR  '), { ok: true, nome: 'revisor de PR' });
  assert.deepEqual(sanitizarNomeTerminal('linha 1\r\nlinha 2\tfim'), { ok: true, nome: 'linha 1 linha 2 fim' });
  assert.deepEqual(sanitizarNomeTerminal('\x1b[31mvermelho\x00\x7f'), { ok: true, nome: '[31mvermelho' });
  // controles de direção e espaço invisível não podem inverter nem esconder o nome na tela
  assert.deepEqual(sanitizarNomeTerminal('a\u202eb\u2066c\u200b'), { ok: true, nome: 'abc' });
  assert.deepEqual(sanitizarNomeTerminal('ok\ud83d'), { ok: true, nome: 'ok' }); // meio emoji (colar cortado)
  assert.deepEqual(sanitizarNomeTerminal('👩‍💻 dev'), { ok: true, nome: '👩‍💻 dev' });
});

test('sanitizarNomeTerminal: vazio (ou só espaços e controles) volta ao nome padrão', () => {
  for (const v of ['', '   ', '\n\t\r', '\u200b\x07']) assert.deepEqual(sanitizarNomeTerminal(v), { ok: true, nome: null }, JSON.stringify(v));
});

test('sanitizarNomeTerminal: nome só de caracteres invisíveis volta ao padrão; emoji e acentos continuam', () => {
  for (const v of ['\u200d', '\u200c\u200d', '\u2060', '\u00ad', '\u3164', '\u2800 \u2800', '\ufe0f', '\u0301', '\u200d'.repeat(60)]) {
    assert.deepEqual(sanitizarNomeTerminal(v), { ok: true, nome: null }, JSON.stringify(v));
  }
  for (const v of ['👩‍💻', '❤️', '1️⃣', 'ação', 'ac\u0327a\u0303o', 'é', '漢字', '-']) {
    assert.deepEqual(sanitizarNomeTerminal(v), { ok: true, nome: v }, JSON.stringify(v));
  }
  // gravado por uma versão que aceitava: a tela mostra o nome da CLI
  assert.equal(nomeExibicao({ tipo: 'claude', nome: '\u3164' }), 'Claude Code');
});

test('sanitizarNomeTerminal: até 40 caracteres (contando emoji como um); acima disso recusa', () => {
  assert.equal(MAX_NOME_TERMINAL, 40);
  const q40 = 'x'.repeat(40);
  assert.deepEqual(sanitizarNomeTerminal(q40), { ok: true, nome: q40 });
  assert.deepEqual(sanitizarNomeTerminal('😀'.repeat(40)), { ok: true, nome: '😀'.repeat(40) });
  const r = sanitizarNomeTerminal('x'.repeat(41));
  assert.equal(r.ok, false);
  assert.match(r.ok ? '' : r.erro, /máximo 40 caracteres/);
});

test('sanitizarNomeTerminal recusa o que não é texto (o main valida tudo que vem do renderer)', () => {
  for (const v of [null, undefined, 5, {}, ['a']]) {
    const r = sanitizarNomeTerminal(v);
    assert.equal(r.ok, false, JSON.stringify(v));
  }
});

test('nomeExibicao: o nome personalizado, senão o rótulo da CLI', () => {
  assert.equal(nomeExibicao({ tipo: 'claude', nome: 'revisor' }), 'revisor');
  assert.equal(nomeExibicao({ tipo: 'claude', nome: null }), 'Claude Code');
  assert.equal(nomeExibicao({ tipo: 'comum', nome: null }), 'Terminal');
  assert.equal(tituloExibicao({ titulo: '2 · Gemini CLI', tipo: 'gemini', nome: null }), '2 · Gemini'); // título gravado antes
  assert.equal(nomeExibicao({ tipo: 'codex', nome: '   ' }), 'Codex'); // banco editado à mão
});

test('partesTitulo e tituloExibicao: número do título gravado e nome de exibição', () => {
  const t = { titulo: '3 · Claude Code', tipo: 'claude' as const, nome: null };
  assert.deepEqual(partesTitulo(t), { numero: '3', nome: 'Claude Code' });
  assert.equal(tituloExibicao(t), '3 · Claude Code');
  assert.deepEqual(partesTitulo({ ...t, nome: 'revisor de PR' }), { numero: '3', nome: 'revisor de PR' });
  assert.equal(tituloExibicao({ ...t, nome: 'revisor de PR' }), '3 · revisor de PR');
  // título sem número (não é criado assim hoje): sem inventar número
  assert.deepEqual(partesTitulo({ titulo: 'Meu terminal', tipo: 'comum', nome: null }), { numero: null, nome: 'Meu terminal' });
  assert.equal(tituloExibicao({ titulo: 'Meu terminal', tipo: 'comum', nome: 'x' }), 'x');
});

test('toda tela usa os mesmos nomes de CLI: Início, seletor "Novo terminal" e detecção', () => {
  for (const c of modeloClis([])) assert.equal(c.nome, ROTULO_CLI[c.tipo]);
  for (const o of opcoesNovoTerminal([])) assert.equal(o.nome, ROTULO_CLI[o.tipo]);
  for (const c of detectarClis({ PATH: '' })) assert.equal(c.nome, ROTULO_CLI[c.tipo]);
});

test('nenhum outro arquivo de src escreve o nome de uma CLI à mão', () => {
  const src = new URL('../src/', import.meta.url);
  const arquivos = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => f.replaceAll('\\', '/'));
  assert.ok(arquivos.includes('shared/nome-terminal.ts'));
  const achados = arquivos.filter((f) => f !== 'shared/nome-terminal.ts')
    .filter((f) => /['"`](Claude Code|Codex|Gemini|Gemini CLI|OpenCode|Terminal comum)['"`]/.test(readFileSync(new URL(f, src), 'utf8')));
  assert.deepEqual(achados, []);
});
