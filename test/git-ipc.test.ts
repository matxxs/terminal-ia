// Canais do git: só a página da janela do app é atendida, tudo o que vem da tela é conferido no main e todo canal responde
// { ok, dados | erro }. "Corrigir com agente" abre um terminal da IA do Chat no projeto, com o pedido já escrito (e o comando do parâmetro na frente).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registrarIpcGit } from '../src/main/git/ipc.ts';
import type { ServicoGit } from '../src/main/git/servico.ts';
import { avisoDeRedeValido, MAX_NOME_RAMO, nomeDeRefAceito } from '../src/shared/git.ts';
import type { Resp } from '../src/shared/api.ts';

type Handler = (e: { sender: unknown }, ...args: unknown[]) => unknown;

function montar(ia: 'claude' | 'codex' = 'claude', comando = '') {
  const canais = new Map<string, Handler>();
  const chamadas: [string, ...unknown[]][] = [];
  const pagina = {};
  const janela = { isDestroyed: () => false, webContents: pagina };
  const responde = (nome: string) => async (...a: unknown[]): Promise<Resp<unknown>> => { chamadas.push([nome, ...a]); return { ok: true, dados: nome }; };
  const servico = new Proxy({}, {
    get: (_x, nome: string) => (nome === 'pedidoDeResolucao' ? async (...a: unknown[]) => { chamadas.push([nome, ...a]); return { ok: true, dados: 'Resolva os conflitos.' }; } : responde(nome)),
  }) as ServicoGit;
  const terminais: unknown[][] = [];
  registrarIpcGit({ handle: (c, f) => { assert.ok(!canais.has(c)); canais.set(c, f); } }, servico, () => janela, {
    iaDoChat: () => ia,
    comandoAgente: () => comando,
    abrirTerminal: async (...a) => { terminais.push(a); return { ok: true, dados: { id: 't1' } as never }; },
  });
  const pedir = (canal: string, ...args: unknown[]): Promise<Resp<unknown>> => Promise.resolve(canais.get(`git:${canal}`)!({ sender: pagina }, ...args) as Resp<unknown>);
  return { canais, chamadas, pagina, janela, pedir, terminais };
}

test('nomeDeRefAceito: a mesma regra para o nome do ramo e o do servidor', () => {
  for (const bom of ['main', 'feature/desconto', 'origin', 'x'.repeat(MAX_NOME_RAMO)]) assert.equal(nomeDeRefAceito(bom), true, bom);
  for (const ruim of ['', '-f', 'a b', 'a\\b', 'a\nb', 'x'.repeat(MAX_NOME_RAMO + 1), null, 3]) assert.equal(nomeDeRefAceito(ruim), false, String(ruim));
});

test('o aviso de puxar ou enviar na rede: só passa o que tem o projeto e uma operação conhecida', () => {
  for (const operacao of ['puxar', 'enviar', null]) assert.equal(avisoDeRedeValido({ projetoId: 1, operacao }), true, String(operacao));
  for (const ruim of [null, 'puxar', {}, { projetoId: 1 }, { projetoId: '1', operacao: null }, { projetoId: 1, operacao: 'commit' }]) assert.equal(avisoDeRedeValido(ruim), false, JSON.stringify(ruim));
});

test('todos os canais existem e recusam outra página', async () => {
  const c = montar();
  const nomes = ['estado', 'buscar', 'puxar', 'enviar', 'publicar', 'cancelar', 'commit', 'sugerir', 'cancelarSugestao', 'ramos', 'trocar', 'criarRamo', 'juntar',
    'desfazerJuncao', 'concluirJuncao', 'escolher', 'resolverComIa'];
  assert.deepEqual([...c.canais.keys()].sort(), nomes.map((n) => `git:${n}`).sort());
  for (const n of nomes) {
    const r = await c.canais.get(`git:${n}`)!({ sender: {} }, 1) as Resp<unknown>;
    assert.deepEqual(r, { ok: false, erro: 'Janela inválida.' }, n);
  }
  assert.equal(c.chamadas.length, 0);
});

