import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { registrarIpcArquivos } from '../src/main/arquivos/ipc.ts';
import { aoFimDaSessao, aoPaginaImpedir, criarGuardaNaoSalvos, instalarQuandoPuder } from '../src/main/arquivos/nao-salvos.ts';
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
  // a página liberou, mas a contagem ainda diz 2 (algo foi digitado no meio): pergunta de novo, e nada sai
  g.liberar();
  assert.deepEqual([perguntas, feitos], [3, []]);
  g.definir(0);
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
  // liberou com a contagem ainda acima de 0, e a página sumiu entre uma coisa e outra: sai (não há o que perguntar)
  g.definir(1);
  assert.equal(g.segurar(() => { feitos.push('sem página'); }), true);
  pagina = false;
  g.liberar();
  assert.deepEqual(feitos, ['sair', 'sem página']);
});

test('a página libera de novo sem contagem nova (o aviso dela falhou): pergunta uma vez só e sai; com contagem nova, pergunta de novo', () => {
  let perguntas = 0;
  let saiu = 0;
  const g = criarGuardaNaoSalvos(() => { perguntas++; return true; });
  const sair = (): void => { saiu++; };
  g.definir(1);
  assert.equal(g.segurar(sair), true);
  g.liberar();
  assert.deepEqual([perguntas, saiu], [2, 0]);
  g.definir(1); // digitou no meio, e o aviso chegou
  g.liberar();
  assert.deepEqual([perguntas, saiu], [3, 0]);
  assert.equal(g.segurar(sair), true, 'a pessoa pediu para sair de novo: vale uma pergunta nova');
  g.liberar();
  assert.deepEqual([perguntas, saiu], [5, 0]);
  g.liberar();
  assert.deepEqual([perguntas, saiu, g.quantos()], [5, 1, 0]);
});

test('a página não deixou a janela fechar (o aviso dela não tinha chegado): pergunta, e refaz o pedido quando ela libera', () => {
  let perguntas = 0;
  let saiu = 0;
  const g = criarGuardaNaoSalvos(() => { perguntas++; return true; });
  aoPaginaImpedir(g, () => { saiu++; });
  assert.deepEqual([perguntas, saiu, g.quantos()], [1, 0, 1]);
  g.definir(0);
  g.liberar();
  assert.equal(saiu, 1);
  g.definir(3); // o aviso chegou junto: vale a contagem dele
  aoPaginaImpedir(g, () => {});
  assert.equal(g.quantos(), 3);
});

test('atualizar o app (o instalador fecha à força): com arquivo não salvo, pergunta antes e só instala quando liberado', () => {
  const g = criarGuardaNaoSalvos(() => true);
  let instalou = 0;
  instalarQuandoPuder(g, () => { instalou++; });
  assert.equal(instalou, 1, 'nada a perguntar: instala já');
  g.definir(1);
  instalarQuandoPuder(g, () => { instalou++; });
  assert.equal(instalou, 1);
  g.definir(0);
  g.liberar();
  assert.equal(instalou, 2);
});

test('o Windows vai desligar ou sair da conta: com arquivo não salvo, segura o fim da sessão e pergunta; liberado, o app sai', () => {
  let perguntas = 0;
  const g = criarGuardaNaoSalvos(() => { perguntas++; return true; });
  let segurou = 0;
  let saiu = 0;
  const ev = { preventDefault: () => { segurou++; } };
  aoFimDaSessao(g, ev, () => { saiu++; });
  assert.deepEqual([segurou, perguntas, saiu], [0, 0, 0], 'tudo salvo: o Windows segue');
  g.definir(2);
  aoFimDaSessao(g, ev, () => { saiu++; });
  assert.deepEqual([segurou, perguntas, saiu], [1, 1, 0]);
  g.definir(0);
  g.liberar();
  assert.equal(saiu, 1);
});

test('IPC: naoSalvos e podeSair só da página do app, com a contagem conferida; a página que some zera a contagem', async () => {
  const canais = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
  const pagina = Object.assign(new EventEmitter(), { send: () => {}, isDestroyed: () => false });
  const s = criarServicoArquivos({ caminhoDoProjeto: () => null, git: () => null, mostrarNaPasta: () => {}, abrirPasta: async () => '' });
  const g = criarGuardaNaoSalvos(() => true);
  registrarIpcArquivos({ handle: (c, f) => { canais.set(c, f); } }, s, () => ({ isDestroyed: () => false, webContents: pagina }), g);
  assert.deepEqual([...canais.keys()].sort(), ['arquivos:abrirNoExplorador', 'arquivos:alterados', 'arquivos:desfazer', 'arquivos:esquecer', 'arquivos:filtrar', 'arquivos:gravar', 'arquivos:ler',
    'arquivos:listar', 'arquivos:mostrarNaPasta', 'arquivos:naoSalvos', 'arquivos:podeSair', 'arquivos:trazerDeVolta', 'arquivos:vigiar']);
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
  // a página ainda diz 3 não salvos: liberar não sai (pergunta de novo)
  assert.deepEqual(await pedir('podeSair', pagina), { ok: true, dados: null });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([refeito, g.quantos()], [0, 3]);
  await pedir('naoSalvos', pagina, 0);
  assert.deepEqual(await pedir('podeSair', pagina), { ok: true, dados: null });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([refeito, g.quantos()], [1, 0]);
  await pedir('naoSalvos', pagina, 2);
  pagina.emit('did-navigate');
  assert.equal(g.quantos(), 0, 'recarregou');
});
