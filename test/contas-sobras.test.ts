// Quem é encerrado depois que a IA responde e acaba: só o que ela deixou. Programas de mentira, numa pasta temporária.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { encerrarSobras } from '../src/main/contas/sobras.ts';

test('encerra quem nasceu com a pasta da IA como pasta de trabalho; quem já estava nela, e quem está em outra, fica', { skip: process.platform !== 'win32' }, async (t) => {
  const base = mkdtempSync(path.join(tmpdir(), 'tia-sobras-'));
  const [daIa, outra] = ["pasta d'água, 100% ação", 'outra'].map((n) => { const p = path.join(base, n); mkdirSync(p); return p; }) as [string, string];
  const abertos: ChildProcess[] = [];
  const abrir = async (cwd: string): Promise<ChildProcess> => {
    const f = spawn(process.execPath, ['-e', "process.stdout.write('x'); setTimeout(() => {}, 60000)"], { cwd, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    abertos.push(f);
    await once(f.stdout!, 'data');
    return f;
  };
  t.after(async () => {
    await Promise.all(abertos.map((f) => (f.exitCode === null && f.signalCode === null ? (f.kill(), once(f, 'exit')) : null)));
    rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  const antigo = await abrir(daIa);
  const desde = Date.now();
  const [sobra, filhoDela, deOutra] = [await abrir(daIa), await abrir(daIa), await abrir(outra)];
  const morreram = Promise.all([once(sobra, 'exit'), once(filhoDela, 'exit')]);
  await encerrarSobras(daIa, desde);
  await morreram;
  await new Promise((r) => { setTimeout(r, 200); });
  assert.deepEqual([antigo, deOutra].map((f) => f.exitCode ?? f.signalCode), [null, null]);
  await encerrarSobras(path.join(base, 'não existe'), desde);
});
