// Testes da tela fora dos terminais: editor de tema, Configurações e barra lateral. Quem roda é janela.cjs.
const assert = require('node:assert/strict');
const { esperar, projeto, term } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
const SALVAR = '.ed-barra [type="submit"]';
const titulo = (j) => j.js(`document.querySelector('#principal h1').textContent`);
const temasGravados = async (j) => (await j.pedidos()).salvar.filter(([chave]) => chave === 'temas.importados').map(([, temas]) => temas.map((t) => t.nome));

async function abrirEditor(j, nome) {
  await j.configuracoes('tema');
  await j.clicar('#ap-aba-criar');
  await j.clicar('#ed-nome');
  for (const letra of nome) await j.tecla(letra);
}

module.exports = {
  async 'barra lateral: a barra de rolagem aparece sem mexer nos itens, aberta e recolhida'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    const itens = () => j.js(`(() => { const n = document.querySelector('#lateral nav');
      return [n.scrollHeight > n.clientHeight, [...n.querySelectorAll('button')].map((b) => { const c = b.getBoundingClientRect(); return [c.x, c.width]; })]; })()`);
    for (const estado of ['aberta', 'recolhida']) {
      const medidas = [];
      for (const altura of [1400, 480]) { j.janela.setContentSize(1280, altura); await j.assentar(); medidas.push(await itens()); }
      assert.deepEqual(medidas.map(([rola]) => rola), [false, true], estado);
      assert.deepEqual(medidas[1][1], medidas[0][1], estado);
      await j.clicar('.lateral-alternar'); await j.assentar();
    }
  },

  async 'editor de tema com mudanças: pergunta antes de sair por uma aba, pelo Início e por outro projeto'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 2 })], { projetos });
    const saidas = [
      ['#ap-aba-explorar', () => j.js(`document.getElementById('ap-aba-explorar').getAttribute('aria-selected')`), 'true'],
      ['[data-foco="nav-inicio"]', () => j.js(`document.querySelector('[data-foco="nav-inicio"]').getAttribute('aria-current')`), 'page'],
      ['[data-foco="projeto-2"]', () => j.js(`document.querySelector('.tt-rodape p')?.textContent`), 'outro'],
    ];
    for (const [seletor, destino, aberto] of saidas) {
      await abrirEditor(j, 'abc');
      await j.clicar(seletor);
      assert.equal(await j.modal(), 'Sair sem salvar?', seletor);
      await j.tecla('Escape');
      assert.deepEqual([await j.modal(), await j.js(`document.getElementById('ed-nome')?.value`)], [null, 'abc'], `${seletor}: ficar`);
      assert.notEqual(await destino(), aberto, `${seletor}: ficar`);
      await j.clicar(seletor);
      await j.clicar('#modal-acoes .btn-primario');
      await esperar(200);
      assert.deepEqual([await j.modal(), await destino(), await j.js(`document.getElementById('ed-nome')`)], [null, aberto, null], `${seletor}: sair`);
    }
    // Ficar no editor também não troca o projeto aberto: "Terminais" volta ao de antes.
    await abrirEditor(j, 'abc');
    await j.clicar('[data-foco="projeto-1"]'); await j.tecla('Escape');
    await j.clicar('[data-foco="nav-terminais"]'); await j.clicar('#modal-acoes .btn-primario');
    await esperar(200);
    assert.equal(await saidas[2][1](), 'outro');
    await abrirEditor(j, ''); // sem mudanças, sai direto
    await j.clicar('[data-foco="nav-inicio"]');
    assert.deepEqual([await j.modal(), await saidas[1][1]()], [null, 'page']);
    assert.deepEqual(await temasGravados(j), []);
  },

  async 'editor de tema: clique duplo em Salvar grava uma vez só, e sair depois não pergunta'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    await abrirEditor(j, 'abc');
    await j.demorar('salvar', 1200); // o segundo clique chega com a gravação em andamento
    await j.cliqueDuplo(SALVAR);
    assert.deepEqual(await temasGravados(j), [['abc']]);
    await j.ate(`document.getElementById('ap-aba-instalados').getAttribute('aria-selected') === 'true'`, 'salvou');
    await esperar(1400);
    assert.deepEqual([await temasGravados(j), await j.avisos()], [[['abc']], ['Tema abc salvo em Instalados.']]);
    await j.clicar('[data-foco="nav-inicio"]');
    assert.equal(await j.modal(), null);
  },

  async 'editor de tema: a prévia muda na hora, e o app continua com as cores de antes, também depois de salvar'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    await abrirEditor(j, 'abc');
    /** Cores na tela de tudo o que o seletor acha. */
    const cores = (seletor) => j.js(`[...document.querySelectorAll('${seletor}')].map((e) => { const c = getComputedStyle(e); return c.backgroundColor + c.color + c.borderTopColor; }).join()`);
    const app = () => cores('html, body, #lateral, #lateral *, #principal, .ed-controles, .ed-grupo, .ed-barra');
    const [previaAntes, appAntes] = [await cores('.ed-previa *'), await app()];
    await j.js(`(() => { const c = document.getElementById('ed-cor-fundo'); c.value = '#010203'; c.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    assert.notEqual(await cores('.ed-previa *'), previaAntes);
    assert.equal(await app(), appAntes);
    const tokens = () => j.js('document.documentElement.style.cssText');
    const tokensAntes = await tokens();
    await j.clicar(SALVAR);
    await j.ate(`document.getElementById('ap-aba-instalados').getAttribute('aria-selected') === 'true'`, 'salvou');
    assert.equal(await tokens(), tokensAntes);
  },

  async 'botão do perfil abre Configurações, com o item dela à vista na barra lateral'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, largura: 884, altura: 561 });
    await j.clicar('[data-foco="perfil"]');
    assert.equal(await titulo(j), 'Configurações');
    const [item, lista] = [await j.caixa('[data-foco="nav-configuracoes"][aria-current="page"]'), await j.caixa('#lateral nav')];
    assert.ok(item.y >= lista.y && item.baixo <= lista.baixo, JSON.stringify([item, lista]));
  },

  async 'primeira abertura (sem tema salvo): Clássico em uso, primeiro da biblioteca e instalado com Grafite e Claro'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, config: { tema: undefined } });
    assert.deepEqual(await j.js(`[getComputedStyle(document.documentElement).getPropertyValue('--fundo').trim(), getComputedStyle(document.body).backgroundColor]`),
      ['#0e1015', 'rgb(14, 16, 21)']);
    await j.configuracoes('tema');
    const cartoes = () => j.js(`[...document.querySelectorAll('.ap-tema')].map((c) => [c.querySelector('.ap-nome').textContent, c.matches('.ap-ativo'), !!c.querySelector('.ap-acao-extra')])`);
    assert.deepEqual((await cartoes())[0], ['Clássico', true, false]);
    assert.equal((await cartoes()).length, 13);
    await j.clicar('#ap-aba-instalados');
    assert.deepEqual(await cartoes(), [['Clássico', true, false], ['Grafite', false, false], ['Claro', false, false]]); // nenhum com "Remover"
  },

  async 'clicar num projeto não mexe na rolagem da barra lateral'(abre) {
    const muitos = Array.from({ length: 14 }, (_v, i) => projeto(i + 1, `projeto-${i + 1}`));
    const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 10 })], { projetos: muitos, largura: 884, altura: 561 });
    const rolagem = () => j.js(`document.querySelector('#lateral nav').scrollTop`);
    await j.js(`document.querySelector('#lateral nav').scrollTop = 200`);
    for (const id of [10, 9]) {
      await j.clicar(`[data-foco="projeto-${id}"]`);
      await j.ate(`document.querySelector('.tt-rodape p').textContent === 'projeto-${id}'`, `projeto ${id}`);
      await j.assentar();
      assert.equal(await rolagem(), 200, `projeto ${id}`);
    }
  },
};

// Fotos da versão para distribuir: a tela principal e Configurações > Tema no Clássico, o tema padrão.
if (process.env.TELA_FOTOS) {
  module.exports['fotos: tela principal e Configurações > Tema no Clássico, a 1280x800'] = async (abre) => {
    const j = await abre([term(1, 'claude'), term(2, 'codex', { estado: 'ocupado' }), term(3, 'comum')], { projetos, tema: 'classico' });
    const saida = ['PS C:\\projetos\\exemplo> npm test', '\x1b[32m✔ 42 testes passaram\x1b[0m', '\x1b[33m! 1 aviso\x1b[0m',
      '\x1b[31m✖ 0 falhas\x1b[0m', '\x1b[34mazul\x1b[0m \x1b[35mmagenta\x1b[0m \x1b[36mciano\x1b[0m', 'PS C:\\projetos\\exemplo> '];
    await j.js(`window.falso.dados('t3', ${JSON.stringify(saida.join('\r\n'))})`); // o terminal comum, que é a aba aberta
    await j.foto('classico-principal-1280x800');
    await j.configuracoes('tema');
    await j.js(`document.activeElement.blur()`); // a foto sem o anel de foco do clique
    await j.foto('classico-configuracoes-tema-1280x800');
  };
}
