// O registro de verdade, de ipc.ts, com um 'electron' de mentira: o paste() do Electron usaria a área de transferência do usuário.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

type Tratador = (e: { sender: unknown }, ...a: unknown[]) => unknown;
const canais = new Map<string, Tratador>();
(globalThis as unknown as Record<string, unknown>).canaisFalsos = canais;
const ELECTRON = 'export const ipcMain = { handle: (c, f) => { globalThis.canaisFalsos.set(c, f); }, on() {} }; export const dialog = {};';
registerHooks({
  resolve: (nome, contexto, seguir) =>
    (nome === 'electron' ? { url: `data:text/javascript,${encodeURIComponent(ELECTRON)}`, shortCircuit: true } : seguir(nome, contexto)),
});
const { registrarIpc } = await import('../src/main/ipc.ts');

const colagens: unknown[][] = [];
let falhar = false;
const pagina = { paste: (...a: unknown[]) => { if (falhar) throw new Error('x'); colagens.push(a); } };
let janela: unknown = { isDestroyed: () => false, webContents: pagina };
registrarIpc({} as never, {} as never, {} as never, {} as never, () => janela as never, null);
const colar = (sender: unknown, ...a: unknown[]): unknown => canais.get('terminal:colar')!({ sender }, ...a);

test('terminal:colar: cola na página da janela do app, sem argumentos', () => {
  assert.deepEqual(colar(pagina), { ok: true, dados: null });
  assert.deepEqual(colagens.splice(0), [[]]);
});

test('terminal:colar: recusa outra página, a janela que não existe e qualquer argumento, sem colar', () => {
  assert.deepEqual(colar({ paste: pagina.paste }), { ok: false, erro: 'Janela inválida.' });
  for (const a of ['texto', undefined, null, {}]) assert.deepEqual(colar(pagina, a), { ok: false, erro: 'Pedido inválido.' }, String(a));
  const antes = janela;
  janela = null;
  assert.deepEqual(colar(pagina), { ok: false, erro: 'Janela inválida.' });
  janela = antes;
  assert.deepEqual(colagens, []);
});

test('terminal:colar: se o Electron falhar, a tela recebe o erro', () => {
  falhar = true;
  assert.deepEqual(colar(pagina), { ok: false, erro: 'Não foi possível colar no terminal.' });
  falhar = false;
});