test('o que vem da tela é conferido antes de chegar ao serviço', async () => {
  const c = montar();
  const recusados: [string, ...unknown[]][] = [
    ['estado', 0], ['estado', 1.5], ['estado', '1'], ['estado', 1, 'extra'], ['buscar', -1],
    ['puxar', 1], ['puxar', 1, 'sim'], ['enviar', null], ['publicar', 1, 2], ['publicar', 1], ['publicar', 1, '-x'], ['publicar', 1, 'a b'],
    ['escolher', 1, 'img.bin'], ['escolher', 1, '../x', 'seu'], ['escolher', 1, 'img.bin', 'tudo'], ['escolher', 1, 3, 'seu'], ['escolher', 1, 'a\\b', 'seu'],
    ['cancelarSugestao', 1, 2], ['cancelar', 1, 'puxar'], ['cancelar', 'x'],
    ['commit', 1, 7, ['a.ts']], ['commit', 1, 'x'.repeat(20_001), ['a.ts']], ['commit', 1, 'msg', 'a.ts'], ['commit', 1, 'msg', ['../fora']],
    ['commit', 1, 'msg', ['C:/x']], ['commit', 1, 'msg', [3]], ['commit', 1, 'msg', new Array(5001).fill('a.ts')],
    ['sugerir', 1, ['a\\b']], ['sugerir', 1, 'a.ts'],
    ['trocar', 1, '-f'], ['trocar', 1, ''], ['trocar', 1, 'a b'], ['trocar', 1, 3], ['criarRamo', 1, '--orphan'], ['juntar', 1, 'x\ny'],
    ['desfazerJuncao', 1, true], ['resolverComIa', 'x'],
  ];
  for (const [canal, ...args] of recusados) {
    const r = await c.pedir(canal, ...args);
    assert.equal(r.ok, false, `${canal} ${JSON.stringify(args)}`);
  }
  assert.deepEqual(c.chamadas, []);
  assert.deepEqual(c.terminais, []);
  assert.equal((await c.pedir('commit', 1, 'Mensagem', ['src/a.ts', '[x].ts'])).ok, true);
  assert.equal((await c.pedir('puxar', 1, true)).ok, true);
  assert.equal((await c.pedir('trocar', 1, 'feature/desconto')).ok, true);
  assert.equal((await c.pedir('publicar', 1, 'backup')).ok, true);
  assert.equal((await c.pedir('escolher', 1, 'img/logo.bin', 'chega')).ok, true);
  assert.equal((await c.pedir('cancelarSugestao', 1)).ok, true);
  assert.equal((await c.pedir('cancelar', 1)).ok, true);
  assert.deepEqual(c.chamadas, [['commit', 1, 'Mensagem', ['src/a.ts', '[x].ts']], ['puxar', 1, true], ['trocar', 1, 'feature/desconto'],
    ['publicar', 1, 'backup'], ['escolher', 1, 'img/logo.bin', 'chega'], ['cancelarSugestao', 1], ['cancelar', 1]]);
});

for (const ia of ['claude', 'codex'] as const) {
  test(`corrigir com agente (${ia}): terminal da IA do Chat no projeto, com o pedido`, async () => {
    const c = montar(ia);
    const r = await c.pedir('resolverComIa', 4);
    assert.deepEqual(r, { ok: true, dados: { id: 't1' } });
    assert.deepEqual(c.terminais, [[4, ia, 'Resolva os conflitos.']]);
  });
}

test('corrigir com agente: com o comando do parâmetro, ele vai na frente do pedido, num argumento só', async () => {
  const c = montar('claude', '/altis-git-merge');
  const r = await c.pedir('resolverComIa', 4);
  assert.deepEqual(r, { ok: true, dados: { id: 't1' } });
  assert.deepEqual(c.terminais, [[4, 'claude', '/altis-git-merge Resolva os conflitos.']]);
});
