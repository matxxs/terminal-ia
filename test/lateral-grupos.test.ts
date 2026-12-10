import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agruparTerminais, chaveGrupo, rotuloGrupo } from '../src/renderer/componentes/lateral-grupos.ts';
import type { TerminalReg } from '../src/main/db.ts';
import type { EstadoTerminal, TipoCli } from '../src/shared/eventos.ts';

const reg = (id: string, tipo: TipoCli, n: number, nome: string | null = null): TerminalReg =>
  ({ id, projetoId: 1, tipo, titulo: `${n} · x`, criadoEm: n, nome });

test('um grupo por CLI com pelo menos um terminal, com a contagem, na ordem fixa das CLIs', () => {
  const g = agruparTerminais([reg('a', 'codex', 1), reg('b', 'claude', 2), reg('c', 'comum', 3), reg('d', 'claude', 4)], () => null);
  assert.deepEqual(g.map((x) => [x.tipo, x.rotulo, x.itens.length]), [
    ['claude', 'Claude Code', 2], ['codex', 'Codex', 1], ['comum', 'Terminal', 1],
  ]);
  assert.deepEqual(agruparTerminais([], () => null), []);
});

test('itens do grupo na ordem de criação, com número, nome de exibição e estado', () => {
  const estados: Record<string, EstadoTerminal> = { a: 'pergunta' };
  const [g] = agruparTerminais([reg('b', 'claude', 5, 'revisor de PR'), reg('a', 'claude', 2)], (id) => estados[id] ?? null);
  assert.deepEqual(g!.itens, [
    { id: 'a', numero: '2', nome: 'Claude Code', estado: 'pergunta' },
    { id: 'b', numero: '5', nome: 'revisor de PR', estado: null },
  ]);
});

test('terminais criados no mesmo instante mantêm a ordem recebida (a do banco)', () => {
  const [g] = agruparTerminais([{ ...reg('x', 'codex', 1), criadoEm: 9 }, { ...reg('y', 'codex', 2), criadoEm: 9 }], () => null);
  assert.deepEqual(g!.itens.map((i) => i.id), ['x', 'y']);
});

test('nome do grupo com a quantidade (leitor de tela e barra recolhida)', () => {
  assert.equal(rotuloGrupo('Claude Code', 2), 'Claude Code, 2 terminais');
  assert.equal(rotuloGrupo('Codex', 1), 'Codex, 1 terminal');
});

test('estado aberto/fechado do grupo é guardado por projeto e CLI', () => {
  assert.notEqual(chaveGrupo(1, 'claude'), chaveGrupo(2, 'claude'));
  assert.notEqual(chaveGrupo(1, 'claude'), chaveGrupo(1, 'codex'));
  assert.equal(chaveGrupo(1, 'claude'), chaveGrupo(1, 'claude'));
});
