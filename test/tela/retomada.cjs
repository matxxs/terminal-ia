// Conversas das IAs que voltam ao reabrir o app (src/shared/retomada.ts): abas pausadas, a capa "Retomando a conversa…", o sinal
// de pronto e o aviso da conversa que não voltou. Com a window.api falsa: window.falso.pronto e retomadaFalhou fazem o papel do main.
const assert = require('node:assert/strict');
const { aba, esperar, MAIS, projeto, ruins, term } = require('./apoio.cjs');

const TEMAS = ['classico', 'grafite', 'claro', 'dracula', 'nord', 'tokyo-night', 'catppuccin-mocha', 'one-dark', 'gruvbox-dark', 'solarized-dark',
  'solarized-light', 'github-light', 'catppuccin-latte'];
const claude = (n, nome, o = {}) => term(n, 'claude', { nome, ...o });
const pausada = (n, nome, o = {}) => claude(n, nome, { pausada: true, ...o });
/** A última linha como o main a manda: sem o código da conversa (src/main/sinal-pronto.ts, semConversa). */
const SEM_CONVERSA = 'No conversation found with session ID: …';
const CAPA = (id) => `#ct-${id}-corpo .ct-capa`;
const AVISO = (id) => `#ct-${id}-corpo .ct-retomada`;
const visivel = (j, seletor) => j.js(`document.querySelector(${JSON.stringify(seletor)})?.checkVisibility({ visibilityProperty: true }) ?? false`);
const falas = (j) => j.js(`[...document.querySelectorAll('#avisos .so-leitor')].map((e) => e.textContent)`);
const criados = async (j) => (await j.pedidos()).criar;
const ativos = async (j) => (await j.pedidos()).salvar.filter(([k]) => k === 'terminais.ativo').map(([, v]) => v);
const pequenos = (j, raiz) => j.js(`[...document.querySelectorAll(${JSON.stringify(raiz)})].filter((e) => e.checkVisibility())
  .map((e) => { const b = e.getBoundingClientRect(); return [e.className || e.tagName, Math.round(b.width), Math.round(b.height)]; }).filter(([, l, a]) => l < 32 || a < 32)`);

