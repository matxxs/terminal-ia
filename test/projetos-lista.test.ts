import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decidirAbertura, mesclarProjeto, trocarProjeto } from '../src/renderer/projetos-lista.ts';

const p = (id: number, nome: string, ultimoUso = 0) => ({ id, caminho: 'C:/' + nome, nome, ultimoUso });

test('id existente é substituído e vai para o início', () => {
  const r = mesclarProjeto([p(1, 'a'), p(2, 'b'), p(3, 'c')], p(2, 'b', 9));
  assert.deepEqual(r.map((x) => x.id), [2, 1, 3]);
  assert.equal(r[0]!.ultimoUso, 9);
});
test('id novo é inserido no início', () => {
  const r = mesclarProjeto([p(1, 'a')], p(5, 'e'));
  assert.deepEqual(r.map((x) => x.id), [5, 1]);
});

test('decidirAbertura: sucesso abre, diálogo cancelado não faz nada', () => {
  assert.deepEqual(decidirAbertura({ ok: true, dados: p(2, 'b') }, null), { acao: 'abrir', projeto: p(2, 'b') });
  assert.deepEqual(decidirAbertura({ ok: true, dados: null }, null), { acao: 'nada' });
});

test('decidirAbertura: pasta inexistente de um recente remove dos recentes e avisa com o caminho', () => {
  const d = decidirAbertura({ ok: false, erro: 'A pasta não existe.', codigo: 'inexistente' }, p(7, 'sumiu'));
  assert.deepEqual(d, { acao: 'remover', id: 7, aviso: 'A pasta C:/sumiu não existe mais e foi removida dos recentes.' });
});

test('decidirAbertura: outros erros (ou pasta inexistente sem recente) só avisam', () => {
  assert.deepEqual(decidirAbertura({ ok: false, erro: 'Caminho inválido.' }, p(7, 'x')), { acao: 'avisar', aviso: 'Caminho inválido.' });
  // pasta solta que não existe: não há recente a remover
  assert.deepEqual(decidirAbertura({ ok: false, erro: 'A pasta escolhida não existe ou não é uma pasta.', codigo: 'inexistente' }, null),
    { acao: 'avisar', aviso: 'A pasta escolhida não existe ou não é uma pasta.' });
});

test('trocar de projeto pergunta antes; se a pessoa fica na tela, o projeto aberto não muda', async () => {
  const passos: string[] = [];
  const trocar = (x: { id: number }): void => { passos.push(`trocou ${x.id}`); };
  assert.equal(await trocarProjeto(p(2, 'b'), async () => { passos.push('perguntou'); return false; }, trocar), false);
  assert.deepEqual(passos, ['perguntou']);
  assert.equal(await trocarProjeto(p(2, 'b'), async () => { passos.push('perguntou'); return true; }, trocar), true);
  assert.deepEqual(passos, ['perguntou', 'perguntou', 'trocou 2']);
});

test('app.ts só muda o projeto aberto por trocarProjeto (fora a abertura pelo Início, que não tem o que perder)', () => {
  const app = readFileSync(new URL('../src/renderer/app.ts', import.meta.url), 'utf8');
  // O projeto aberto é o do lado em uso (lados-logica.ts). Trocar de lado não passa por aqui: é dentro da tela de terminais,
  // que não tem o que perder.
  const trocas = [...app.matchAll(/^.*(?:\bativo = (?!null|projetos\[0\]|\(\))|[^.]\bescolher\().*$/gm)].map((m) => m[0].trim());
  assert.deepEqual(trocas, ['const nova = escolher(lados.vista(), p.id);', 'lados.mudar(escolher(lados.vista(), p.id));']);
  assert.equal(app.match(/trocarProjeto\([^)]*podeSair, trocar\)/g)?.length, 2); // barra lateral e "Abrir pasta…"
});
