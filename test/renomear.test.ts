import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Banco } from '../src/main/db.ts';
import { tratarRenomear } from '../src/main/renomear-terminal.ts';
import type { TipoCli } from '../src/shared/eventos.ts';
import { ROTULO_CLI } from '../src/shared/nome-terminal.ts';
import { criarGravacao } from '../src/renderer/componentes/gravacao.ts';

function comTerminal(tipo: TipoCli = 'codex'): { b: Banco; nome: () => string | null } {
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 't1', projetoId: p.id, tipo, titulo: `1 · ${ROTULO_CLI[tipo]}` }, 7);
  b.renomearTerminal('t1', 'antes');
  return { b, nome: () => b.listarTerminais(p.id)[0]!.nome };
}

test('terminal:renomear limpa o nome, grava e devolve o registro; vazio ou invisível volta ao padrão', () => {
  const { b, nome } = comTerminal();
  const r = tratarRenomear(b, 't1', '  revisor\n de PR\x1b ');
  assert.equal(r.ok && r.dados.nome, 'revisor de PR');
  assert.equal(r.ok && r.dados.titulo, '1 · Codex'); // o número não muda
  assert.equal(nome(), 'revisor de PR');
  for (const v of ['', '   ', '\u200d']) {
    b.renomearTerminal('t1', 'antes');
    const x = tratarRenomear(b, 't1', v);
    assert.equal(x.ok && x.dados.nome, null, JSON.stringify(v));
    assert.equal(nome(), null);
  }
});

test('terminal:renomear recusa id e nome inválidos sem tocar no banco', () => {
  const { b, nome } = comTerminal();
  for (const id of [undefined, null, 7, '', {}, ['t1']]) assert.deepEqual(tratarRenomear(b, id, 'x'), { ok: false, erro: 'Terminal inválido.' });
  for (const n of [undefined, null, 5, {}, ['x']]) assert.deepEqual(tratarRenomear(b, 't1', n), { ok: false, erro: 'Nome inválido.' });
  assert.deepEqual(tratarRenomear(b, 't1', 'x'.repeat(41)), { ok: false, erro: 'O nome pode ter no máximo 40 caracteres.' });
  assert.deepEqual(tratarRenomear(b, 'nao-existe', 'x'), { ok: false, erro: 'Terminal não encontrado.' });
  assert.equal(nome(), 'antes');
});

test('terminal:renomear recusa o Claude, com qualquer nome, e explica; as outras CLIs continuam', () => {
  const { b, nome } = comTerminal('claude');
  for (const n of ['revisor', '', 'x'.repeat(41), undefined]) {
    assert.deepEqual(tratarRenomear(b, 't1', n), { ok: false, erro: 'O nome do terminal do Claude Code vem da própria conversa e não pode ser digitado.' });
  }
  assert.equal(nome(), 'antes');
  for (const tipo of ['codex', 'gemini', 'opencode', 'comum'] as const) {
    const c = comTerminal(tipo);
    assert.equal(tratarRenomear(c.b, 't1', 'revisor').ok, true, tipo);
    assert.equal(c.nome(), 'revisor');
  }
});

test('gravação terminada antes de o modal fechar: devolve o valor', async () => {
  const g = criarGravacao<string>();
  await g.gravar(async () => 'novo');
  assert.deepEqual(await g.resultado(Promise.resolve()), { valor: 'novo', fechouAntes: false });
});

test('Esc com a gravação em andamento: espera o resultado e avisa que o modal fechou antes', async () => {
  const g = criarGravacao<string>();
  let terminar!: (v: string) => void;
  const acao = g.gravar(() => new Promise((r) => { terminar = r; }));
  let saiu = false;
  const resultado = g.resultado(Promise.resolve()).finally(() => { saiu = true; });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(saiu, false);
  terminar('novo');
  await acao;
  assert.deepEqual(await resultado, { valor: 'novo', fechouAntes: true });
});

test('desistir sem gravar ou gravação que falha: sem resultado, e a falha chega a quem chamou', async () => {
  assert.equal(await criarGravacao<string>().resultado(Promise.resolve()), null);
  const g = criarGravacao<string>();
  let falhar!: (e: Error) => void;
  const acao = g.gravar(() => new Promise((_r, j) => { falhar = j; }));
  const resultado = g.resultado(Promise.resolve());
  falhar(new Error('sem disco'));
  await assert.rejects(acao, /sem disco/);
  assert.equal(await resultado, null);
});
