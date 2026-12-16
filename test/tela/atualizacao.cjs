// Atualização automática na tela: a seção Sobre de Configurações, o aviso "Baixando atualização 42%", o cartão
// "Atualização pronta" com "Mais tarde" e "Reiniciar agora", e o aviso das pastas trazidas do Terminal IA 0.1. Quem roda é
// janela.cjs; o main falso está em preload-falso.cjs (window.falso.atualizacao). Com TELA_FOTOS=<pasta>, um teste a mais
// grava as fotos.
const assert = require('node:assert/strict');
const { esperar, projeto, ruins, term } = require('./apoio.cjs');

const ERRO = 'Não foi possível procurar atualização. Confira a internet e tente de novo.';
const instalado = (situacao = { fase: 'parada' }) => ({ modo: 'instalado', versao: '0.2.0', situacao });
const evento = (j, e, situacao) => j.js(`window.falso.atualizacao.evento(${JSON.stringify(e)}, ${JSON.stringify(situacao ?? null)})`);
const responder = (j, r) => j.js(`window.falso.atualizacao.responder(${JSON.stringify(r)})`);
/** Sobre como se vê: versão, o botão (e se está desligado), o "Reiniciar agora" (se aparece) e a linha. */
const sobre = (j) => j.js(`(() => { const b = document.getElementById('sb-procurar'), r = document.getElementById('sb-reiniciar');
  return { versao: document.getElementById('sb-versao').textContent, botao: b.textContent, desligado: b.getAttribute('aria-disabled') === 'true',
    reiniciar: r.checkVisibility(), linha: document.getElementById('sb-situacao').textContent }; })()`);
const pedidosAtualizacao = async (j) => (await j.pedidos()).atualizacao;
const cartao = (j) => j.js(`(() => { const c = document.querySelector('.av-pronta'); return c && [...c.querySelectorAll('p, button')].map((e) => e.textContent); })()`);
const progresso = (j) => j.js(`document.querySelector('.av-progresso')?.textContent ?? null`);

