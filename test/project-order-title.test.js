'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function carregar(nome, contexto, extra = '') {
  const fonte = fs.readFileSync(require.resolve(`../src/renderer/js/${nome}.js`), 'utf8')
    .replace(/^import .*;\r?$/gm, '').replace(/^export /gm, '')
    .replace(/^export \{.*\};\r?$/gm, '');
  vm.runInNewContext(fonte + extra, contexto);
  return contexto;
}

test('mover pasta salva todos os IDs na ordem escolhida e recarrega', async () => {
  let salvos;
  const projetos = [1, 2, 3].map((id) => ({ id }));
  const ctx = carregar('projetos', {
    estado: { projetos }, emitir() {}, aviso() {},
    window: { api: { projetos: {
      reordenar: async (ids) => { salvos = Array.from(ids); },
      listar: async () => salvos.map((id) => ({ id })),
    } } },
  });
  await ctx.moverProjeto(1, 3, true);
  assert.deepEqual(salvos, [2, 3, 1]);
  assert.deepEqual(ctx.estado.projetos.map((p) => p.id), [2, 3, 1]);
  await ctx.moverProjeto(1, 2, false);
  assert.deepEqual(salvos, [1, 2, 3]);
});

test('cancelar a abertura por outra pasta preserva a selecao atual', async () => {
  const ctx = carregar('projetos', {
    estado: { projetoSelecionado: 1, grupoAvulsoSelecionado: false },
    window: { api: { projetos: { validarPasta: async () => true } } },
    abrirTerminal: async () => null,
  });
  await ctx.lancar({ id: 2, name: 'Outro', path: 'C:\\Outro' }, { id: 1, name: 'Codex' });
  assert.equal(ctx.estado.projetoSelecionado, 1);
});

function dialogo() {
  let modal;
  const ctx = carregar('terminais', {
    window: { api: { app: { plataforma: 'win32' } } },
    estado: { perfis: [] },
    el: (tag, props, filhos) => ({ tag, ...props, filhos, addEventListener() {} }),
    abrirModal: (opcoes) => { modal = opcoes; },
    fecharModal: () => modal.aoFechar?.(),
  });
  return { ctx, modal: () => modal };
}

test('titulo novo aceita nome personalizado e vazio preserva o padrao', async () => {
  for (const [entrada, esperado] of [['  API  ', 'API'], ['  ', 'Codex — Projeto']]) {
    const app = dialogo();
    const resultado = app.ctx.solicitarTitulo('Codex — Projeto');
    app.modal().corpo[0].filhos[1].value = entrada;
    app.modal().acoes[1].aoClicar(app.ctx.fecharModal);
    assert.equal(await resultado, esperado);
  }
});

test('fechar o dialogo de titulo cancela a abertura', async () => {
  const app = dialogo();
  const resultado = app.ctx.solicitarTitulo('PowerShell');
  app.ctx.fecharModal();
  assert.equal(await resultado, null);
});

test('cancelar novo terminal nao inicia o processo', async () => {
  const app = dialogo();
  let aberturas = 0;
  app.ctx.window.api.term = { abrir: async () => { aberturas++; } };
  const resultado = app.ctx.abrirTerminal({ title: 'PowerShell' });
  app.ctx.fecharModal();
  assert.equal(await resultado, null);
  assert.equal(aberturas, 0);
});

test('editar titulo so altera a aba depois de persistir e notifica os consumidores', async () => {
  const app = dialogo();
  const eventos = [];
  const rotulo = { textContent: 'Original' };
  const item = { sessao: { id: 7, title: 'Original' }, aba: { querySelector: () => rotulo } };
  app.ctx.item = item;
  vm.runInContext('abas.set(7, item)', app.ctx);
  app.ctx.emitir = (evento) => eventos.push(evento);
  app.ctx.aviso = () => {};
  const salvos = [];
  app.ctx.window.api.term = { renomear: async (id, titulo) => {
    assert.equal(rotulo.textContent, 'Original');
    salvos.push([id, titulo]);
  } };
  const resultado = app.ctx.renomear(7);
  app.modal().corpo[0].filhos[1].value = 'Backend';
  app.modal().acoes[1].aoClicar(app.ctx.fecharModal);
  await resultado;
  assert.deepEqual(salvos, [[7, 'Backend']]);
  assert.equal(item.sessao.title, 'Backend');
  assert.equal(rotulo.textContent, 'Backend');
  assert.ok(eventos.includes('terminais:alterados'));
});

test('falha de persistencia preserva o titulo anterior', async () => {
  const app = dialogo();
  const item = { sessao: { id: 7, title: 'Original' } };
  app.ctx.item = item;
  vm.runInContext('abas.set(7, item)', app.ctx);
  const avisos = [];
  app.ctx.aviso = (mensagem) => avisos.push(mensagem);
  app.ctx.window.api.term = { renomear: async () => { throw new Error('Falha ao salvar'); } };
  const resultado = app.ctx.renomear(7);
  app.modal().corpo[0].filhos[1].value = 'Backend';
  app.modal().acoes[1].aoClicar(app.ctx.fecharModal);
  await resultado;
  assert.equal(item.sessao.title, 'Original');
  assert.ok(avisos[0].includes('Falha ao salvar'));
});
