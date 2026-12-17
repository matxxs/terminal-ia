// O canal projeto:remover de verdade, de ipc.ts, com um 'electron' de mentira, e banco e PTYs que anotam o que foi feito e em que ordem.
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

const passos: string[] = [];
let falharApagar = false;
let falharFechar = false;
const banco = {
  listarTerminais: (id: number) => { passos.push(`listar ${id}`); return [{ id: 'a' }, { id: 'b' }]; },
  removerProjeto: (id: number) => { passos.push(`apagar ${id}`); if (falharApagar) throw new Error('banco travado'); },
};
const pty = { fechar: (id: string) => { passos.push(`fechar ${id}`); if (falharFechar) throw new Error('x'); } };
const pagina = {};
let janela: unknown = { isDestroyed: () => false, webContents: pagina };
registrarIpc(banco as never, pty as never, {} as never, {} as never, () => janela as never, null);
const remover = (sender: unknown, ...a: unknown[]): unknown => canais.get('projeto:remover')!({ sender }, ...a);

test('projeto:remover: lista os terminais, apaga a pasta do banco e só então fecha os terminais dela', () => {
  assert.deepEqual(remover(pagina, 7), { ok: true, dados: null });
  assert.deepEqual(passos.splice(0), ['listar 7', 'apagar 7', 'fechar a', 'fechar b']);
});

test('projeto:remover: se o banco falhar, a tela recebe o erro e nenhum terminal foi fechado', () => {
  falharApagar = true;
  assert.deepEqual(remover(pagina, 7), { ok: false, erro: 'Não foi possível remover o projeto.' });
  falharApagar = false;
  assert.deepEqual(passos.splice(0), ['listar 7', 'apagar 7']);
});

test('projeto:remover: um terminal que não fecha não desfaz a remoção nem segura os outros', () => {
  falharFechar = true;
  assert.deepEqual(remover(pagina, 7), { ok: true, dados: null });
  falharFechar = false;
  assert.deepEqual(passos.splice(0), ['listar 7', 'apagar 7', 'fechar a', 'fechar b']);
});

test('projeto:remover: recusa id que não é inteiro, outra página e a janela que não existe, sem tocar em nada', () => {
  for (const id of [undefined, null, '7', 7.5, Number.NaN, Infinity, {}, [7]]) {
    assert.deepEqual(remover(pagina, id), { ok: false, erro: 'Projeto inválido.' }, String(id));
  }
  assert.deepEqual(remover({}, 7), { ok: false, erro: 'Janela inválida.' });
  const antes = janela;
  janela = { isDestroyed: () => true, webContents: pagina };
  assert.deepEqual(remover(pagina, 7), { ok: false, erro: 'Janela inválida.' });
  janela = null;
  assert.deepEqual(remover(pagina, 7), { ok: false, erro: 'Janela inválida.' });
  janela = antes;
  assert.deepEqual(passos, []);
});