const cenarios = {
  async 'retomada: ao abrir, só a aba ativa retoma (a capa fica até o sinal de pronto); as outras ficam pausadas, com a palavra à vista'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes'), claude(3, 'Docs')], { config: { 'terminais.ativo': 't2' } });
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't2' }]], 'só a ativa');
    assert.equal(await j.vista(), 't2');
    assert.deepEqual([await j.rotulo('t1'), await j.rotulo('t2'), await j.rotulo('t3')],
      ['Claude Code - Login, pausada, retoma ao abrir', 'Claude Code - Testes, retomando a conversa', 'Claude Code - Docs, Aguardando']);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.ab-pausa')].filter((e) => e.checkVisibility()).map((e) => [e.closest('.ab-item').dataset.id, e.textContent])`),
      [['t1', 'pausada']]);
    assert.equal(await j.js(`document.querySelector('${aba('t1')} .ab-status').dataset.estado`), 'pausada');
    assert.deepEqual([await visivel(j, CAPA('t2')), await j.js(`document.querySelector('${CAPA('t2')}').textContent`)], [true, 'Retomando a conversa…']);
    assert.equal(await visivel(j, '#ct-t2-corpo .xterm-screen'), false, 'o xterm fica coberto enquanto a CLI redesenha');
    assert.ok((await falas(j)).includes('Retomando a conversa de Claude Code - Testes…'), JSON.stringify(await falas(j)));
    // O que a CLI escreve enquanto redesenha fica debaixo da capa: nada dele (nem um comando com o código) aparece na tela.
    await j.js(`window.falso.dados('t2', 'claude --resume 2b1f0c7e-1111-4222-8333-944445555666\\r\\n')`);
    assert.equal(await j.js(`document.body.innerText.includes('--resume') || document.body.innerText.includes('2b1f0c7e')`), false);
    const tamanhos = (await j.pedidos()).redimensionar.map(([id]) => id);
    assert.ok(tamanhos.includes('t2') && !tamanhos.includes('t1'), `só quem tem processo recebe o tamanho: ${tamanhos}`);
    await j.clicar(aba('t2')); // o foco espera na aba enquanto a capa cobre o terminal
    assert.equal(await j.foco(), 'Claude Code - Testes, retomando a conversa');
    await j.focar(MAIS);
    await j.clicar(CAPA('t2')); // clicar na capa não perde o foco: ele espera na aba
    assert.equal(await j.foco(), 'Claude Code - Testes, retomando a conversa');
    await j.js(`window.falso.pronto('t2')`);
    await j.ate(`!document.querySelector('${CAPA('t2')}').checkVisibility()`, 'a capa sai');
    assert.deepEqual([await j.rotulo('t2'), await j.foco(), await visivel(j, '#ct-t2-corpo .xterm-screen')],
      ['Claude Code - Testes, Aguardando', 'Entrada do terminal Claude Code - Testes', true]);
    await j.js(`window.falso.pronto('t2')`);
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't2' }]], 'nada abre de novo');
  },

  async 'retomada: sem a aba ativa gravada neste projeto, retoma a última; o sinal de pronto não tira o foco de quem foi para outro lugar'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { config: { 'terminais.ativo': 'de-outro-projeto' } });
    assert.deepEqual([await criados(j), await j.vista()], [[[1, 'claude', { retomar: 't2' }]], 't2']);
    await j.focar(MAIS);
    await j.js(`window.falso.pronto('t2')`);
    await j.ate(`!document.querySelector('${CAPA('t2')}').checkVisibility()`, 'a capa sai');
    assert.equal(await j.foco(), 'Novo terminal');
  },

  async 'retomada: abrir a aba pausada retoma a conversa dela, uma vez só; a aba à vista fica gravada para a próxima abertura'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { config: { 'terminais.ativo': 't2' } });
    await j.js(`window.falso.pronto('t2')`);
    await j.clicar(aba('t1'));
    await j.ate(`document.querySelector('${CAPA('t1')}').checkVisibility({ visibilityProperty: true })`, 'a capa da t1');
    assert.ok((await falas(j)).includes('Retomando a conversa de Claude Code - Login…'));
    await j.js(`window.falso.pronto('t1')`);
    await j.clicar(aba('t2'));
    await j.clicar(aba('t1'));
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't2' }], [1, 'claude', { retomar: 't1' }]]);
    assert.deepEqual(await ativos(j), ['t1', 't2', 't1']);
    assert.equal(await j.rotulo('t1'), 'Claude Code - Login, Sem status ainda');
  },

  async 'retomada: conversa que não voltou: o aviso no lugar do terminal, com a última linha e o foco em "Começar uma nova"; Enter abre uma nova no mesmo lugar'(abre) {
    const j = await abre([pausada(1, 'Login'), claude(2, 'Docs')], { config: { 'terminais.ativo': 't1' } });
    await j.js(`window.falso.retomadaFalhou('t1', ${JSON.stringify(SEM_CONVERSA)})`);
    await j.ate(`document.querySelector('${AVISO('t1')}').checkVisibility()`, 'o aviso');
    assert.deepEqual(await j.js(`(() => { const a = document.querySelector('${AVISO('t1')}');
      return [a.getAttribute('role'), document.getElementById(a.getAttribute('aria-labelledby')).textContent, a.querySelector('.ct-retomada-linha').textContent,
        [...a.querySelectorAll('button')].map((b) => b.textContent)]; })()`),
    ['group', 'Não deu para retomar esta conversa.', SEM_CONVERSA, ['Começar uma nova', 'Fechar aba']]);
    assert.deepEqual([await visivel(j, CAPA('t1')), await j.foco(), await j.rotulo('t1'), await j.avisos()],
      [false, 'Começar uma nova', 'Claude Code - Login, não deu para retomar', []]);
    assert.ok((await falas(j)).includes('Não deu para retomar a conversa de Claude Code - Login.'));
    await j.estado('t1', 'encerrado'); // o main manda o estado depois da falha: o aviso já disse tudo, sem a nota de encerrado
    assert.deepEqual([await j.foco(), await visivel(j, '#ct-t1-corpo .ct-nota'), await j.rotulo('t1')],
      ['Começar uma nova', false, 'Claude Code - Login, não deu para retomar']);
    await j.focar(MAIS);
    await j.clicar(`${AVISO('t1')} .ct-retomada-titulo`); // o fundo do aviso não perde o foco: ele vai para "Começar uma nova"
    assert.equal(await j.foco(), 'Começar uma nova');
    await j.tecla('Enter');
    await j.ate(`!!document.getElementById('ct-t1r-corpo') && document.querySelectorAll('.xterm-screen').length === 2`, 'a aba nova');
    assert.deepEqual((await criados(j)).at(-1), [1, 'claude', { substituir: 't1' }]);
    assert.deepEqual([await j.vista(), await j.abas()], ['t1r', ['Claude Code', 'Claude - Docs']]);
    await j.ate(`document.activeElement?.getAttribute('aria-label') === 'Entrada do terminal Claude Code'`, 'o foco no terminal novo');
  },

  async 'retomada: "Começar uma nova" com a pasta do projeto fora do ar mostra o motivo, e a aba fica como estava; com a pasta de volta, abre'(abre) {
    const j = await abre([pausada(1, 'Login'), claude(2, 'Docs')], { config: { 'terminais.ativo': 't1' } });
    await j.js(`window.falso.retomadaFalhou('t1', ${JSON.stringify(SEM_CONVERSA)})`);
    await j.estado('t1', 'encerrado');
    await j.ate(`document.querySelector('${AVISO('t1')}').checkVisibility()`, 'o aviso');
    const tela = async () => [await j.abas(), await j.vista(), await j.rotulo('t1'), await visivel(j, AVISO('t1')),
      await j.js(`document.querySelector('${AVISO('t1')} .ct-retomada-linha').textContent`), await j.foco()];
    const antes = await tela();
    await j.falhar('substituir');
    await j.clicar(`${AVISO('t1')} .ct-retomada-nova`);
    await j.ate(`document.querySelectorAll('.aviso').length === 1`, 'o motivo');
    assert.deepEqual([await j.avisos(), await tela(), (await j.pedidos()).fechar], [['A pasta escolhida não existe ou não é uma pasta.'], antes, []]);
    await j.falhar('substituir', false);
    await j.clicar(`${AVISO('t1')} .ct-retomada-nova`);
    await j.ate(`!!document.getElementById('ct-t1r-corpo') && document.querySelectorAll('.xterm-screen').length === 2`, 'a aba nova');
    assert.deepEqual((await criados(j)).slice(1), [[1, 'claude', { substituir: 't1' }], [1, 'claude', { substituir: 't1' }]]);
  },

  async 'retomada: o aviso da conversa que não voltou continua depois de ir a Configurações e voltar, com o foco em "Começar uma nova"'(abre) {
    const j = await abre([pausada(1, 'Login'), claude(2, 'Docs')], { config: { 'terminais.ativo': 't1' } });
    await j.js(`window.falso.retomadaFalhou('t1', ${JSON.stringify(SEM_CONVERSA)})`);
    await j.estado('t1', 'encerrado');
    await j.ate(`document.querySelector('${AVISO('t1')}').checkVisibility()`, 'o aviso');
    await j.configuracoes('tema');
    await j.clicar('[data-foco="nav-terminais"]');
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 2 && !!document.querySelector('${AVISO('t1')}')?.checkVisibility()`, 'o aviso de volta');
    assert.deepEqual([await j.vista(), await j.rotulo('t1'), await j.js(`document.querySelector('${AVISO('t1')} .ct-retomada-linha').textContent`),
      await visivel(j, CAPA('t1')), await visivel(j, '#ct-t1-corpo .ct-nota')],
    ['t1', 'Claude Code - Login, não deu para retomar', SEM_CONVERSA, false, false]);
    await j.ate(`document.activeElement?.textContent === 'Começar uma nova'`, 'o foco no aviso');
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't1' }]], 'nada retoma de novo');
    await j.tecla('Enter');
    await j.ate(`!!document.getElementById('ct-t1r-corpo')`, 'a aba nova');
    assert.deepEqual((await criados(j)).at(-1), [1, 'claude', { substituir: 't1' }]);
    // A aba nova não traz o aviso ao sair e voltar de novo.
    await j.configuracoes('tema');
    await j.clicar('[data-foco="nav-terminais"]');
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 2`, 'de volta');
    assert.equal(await j.js(`document.querySelectorAll('.ct-retomada:not([hidden])').length`), 0);
  },

  async 'retomada: a conversa que não volta enquanto se está em outra tela mostra o aviso ao voltar'(abre) {
    const j = await abre([pausada(1, 'Login'), claude(2, 'Docs')], { config: { 'terminais.ativo': 't1' } });
    await j.configuracoes('tema');
    await j.js(`window.falso.retomadaFalhou('t1', ${JSON.stringify(SEM_CONVERSA)})`);
    await j.estado('t1', 'encerrado');
    await j.clicar('[data-foco="nav-terminais"]');
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 2 && !!document.querySelector('${AVISO('t1')}')?.checkVisibility()`, 'o aviso');
    assert.deepEqual([await j.rotulo('t1'), await j.js(`document.querySelector('${AVISO('t1')} .ct-retomada-linha').textContent`)],
      ['Claude Code - Login, não deu para retomar', SEM_CONVERSA]);
    await j.ate(`document.activeElement?.textContent === 'Começar uma nova'`, 'o foco no aviso');
    // Na outra aba, o aviso da t1 não aparece; voltando a ela, sim, com o foco nele.
    await j.clicar(aba('t2'));
    assert.deepEqual([await j.vista(), await visivel(j, AVISO('t1'))], ['t2', false]);
    await j.clicar(aba('t1'));
    assert.deepEqual([await j.vista(), await j.foco()], ['t1', 'Começar uma nova']);
    // A última linha se marca com o mouse, de uma ponta à outra. O foco sai do botão para a tela, nunca para o xterm: a tecla
    // de copiar não é do app (atalhos-acoes.ts, foco "tela"), e o navegador copia o texto marcado, não uma seleção do xterm.
    const l = await j.caixa(`${AVISO('t1')} .ct-retomada-linha`);
    const y = Math.round(l.y + l.altura / 2);
    const [de, ate] = [{ x: Math.round(l.x + 1), y }, { x: Math.round(l.x + l.largura - 2), y }];
    j.pagina.sendInputEvent({ type: 'mouseMove', ...de });
    j.pagina.sendInputEvent({ type: 'mouseDown', ...de, button: 'left', clickCount: 1 });
    j.pagina.sendInputEvent({ type: 'mouseMove', ...ate, button: 'left', modifiers: ['leftButtonDown'] }); await esperar(60);
    j.pagina.sendInputEvent({ type: 'mouseUp', ...ate, button: 'left', clickCount: 1 }); await esperar(100);
    assert.deepEqual(await j.js(`[getSelection().toString().trim(), !!document.activeElement?.closest('.ct-linha, .xterm'), getSelection().anchorNode?.parentElement?.className]`),
      [SEM_CONVERSA, false, 'ct-retomada-linha']);
  },

  async 'retomada: andando pelas abas com as setas (ou Ctrl+Tab), só a aba que fica à vista um pouco retoma; o clique retoma na hora'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes'), pausada(3, 'Docs'), pausada(4, 'Build')], { config: { 'terminais.ativo': 't4' } });
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't4' }]]);
    await j.focar(aba('t4'));
    for (let i = 0; i < 3; i++) await j.tecla('Left');
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't4' }]], 'passar pelas abas não retoma nenhuma, nem a última na hora');
    assert.deepEqual([await j.vista(), await j.foco()], ['t1', 'Claude Code - Login, pausada, retoma ao abrir']);
    await j.ate(`document.querySelector('${aba('t1')}').getAttribute('aria-label') === 'Claude Code - Login, retomando a conversa'`, 't1 retoma depois da pausa');
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't4' }], [1, 'claude', { retomar: 't1' }]]);
    assert.deepEqual([await j.rotulo('t2'), await j.rotulo('t3')], ['Claude Code - Testes, pausada, retoma ao abrir', 'Claude Code - Docs, pausada, retoma ao abrir']);
    // Ctrl+Tab também espera; o clique em outra aba antes da pausa retoma só ela, na hora.
    await j.tecla('Tab', ['control']);
    assert.deepEqual([await j.vista(), (await criados(j)).length], ['t2', 2], 'Ctrl+Tab espera');
    await j.clicar(aba('t3'));
    assert.deepEqual((await criados(j)).at(-1), [1, 'claude', { retomar: 't3' }], 'o clique retoma na hora');
    await esperar(600);
    assert.deepEqual([(await criados(j)).length, await j.rotulo('t2')], [3, 'Claude Code - Testes, pausada, retoma ao abrir'], 'a t2 saiu da vista antes da pausa');
  },

  async 'retomada: a gravação da aba à vista que falha vai de novo na próxima vez'(abre) {
    const j = await abre([claude(1, 'Login'), claude(2, 'Testes')], { config: { 'terminais.ativo': 't2' } });
    await j.falhar('salvar');
    await j.clicar(aba('t1'));
    await j.falhar('salvar', false);
    await j.clicar(aba('t1')); // a mesma aba: a gravação que falhou vai de novo
    await j.clicar(aba('t1'));
    assert.deepEqual(await ativos(j), ['t1', 't1'], 'gravada, não grava mais');
  },

  async 'retomada: "Fechar aba" fecha sem perguntar e a vizinha pausada retoma; o main recusar a retomada mostra o erro e o aviso'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes'), pausada(3, 'Docs')], { config: { 'terminais.ativo': 't1' } });
    await j.js(`window.falso.retomadaFalhou('t1', null)`);
    await j.ate(`document.querySelector('${AVISO('t1')}').checkVisibility()`, 'o aviso');
    assert.equal(await visivel(j, `${AVISO('t1')} .ct-retomada-linha`), false, 'sem a última linha, nada no lugar dela');
    await j.clicar(`${AVISO('t1')} .ct-retomada-fechar`);
    await j.ate(`!document.getElementById('ct-t1-corpo')`, 'a aba fechou');
    assert.deepEqual([await j.modal(), (await j.pedidos()).fechar, await j.vista()], [null, ['t1'], 't2']);
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't1' }], [1, 'claude', { retomar: 't2' }]]);
    await j.js(`window.falso.pronto('t2')`);
    await j.falhar('retomar');
    await j.clicar(aba('t3'));
    await j.ate(`document.querySelector('${AVISO('t3')}').checkVisibility()`, 'o aviso da t3');
    assert.deepEqual([await j.avisos(), await j.rotulo('t3'), await j.foco()],
      [['Esta aba não tem conversa para retomar.'], 'Claude Code - Docs, não deu para retomar', 'Começar uma nova']);
  },

  async 'retomada: a capa sem pronto nem falha (o app encerrou o processo, ou ele não abriu) sai, e a aba fica como as encerradas'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { config: { 'terminais.ativo': 't1' } });
    await j.clicar(aba('t2')); // a t2 retoma; a t1 continua retomando fora da vista
    await j.ate(`document.querySelector('${CAPA('t2')}').checkVisibility({ visibilityProperty: true })`, 'a capa da t2');
    assert.deepEqual([await criados(j), await j.foco()],
      [[[1, 'claude', { retomar: 't1' }], [1, 'claude', { retomar: 't2' }]], 'Claude Code - Testes, retomando a conversa']);
    await j.estado('t2', 'encerrado'); // ex.: a instalação de uma atualização encerrou os processos e falhou, e o app continuou aberto
    await j.ate(`!document.querySelector('${CAPA('t2')}').checkVisibility()`, 'a capa sai');
    assert.deepEqual([await visivel(j, AVISO('t2')), await visivel(j, '#ct-t2-corpo .ct-nota'), await visivel(j, '#ct-t2-corpo .xterm-screen'), await j.rotulo('t2'), await j.foco()],
      [false, true, true, 'Claude Code - Testes, Encerrado', 'Entrada do terminal Claude Code - Testes']);
    await j.estado('t1', 'indisponivel');
    await j.ate(`!document.getElementById('ct-t1-corpo').dataset.retomada`, 'a t1 sai da capa');
    await j.js(`window.falso.pronto('t1')`); // nada mais muda
    assert.equal(await j.rotulo('t1'), 'Claude Code - Login, Indisponível');
    await j.clicar(aba('t1'));
    assert.deepEqual([await visivel(j, CAPA('t1')), await visivel(j, AVISO('t1')), await visivel(j, '#ct-t1-corpo .ct-nota'), (await criados(j)).length],
      [false, false, true, 2]);
  },

  async 'retomada: lado a lado, a aba à vista de cada lado retoma; o lado escondido só ao aparecer; o lado em uso grava a aba dele'(abre) {
    const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
    const lados = { 'projetos.ladoALado': true, 'projetos.lados': { ids: [1, 2], proporcao: 0.5, emUso: 0 } };
    const terminais = [pausada(1, 'Login'), pausada(2, 'Testes'), pausada(3, 'Docs', { projetoId: 2 }), pausada(4, 'Notas', { projetoId: 2 })];
    // Estreita: só o lado em uso cabe, e só ele retoma.
    const j = await abre(terminais, { projetos, config: { ...lados, 'terminais.ativo': 't1' }, xterms: 4, largura: 884, altura: 561 });
    assert.deepEqual([await criados(j), await ativos(j)], [[[1, 'claude', { retomar: 't1' }]], []]);
    assert.equal(await j.rotulo('t4'), 'Claude Code - Notas, pausada, retoma ao abrir');
    j.janela.setContentSize(1280, 800);
    await j.ate(`document.getElementById('ct-t4-corpo').dataset.retomada === 'retomando'`, 'o outro lado aparece e retoma');
    assert.deepEqual([await criados(j), await ativos(j)], [[[1, 'claude', { retomar: 't1' }], [2, 'claude', { retomar: 't4' }]], []]);
    await j.clicar(CAPA('t4')); // o outro lado fica em uso: a aba dele é a ativa
    await j.ate(`window.falso.pedidos().salvar.some(([k, v]) => k === 'terminais.ativo' && v === 't4')`, 'gravou a t4');
    assert.deepEqual([await j.rotulo('t2'), await j.rotulo('t3'), (await criados(j)).length],
      ['Claude Code - Testes, pausada, retoma ao abrir', 'Claude Code - Docs, pausada, retoma ao abrir', 2]);
  },

  async 'retomada: a aba ativa gravada vale depois de recarregar a página, como ao reabrir o app'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { lembrar: true });
    assert.deepEqual(await criados(j), [[1, 'claude', { retomar: 't2' }]], 'sem nada gravado: a última');
    await j.js(`window.falso.pronto('t2')`);
    await j.clicar(aba('t1'));
    await j.ate(`window.falso.pedidos().salvar.some(([k, v]) => k === 'terminais.ativo' && v === 't1')`, 'gravou a t1');
    const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
    j.pagina.reload();
    await pronta;
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 2 && !document.querySelector('.tt-rodape').textContent.includes('Carregando')`, 'recarregada');
    assert.deepEqual([await criados(j), await j.vista()], [[[1, 'claude', { retomar: 't1' }]], 't1']);
  },

  async 'retomada: textos de 12px ou mais, alvos de 32px, foco visível e contraste AA nos 13 temas (capa, aviso e aba pausada)'(abre) {
    for (const tema of TEMAS) {
      const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { tema, config: { 'terminais.ativo': 't1' } });
      assert.deepEqual(await ruins(j, `${CAPA('t1')} *, .ab-pausa`), [], `${tema}: capa e aba pausada`);
      await j.js(`window.falso.retomadaFalhou('t1', ${JSON.stringify(SEM_CONVERSA)})`);
      await j.ate(`document.querySelector('${AVISO('t1')}').checkVisibility()`, 'o aviso');
      assert.deepEqual(await ruins(j, `${AVISO('t1')} *`), [], `${tema}: aviso`);
      assert.deepEqual(await pequenos(j, `${AVISO('t1')} button`), [], `${tema}: botões`);
      await j.tecla('Tab');
      assert.deepEqual([await j.foco(), await j.js(`document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none'`)],
        ['Fechar aba', true], `${tema}: foco visível`);
      j.fechar();
    }
  },

  async 'retomada: com "reduzir movimento", o ponto da capa fica parado e à vista; fora da vista, ele nunca pulsa'(abre) {
    const j = await abre([pausada(1, 'Login'), pausada(2, 'Testes')], { config: { 'terminais.ativo': 't1' } });
    const ponto = () => j.js(`(() => { const p = document.querySelector('${CAPA('t1')} .ct-capa-ponto'); return [p.checkVisibility(), p.getAnimations().length]; })()`);
    assert.deepEqual(await ponto(), [true, 1]);
    assert.equal(await j.js(`document.querySelector('${CAPA('t2')} .ct-capa-ponto').getAnimations().length`), 0, 'a aba pausada fora da vista');
    const d = j.pagina.debugger;
    d.attach('1.3');
    await d.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.deepEqual(await ponto(), [true, 0]);
    d.detach();
  },
};

module.exports = cenarios;
