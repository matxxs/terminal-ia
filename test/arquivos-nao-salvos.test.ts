import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { registrarIpcArquivos } from '../src/main/arquivos/ipc.ts';
import { criarGuardaNaoSalvos } from '../src/main/arquivos/nao-salvos.ts';
import { criarServicoArquivos } from '../src/main/arquivos/servico.ts';

test('guarda: sem arquivo não salvo, fechar e sair passam; com, segura e pergunta, e refaz o pedido quando a página libera', () => {
  let perguntas = 0;
  let pagina = true;
  const g = criarGuardaNaoSalvos(() => { perguntas++; return pagina; });
  const feitos: string[] = [];
  assert.equal(g.segurar(() => { feitos.push('sair'); }), false);
  assert.equal(perguntas, 0, 'nada a perguntar');
  g.definir(2);
  assert.equal(g.segurar(() => { feitos.push('fechar'); }), true);
  assert.equal(g.segurar(() => { feitos.push('sair'); }), true, 'pediu de novo: vale o último pedido');
  assert.deepEqual([perguntas, feitos], [2, []]);
  g.liberar();
  assert.deepEqual([feitos, g.quantos()], [['sair'], 0]);
  assert.equal(g.segurar(() => { feitos.push('de novo'); }), false, 'liberado, o pedido refeito passa');
  g.liberar();
  assert.deepEqual(feitos, ['sair'], 'liberar sem pedido segurado não faz nada');
  // sem página viva para perguntar, não segura (senão o app nunca fecharia)
  g.definir(1);
  pagina = false;
  assert.equal(g.segurar(() => {}), false);
  // a página recarregou: o que não estava salvo sumiu com ela
  pagina = true;
  g.definir(1);
  assert.equal(g.segurar(() => { feitos.push('x'); }), true);
  g.esquecer();
  g.liberar();
  assert.deepEqual([feitos, g.quantos()], [['sair'], 0]);
});

test('IPC: naoSalvos e podeSair só da página do app, com a contagem conferida; a página que some zera a contagem', async () => {
  const canais = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
  const pagina = Object.assign(new EventEmitter(), { send: () => {}, isDestroyed: () => false });
  const s = criarServicoArquivos({ caminhoDoProjeto: () => null, git: () => null, mostrarNaPasta: () => {} });
  const g = criarGuardaNaoSalvos(() => true);
  registrarIpcArquivos({ handle: (c, f) => { canais.set(c, f); } }, s, () => ({ isDestroyed: () => false, webContents: pagina }), g);
  assert.deepEqual([...canais.keys()].sort(), ['arquivos:desfazer', 'arquivos:filtrar', 'arquivos:gravar', 'arquivos:ler', 'arquivos:listar',
    'arquivos:mostrarNaPasta', 'arquivos:naoSalvos', 'arquivos:podeSair', 'arquivos:trazerDeVolta', 'arquivos:vigiar']);
  const pedir = (canal: string, sender: unknown, ...a: unknown[]): unknown => canais.get(`arquivos:${canal}`)!({ sender }, ...a);
  assert.deepEqual(await pedir('naoSalvos', {}, 1), { ok: false, erro: 'Janela inválida.' });
  for (const v of [-1, 1.5, '1', null, 10_001]) assert.deepEqual(await pedir('naoSalvos', pagina, v), { ok: false, erro: 'Valor inválido.' }, String(v));
  assert.deepEqual(await pedir('naoSalvos', pagina, 1, 2), { ok: false, erro: 'Pedido inválido.' });
  assert.equal(g.quantos(), 0);
  assert.deepEqual(await pedir('naoSalvos', pagina, 3), { ok: true, dados: null });
  assert.equal(g.quantos(), 3);
  let refeito = 0;
  assert.equal(g.segurar(() => { refeito++; }), true);
  assert.deepEqual(await pedir('podeSair', pagina, 'x'), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await pedir('podeSair', {}), { ok: false, erro: 'Janela inválida.' });
  assert.deepEqual(await pedir('podeSair', pagina), { ok: true, dados: null });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([refeito, g.quantos()], [1, 0]);
  await pedir('naoSalvos', pagina, 2);
  pagina.emit('did-navigate');
  assert.equal(g.quantos(), 0, 'recarregou');
});