const testes = {
  async 'Sobre: versão, "Procurar atualização" e a linha; no npm start e no portátil o botão fica desligado e a linha diz por quê'(abre) {
    for (const [modo, linha] of [['desenvolvimento', 'A atualização automática só funciona no app instalado.'],
      ['portatil', 'No portátil, baixe a versão nova nas releases do GitHub.']]) {
      const j = await abre([term(1, 'claude')], { atualizacao: { modo, versao: '0.2.0' } });
      await j.configuracoes('sobre');
      assert.deepEqual(await j.js(`[...document.querySelectorAll('.cf-conteudo :is(h2, h3)')].map((h) => h.tagName + ' ' + h.textContent)`), ['H2 Sobre', 'H3 Terminal IA']);
      assert.deepEqual(await sobre(j), { versao: 'Versão 0.2.0', botao: 'Procurar atualização', desligado: true, reiniciar: false, linha }, modo);
      // Desligado, mas no Tab e com o motivo lido junto.
      assert.equal(await j.js(`document.getElementById(document.getElementById('sb-procurar').getAttribute('aria-describedby')).textContent`), linha);
      await j.clicar('#sb-procurar');
      assert.deepEqual(await pedidosAtualizacao(j), [], `${modo}: nem pede`);
      j.fechar();
    }
  },

  async 'Sobre no app instalado: "Procurando…" com o botão desligado, o erro com o texto da spec e "Você está na versão mais recente."'(abre) {
    const j = await abre([term(1, 'claude')], { atualizacao: instalado(), demoras: { procurar: 600 } });
    await j.configuracoes('sobre');
    assert.deepEqual(await sobre(j), { versao: 'Versão 0.2.0', botao: 'Procurar atualização', desligado: false, reiniciar: false, linha: '' });
    await responder(j, { ok: false, erro: ERRO });
    await j.clicar('#sb-procurar');
    assert.deepEqual([(await sobre(j)).linha, (await sobre(j)).desligado], ['Procurando…', true]);
    await j.clicar('#sb-procurar'); // desligado enquanto procura: não pede de novo
    await j.ate(`document.getElementById('sb-situacao').dataset.fase === 'erro'`, 'o erro');
    assert.deepEqual([(await sobre(j)).linha, (await sobre(j)).desligado], [ERRO, false]);
    // O erro tem a cor de erro, além do próprio texto.
    assert.equal(await j.js(`(() => { const t = document.createElement('span'); t.style.color = 'var(--vermelho)'; document.body.append(t);
      const c = getComputedStyle(t).color; t.remove(); return c === getComputedStyle(document.getElementById('sb-situacao')).color; })()`), true);
    await responder(j, { ok: true, dados: { fase: 'atualizado' } });
    await j.focar('#sb-procurar'); await j.tecla('Enter');
    await j.ate(`document.getElementById('sb-situacao').textContent === 'Você está na versão mais recente.'`, 'atualizado');
    assert.deepEqual(await pedidosAtualizacao(j), [['procurar'], ['procurar']]);
    assert.equal(await j.js(`document.getElementById('sb-situacao').getAttribute('role')`), 'status');
  },

  async 'baixando: o aviso discreto "Baixando atualização 42%" fica até acabar; pronta: o cartão com a versão e os dois botões'(abre) {
    const j = await abre([term(1, 'claude', { estado: 'encerrado' })], { atualizacao: instalado() });
    await evento(j, { tipo: 'procurando' });
    await evento(j, { tipo: 'baixando', versao: '0.2.1' });
    await evento(j, { tipo: 'progresso', versao: '0.2.1', percentual: 42 });
    assert.equal(await progresso(j), 'Baixando atualização 42%');
    // Fora do leitor de tela (o número muda sempre); ele ouve uma vez que começou.
    assert.equal(await j.js(`document.querySelector('.av-progresso').getAttribute('aria-hidden')`), 'true');
    assert.equal(await j.js(`[...document.querySelectorAll('#avisos .so-leitor')].map((e) => e.textContent).join()`), 'Baixando a atualização para a versão 0.2.1.');
    await j.configuracoes('sobre');
    assert.deepEqual(await sobre(j), { versao: 'Versão 0.2.0', botao: 'Procurar atualização', desligado: true, reiniciar: false, linha: 'Baixando 42%' });
    assert.equal(await j.js(`document.getElementById('sb-situacao').getAttribute('aria-busy')`), 'true');
    await esperar(8200); // os avisos comuns somem em 8 s; o de baixando, não
    assert.equal(await progresso(j), 'Baixando atualização 42%');
    await evento(j, { tipo: 'progresso', versao: '0.2.1', percentual: 100 });
    await evento(j, { tipo: 'pronta', versao: '0.2.1' }, { fase: 'pronta', versao: '0.2.1' });
    assert.equal(await progresso(j), null);
    assert.deepEqual(await cartao(j), ['Atualização pronta', 'Versão 0.2.1. Ao reiniciar, o Terminal IA fecha, instala e abre de novo.', 'Mais tarde', 'Reiniciar agora']);
    assert.deepEqual(await sobre(j), { versao: 'Versão 0.2.0', botao: 'Procurar atualização', desligado: false, reiniciar: true, linha: 'Atualização pronta: versão 0.2.1' });
    assert.equal(await j.js(`document.getElementById('sb-situacao').getAttribute('aria-busy')`), 'false');
    // Botões de verdade no canto dos avisos (que não recebem clique): alvos de 32 px ou mais e o clique chega.
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.av-pronta button')].map((b) => { const r = b.getBoundingClientRect(); return [r.width >= 32 && r.height >= 32, document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b]; })`),
      [[true, true], [true, true]]);
    await j.clicar('.av-pronta .btn:not(.btn-primario)'); // Mais tarde
    assert.equal(await cartao(j), null);
    assert.deepEqual(await pedidosAtualizacao(j), [], '"Mais tarde" não instala');
    // A versão baixada continua em Sobre; outra procura não a esconde nem traz o cartão de volta.
    await evento(j, { tipo: 'procurando' });
    assert.deepEqual([(await sobre(j)).reiniciar, await cartao(j)], [true, null]);
    // Sem terminal rodando, "Reiniciar agora" de Sobre instala sem perguntar.
    await j.clicar('#sb-reiniciar');
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent.startsWith('Instalando'))`, 'o aviso de instalando');
    assert.deepEqual([await j.modal(), await pedidosAtualizacao(j)], [null, [['instalar', false, 0]]]);
    assert.ok((await j.avisos()).includes('Instalando a atualização. O Terminal IA fecha e abre de novo sozinho.'));
  },

  async '"Reiniciar agora" com terminais rodando: pergunta antes, como ao fechar um terminal; Cancelar não instala'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')], { atualizacao: instalado({ fase: 'pronta', versao: '0.2.1' }) });
    // Abriu com a versão já baixada: o cartão aparece sozinho.
    await j.ate(`!!document.querySelector('.av-pronta')`, 'o cartão');
    await j.clicar('.av-pronta .btn-primario');
    assert.equal(await j.modal(), 'Reiniciar para atualizar?');
    assert.deepEqual(await j.js(`[document.getElementById('modal-corpo').textContent, [...document.querySelectorAll('#modal-acoes button')].map((b) => b.textContent)]`),
      ['2 terminais estão com um programa rodando. Ao reiniciar, eles são encerrados e o que estiver rodando neles para.', ['Cancelar', 'Reiniciar agora']]);
    assert.equal(await j.foco(), 'Cancelar', 'o foco começa no que não muda nada');
    await j.tecla('Escape');
    assert.deepEqual([await j.modal(), await pedidosAtualizacao(j)], [null, [['instalar', false, 0]]]);
    assert.ok(await cartao(j), 'cancelar não fecha o cartão');
    await j.clicar('.av-pronta .btn-primario');
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent.startsWith('Instalando'))`, 'instalando');
    assert.deepEqual(await pedidosAtualizacao(j), [['instalar', false, 0], ['instalar', false, 0], ['instalar', true, 0]]);
  },

  async 'cartão pelo teclado: Tab chega aos botões com o foco à vista; "Mais tarde" fecha e o foco não se perde'(abre) {
    const j = await abre([term(1, 'claude')], { atualizacao: instalado({ fase: 'pronta', versao: '0.2.1' }) });
    await j.ate(`!!document.querySelector('.av-pronta')`, 'o cartão');
    await j.focar('.av-pronta .btn');
    assert.equal(await j.foco(), 'Mais tarde');
    await j.tecla('Tab');
    assert.deepEqual([await j.foco(), await j.js(`document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none'`)], ['Reiniciar agora', true]);
    await j.tecla('Tab', ['shift']); await j.tecla('Enter');
    assert.equal(await cartao(j), null);
    assert.equal(await j.js(`document.activeElement.id`), 'principal');
  },

  async 'pastas do 0.1: o aviso "Trouxemos N pastas do Terminal IA 0.1." sai uma vez, e só quando trouxe alguma'(abre) {
    const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro'), projeto(3, 'mais um')];
    const j = await abre([term(1, 'claude')], { projetos, importadas: 3 });
    await j.ate(`[...document.querySelectorAll('.aviso')].length > 0`, 'o aviso');
    assert.deepEqual(await j.avisos(), ['Trouxemos 3 pastas do Terminal IA 0.1.']);
    j.fechar();
    const um = await abre([term(1, 'claude')], { importadas: 1 });
    await um.ate(`[...document.querySelectorAll('.aviso')].length > 0`, 'o aviso');
    assert.deepEqual(await um.avisos(), ['Trouxemos 1 pasta do Terminal IA 0.1.']);
    um.fechar();
    const nada = await abre([term(1, 'claude')]);
    await esperar(300);
    assert.deepEqual(await nada.avisos(), []);
  },

  async 'Sobre e o cartão "Atualização pronta" com texto de 12px ou mais e contraste AA nos 13 temas, também com o erro'(abre) {
    const j = await abre([term(1, 'claude')], { atualizacao: instalado() });
    await evento(j, { tipo: 'pronta', versao: '0.2.1' }); // o cartão, e Sobre com a linha e o "Reiniciar agora"
    await j.configuracoes('tema');
    const quantos = await j.js(`document.querySelectorAll('.ap-tema').length`);
    const RAIZ = '.cf-conteudo .cf-secao *, .av-pronta *';
    for (let i = 0; i < quantos; i++) {
      await j.clicar('.cf-menu [data-secao="tema"]');
      const cartaoTema = `document.querySelectorAll('.ap-tema')[${i}]`;
      for (let k = 0; k < 2 && !(await j.js(`${cartaoTema}.matches('.ap-ativo')`)); k++) { await j.js(`${cartaoTema}.querySelector('.ap-acao').click()`); await esperar(80); }
      await j.clicar('.cf-menu [data-secao="sobre"]');
      assert.deepEqual(await ruins(j, RAIZ), [], `tema ${i + 1}, pronta`);
      // A linha com o erro (a regra data-fase="erro" do CSS), sem procurar 13 vezes: Sobre a pinta de novo ao voltar.
      await j.js(`(() => { const p = document.getElementById('sb-situacao'); p.dataset.fase = 'erro'; p.textContent = ${JSON.stringify(ERRO)}; })()`);
      assert.deepEqual(await ruins(j, '#sb-situacao'), [], `tema ${i + 1}, erro`);
    }
    assert.equal(quantos, 13);
  },
};

