// Quem é encerrado depois que a IA responde e acaba: só o que ela deixou. Programas de mentira, numa pasta temporária.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { encerrarSobras, roteiro } from '../src/main/contas/sobras.ts';

/** Pastas temporárias, e programas presos que abrem nelas e acabam com o teste. */
function montar(t: TestContext, ...nomes: string[]) {
  const base = mkdtempSync(path.join(tmpdir(), 'tia-sobras-'));
  const abertos: ChildProcess[] = [];
  const abrir = async (cwd: string): Promise<ChildProcess> => {
    const f = spawn(process.execPath, ['-e', "process.stdout.write('x'); setTimeout(() => {}, 140000)"], { cwd, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    abertos.push(f);
    await once(f.stdout!, 'data');
    return f;
  };
  t.after(async () => {
    await Promise.all(abertos.map((f) => (vivo(f) ? (f.kill(), once(f, 'exit')) : null)));
    rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  return { base, abrir, pastas: nomes.map((n) => { const p = path.join(base, n); mkdirSync(p); return p; }) };
}
const vivo = (f: ChildProcess): boolean => f.exitCode === null && f.signalCode === null;

test('encerra quem nasceu com a pasta da IA como pasta de trabalho; quem já estava nela, e quem está em outra, fica', { skip: process.platform !== 'win32' }, async (t) => {
  const { base, abrir, pastas } = montar(t, "pasta d'água, 100% ação", 'outra');
  const [daIa, outra] = pastas as [string, string];
  const antigo = await abrir(daIa);
  const desde = Date.now();
  const [sobra, filhoDela, deOutra] = [await abrir(daIa), await abrir(daIa), await abrir(outra)];
  const morreram = Promise.all([once(sobra, 'exit'), once(filhoDela, 'exit')]);
  await encerrarSobras(daIa, desde);
  await morreram;
  await new Promise((r) => { setTimeout(r, 200); });
  assert.deepEqual([antigo, deOutra].map(vivo), [true, true]);
  await encerrarSobras(path.join(base, 'não existe'), desde);
});

// O Windows pode dar o número de quem já acabou a um programa novo, entre a lista e o encerramento. Não dá para provocar isso: aqui, é a hora
// da lista que fica para trás.
test('quem nasceu depois da lista fica, mesmo com um número que está nela', { skip: process.platform !== 'win32' }, async (t) => {
  const { abrir, pastas } = montar(t, 'da IA');
  const antes = Date.now();
  const novo = await abrir(pastas[0]!);
  const rodar = (texto: string) => promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', texto],
    { windowsHide: true, env: { ...process.env, TERMINAL_IA_PASTA: pastas[0] } });
  const normal = roteiro(antes - 1000);
  const listaVelha = normal.replace('$agora = [DateTime]::UtcNow', `$agora = [DateTimeOffset]::FromUnixTimeMilliseconds(${antes}).UtcDateTime`);
  assert.notEqual(listaVelha, normal);
  await rodar(listaVelha);
  await new Promise((r) => { setTimeout(r, 200); });
  assert.ok(vivo(novo));
  const acabou = once(novo, 'exit');
  await rodar(normal); // com a hora certa, é ele mesmo que seria encerrado
  await acabou;
});
