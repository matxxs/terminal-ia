import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verificarPastaProjeto } from '../src/main/pasta-projeto.ts';

test('pasta existente é aceita com o caminho resolvido', () => {
  const d = mkdtempSync(join(tmpdir(), 'tia-pasta-'));
  try {
    assert.deepEqual(verificarPastaProjeto(d), { ok: true, caminho: d });
    assert.deepEqual(verificarPastaProjeto(join(d, 'x', '..')), { ok: true, caminho: d });
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('pasta inexistente ou arquivo no lugar da pasta devolvem codigo inexistente', () => {
  const d = mkdtempSync(join(tmpdir(), 'tia-pasta-'));
  try {
    const sumiu = verificarPastaProjeto(join(d, 'renomeada'));
    assert.equal(sumiu.ok, false);
    assert.equal(!sumiu.ok && sumiu.codigo, 'inexistente');
    writeFileSync(join(d, 'arquivo.txt'), 'x');
    const arquivo = verificarPastaProjeto(join(d, 'arquivo.txt'));
    assert.equal(!arquivo.ok && arquivo.codigo, 'inexistente');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('caminho inválido ou de rede é recusado sem codigo (não remove recentes)', () => {
  for (const bruto of [42, '', 'relativo/pasta', null]) {
    const r = verificarPastaProjeto(bruto);
    assert.equal(r.ok, false, String(bruto));
    assert.equal(!r.ok && r.codigo, undefined, String(bruto));
  }
  const rede = verificarPastaProjeto('\\\\servidor\\pasta');
  assert.equal(rede.ok, false);
  assert.equal(!rede.ok && rede.codigo, undefined);
});