if (process.env.TELA_FOTOS) {
  Object.assign(testes, {
    async 'fotos: Sobre (npm start, instalado com a versão pronta, erro) e o aviso "Atualização pronta", em Grafite e Claro'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const dev = await abre([term(1, 'claude')], { tema });
        await dev.configuracoes('sobre');
        await dev.js(`document.activeElement.blur()`);
        await dev.foto(`sobre-npm-start-${tema}`);
        dev.fechar();
        const j = await abre([term(1, 'claude')], { tema, atualizacao: instalado() });
        await evento(j, { tipo: 'baixando', versao: '0.2.1' });
        await evento(j, { tipo: 'progresso', versao: '0.2.1', percentual: 42 });
        await j.foto(`aviso-baixando-${tema}`);
        await evento(j, { tipo: 'pronta', versao: '0.2.1' }, { fase: 'pronta', versao: '0.2.1' });
        await j.foto(`aviso-atualizacao-pronta-${tema}`);
        await j.configuracoes('sobre');
        await j.js(`document.activeElement.blur()`);
        await j.foto(`sobre-pronta-${tema}`);
        j.fechar();
        const e = await abre([term(1, 'claude')], { tema, atualizacao: instalado() });
        await e.configuracoes('sobre');
        await responder(e, { ok: false, erro: ERRO });
        await e.clicar('#sb-procurar');
        await e.ate(`document.getElementById('sb-situacao').dataset.fase === 'erro'`, 'o erro');
        await e.js(`document.activeElement.blur()`);
        await e.foto(`sobre-erro-${tema}`);
        e.fechar();
      }
    },
  });
}

module.exports = testes;
