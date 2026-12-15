// Testes da tela com dois projetos lado a lado (Configurações → "Mostrar dois projetos lado a lado"). Quem roda é janela.cjs.
// Copiar e colar só com eventos criados na página (j.sintetica) e a área de transferência de mentira.
const assert = require('node:assert/strict');
const { aba, esperar, projeto, term, TODOS } = require('./apoio.cjs');

const CS = ['control', 'shift'];
const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro'), projeto(3, 'terceiro')];
const ligada = (ids, emUso = 0, proporcao = 0.5) => ({ 'projetos.ladoALado': true, 'projetos.lados': { ids, proporcao, emUso } });
const de = (projetoId) => (n, tipo, o = {}) => term(n, tipo, { projetoId, ...o });
const [p1, p2, p3] = [de(1), de(2), de(3)];
/** O lado na posição i (0, a esquerda), contando os escondidos. */
// As telas de projeto guardadas (fora da vista: montadas, invisíveis e inertes) não contam.
const LADO = (i) => `#principal > :nth-child(${i + 1} of section.tt:not(.tt-guardada))`;
const XL = (i) => `${LADO(i)} .ld-cab button`;
const TELA = (id) => `#ct-${id}-corpo .xterm-screen`;
const DIV = '.ld-divisoria';
// Com três projetos e o Chat, "Configurações" fica abaixo do que a lista mostra: rola até ele, como a pessoa faria.
const clicarRolando = async (j, s) => { await j.js(`document.querySelector(${JSON.stringify(s)}).scrollIntoView({ block: 'center' })`); await j.clicar(s); };
// A caixa "Mostrar dois projetos lado a lado" está em Configurações > Parâmetros; os temas, em Configurações > Tema.
const SECAO = { configuracoes: 'parametros', aparencia: 'tema' };
const ir = (j, tela) => (SECAO[tela] ? j.configuracoes(SECAO[tela]) : clicarRolando(j, `[data-foco="nav-${tela}"]`));
const projetoNoMenu = (j, id) => clicarRolando(j, `[data-foco="projeto-${id}"]`);
/** Clica, com o mouse, no item do menu aberto do lado i que começa com o texto. */
async function noMenuDoLado(j, i, texto) {
  const p = await j.js(`(() => { const b = [...document.querySelectorAll('${LADO(i)} .menu:popover-open .menu-item')].find((e) => e.textContent.startsWith(${JSON.stringify(texto)})).getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
  j.apertar(p); await esperar(150);
}

/** O que os testes perguntam à tela sobre os lados. */
function ld(j) {
  const nome = `(s) => s.querySelector('h1').textContent.slice('Terminais de '.length)`;
  const l = {
    /** Da esquerda para a direita: o projeto, "em uso" e "escondido". */
    lados: () => j.js(`[...document.querySelectorAll('#principal > section.tt:not(.tt-guardada)')].map((s) => [(${nome})(s), s.classList.contains('ld-em-uso') && 'em uso', s.inert && 'escondido'].filter(Boolean).join(' '))`),
    /** "<projeto> <terminal>", "<projeto> aba <terminal>", "<projeto> painel <agente>", ou o que tem o foco fora dos lados. */
    onde: () => j.js(`(() => {
      const a = document.activeElement;
      if (a === document.body) return 'body';
      const s = a.closest('#principal > section.tt'); const c = a.closest('.ct-corpo'); const p = a.closest('.sa-painel');
      const oque = p ? 'painel ' + p.id.split(':')[2] : c && a.matches('.xterm-helper-textarea') ? c.id.slice(3, -6)
        : a.matches('.ab-aba') ? 'aba ' + a.id.slice(3, -4) : (a.getAttribute('aria-label') ?? a.className);
      return s ? (${nome})(s) + ' ' + oque : (a.dataset.foco ?? (a.id || a.className)); })()`),
    /** Os projetos no menu lateral, com * no aberto e o que o leitor de tela ouve sobre o lado. */
    menu: () => j.js(`[...document.querySelectorAll('.nav-projeto')].map((b) => (b.getAttribute('aria-current') ? '*' : '') + b.querySelector('.nav-rotulo').textContent
      + [...b.querySelectorAll(':scope > .so-leitor')].map((s) => s.textContent).join(''))`),
    /** O terminal à vista em cada lado ('' no lado escondido ou sem terminais). */
    vistas: () => j.js(`[...document.querySelectorAll('#principal > section.tt:not(.tt-guardada)')].map((s) => [...s.querySelectorAll('.ct-corpo')]
      .filter((c) => c.checkVisibility({ visibilityProperty: true })).map((c) => c.id.slice(3, -6)).join())`),
    /** O rodapé que aparece (só há um). */
    rodape: () => j.js(`[...document.querySelectorAll('.tt-rodape')].filter((r) => r.checkVisibility({ visibilityProperty: true }))
      .map((r) => [...r.querySelectorAll('p:not([hidden])')].map((p) => p.textContent).join(' · '))`),
    larguras: () => j.js(`[...document.querySelectorAll('#principal > section.tt, ${DIV}')].filter((e) => e.checkVisibility({ visibilityProperty: true }))
      .map((e) => Math.round(e.getBoundingClientRect().width))`),
    /** Os nomes e os X aparecem (só com dois à vista). */
    cabecas: () => j.js(`[...document.querySelectorAll('.ld-cab')].filter((c) => c.checkVisibility({ visibilityProperty: true })).length`),
    async pronto(xterms, oQue = 'lados prontos') {
      await j.ate(`${TODOS('.xterm-screen')}.length === ${xterms} && !${TODOS('.tt-rodape')}.some((r) => r.textContent.includes('Carregando'))`, oQue);
      await j.assentar();
    },
    /** Guarda os elementos dos terminais: `mesmos` diz se nenhum foi recriado. */
    marcar: () => j.js(`window.marcados = [...document.querySelectorAll('.ct-corpo')].map((c) => [c.id, c]); 0`),
    mesmos: () => j.js(`window.marcados.filter(([id, c]) => document.getElementById(id) !== c).map(([id]) => id)`),
    gravados: async () => (await j.pedidos()).salvar.filter(([k]) => k.startsWith('projetos.')),
  };
  return l;
}

/** Pedidos de tamanho ao PTY desde a última vez que se perguntou, depois de a tela parar. */
async function contador(j) {
  let antes = (await j.pedidos()).redimensionar.length;
  return async () => {
    await j.assentar(); await esperar(250); await j.assentar();
    const todos = (await j.pedidos()).redimensionar;
    const novos = todos.slice(antes);
    antes = todos.length;
    return novos.map(([id]) => id).sort();
  };
}

const dois = () => [p1(1, 'claude'), p1(2, 'codex'), p2(3, 'codex'), p2(4, 'claude'), p3(5, 'comum')];

const cenarios = {
  async 'lado a lado: a caixa em Configurações liga e desliga com terminais trabalhando; ninguém é criado, e desligada é como antes'(abre) {
    const j = await abre(dois(), { projetos });
    const l = ld(j);
    await j.js(`window.saida = setInterval(() => { for (const id of ['t1', 't2', 't3', 't4', 't5']) window.falso.dados(id, 'linha\\r\\n'); }, 30); 0`);
    assert.equal(await j.js(`document.querySelector('.ld-cab, ${DIV}')`), null);
    await ir(j, 'configuracoes');
    assert.equal(await j.js(`document.getElementById('cf-lados').checked`), false, 'vem desligada');
    await j.clicar('#cf-lados');
    assert.deepEqual(await l.gravados(), [['projetos.ladoALado', true], ['projetos.lados', { ids: [1, 2], proporcao: 0.5, emUso: 0 }]]);
    assert.deepEqual(await l.menu(), ['*exemplo, à vista à esquerda, em uso', 'outro, à vista à direita', 'terceiro']);
    await ir(j, 'terminais'); await l.pronto(4);
    assert.deepEqual([await l.lados(), await l.cabecas(), await l.rodape()], [['exemplo em uso', 'outro'], 2, ['exemplo · ramo main · 2 terminais']]);
    // Desligada: fica o projeto do lado em uso, como se nunca tivesse havido outro.
    await projetoNoMenu(j, 2);
    await ir(j, 'configuracoes'); await j.clicar('#cf-lados');
    assert.deepEqual((await l.gravados()).slice(-1), [['projetos.ladoALado', false]]);
    await ir(j, 'terminais'); await l.pronto(2);
    assert.deepEqual([await l.lados(), await l.cabecas(), await l.menu()], [['outro'], 0, ['exemplo', '*outro', 'terceiro']]);
    // O nome da tela é o título dela (o id leva o prefixo da tela: tt, tt2…, porque a de exemplo segue montada, guardada).
    assert.equal(await j.js(`(() => { const s = document.querySelector('#principal > section.tt:not(.tt-guardada)'); return s.getAttribute('aria-labelledby') === s.querySelector('h1').id; })()`), true);
    // Ligada de novo com "outro" aberto: ele à esquerda, e à direita o primeiro com terminais.
    await ir(j, 'configuracoes'); await j.clicar('#cf-lados'); await ir(j, 'terminais'); await l.pronto(4);
    assert.deepEqual(await l.lados(), ['outro em uso', 'exemplo']);
    await j.js('clearInterval(window.saida)');
    assert.deepEqual([(await j.pedidos()).criar, (await j.pedidos()).fechar, await j.avisos()], [[], [], []]);
  },

  async 'lado a lado: clique num projeto em cada caso da regra 5; o outro lado não é recriado nem redimensionado'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1]) });
    const l = ld(j);
    assert.deepEqual([await l.lados(), await l.cabecas(), await j.js(`!!document.querySelector('${DIV}')`)], [['exemplo em uso'], 0, false], 'um só: sem nome, sem X');
    const medir = await contador(j);
    // Só um à vista: abre ao lado, e o foco vai para ele.
    await j.clicar(TELA('t2')); await projetoNoMenu(j, 2); await l.pronto(4, 'outro ao lado');
    await j.ate(`document.activeElement.closest('#ct-t4-corpo')`, 'foco no terminal de outro');
    assert.deepEqual([await l.lados(), await l.menu(), await l.rodape()],
      [['exemplo', 'outro em uso'], ['exemplo, à vista à esquerda', '*outro, à vista à direita, em uso', 'terceiro'], ['outro · ramo main · 2 terminais']]);
    assert.deepEqual(await medir(), ['t1', 't2', 't3', 't4'], 'exemplo ficou mais estreito; outro abriu: um pedido por terminal');
    await l.marcar();
    // Já à vista: vai para o lado dele.
    await projetoNoMenu(j, 1);
    assert.deepEqual([await l.lados(), await l.onde()], [['exemplo em uso', 'outro'], 'exemplo t2']);
    // Os dois ocupados: troca o lado em uso, no mesmo lugar.
    await projetoNoMenu(j, 3); await l.pronto(3, 'terceiro no lugar de exemplo');
    await j.ate(`document.activeElement.closest('#ct-t5-corpo')`, 'foco no terminal de terceiro');
    // O de exemplo sai da vista, mas a tela dele fica montada, guardada: nada é recriado.
    assert.deepEqual([await l.lados(), await l.mesmos()], [['terceiro em uso', 'outro'], []]);
    await l.marcar();
    await projetoNoMenu(j, 3);
    await j.clicar(TELA('t4')); await projetoNoMenu(j, 1); await l.pronto(3, 'exemplo no lugar de outro');
    assert.deepEqual([await l.lados(), await l.onde()], [['terceiro', 'exemplo em uso'], 'exemplo t2']);
    assert.deepEqual(await l.mesmos(), [], 'exemplo volta com os mesmos terminais, e o de outro fica guardado');
    // exemplo volta (agora à direita) com a mesma largura que tinha à esquerda: não repete o tamanho. O lado que ficou não mudou.
    assert.deepEqual(await medir(), ['t5'], 'só o montado agora pede o tamanho');
    assert.equal(new Set((await l.lados()).map((s) => s.split(' ')[0])).size, 2);
  },

  async 'lado a lado: X de cada lado e "Fechar projeto" tiram da vista; o outro fica com a largura toda e os terminais seguem'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2]), xterms: 4 });
    const l = ld(j);
    await l.pronto(4);
    const toda = await j.js(`Math.round(document.getElementById('principal').getBoundingClientRect().width)`);
    await j.clicar(TELA('t2'));
    const x = await j.meio(XL(1));
    j.apertar(x, 1); j.apertar(x, 2); await esperar(200); // clique duplo: o segundo clique não abre o "⋯" que ficou embaixo
    assert.deepEqual([await l.lados(), await l.larguras(), await l.cabecas(), await l.onde(), await j.menu()], [['exemplo em uso'], [toda], 0, 'exemplo t2', null]);
    await projetoNoMenu(j, 2); await l.pronto(4);
    await j.clicar(XL(0));
    assert.deepEqual([await l.lados(), await l.onde(), await l.menu()], [['outro em uso'], 'outro t4', ['exemplo', '*outro', 'terceiro']]);
    // Pelo teclado: o foco vai para o terminal do lado que ficou.
    await projetoNoMenu(j, 1); await l.pronto(4);
    assert.deepEqual(await l.lados(), ['outro', 'exemplo em uso']);
    await j.focar(XL(0)); await j.tecla('Enter');
    assert.deepEqual([await l.lados(), await l.onde()], [['exemplo em uso'], 'exemplo t2']);
    // "Fechar projeto", com dois à vista, é o mesmo X; sozinho, volta ao Início como sempre.
    await projetoNoMenu(j, 3); await l.pronto(3);
    await j.clicar(`${LADO(1)} .tt-projeto`); await noMenuDoLado(j, 1, 'Fechar projeto');
    assert.deepEqual([await l.lados(), await l.onde()], [['exemplo em uso'], 'exemplo t2']);
    await j.clicar(`${LADO(0)} .tt-projeto`); await noMenuDoLado(j, 0, 'Fechar projeto');
    assert.equal(await j.js(`document.querySelector('[data-foco="nav-inicio"]').getAttribute('aria-current')`), 'page');
    assert.deepEqual([(await j.pedidos()).fechar, (await l.gravados()).at(-1)], [[], ['projetos.lados', { ids: [], proporcao: 0.5, emUso: 0 }]]);
  },

  async 'lado a lado: clique duplo no X da esquerda não renomeia o terminal que fica embaixo do mouse, do outro projeto'(abre) {
    // À direita, um terminal que se pode renomear fica onde estava o X da esquerda quando a linha dos nomes some.
    const j = await abre([p1(1, 'codex'), p2(2, 'codex'), p2(3, 'comum')], { projetos, config: ligada([1, 2]), xterms: 3 });
    const l = ld(j);
    await l.pronto(3);
    await j.clicar(aba('t3')); // a barra da direita lembra a última aba clicada: é ela que o clique duplo renomearia
    await j.clicar(TELA('t1'));
    const x = await j.meio(XL(0));
    j.apertar(x, 1); j.apertar(x, 2); await esperar(300);
    assert.deepEqual([await l.lados(), await j.modal(), await j.menu(), await l.onde()], [['outro em uso'], null, null, 'outro t3']);
    assert.deepEqual((await j.pedidos()).renomear, []);
  },

  async 'lado a lado: clicar no X do lado fora de uso não leva o teclado para ele: o que se digita no clique vai para o que fica'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2]), xterms: 4 });
    const l = ld(j);
    await l.pronto(4);
    await j.clicar(TELA('t2'));
    const antes = (await l.gravados()).length;
    const x = await j.meio(XL(1));
    j.pagina.sendInputEvent({ type: 'mouseMove', ...x });
    j.pagina.sendInputEvent({ type: 'mouseDown', ...x, button: 'left', clickCount: 1 });
    await esperar(100);
    await j.tecla('q'); // ainda com o botão apertado
    j.pagina.sendInputEvent({ type: 'mouseUp', ...x, button: 'left', clickCount: 1 });
    await esperar(200);
    assert.deepEqual([await l.lados(), await l.onde(), (await j.pedidos()).escrever], [['exemplo em uso'], 'exemplo t2', [['t2', 'q']]]);
    assert.deepEqual((await l.gravados()).slice(antes), [['projetos.lados', { ids: [1], proporcao: 0.5, emUso: 0 }]], 'gravou uma vez');
  },

  async 'lado a lado: Tab para dentro do outro lado o põe em uso'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2]), xterms: 4 });
    const l = ld(j);
    await l.pronto(4);
    await j.clicar(TELA('t2'));
    await j.focar(DIV); await j.tecla('Tab');
    assert.match(await l.onde(), /^outro /);
    assert.deepEqual([await l.lados(), await l.rodape()], [['exemplo', 'outro em uso'], ['outro · ramo main · 2 terminais']]);
    await j.tecla('Tab', ['shift']); await j.tecla('Tab', ['shift']);
    assert.match(await l.onde(), /^exemplo /);
    assert.deepEqual(await l.lados(), ['exemplo em uso', 'outro']);
  },

  async 'lado a lado: clique no vazio da barra de abas do outro lado o põe em uso, com o teclado no terminal dele'(abre) {
    const j = await abre([p1(1, 'codex'), p2(2, 'codex')], { projetos, config: ligada([1, 2]), xterms: 2 });
    const l = ld(j);
    await l.pronto(2);
    await j.clicar(TELA('t1'));
    const vazio = await j.js(`(() => { const s = '${LADO(1)}'; const mais = document.querySelector(s + ' [aria-label="Novo terminal"].btn-icone').getBoundingClientRect();
      const tres = document.querySelector(s + ' .tt-projeto').getBoundingClientRect();
      return { x: Math.round((mais.right + tres.left) / 2), y: Math.round(mais.top + mais.height / 2), folga: tres.left - mais.right }; })()`);
    assert.ok(vazio.folga > 20, `há vazio entre o "+" e o "⋯": ${vazio.folga}px`);
    assert.equal(await j.js(`document.elementFromPoint(${vazio.x}, ${vazio.y}).closest('button')`), null, 'o ponto não é um botão');
    j.apertar(vazio); await esperar(200);
    assert.deepEqual([await l.lados(), await l.onde()], [['exemplo', 'outro em uso'], 'outro t2']);
    await j.tecla('w');
    assert.deepEqual((await j.pedidos()).escrever, [['t2', 'w']]);
  },

  async 'lado a lado: projeto removido à vista sai da vista com o aviso; o outro fica; sem nenhum, vai para o Início'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2]), xterms: 4 });
    const l = ld(j);
    // A pasta sumiu e tem terminais guardados: a pergunta antes de sair (os textos estão em listagens.cjs).
    const removerDoApp = async (id) => {
      await projetoNoMenu(j, id);
      await j.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta');
      await j.clicar('#modal-acoes .btn-primario');
    };
    await l.pronto(4);
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\outro')`);
    await removerDoApp(2);
    await j.ate(`${TODOS('.xterm-screen')}.length === 2`, 'outro saiu');
    assert.deepEqual([await l.lados(), await l.menu(), await l.onde()], [['exemplo em uso'], ['*exemplo', 'terceiro'], 'exemplo t2']);
    assert.deepEqual(await j.avisos(), ['A pasta C:\\projetos\\outro não existe mais e foi removida dos recentes.']);
    assert.deepEqual((await l.gravados()).at(-1), ['projetos.lados', { ids: [1], proporcao: 0.5, emUso: 0 }]);
    await projetoNoMenu(j, 3); await l.pronto(3);
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\exemplo')`);
    await removerDoApp(1);
    await j.ate(`${TODOS('.xterm-screen')}.length === 1`, 'exemplo saiu');
    assert.deepEqual([await l.lados(), await l.onde()], [['terceiro em uso'], 'terceiro t5']);
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\terceiro')`);
    await removerDoApp(3);
    await j.ate(`document.querySelector('[data-foco="nav-inicio"]').getAttribute('aria-current') === 'page'`, 'Início');
    assert.equal((await j.pedidos()).fechar.length, 0);
  },

  async 'lado a lado: janela estreita mostra só o lado em uso, e os dois voltam; um pedido por terminal, e nenhum ao trocar de lado'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2]), xterms: 4 });
    const l = ld(j);
    await l.pronto(4); await l.marcar();
    await j.clicar(TELA('t2'));
    const medir = await contador(j);
    j.janela.setContentSize(884, 561);
    assert.deepEqual(await medir(), ['t1', 't2', 't3', 't4']);
    assert.deepEqual([await l.lados(), await l.cabecas(), await l.vistas(), await l.rodape(), await l.menu(), await l.onde()],
      [['exemplo em uso', 'outro escondido'], 0, ['t2', ''], ['exemplo · ramo main · 2 terminais'], ['*exemplo', 'outro', 'terceiro'], 'exemplo t2']);
    assert.equal(await j.js(`!!document.querySelector('${DIV}')`), false);
    await j.tecla('P', CS); // sem dois à vista, o atalho não é do app
    assert.deepEqual(await l.lados(), ['exemplo em uso', 'outro escondido']);
    // O terminal à vista do lado escondido que termina sozinho vira aviso, como um de fora da vista.
    await j.estado('t4', 'encerrado');
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent.endsWith('foi encerrado'))`, 'aviso do escondido');
    await medir(); // a nota de "encerrado" acima do terminal muda a altura dele
    // Estreita, a regra do clique é a mesma: o escondido aparece no lugar.
    await projetoNoMenu(j, 2);
    assert.deepEqual([await l.lados(), await l.onde(), await l.rodape()], [['exemplo escondido', 'outro em uso'], 'outro t4', ['outro · ramo main · 2 terminais']]);
    await projetoNoMenu(j, 3); await l.pronto(3);
    assert.deepEqual(await l.lados(), ['exemplo escondido', 'terceiro em uso']);
    await projetoNoMenu(j, 1);
    assert.deepEqual(await medir(), ['t5'], 'só o que abriu agora');
    j.janela.setContentSize(1280, 800);
    assert.deepEqual(await medir(), ['t1', 't2', 't5']);
    // Os de outro não pedem tamanho: a tela dele ficou guardada, montada (nada recriado), e só se ajusta quando aparece.
    assert.deepEqual([await l.lados(), await l.cabecas(), await l.onde(), await l.mesmos()], [['exemplo em uso', 'terceiro'], 2, 'exemplo t2', []]);
  },

  async 'lado a lado: divisória pelo mouse, pelo teclado e com clique duplo; os terminais só pedem tamanho quando ela para'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2]), xterms: 4 });
    const l = ld(j);
    await l.pronto(4);
    await j.clicar(TELA('t2'));
    const medir = await contador(j);
    const [e0, , d0] = await l.larguras();
    assert.equal(e0, d0);
    const { x, y } = await j.meio(DIV);
    j.pagina.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    for (let d = 10; d <= 100; d += 10) { j.pagina.sendInputEvent({ type: 'mouseMove', x: x + d, y, button: 'left', modifiers: ['leftButtonDown'] }); await esperar(40); }
    await j.assentar(); // janela oculta: os movimentos do ponteiro chegam a cada quadro desenhado
    assert.equal((await l.larguras())[0], e0 + 100, 'a largura muda enquanto arrasta');
    assert.deepEqual(await medir(), [], 'com a divisória na mão, nenhum pedido');
    assert.deepEqual(await l.gravados(), []);
    j.pagina.sendInputEvent({ type: 'mouseUp', x: x + 100, y, button: 'left', clickCount: 1 });
    assert.deepEqual(await medir(), ['t1', 't2', 't3', 't4']);
    assert.equal((await l.gravados()).length, 1);
    assert.equal(await l.onde(), 'exemplo t2', 'arrastar não tira o teclado do terminal');
    // Teclado: setas, a tecla segurada, Home, End e Enter.
    await j.focar(DIV);
    const faixa = () => j.js(`['aria-valuemin', 'aria-valuenow', 'aria-valuemax'].map((a) => Number(document.querySelector('${DIV}').getAttribute(a)))`);
    const [min, , max] = await faixa();
    await j.tecla('Left'); await j.tecla('Left');
    assert.equal((await l.larguras())[0], e0 + 100 - 48);
    await j.segurar('Right', 4);
    assert.deepEqual(await medir(), ['t1', 't2', 't3', 't4'], 'um pedido por terminal depois que a tecla é solta');
    for (const [tecla, agora] of [['Home', min], ['End', max], ['Enter', 50]]) { await j.tecla(tecla); assert.equal((await faixa())[1], agora, tecla); }
    assert.deepEqual([(await l.larguras())[0], await j.js(`document.querySelector('${DIV}').getAttribute('aria-valuetext')`)], [e0, 'exemplo com 50% da largura']);
    // Cada lado com no mínimo 400px.
    await j.tecla('Home');
    assert.equal((await l.larguras())[0], 400);
    await j.cliqueDuplo(DIV);
    assert.deepEqual([(await l.larguras())[0], (await l.gravados()).at(-1)[1].proporcao], [e0, 0.5]);
    await medir();
    // Outras teclas não são dela; Tab sai dela para o lado da direita.
    await j.tecla('Up'); await j.tecla('Tab');
    assert.match(await l.onde(), /^outro /);
    assert.deepEqual(await medir(), []);
  },

  async 'lado a lado: digitar num lado enquanto o outro abre terminal, termina e mostra painel de subagente'(abre) {
    const j = await abre([p1(1, 'claude'), p2(2, 'claude')], { projetos, config: ligada([1, 2]), demoras: { criar: 700 }, xterms: 2 });
    const l = ld(j);
    await l.pronto(2);
    await j.clicar(`${LADO(1)} [aria-label="Novo terminal"].btn-icone`); await j.tecla('Enter'); // Claude Code, que demora
    await j.clicar(TELA('t1'));
    for (const letra of 'abc') await j.tecla(letra);
    await l.pronto(3, 'terminal novo à direita');
    await j.estado('t2', 'encerrado');
    await j.js(`window.falso.iniciarSub('t2', 'b'); window.falso.textoSub('t2', 'b', 'lendo arquivos')`);
    await j.ate(`!!document.querySelector('[id="sub:t2:b"]')`, 'painel à direita');
    for (const letra of 'de') await j.tecla(letra);
    await j.assentar();
    assert.deepEqual([await l.lados(), await l.onde(), await l.vistas()], [['exemplo em uso', 'outro'], 'exemplo t1', ['t1', 't2']]);
    assert.deepEqual((await j.pedidos()).escrever, ['a', 'b', 'c', 'd', 'e'].map((c) => ['t1', c]));
    assert.deepEqual(await j.avisos(), [], 'o terminal que terminou à vista do outro lado não vira aviso');
  },

  async 'lado a lado: atalhos de abas e do terminal valem para o lado em uso, com cada lado; F6 e Shift+F6 ficam no lado'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2]), xterms: 4 });
    const l = ld(j);
    await l.pronto(4);
    for (const [i, [a, b], projetoId] of [[0, ['t2', 't1'], 1], [1, ['t4', 't3'], 2]]) {
      const nome = i === 0 ? 'exemplo' : 'outro';
      const outro = await l.vistas().then((v) => v[1 - i]);
      await j.clicar(TELA(a));
      assert.equal(await l.onde(), `${nome} ${a}`);
      await j.tecla('Tab', ['control']);
      assert.deepEqual([await l.onde(), (await l.vistas())[1 - i]], [`${nome} ${b}`, outro], 'Ctrl+Tab');
      await j.tecla('Tab', CS);
      assert.equal(await l.onde(), `${nome} ${a}`, 'Ctrl+Shift+Tab');
      for (const [teclas, onde] of [[['F6'], `aba ${a}`], [['F6'], a], [['F6', ['shift']], `aba ${a}`], [['F6', ['shift']], a]]) {
        await j.tecla(...teclas); assert.equal(await l.onde(), `${nome} ${onde}`, teclas.join('+'));
      }
      await j.tecla('N', CS);
      assert.equal(await j.js(`!!document.querySelector('${LADO(i)} .menu:popover-open')`), true, 'o "+" do lado em uso');
      await j.tecla('Escape');
      await j.tecla('T', CS);
      await j.ate(`document.querySelectorAll('${LADO(i)} .ab-aba').length === 3`, 'terminal novo no lado em uso');
      const novo = (await j.pedidos()).criar.at(-1);
      assert.deepEqual(novo, [projetoId, i === 0 ? 'codex' : 'claude']);
      assert.match(await l.onde(), new RegExp(`^${nome} p${projetoId}n`));
      await j.tecla('W', CS);
      assert.match(await j.modal(), /^Fechar /);
      await j.clicar('#modal-acoes .btn-primario');
      await j.ate(`document.querySelectorAll('${LADO(i)} .ab-aba').length === 2`, 'fechado');
      assert.match(await l.onde(), new RegExp(`^${nome} `));
      await j.clicar(aba(i === 0 ? 't2' : 't3')); await j.tecla('F2');
      assert.equal(await j.modal(), 'Renomear Codex');
      await j.tecla('Escape');
      assert.match(await l.onde(), new RegExp(`^${nome} t[23]$`));
      // O atalho novo: para o outro lado, com o foco no terminal dele, e de volta.
      await j.tecla('P', CS);
      assert.deepEqual([(await l.lados())[1 - i], await l.onde()], [`${i === 0 ? 'outro' : 'exemplo'} em uso`, `${i === 0 ? 'outro t4' : 'exemplo t2'}`]);
      await j.tecla('P', CS);
      assert.equal((await l.lados())[i], `${nome} em uso`);
    }
    assert.deepEqual((await j.pedidos()).escrever, [], 'nenhuma tecla de atalho chega à CLI');
    assert.equal(await j.js(`!!document.querySelector('[data-foco="projeto-3"]')`), true);
  },

  async 'lado a lado: copiar e colar em cada lado, com a área de transferência de mentira'(abre) {
    const j = await abre([p1(1, 'claude'), p2(2, 'codex')], { projetos, config: ligada([1, 2]), xterms: 2 });
    const l = ld(j);
    await l.pronto(2);
    for (const [id, palavra] of [['t1', 'esquerda'], ['t2', 'direita']]) {
      await j.js(`window.falso.dados('${id}', '${palavra}')`); await j.assentar();
      const { x, y } = await j.caixa(TELA(id));
      for (const n of [1, 2]) j.apertar({ x: Math.round(x) + 12, y: Math.round(y) + 8 }, n);
      await esperar(200);
      assert.equal(await j.sintetica('C', { shift: true }), true, id);
      assert.deepEqual((await j.copiados()).at(-1), ['copy', palavra]);
      const colados = (await j.pedidos()).colar;
      assert.equal(await j.sintetica('V', { shift: true }), true, id);
      await esperar(50);
      assert.equal((await j.pedidos()).colar, colados + 1);
      await j.js(`{ const d = new DataTransfer(); d.setData('text/plain', 'colado em ${id}');
        document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); } 0`);
      assert.deepEqual((await j.pedidos()).escrever.at(-1), [id, `colado em ${id}`]);
    }
    assert.deepEqual([(await j.copiados()).length, (await j.pedidos()).escrever.length], [2, 2]);
  },

  async 'lado a lado: atalhos do app com cada lado em uso; sair da tela e voltar mantém os lados, o em uso e a largura'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2], 1, 0.6), xterms: 4 });
    const l = ld(j);
    await l.pronto(4);
    const larguras = await l.larguras();
    assert.ok(larguras[0] > larguras[2]);
    for (const i of [0, 1]) {
      await j.clicar(TELA(i === 0 ? 't2' : 't4'));
      const antes = await l.lados();
      await j.tecla('O', CS);
      assert.equal((await j.pedidos()).escolher, i + 1);
      await j.tecla('B', CS); await j.assentar();
      assert.equal(await j.js(`document.getElementById('app').classList.contains('lateral-recolhida')`), true);
      assert.deepEqual(await l.lados(), antes);
      await j.tecla('B', CS);
      await j.tecla(',', ['control']);
      assert.equal(await j.js(`document.querySelector('#principal h1').textContent`), 'Configurações');
      assert.deepEqual(await l.menu(), i === 0 ? ['*exemplo, à vista à esquerda, em uso', 'outro, à vista à direita', 'terceiro'] : ['exemplo, à vista à esquerda', '*outro, à vista à direita, em uso', 'terceiro']);
      await ir(j, 'terminais'); await l.pronto(4);
      assert.deepEqual([await l.lados(), await l.larguras()], [antes, larguras]);
    }
    // Clicar em Terminais com ela aberta não remonta nada.
    await l.marcar(); await ir(j, 'terminais');
    assert.deepEqual([await l.mesmos(), await l.lados()], [[], ['exemplo', 'outro em uso']]);
    // De outra tela, um projeto à vista: o lado dele, com o foco no terminal assim que ele chega.
    await ir(j, 'aparencia'); await projetoNoMenu(j, 1); await l.pronto(4);
    await j.ate(`document.activeElement.closest('#ct-t2-corpo')`, 'foco em exemplo');
    assert.deepEqual(await l.lados(), ['exemplo em uso', 'outro']);
  },

  async 'lado a lado: recarregar lembra os dois projetos, a largura e o lado em uso; valor gravado inválido volta ao padrão, sem aviso'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([2, 1], 1, 0.6), lembrar: true, xterms: 4 });
    const l = ld(j);
    await l.pronto(4);
    assert.deepEqual(await l.lados(), ['outro', 'exemplo em uso']);
    await j.clicar(TELA('t4')); await projetoNoMenu(j, 3); await l.pronto(3);
    const larguras = await l.larguras();
    const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
    j.pagina.reload();
    await pronta; await l.pronto(3);
    assert.deepEqual([await l.lados(), await l.larguras()], [['terceiro em uso', 'exemplo'], larguras]);
    j.fechar();
    for (const [salvo, esperado] of [
      ['x', ['exemplo em uso', 'outro']], [{ ids: [9, 2], proporcao: 7, emUso: 1 }, ['outro em uso']], [{ ids: [3, 3] }, ['exemplo em uso', 'outro']],
      [{ ids: [3, 1], proporcao: '0.6', emUso: 'x' }, ['terceiro em uso', 'exemplo']],
    ]) {
      const xterms = esperado.length === 1 ? 2 : esperado[0].startsWith('terceiro') ? 3 : 4;
      const k = await abre(dois(), { projetos, config: { 'projetos.ladoALado': true, 'projetos.lados': salvo }, xterms });
      const lk = ld(k);
      await lk.pronto(xterms);
      const v = await lk.larguras();
      assert.deepEqual([await lk.lados(), await k.avisos(), v.length === 1 || v[0] === v[2]], [esperado, [], true], JSON.stringify(salvo));
      k.fechar();
    }
  },

  async 'lado a lado: painéis de subagente nos dois lados, cada um no seu Claude, sem roubar o teclado'(abre) {
    const j = await abre([p1(1, 'claude'), p2(2, 'claude')], { projetos, config: ligada([1, 2]), largura: 1920, altura: 1080, xterms: 2 });
    const l = ld(j);
    await l.pronto(2);
    await j.clicar(TELA('t1'));
    await j.js(`window.falso.iniciarSub('t1', 'a'); window.falso.iniciarSub('t2', 'b'); window.falso.textoSub('t2', 'b', 'procurando')`);
    await j.ate(`!!document.querySelector('[id="sub:t1:a"]') && !!document.querySelector('[id="sub:t2:b"]')`, 'dois painéis');
    await j.assentar();
    assert.deepEqual(await j.js(`['a', 'b'].map((g) => document.querySelector('[id^="sub:"][id$=":' + g + '"]').closest('section.tt').querySelector('h1').textContent)`),
      ['Terminais de exemplo', 'Terminais de outro']);
    assert.equal(await l.onde(), 'exemplo t1');
    await j.tecla('F6'); assert.equal(await l.onde(), 'exemplo painel a');
    await j.tecla('F6'); assert.equal(await l.onde(), 'exemplo aba t1');
    await j.tecla('F6'); assert.equal(await l.onde(), 'exemplo t1');
    await j.tecla('P', CS); assert.equal(await l.onde(), 'outro t2');
    await j.tecla('F6'); assert.equal(await l.onde(), 'outro painel b');
    await j.tecla('F6', ['shift']); assert.equal(await l.onde(), 'outro t2');
    await j.js(`window.falso.encerrarSub('t1', 'a'); window.falso.encerrarSub('t2', 'b')`);
    await j.ate(`!document.querySelector('.sa-painel:not([hidden])')`, 'painéis fecham');
    assert.equal(await l.onde(), 'outro t2');
  },

  async 'lado a lado: painel de subagente no lado escondido da janela estreita não fala; à vista, fala'(abre) {
    const j = await abre([p1(1, 'claude'), p2(2, 'claude')], { projetos, config: ligada([1, 2]), largura: 884, altura: 561, xterms: 2 });
    const l = ld(j);
    await l.pronto(2);
    const falas = () => j.js(`[...document.querySelectorAll('#avisos .so-leitor')].map((a) => a.textContent).filter((t) => t.includes('ubagente'))`);
    assert.deepEqual(await l.lados(), ['exemplo em uso', 'outro escondido']);
    await j.js(`window.falso.iniciarSub('t2', 'b')`);
    await j.ate(`!!document.querySelector('[id="sub:t2:b"]')`, 'painel no lado escondido');
    await esperar(400);
    assert.deepEqual(await falas(), [], 'escondido');
    await j.js(`window.falso.iniciarSub('t1', 'a')`);
    await j.ate(`[...document.querySelectorAll('#avisos .so-leitor')].some((a) => a.textContent.includes('ubagente'))`, 'fala do lado à vista');
    assert.equal((await falas()).length, 1);
    j.janela.setContentSize(1280, 800); await j.assentar();
    await j.js(`window.falso.iniciarSub('t2', 'c')`);
    await j.ate(`[...document.querySelectorAll('#avisos .so-leitor')].filter((a) => a.textContent.includes('ubagente')).length === 2`, 'fala com os dois à vista');
  },

  async 'lado a lado: editor de tema com mudanças pergunta antes de abrir um projeto; ficar não muda os lados'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2]), xterms: 4 });
    const l = ld(j);
    await l.pronto(4);
    const editor = async () => { await ir(j, 'aparencia'); await j.clicar('#ap-aba-criar'); await j.clicar('#ed-nome'); await j.tecla('a'); };
    await editor();
    await projetoNoMenu(j, 3);
    assert.equal(await j.modal(), 'Sair sem salvar?');
    await j.tecla('Escape');
    assert.deepEqual(await l.menu(), ['*exemplo, à vista à esquerda, em uso', 'outro, à vista à direita', 'terceiro']);
    await projetoNoMenu(j, 3); await j.clicar('#modal-acoes .btn-primario'); await l.pronto(3);
    assert.deepEqual(await l.lados(), ['terceiro em uso', 'outro']);
    await editor();
    await projetoNoMenu(j, 2); await j.tecla('Escape');
    await ir(j, 'terminais'); await j.clicar('#modal-acoes .btn-primario'); await l.pronto(3);
    assert.deepEqual(await l.lados(), ['terceiro em uso', 'outro']);
  },

  async 'lado a lado: cinquenta trocas não deixam ouvintes, assinaturas nem xterms para trás'(abre) {
    const j = await abre(dois(), { projetos, config: ligada([1, 2]), xterms: 4 });
    const l = ld(j);
    await l.pronto(4);
    j.pagina.debugger.attach();
    const cdp = (m) => j.pagina.debugger.sendCommand(m);
    const contar = async () => {
      await j.assentar();
      for (let i = 0; i < 3; i++) { await cdp('HeapProfiler.collectGarbage'); await esperar(50); }
      return { ouvintes: (await cdp('Memory.getDOMCounters')).jsEventListeners, assinaturas: await j.js('window.falso.assinaturas()'), xterms: await j.js(`document.querySelectorAll('.xterm').length`) };
    };
    // Uma troca: um projeto no lugar do em uso, o atalho, o X e de volta.
    const trocar = async (n) => {
      if (n % 3 === 0) { await projetoNoMenu(j, 3); await l.pronto(3); await projetoNoMenu(j, n % 2 ? 1 : 2); }
      else if (n % 3 === 1) await j.tecla('P', CS);
      else { await j.clicar(XL(0)); await projetoNoMenu(j, 1 + (n % 2)); }
      await j.ate(`document.querySelectorAll('#principal > section.tt:not(.tt-guardada)').length === 2`, `troca ${n}`);
    };
    await j.clicar(TELA('t2'));
    for (let n = 0; n < 6; n++) await trocar(n);
    await l.pronto(4);
    const antes = await contar();
    for (let n = 6; n < 56; n++) await trocar(n);
    await l.pronto(4);
    const depois = await contar();
    require('./apoio.cjs').escrever(`       ouvintes, assinaturas e xterms: ${JSON.stringify(antes)}; 50 trocas depois: ${JSON.stringify(depois)}`);
    assert.deepEqual([depois.assinaturas, depois.xterms], [antes.assinaturas, antes.xterms]);
    assert.ok(depois.ouvintes <= antes.ouvintes + 5, JSON.stringify([antes, depois]));
  },
};

// Fotos para conferir a olho: só com TELA_FOTOS=<pasta>, e sem nada a afirmar além de a tela abrir.
const FOTOS = process.env.TELA_FOTOS;
if (FOTOS) {
  const { mkdirSync, writeFileSync } = require('node:fs');
  const path = require('node:path');
  const nomes = [projeto(1, 'api-pedidos'), projeto(2, 'painel-web'), projeto(3, 'docs-internas')];
  const [a, b] = [de(1), de(2)];
  const todos = () => [a(1, 'codex'), a(2, 'claude', { nome: 'Corrigir login' }), b(3, 'comum'), b(4, 'codex')];
  const CLAUDE = '\x1b[1m> Corrija o teste de login que falha no CI\x1b[0m\r\n\r\n'
    + '\x1b[32m●\x1b[0m Vou ler o teste e o código de autenticação.\r\n\r\n'
    + '  Read(src/auth/login.test.ts)\r\n  Read(src/auth/sessao.ts)\r\n\r\n'
    + '\x1b[32m●\x1b[0m O teste espera o token no cabeçalho, mas a sessão o guarda num cookie.\r\n'
    + '  Ajustei sessao.ts para mandar os dois enquanto a migração não termina.\r\n';
  const CODEX = '\x1b[1m› Rode os testes do módulo de pedidos\x1b[0m\r\n\r\n'
    + '• Ran npm test -- pedidos\r\n  └ 48 passed, 0 failed (3,2 s)\r\n\r\n'
    + 'Todos os testes de pedidos passam. Nada mudou no código.\r\n';
  const SHELL = 'PS C:\\projetos\\painel-web> npm run dev\r\n\r\n  VITE v6.0.3  ready in 412 ms\r\n\r\n'
    + '  ➜  Local:   http://localhost:5173/\r\n  ➜  press h + enter to show help\r\n';
  const foto = async (j, nome) => {
    await j.assentar(); await esperar(300); await j.assentar();
    mkdirSync(FOTOS, { recursive: true });
    writeFileSync(path.join(FOTOS, `${nome}.png`), (await j.pagina.capturePage()).toPNG());
  };
  const encher = async (j) => {
    for (const [id, texto] of [['t1', CODEX], ['t2', CLAUDE], ['t3', SHELL], ['t4', CODEX]]) await j.js(`window.falso.dados('${id}', ${JSON.stringify(texto)})`);
    await j.cpu({ t1: 0.4, t2: 12.6, t3: 3.1, t4: 0.8 });
  };
  const comCpu = (extra = {}) => ({ 'cpu.mostrar': true, ...ligada([1, 2]), ...extra });
  Object.assign(cenarios, {
    async 'fotos: dois projetos a 1280x800, em Grafite e em Claro, com a CPU'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const j = await abre(todos(), { projetos: nomes, tema, config: comCpu(), xterms: 4 });
        await encher(j); await j.clicar(TELA('t2'));
        await foto(j, `dois-1280-${tema}`);
        j.fechar();
      }
    },
    async 'fotos: dois projetos com o menu recolhido'(abre) {
      const j = await abre(todos(), { projetos: nomes, config: comCpu({ 'sidebar.recolhida': '1' }), xterms: 4 });
      await encher(j); await j.clicar(TELA('t4'));
      await foto(j, 'dois-recolhido');
    },
    async 'fotos: dois projetos a 1920x1080, com painéis de subagente num lado'(abre) {
      const j = await abre(todos(), { projetos: nomes, config: comCpu(), largura: 1920, altura: 1080, xterms: 4 });
      // A janela não passa do tamanho da tela deste computador: a página é desenhada em 1920x1080 assim mesmo.
      j.pagina.debugger.attach();
      await j.pagina.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
      await j.assentar();
      await encher(j); await j.clicar(TELA('t2'));
      await j.js(`window.falso.iniciarSub('t2', 'a', 'Explore'); window.falso.iniciarSub('t2', 'b', 'general-purpose');
        window.falso.textoSub('t2', 'a', 'Procurando onde o token é lido...\\r\\n  Grep("token", src/)\\r\\n');
        window.falso.textoSub('t2', 'b', 'Conferindo os testes de sessão\\r\\n  Read(src/auth/sessao.test.ts)\\r\\n')`);
      await j.ate(`document.querySelectorAll('.sa-painel:not([hidden])').length === 2`, 'painéis');
      await foto(j, 'dois-1920-paineis');
    },
    async 'fotos: um lado sem terminais'(abre) {
      const j = await abre(todos(), { projetos: nomes, config: comCpu({ 'projetos.lados': { ids: [1, 3], proporcao: 0.5, emUso: 1 } }), xterms: 2 });
      await encher(j); await j.focar(`${LADO(1)} .op`);
      await foto(j, 'lado-sem-terminais');
    },
    async 'fotos: janela estreita, 884x561'(abre) {
      const j = await abre(todos(), { projetos: nomes, config: comCpu(), largura: 884, altura: 561, xterms: 4 });
      await encher(j); await j.clicar(TELA('t2'));
      await foto(j, 'estreita-884x561');
    },
    async 'fotos: Configurações'(abre) {
      const j = await abre(todos(), { projetos: nomes, config: comCpu(), xterms: 4 });
      await ir(j, 'configuracoes'); await j.focar('#cf-lados');
      await foto(j, 'configuracoes');
    },
  });
}

module.exports = cenarios;
