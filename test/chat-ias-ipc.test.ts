// Canais da IA do Chat (chat-ia:*): conferidos no main, só para a página da janela do app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registrarIpcIasChat } from '../src/main/chat/ipc.ts';
import type { ServicoChat } from '../src/main/chat/servico.ts';

type Resposta = { ok: boolean; dados?: unknown; erro?: string };
const pagina = {};
const janelaBoa = { isDestroyed: () => false, webContents: pagina as unknown };

function montar(chat: Record<string, unknown> = {}, janela: typeof janelaBoa | null = janelaBoa) {
  const canais = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
  const chamadas: unknown[][] = [];
  const servico = new Proxy({}, { get: (_o, nome: string) => chat[nome] ?? ((...a: unknown[]) => { chamadas.push([nome, ...a]); return { ok: true, dados: null }; }) });
  registrarIpcIasChat({ handle: (canal, fn) => { canais.set(canal, fn); } }, servico as ServicoChat, () => janela);
  return { canais, chamadas, chamar: async (canal: string, ...a: unknown[]) => (await canais.get(canal)!({ sender: pagina }, ...a)) as Resposta };
}

test('todo canal da IA do Chat que o preload usa existe no main', () => {
  const preload = readFileSync(new URL('../src/preload/preload.ts', import.meta.url), 'utf8');
  const usados = [...preload.matchAll(/invoke\('(chat-ia:\w+)'/g)].map((m) => m[1]!);
  assert.deepEqual([...montar().canais.keys()].sort(), usados.sort());
  assert.deepEqual(usados.sort(), ['chat-ia:escolher', 'chat-ia:ler']);
});

test('só Claude ou Codex chegam ao serviço', async () => {
  const c = montar();
  assert.deepEqual(await c.chamar('chat-ia:ler'), { ok: true, dados: null });
  for (const ia of ['claude', 'codex']) assert.deepEqual(await c.chamar('chat-ia:escolher', ia), { ok: true, dados: null });
  for (const ia of [undefined, null, '', 'gemini', 'Codex', ' codex', 'codex\n', 7, {}, ['codex'], '__proto__', 'constructor']) {
    assert.deepEqual(await c.chamar('chat-ia:escolher', ia), { ok: false, erro: 'IA inválida.' }, JSON.stringify(ia));
  }
  assert.deepEqual(c.chamadas, [['ias'], ['escolher', 'claude'], ['escolher', 'codex']]);
});

test('só a página da janela do app usa os canais; falha do serviço vira português sem detalhe', async () => {
  for (const janela of [null, { ...janelaBoa, isDestroyed: () => true }, { ...janelaBoa, webContents: {} }]) {
    const c = montar({}, janela);
    for (const canal of c.canais.keys()) assert.deepEqual(await c.chamar(canal, 'codex'), { ok: false, erro: 'Janela inválida.' }, canal);
    assert.deepEqual(c.chamadas, []);
  }
  const quebra = async () => { throw new Error('SQLITE_BUSY segredo'); };
  const c = montar({ ias: quebra, escolher: quebra });
  for (const canal of c.canais.keys()) {
    const r = await c.chamar(canal, 'codex');
    assert.match(r.erro!, /^Não foi possível [^]*\.$/, canal);
    assert.doesNotMatch(r.erro!, /SQLITE|segredo/);
  }
});

test('conversas não vão para log: nenhum console no código novo do Chat', () => {
  for (const f of ['comando-codex', 'erros-codex', 'montador-codex', 'motor', 'processo-codex', 'protocolo-codex']) {
    assert.doesNotMatch(readFileSync(new URL(`../src/main/chat/${f}.ts`, import.meta.url), 'utf8'), /console\.|appendFile|writeFile|createWriteStream/, f);
  }
});
