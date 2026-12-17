import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TerminalReg } from '../src/main/db.ts';
import { modeloAbas, rotuloDaAba, type Retomada } from '../src/renderer/telas/abas-logica.ts';

const reg = (id: string, n: number, nome: string | null): TerminalReg => ({ id, projetoId: 1, tipo: 'claude', titulo: `${n} · Claude Code`, criadoEm: n, nome, conta: null });

test('rótulo da aba: pausada, retomando ou sem a conversa de volta, no lugar do status', () => {
  const retomadas: Record<string, Retomada> = { a: 'pausada', b: 'retomando', c: 'falhou' };
  const abas = modeloAbas([reg('a', 1, 'Login'), reg('b', 2, 'Testes'), reg('c', 3, 'Docs'), reg('d', 4, 'Notas')], () => 'ocioso', (id) => retomadas[id] ?? null);
  assert.deepEqual(abas.map((a) => a.retomada), ['pausada', 'retomando', 'falhou', null]);
  assert.deepEqual(abas.map(rotuloDaAba), [
    'Claude Code - Login, pausada, retoma ao abrir', 'Claude Code - Testes, retomando a conversa',
    'Claude Code - Docs, não deu para retomar', 'Claude Code - Notas, Aguardando',
  ]);
});

test('sem quem diga a retomada (o medidor de CPU), nenhuma aba está pausada', () => {
  assert.deepEqual(modeloAbas([reg('a', 1, null)], () => null).map((a) => a.retomada), [null]);
});
