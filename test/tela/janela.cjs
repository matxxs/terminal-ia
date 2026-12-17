// Processo principal do teste da tela (quem chama é rodar.mjs). Só comportamento; as janelas vêm de apoio.cjs.
const { app, Menu } = require('electron');
const assert = require('node:assert/strict');
const { abrir, aba, escrever, esperar, MAIS, projeto, PROJETO, term, TODOS, UM, X } = require('./apoio.cjs');

const doze = () => Array.from({ length: 12 }, (_v, i) => term(i + 1, ['claude', 'codex', 'comum'][i % 3]));
const encerrados = (...ns) => ns.map((n) => term(n, 'claude', { estado: 'encerrado' }));
const novos = async (j, antes) => (await j.pedidos()).redimensionar.slice(antes);

const testes = {
  async 'trocar de aba, abrir menus, nomes e status não redimensionam nenhum PTY, com 12 terminais e saída contínua'(abre) {
    const j = await abre(doze());
    const inicio = (await j.pedidos()).redimensionar;
    assert.equal(new Set(inicio.map(([id]) => id)).size, 12);
    assert.equal(new Set(inicio.map(([, ...t]) => t.join('x'))).size, 1, 'todos com o tamanho do que está à vista');
    await j.js(`window.saida = setInterval(() => { for (let n = 1; n <= 12; n++) window.falso.dados('t' + n, 'linha de saída\\r\\n'); }, 20)`);
    await j.focar(aba('t12'));
    for (let i = 0; i < 12; i++) await j.tecla('Right');
    for (const id of ['t11', 't10', 't12']) { await j.clicar(aba(id)); assert.equal(await j.vista(), id); }
    for (const b of [MAIS, PROJETO]) { await j.clicar(b); assert.ok(await j.menu()); await j.assentar(); await j.tecla('Escape'); }
    for (const e of ['ocupado', 'pergunta', 'encerrado', 'indisponivel', 'ocioso']) { await j.estado('t1', e); await j.estado('t12', e); await j.assentar(); }
    await j.nome('t1', 'Corrigir login do app'); await j.nome('t10', 'x'.repeat(80));
    await j.assentar();
    assert.deepEqual(await novos(j, inicio.length), []);
  },

  async 'janela que muda de tamanho: um pedido por terminal, também aos escondidos, e nenhum ao mostrá-los depois'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'comum')]);
    let antes = (await j.pedidos()).redimensionar.length;
    j.janela.setContentSize(1000, 620);
    await j.assentar(); await j.assentar();
    const pedidos = await novos(j, antes);
    assert.deepEqual(pedidos.map(([id]) => id).sort(), ['t1', 't2', 't3']);
    assert.equal(new Set(pedidos.map(([, ...t]) => t.join('x'))).size, 1);
    antes += pedidos.length;
    for (const id of ['t1', 't2', 't3']) { await j.clicar(aba(id)); await j.assentar(); }
    assert.deepEqual(await novos(j, antes), []);
    assert.ok((await j.pedidos()).redimensionar.every(([, c, l]) => c > 1 && l > 1), 'nunca um tamanho medido sem espaço');
  },

  async 'barra: 40px com 0, 1 e 12 abas; com 12, rola de lado e o "+" e o "⋯" continuam à vista'(abre) {
    const medidas = [];
    for (const terminais of [[], [term(1, 'claude')], doze()]) {
      const j = await abre(terminais, { largura: 884, altura: 561 });
      medidas.push([(await j.caixa('.tt-barra')).altura, (await j.caixa('.tt-area')).altura]);
      for (const b of [MAIS, PROJETO]) { const c = await j.caixa(b); assert.ok(c.direita <= 884 && c.largura >= 32 && c.altura >= 32, b); }
      if (terminais.length < 12) { j.fechar(); continue; }
      const visivel = async (id) => {
        const [a, t] = [await j.caixa(aba(id)), await j.caixa('.ab-trilho')];
        assert.ok(a.x >= t.x - 0.5 && a.direita <= t.direita + 0.5 && a.largura >= 120 && a.largura <= 360, `${id} ${JSON.stringify([a, t])}`);
      };
      await visivel('t12');
      await j.focar(aba('t12'));
      await j.tecla('Home'); await j.assentar(); await visivel('t1');
      for (const id of ['t2', 't3', 't4', 't5', 't6']) { await j.tecla('Right'); await j.assentar(); await visivel(id); }
      const antes = await j.js(`document.querySelector('.ab-trilho').scrollLeft`);
      j.pagina.sendInputEvent({ type: 'mouseWheel', ...(await j.meio('.ab')), deltaX: 0, deltaY: -120, canScroll: true });
      await j.ate(`document.querySelector('.ab-trilho').scrollLeft > ${antes}`, 'a roda do mouse rola a barra');
    }
    assert.deepEqual(medidas, Array(3).fill([40, 561 - 40 - 28]));
  },

  async 'status e nome não tiram as abas do lugar; o X aparece sem mudar a largura'(abre) {
    const j = await abre(doze().slice(0, 5));
    const lugares = () => j.js(`[...document.querySelectorAll('.ab-item, .ab-logo, .ab-status')].map((a) => { const b = a.getBoundingClientRect(); return [b.left, b.width]; })`);
    const antes = await lugares();
    for (const e of ['ocupado', 'pergunta', 'encerrado', 'indisponivel']) {
      for (const id of ['t1', 't5']) await j.estado(id, e);
      await j.assentar();
      assert.deepEqual(await lugares(), antes, e);
    }
    await j.nome('t1', 'Um nome de conversa bem comprido, que não cabe');
    await j.mouse(aba('t1'));
    await j.assentar();
    assert.deepEqual(await lugares(), antes);
    const x = (id) => j.js(`getComputedStyle(document.querySelector('${X(id)}')).visibility`);
    assert.deepEqual([await x('t1'), await x('t2'), await x('t5')], ['visible', 'hidden', 'visible']);
  },

  async 'terminal fora da vista: sem teclado nem foco; a saída, a rolagem e as respostas automáticas continuam'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')]);
    const linhas = () => j.js(`document.querySelector('#ct-t1-corpo .xterm-rows').textContent.replace(/\\u00a0/g, ' ')`);
    const roda = async (deltaY) => { // o xterm conta os passos da roda, não os pixels
      j.pagina.sendInputEvent({ type: 'mouseWheel', ...(await j.meio('#ct-t1-corpo .xterm-screen')), deltaX: 0, deltaY, wheelTicksY: deltaY / 120, canScroll: true });
      await esperar(300); await j.assentar();
    };
    await j.clicar(aba('t1'));
    await j.js(`for (let i = 0; i < 200; i++) window.falso.dados('t1', 'linha ' + i + '.\\r\\n')`);
    await j.assentar();
    await roda(1200);
    const rolado = await linhas();
    assert.ok(rolado.includes('linha ') && !rolado.includes('linha 199.'), 'rolou para cima');
    await j.clicar(aba('t2'));
    await j.js(`document.querySelector('#ct-t1-corpo textarea').focus()`);
    await j.tecla('a');
    assert.deepEqual((await j.pedidos()).escrever, [['t2', 'a']]);
    await j.js(`window.falso.dados('t1', 'chegou escondido\\x1b[6n')`);
    await esperar(200);
    assert.deepEqual((await j.pedidos()).escrever.slice(1).map(([id, d]) => [id, /^\x1b\[\d+;\d+R$/.test(d)]), [['t1', true]]);
    await j.clicar(aba('t1')); await j.assentar();
    assert.equal(await linhas(), rolado);
    await roda(-20000);
    assert.ok((await linhas()).includes('chegou escondido'), 'saída do terminal escondido');
  },

  async 'teclado: setas, Home e End mostram e deixam o foco na aba; Enter, Espaço e clique vão ao terminal; F6 volta à aba'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'comum')]);
    await j.focar(aba('t3'));
    const claude = 'Claude Code, Aguardando';
    for (const [tecla, id, nome] of [['Right', 't1', claude], ['Left', 't3', 'Terminal'], ['Home', 't1', claude], ['Right', 't2', 'Codex, Aguardando'], ['End', 't3', 'Terminal']]) {
      await j.tecla(tecla);
      assert.deepEqual([await j.vista(), await j.foco()], [id, nome], tecla);
    }
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.ab-aba, .ab-x')].filter((e) => e.tabIndex === 0).map((e) => e.getAttribute('aria-label'))`), ['Terminal', 'Fechar Terminal']);
    for (const tecla of ['Enter', 'Space']) {
      await j.tecla(tecla);
      assert.equal(await j.foco(), 'Entrada do terminal Terminal', tecla);
      await j.tecla('F6');
      assert.equal(await j.foco(), 'Terminal', 'F6');
    }
    for (const nome of ['Fechar Terminal', 'Novo terminal', 'Arquivos', 'Opções do projeto']) { await j.tecla('Tab'); assert.equal(await j.foco(), nome); }
    await j.tecla('F6'); assert.equal(await j.foco(), 'Entrada do terminal Terminal');
    await j.clicar(aba('t2'));
    assert.equal(await j.foco(), 'Entrada do terminal Codex');
    assert.deepEqual((await j.pedidos()).escrever, [], 'nada foi digitado nos terminais');
    assert.match(await j.js(`document.getElementById(document.activeElement.getAttribute('aria-describedby')).textContent`), /F6 sai do terminal para a aba dele/);
  },

  async 'leitor de tela: a lista de abas só tem abas, e cada X fica fora dela'(abre) {
    const j = await abre([term(1, 'claude', { nome: 'Corrigir login do app' }), term(2, 'codex'), term(3, 'comum')]);
    j.pagina.debugger.attach();
    const { nodes } = await j.pagina.debugger.sendCommand('Accessibility.getFullAXTree');
    const porId = new Map(nodes.map((n) => [n.nodeId, n]));
    const papel = (n) => n.role?.value;
    const descer = (n) => n.childIds.map((id) => porId.get(id)).filter(Boolean).flatMap((f) => (f.ignored || papel(f) === 'generic' ? descer(f) : [f]));
    const lista = nodes.find((n) => papel(n) === 'tablist');
    assert.equal(lista.name.value, 'Terminais de exemplo');
    assert.deepEqual(descer(lista).map((n) => [papel(n), n.name.value]), [['tab', 'Claude Code - Corrigir login do app, Aguardando'], ['tab', 'Codex, Aguardando'], ['tab', 'Terminal']]);
    assert.ok(nodes.some((n) => papel(n) === 'button' && n.name?.value === 'Fechar Terminal'));
    assert.deepEqual(nodes.filter((n) => papel(n) === 'tabpanel' && !n.ignored).map((n) => n.name.value), ['Terminal']);
    assert.equal(await j.js(`[...document.querySelectorAll('[role="tab"]')].every((a) => document.getElementById(a.getAttribute('aria-controls')).getAttribute('aria-labelledby') === a.id)`), true);
  },

  async 'fechar: mostra a da direita, senão a da esquerda; com o mouse o foco fica no terminal, com Delete fica nas abas'(abre) {
    const j = await abre(encerrados(1, 2, 3, 4, 5));
    const entrada = 'Entrada do terminal Claude Code #3';
    await j.clicar(aba('t2'));
    await j.clicar(X('t2'));
    assert.deepEqual([await j.vista(), await j.foco()], ['t3', entrada]);
    await j.mouse(aba('t1'));
    await j.clicar(X('t1')); // fora da vista: a vista e o foco não mudam
    assert.deepEqual([await j.vista(), await j.foco()], ['t3', entrada]);
    await j.clicar(aba('t5'), 'middle');
    assert.deepEqual([(await j.pedidos()).fechar, await j.vista(), await j.foco()], [['t2', 't1', 't5'], 't3', entrada]);
    await j.tecla('F6'); await j.tecla('End'); await j.tecla('Delete'); // a última: mostra a da esquerda
    assert.deepEqual([await j.vista(), await j.foco()], ['t3', 'Claude Code, Encerrado']);
    await j.tecla('Delete');
    assert.deepEqual([(await j.pedidos()).fechar, await j.vista(), await j.foco()], [['t2', 't1', 't5', 't4', 't3'], '', 'Claude Code']);
    assert.equal(await j.js(`document.activeElement.closest('.tt-vazio') !== null`), true);
  },

  async 'clique duplo no X fecha um terminal só; cliques separados fecham cada um o seu'(abre) {
    const j = await abre([1, 2, 3, 4, 5, 6, 7].map((n) => term(n, 'codex', { estado: 'encerrado' }))); // Codex: um engano abriria "Renomear"
    const fechados = async () => (await j.pedidos()).fechar.join();
    await j.clicar(aba('t1'));
    await j.cliqueDuplo(X('t1')); // as abas alargam: o segundo clique cai na aba vizinha
    assert.deepEqual([await fechados(), await j.vista(), await j.modal()], ['t1', 't2', null]);
    await j.cliqueDuplo(X('t2'));
    assert.deepEqual([await fechados(), await j.vista(), await j.modal()], ['t1,t2', 't3', null]);
    for (const id of ['t3', 't4']) await j.clicar(X(id));
    assert.equal(await fechados(), 't1,t2,t3,t4');
    const meio = await j.meio(aba('t5')); // botão do meio: a mesma regra
    j.apertar(meio, 1, 'middle'); await esperar(140); await j.assentar(); j.apertar(meio, 2, 'middle'); await esperar(200);
    assert.equal(await fechados(), 't1,t2,t3,t4,t5');
    // duas abas na largura máxima: não alargam mais, e o X da vizinha fica debaixo do mouse
    const x = await j.meio(X('t6'));
    j.apertar(x, 1); await esperar(140); await j.assentar();
    assert.equal(await j.js(`document.elementFromPoint(${x.x}, ${x.y}).closest('button').getAttribute('aria-label')`), 'Fechar Codex');
    j.apertar(x, 2); await esperar(200);
    assert.deepEqual([await fechados(), await j.abas(), await j.modal()], ['t1,t2,t3,t4,t5,t6', ['Codex'], null]);
  },

  async 'fechar um terminal vivo pergunta por ele; se demora, não tira a vista nem o foco de onde o usuário foi'(abre) {
    const j = await abre([term(1, 'claude', { nome: 'Corrigir login' }), term(2, 'codex'), term(3, 'codex')]);
    await j.clicar(aba('t1'));
    await j.mouse(aba('t2'));
    await j.clicar(X('t2'));
    assert.equal(await j.modal(), 'Fechar Codex #2?');
    await j.tecla('Escape');
    assert.deepEqual([await j.modal(), await j.vista(), await j.foco(), (await j.pedidos()).fechar], [null, 't1', 'Entrada do terminal Claude Code - Corrigir login', []]);
    await j.demorar('fechar', 900);
    await j.clicar(X('t1'));
    assert.equal(await j.modal(), 'Fechar Claude Code - Corrigir login?');
    await j.clicar('#modal-acoes .btn-primario');
    await j.clicar(aba('t3'));
    assert.deepEqual([await j.vista(), (await j.abas()).length], ['t3', 3]);
    await j.ate(`document.querySelectorAll('.ab-aba').length === 2`, 'fechou');
    assert.deepEqual([await j.vista(), await j.foco()], ['t3', 'Entrada do terminal Codex #3']);
    await j.clicar(X('t3')); await j.clicar('#modal-acoes .btn-primario');
    await j.clicar(MAIS); // fechou o que estava à vista, com o menu já aberto: o menu continua
    await j.ate(`document.querySelectorAll('.ab-aba').length === 1`, 'fechou');
    assert.deepEqual([await j.vista(), (await j.menu())?.length, await j.foco()], ['t2', 7, 'Claude Code']);
  },

  async 'o foco nunca se perde: fechar ou desistir com um menu aberto, ou depois que sumiu o terminal que o tinha'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'gemini')]);
    const entrada = 'Entrada do terminal Gemini';
    const desistir = { Esc: () => j.tecla('Escape'), Cancelar: () => j.clicar('#modal-acoes .btn') };
    for (const b of [MAIS, PROJETO]) {
      for (const [como, sair] of Object.entries(desistir)) {
        for (const botao of ['left', 'middle']) {
          await j.clicar(b);
          await j.mouse(aba('t2'));
          await j.clicar(botao === 'left' ? X('t2') : aba('t2'), botao);
          assert.equal(await j.modal(), 'Fechar Codex?');
          await sair();
          assert.deepEqual([await j.modal(), await j.foco()], [null, entrada], `${b} ${como} ${botao}`);
        }
      }
      await j.clicar(b); await j.clicar('.tt-rodape'); // clique fora, onde nada recebe o foco
      assert.deepEqual([await j.menu(), await j.foco()], [null, entrada], b);
    }
    await j.demorar('fechar', 900);
    await j.clicar(X('t3')); await j.clicar('#modal-acoes .btn-primario');
    assert.equal(await j.foco(), entrada);
    await j.mouse(aba('t2')); await j.clicar(X('t2'));
    await j.ate(`document.querySelectorAll('.ab-aba').length === 2`, 'fechou o que tinha o foco');
    assert.deepEqual([await j.modal(), await j.foco()], ['Fechar Codex?', 'Cancelar']);
    await j.tecla('Escape');
    assert.equal(await j.foco(), 'Entrada do terminal Codex');
    await j.clicar(PROJETO); await j.tecla('Enter'); // "Renomear terminal"
    await j.tecla('Escape');
    assert.equal(await j.foco(), 'Opções do projeto');
    await j.tecla('F6'); await j.tecla('a');
    assert.deepEqual((await j.pedidos()).escrever, [['t2', 'a']]);
  },

  async 'clicar no vazio da barra, no rodapé, num aviso ou fora da janela de confirmação não tira o teclado de onde está'(abre) {
    const j = await abre([term(1, 'codex'), term(2, 'codex')]);
    const entrada = 'Entrada do terminal Codex #2';
    await j.clicar(aba('t2'));
    const [mais, projetoB] = [await j.caixa(MAIS), await j.caixa(PROJETO)];
    j.apertar({ x: Math.round((mais.direita + projetoB.x) / 2), y: 20 }); await esperar(100);
    assert.equal(await j.foco(), entrada, 'barra');
    await j.clicar('.tt-rodape');
    assert.equal(await j.foco(), entrada, 'rodapé');
    await j.estado('t1', 'pergunta');
    await j.clicar('.aviso');
    assert.equal(await j.foco(), entrada, 'aviso');
    await j.cliqueDuplo(X('t2')); // o segundo clique cai no fundo da janela que o primeiro abriu
    assert.deepEqual([await j.modal(), await j.foco()], ['Fechar Codex #2?', 'Cancelar']);
    await j.tecla('Escape');
    assert.equal(await j.foco(), entrada);
  },

  async 'tecla segurada: Enter não passa ao terminal que recebe o foco, Delete fecha um só, e a repetição normal continua'(abre) {
    const j = await abre([...encerrados(1, 2, 3), term(4, 'codex'), term(5, 'gemini')]);
    const escrito = async () => (await j.pedidos()).escrever;
    await j.focar(aba('t5'));
    await j.segurar('Enter');
    assert.deepEqual([await j.foco(), await escrito()], ['Entrada do terminal Gemini', []], 'na aba');
    await j.segurar('a', 3);
    assert.deepEqual(await escrito(), Array(4).fill(['t5', 'a']), 'segurada dentro do terminal, repete');
    await j.mouse(aba('t4')); await j.clicar(X('t4')); await j.focar('#modal-acoes .btn-primario');
    await j.segurar('Enter');
    assert.deepEqual([(await j.pedidos()).fechar, await j.foco(), (await escrito()).length], [['t4'], 'Entrada do terminal Gemini', 4], 'em "Fechar terminal"');
    await j.focar(MAIS); await j.tecla('Down');
    await j.segurar('Enter');
    assert.deepEqual([(await j.pedidos()).criar.length, await j.foco(), (await escrito()).length], [1, 'Entrada do terminal Claude Code #6', 4], 'numa opção do "+"');
    await j.tecla('Enter');
    assert.deepEqual((await escrito()).slice(4), [['p1n6', '\r']], 'apertada de novo, vale');
    await j.clicar(aba('t1')); await j.tecla('F6');
    await j.segurar('Delete');
    assert.deepEqual((await j.pedidos()).fechar, ['t4', 't1']);
  },

  async 'criação que demora: não tira a vista, o teclado nem a janela aberta de quem já foi para outro lugar'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')]);
    const criar = async (opcao) => { await j.clicar(MAIS); await j.clicar(`#tt-menu-novo .op:nth-child(${opcao})`); };
    const abas = (n) => j.ate(`document.querySelectorAll('.ab-aba').length === ${n}`, `${n} abas`);
    await j.demorar('criar', 900);
    await criar(3);
    await j.clicar(aba('t1'));
    await abas(3); await esperar(200);
    assert.deepEqual([await j.abas(), await j.vista(), await j.foco()], [['Claude Code', 'Codex', 'Gemini'], 't1', 'Entrada do terminal Claude Code']);
    await criar(4);
    await j.clicar(X('t1'));
    await abas(4); await esperar(200);
    assert.deepEqual([await j.modal(), await j.foco(), await j.vista()], ['Fechar Claude Code?', 'Cancelar', 't1']);
    await j.tecla('Escape');
    await criar(5); await criar(5); // a segunda, com a primeira em andamento: avisa e não cria
    assert.deepEqual(await j.avisos(), ['Aguarde: o terminal anterior ainda está sendo criado.']);
    await abas(5); await esperar(200);
    assert.deepEqual([(await j.pedidos()).criar.length, await j.vista(), await j.foco()], [3, 'p1n5', 'Entrada do terminal Terminal']);
  },

  async 'criação que termina depois de sair da tela: a outra tela não muda, e a quantidade na lateral fica certa'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'codex', { projetoId: 2 })], { projetos: [projeto(1, 'exemplo'), projeto(2, 'outro')] });
    const quantidade = (id) => j.js(`document.querySelector('[data-foco="projeto-${id}"] .contador .so-leitor').textContent`);
    await j.demorar('criar', 900);
    await j.clicar(MAIS); await j.clicar('#tt-menu-novo .op:nth-child(3)');
    await j.clicar('[data-foco="projeto-2"]');
    assert.equal(await quantidade(1), '2 terminais');
    await esperar(1200);
    assert.deepEqual([await quantidade(1), await quantidade(2), await j.abas(), await j.vista(), await j.avisos()], ['3 terminais', '1 terminal', ['Codex'], 't3', []]);
    await j.clicar('[data-foco="projeto-1"]');
    await j.ate(`${TODOS('.xterm-screen')}.length === 3`, 'de volta');
    assert.deepEqual([await j.abas(), await j.vista()], [['Claude Code', 'Codex', 'Gemini'], 't2']);
  },

  async 'criar antes de a lista carregar: as abas e as setas ficam na ordem de criação; carregando, o rodapé não tem contagens'(abre) {
    const j = await abre([term(1, 'claude', { projetoId: 2 }), term(2, 'codex', { projetoId: 2 })], { projetos: [projeto(1, 'exemplo'), projeto(2, 'outro')] });
    await j.demorar('listar', 1500);
    await j.clicar('[data-foco="projeto-2"]');
    assert.equal(await j.rodape(), 'outro · ramo main · Carregando terminais…');
    await j.clicar(MAIS); await j.clicar('.menu:popover-open .op:nth-child(3)'); // o menu de outro (a tela de exemplo segue montada, com os ids dela)
    assert.deepEqual(await j.abas(), ['Gemini']);
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 3`, 'lista');
    assert.deepEqual([await j.abas(), await j.vista()], [['Claude Code', 'Codex', 'Gemini'], 'p2n3']);
    await j.tecla('F6');
    for (const [tecla, id] of [['Home', 't1'], ['Right', 't2'], ['Right', 'p2n3'], ['Left', 't2'], ['End', 'p2n3']]) { await j.tecla(tecla); assert.equal(await j.vista(), id, tecla); }
  },

  async '"+" com o mouse: abre abaixo dele, cria com um clique no fim da barra, já à vista e com o foco'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')], { instaladas: ['claude', 'codex'] });
    await j.clicar(aba('t1'));
    await j.cliqueDuplo(MAIS); // o segundo clique não fecha o que o primeiro abriu
    assert.deepEqual(await j.menu(), ['Claude Code', 'Codex', 'Gemini, não encontrada', 'OpenCode, não encontrada', 'Terminal', 'PowerShell como administrador', 'Prompt de Comando como administrador']);
    const [b, m] = [await j.caixa(MAIS), await j.caixa('#tt-menu-novo')];
    assert.ok(m.y >= b.baixo && m.y <= b.baixo + 8 && Math.abs(m.x - b.x) <= 1, JSON.stringify([b, m]));
    await j.clicar('#tt-menu-novo .op:nth-child(3)'); // não encontrada: nada acontece
    assert.deepEqual([(await j.pedidos()).criar, (await j.menu())?.length], [[], 7]);
    await j.clicar('#tt-menu-novo .op:nth-child(1)');
    await j.ate(`document.activeElement.getAttribute('aria-label')?.startsWith('Entrada do terminal')`, 'foco no terminal novo');
    assert.deepEqual([await j.menu(), await j.abas(), await j.vista(), (await j.pedidos()).criar], [null, ['Claude Code #1', 'Codex', 'Claude Code #3'], 'p1n3', [[1, 'claude']]]);
    await j.tecla('x');
    assert.deepEqual((await j.pedidos()).escrever, [['p1n3', 'x']]);
    await j.clicar(MAIS); await j.clicar('#ct-p1n3-corpo .xterm-screen'); // clique fora
    assert.equal(await j.menu(), null);
    await j.clicar(MAIS); await j.clicar(MAIS);
    assert.equal(await j.menu(), null, 'o botão também fecha');
  },

  async 'terminal novo com a pasta do projeto sumida: o "+", os atalhos e a tela sem terminais avisam, e nenhuma aba aparece'(abre) {
    const CS = ['control', 'shift'];
    const PEDIR = {
      '"+"': async (j) => { await j.clicar(MAIS); await j.clicar('#tt-menu-novo .op:nth-child(1)'); },
      'Ctrl+Shift+N': async (j) => { await j.tecla('N', CS); await j.tecla('Enter'); },
      'Ctrl+Shift+T': async (j) => { await j.tecla('T', CS); },
    };
    const j = await abre([term(1, 'claude'), term(2, 'codex')]);
    const quantidade = () => j.js(`document.querySelector('[data-foco="projeto-1"] .contador .so-leitor').textContent`);
    await j.clicar(aba('t1'));
    const tela = async () => [await j.abas(), await j.vista(), await quantidade(), await j.rodape()];
    const antes = await tela();
    await j.falhar('criar');
    for (const [i, [nome, pedir]] of Object.entries(PEDIR).entries()) {
      await j.focar('#ct-t1-corpo textarea');
      await pedir(j);
      await j.ate(`window.falso.pedidos().criar.length === ${i + 1} && document.querySelectorAll('.aviso').length > 0`, `${nome}: pediu e avisou`);
      assert.deepEqual([(await j.avisos()).at(-1), await tela()], ['Pasta não encontrada.', antes], nome);
    }
    await j.falhar('criar', false); // a pasta voltou
    await PEDIR['Ctrl+Shift+T'](j);
    await j.ate(`document.querySelectorAll('.ab-aba').length === 3`, 'a aba nova');
    j.fechar();
    const vazia = await abre([]);
    await vazia.falhar('criar');
    await vazia.clicar('.tt-vazio .op');
    await vazia.ate(`document.querySelectorAll('.aviso').length === 1`, 'o aviso');
    assert.deepEqual([await vazia.avisos(), await vazia.abas(), await vazia.js(`document.querySelector('.tt-vazio').checkVisibility()`)], [['Pasta não encontrada.'], [], true]);
  },

  async '"+" com o teclado: setas, Home, End, Esc e Tab; Enter cria'(abre) {
    const j = await abre([term(1, 'claude')], { instaladas: ['codex'] });
    const expandido = () => j.js(`document.querySelector('${MAIS}').getAttribute('aria-expanded')`);
    await j.focar(MAIS);
    await j.tecla('Enter');
    assert.deepEqual([await expandido(), await j.foco()], ['true', 'Codex']); // a primeira que pode ser criada
    await j.tecla('Up'); assert.equal(await j.foco(), 'Claude Code, não encontrada');
    await j.tecla('Up'); assert.equal(await j.foco(), 'Prompt de Comando como administrador');
    await j.tecla('Home'); assert.equal(await j.foco(), 'Claude Code, não encontrada');
    await j.tecla('End'); assert.equal(await j.foco(), 'Prompt de Comando como administrador');
    await j.tecla('Escape');
    assert.deepEqual([await expandido(), await j.menu(), await j.foco()], ['false', null, 'Novo terminal']);
    await j.tecla('Up'); assert.equal(await j.foco(), 'Prompt de Comando como administrador'); // a seta para cima abre pelo fim
    await j.tecla('Tab'); assert.deepEqual([await j.menu(), await j.foco()], [null, 'Arquivos']);
    await j.focar(MAIS); await j.tecla('Down'); await j.tecla('F6');
    assert.deepEqual([await j.menu(), await j.foco()], [null, 'Entrada do terminal Claude Code']);
    await j.focar(MAIS); await j.tecla('Space'); await j.tecla('End'); await j.tecla('Up'); await j.tecla('Up'); await j.tecla('Enter'); // "Terminal", antes das duas de administrador
    await j.ate(`document.activeElement.getAttribute('aria-label') === 'Entrada do terminal Terminal'`, 'terminal novo com o foco');
    assert.deepEqual([(await j.pedidos()).criar, (await j.pedidos()).escrever], [[[1, 'comum']], []]);
  },

  async '"+" abre na hora com a procura pelas CLIs em andamento, e perto da borda fica dentro da janela'(abre) {
    const j = await abre(doze(), { largura: 884, altura: 561, instaladas: ['claude'], demoras: { detectar: 4000 } });
    await j.clicar(MAIS);
    assert.deepEqual(await j.menu(), ['Claude Code', 'Codex', 'Gemini', 'OpenCode', 'Terminal', 'PowerShell como administrador', 'Prompt de Comando como administrador']);
    const m = await j.caixa('#tt-menu-novo');
    assert.ok(m.x >= 0 && m.direita <= 884 && m.baixo <= 561, JSON.stringify(m));
    await j.ate(`document.querySelectorAll('#tt-menu-novo [aria-disabled="true"]').length === 3`, 'CLIs ausentes marcadas com o menu aberto');
    assert.equal(await j.foco(), 'Claude Code');
    assert.deepEqual(await j.caixa('#tt-menu-novo'), m);
  },

  async '"+" com uma pasta do PATH sem responder: a IA em dúvida diz que não deu para conferir e pode ser aberta; a ausente, não'(abre) {
    const j = await abre([term(1, 'claude')], { instaladas: ['claude'], emDuvida: ['codex'] });
    await j.clicar(MAIS);
    assert.deepEqual((await j.menu()).slice(0, 4), ['Claude Code', 'Codex, não deu para conferir', 'Gemini, não encontrada', 'OpenCode, não encontrada']);
    await j.clicar('#tt-menu-novo .op:nth-child(2)');
    await j.ate(`window.falso.pedidos().criar.length === 1`, 'pediu o Codex');
    assert.deepEqual((await j.pedidos()).criar, [[1, 'codex']]);
  },

  async 'Início com uma pasta do PATH sem responder: mostra a IA achada, e das outras diz que não deu para conferir'(abre) {
    const j = await abre([], { instaladas: ['claude'], emDuvida: ['codex', 'gemini'] });
    await j.clicar('[data-foco="nav-inicio"]');
    const clis = () => j.js(`[...document.querySelectorAll('.bv-cli')].map((c) => [...c.querySelectorAll('.bv-cli-nome, .bv-situacao, .bv-instrucao')].map((x) => x.textContent))`);
    await j.ate(`document.querySelectorAll('.bv-cli').length === 4`, 'as quatro');
    assert.deepEqual(await clis(), [['Claude Code', '✓ encontrada'], ['Codex', '? não deu para conferir', 'Uma pasta do PATH não respondeu'],
      ['Gemini', '? não deu para conferir', 'Uma pasta do PATH não respondeu'], ['OpenCode', '✕ não encontrada', 'Instale a CLI e reabra o app']]);
  },

  async '"⋯": caminho da pasta, renomear o terminal à vista (menos no Claude) e fechar o projeto'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')]);
    await j.clicar(PROJETO);
    // "Remover do app…", abaixo de "Fechar projeto": desenho de organizar e remover pastas (pastas.cjs testa o que ele faz).
    assert.deepEqual([await j.menu(), await j.js(`document.querySelector('.menu:popover-open .menu-texto').textContent`)],
      [['Renomear terminal', 'Fechar projeto', 'Remover do app…'], 'C:\\projetos\\exemplo']);
    assert.equal(await j.js(`[...document.querySelectorAll('.menu [role="menuitem"]')].every((i) => i.tagName === 'BUTTON')`), true);
    await j.tecla('Enter');
    assert.equal(await j.modal(), 'Renomear Codex');
    for (const c of 'abc') await j.tecla(c);
    await j.tecla('Enter');
    assert.deepEqual([await j.abas(), await j.rotulo('t2'), await j.foco()], [['Claude Code', 'abc'], 'Codex - abc, Aguardando', 'Entrada do terminal Codex - abc']);
    await j.clicar(aba('t1'));
    await j.clicar(PROJETO);
    assert.deepEqual(await j.menu(), ['Fechar projeto', 'Remover do app…']);
    await j.tecla('Enter');
    assert.equal(await j.js(`document.querySelector('.tt')`), null);
  },

  async 'renomear com clique duplo ou F2; no Claude, o clique duplo não faz nada, e F2 explica por quê'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'gemini')]);
    await j.cliqueDuplo(aba('t2'));
    assert.equal(await j.modal(), 'Renomear Codex');
    await j.tecla('Escape');
    assert.equal(await j.vista(), 't2');
    await j.focar(aba('t2')); await j.tecla('F2');
    assert.equal(await j.modal(), 'Renomear Codex');
    await j.tecla('Escape');
    assert.equal(await j.foco(), 'Codex, Aguardando');
    await j.cliqueDuplo(aba('t1'));
    assert.deepEqual([await j.modal(), await j.vista(), await j.foco()], [null, 't1', 'Entrada do terminal Claude Code']);
    await j.tecla('F2');
    assert.deepEqual([await j.modal(), await j.foco(), await j.avisos(), (await j.pedidos()).escrever],
      [null, 'Entrada do terminal Claude Code', ['O nome do terminal do Claude Code vem da própria conversa e não pode ser digitado.'], []]);
  },

  async 'janela de renomear: o clique duplo no campo marca a palavra, e um clique simples em "Cancelar" e em "Salvar" vale'(abre) {
    const j = await abre([term(1, 'codex', { nome: 'primeira segunda' })]);
    const abrirJanela = async () => { await j.focar(aba('t1')); await j.tecla('F2'); assert.equal(await j.modal(), 'Renomear Codex - primeira segunda'); };
    const marcado = () => j.js(`(() => { const c = document.getElementById('rn-nome'); return [document.activeElement === c, c.value.slice(c.selectionStart, c.selectionEnd).trim()]; })()`);
    const palavra = async () => { const c = await j.caixa('#rn-nome'); return { x: Math.round(c.x + 24), y: Math.round(c.y + c.altura / 2) }; };
    await abrirJanela();
    j.apertar(await palavra(), 1); await esperar(120);
    assert.deepEqual(await marcado(), [true, '']);
    j.apertar(await palavra(), 2); await esperar(120);
    assert.deepEqual(await marcado(), [true, 'primeira']);
    await j.clicar('#modal-acoes .btn:not(.btn-primario)');
    assert.deepEqual([await j.modal(), (await j.pedidos()).renomear], [null, []]);
    await abrirJanela();
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`document.getElementById('modal-fundo').hidden`, 'salvou');
    assert.deepEqual((await j.pedidos()).renomear, [['t1', 'primeira segunda']]);
  },

  async 'nome novo do Claude chega à aba e não muda o rótulo do terminal em que se digita'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')]);
    const antes = (await j.pedidos()).redimensionar.length;
    await j.clicar(aba('t1'));
    assert.deepEqual(await j.abas(), ['Claude Code #1', 'Claude Code #2']);
    await j.nome('t1', 'Corrigir login do app');
    await j.assentar();
    const rotulo = 'Claude Code - Corrigir login do app, Aguardando';
    assert.deepEqual([await j.abas(), await j.rotulo('t1')], [['Claude - Corrigir login do app', 'Claude Code'], rotulo]);
    assert.equal(await j.js(`document.querySelector('${aba('t1')}').title`), rotulo);
    assert.deepEqual([await j.foco(), await j.avisos()], ['Entrada do terminal Claude Code #1', []]);
    await j.tecla('F6'); await j.tecla('Enter');
    assert.equal(await j.foco(), 'Entrada do terminal Claude Code - Corrigir login do app');
    await j.nome('t1', null);
    await j.assentar();
    assert.deepEqual(await j.abas(), ['Claude Code #1', 'Claude Code #2']);
    assert.deepEqual(await novos(j, antes), []);
  },

  async 'terminal comum não tem status: nem sinal, nem texto, nem aviso, nem contagem; só o corpo diz que acabou'(abre) {
    const j = await abre([term(1, 'comum'), term(2, 'claude', { estado: 'ocupado' })]);
    assert.equal(await j.js(`document.querySelector('${aba('t1')} .ab-status')`), null);
    for (const e of ['ocupado', 'pergunta', 'encerrado']) {
      await j.estado('t1', e);
      assert.deepEqual([await j.rotulo('t1'), await j.rodape()], ['Terminal', 'exemplo · ramo main · 2 terminais · 1 trabalhando'], e);
    }
    await esperar(1300);
    assert.deepEqual(await j.avisos(), []);
    await j.clicar(aba('t1'));
    assert.match(await j.js(`document.querySelector('#ct-t1-corpo .ct-nota:not([hidden])').textContent`), /foi encerrado/);
  },

  async 'fora da vista: avisa quem pede resposta e quem termina, sem nunca trocar de aba; vários juntos num aviso só'(abre) {
    const nome = 'Corrigir login do app';
    const j = await abre([term(1, 'claude', { nome }), term(2, 'claude'), term(3, 'codex'), term(4, 'codex')], { largura: 884, altura: 561 });
    await j.estado('t4', 'encerrado'); // à vista: o corpo já diz
    await esperar(1300);
    assert.deepEqual(await j.avisos(), []);
    await j.estado('t1', 'pergunta');
    assert.deepEqual(await j.avisos(), [`Claude Code - ${nome} precisa da sua resposta`]);
    assert.equal(await j.js(`document.querySelector('${aba('t1')} .ab-status').dataset.estado`), 'pergunta');
    assert.equal(await j.rodape(), 'exemplo · ramo main · 4 terminais · 1 precisa da sua resposta');
    assert.ok((await j.caixa('#avisos')).baixo <= (await j.caixa('.tt-rodape')).y, 'o aviso não cobre o rodapé');
    await j.js(`for (const id of ['t1', 't2', 't3']) window.falso.estado(id, 'encerrado')`);
    await j.ate(`document.querySelectorAll('.aviso').length > 1`, 'segundo aviso');
    await esperar(1300);
    assert.deepEqual((await j.avisos()).slice(1), [`Claude Code - ${nome}, Claude Code e Codex #3 foram encerrados`]);
    assert.equal(await j.vista(), 't4');
  },

  async 'rodapé na janela mínima, com o nome do projeto comprido: as contagens ficam inteiras'(abre) {
    const terminais = Array.from({ length: 12 }, (_v, i) => term(i + 1, 'claude', { estado: i % 2 ? 'pergunta' : 'ocupado' }));
    const j = await abre(terminais, { projetos: [projeto(1, 'um-nome-de-projeto-bem-comprido-'.repeat(4))], largura: 884, altura: 561 });
    const partes = await j.js(`[...document.querySelectorAll('.tt-rodape p:not(.tt-encolhe, [hidden])')].map((p) => [p.textContent, p.scrollWidth <= p.clientWidth && p.getBoundingClientRect().right <= innerWidth])`);
    assert.deepEqual(partes, [['12 terminais', true], ['6 trabalhando', true], ['6 precisam da sua resposta', true]]);
  },

  async 'ir a outro projeto e voltar: a aba à vista é mantida, e o aviso de encerrado não aparece no outro'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'comum'), term(4, 'codex', { projetoId: 2 })], { projetos: [projeto(1, 'exemplo'), projeto(2, 'outro')] });
    const ir = async (id, abas) => {
      await j.clicar(`[data-foco="projeto-${id}"]`);
      await j.ate(`${TODOS('.ab-aba')}.length === ${abas} && ${TODOS('.xterm-screen')}.length === ${abas}`, `projeto ${id}`);
    };
    await j.clicar(aba('t2'));
    await j.estado('t1', 'encerrado');
    await ir(2, 1);
    assert.deepEqual([await j.abas(), await j.vista(), await j.rodape()], [['Codex'], 't4', 'outro · ramo main · 1 terminal']);
    await esperar(1300);
    assert.deepEqual(await j.avisos(), []);
    await ir(1, 3);
    assert.deepEqual([await j.vista(), await j.rotulo('t1')], ['t2', 'Claude Code, Encerrado']);
    await j.configuracoes('tema');
    await j.clicar('[data-foco="nav-terminais"]');
    await j.ate(`${TODOS('.xterm-screen')}.length === 3`, 'de volta da outra tela');
    assert.equal(await j.vista(), 't2');
  },

  async 'sem terminais: as opções do "+" como botões, e um clique cria o primeiro'(abre) {
    const j = await abre([], { instaladas: ['claude'] });
    assert.equal(await j.js(`document.querySelector('.ab').hidden`), true);
    assert.equal(await j.rodape(), 'exemplo · ramo main · Nenhum terminal');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.tt-vazio .op')].map((o) => [o.querySelector('.op-nome').textContent, o.getAttribute('aria-disabled')])`),
      [['Claude Code', null], ['Codex', 'true'], ['Gemini', 'true'], ['OpenCode', 'true'], ['Terminal', null]]);
    j.apertar(await j.meio('.tt-vazio .op'), 2); // clique duplo em "Fechar terminal", do último: o segundo cai numa opção
    await esperar(150);
    assert.deepEqual((await j.pedidos()).criar, []);
    await j.demorar('criar', 600);
    for (let i = 0; i < 2; i++) await j.clicar('.tt-vazio .op'); // a resposta demora: clicar de novo não cria outro
    await j.ate(`document.activeElement.getAttribute('aria-label') === 'Entrada do terminal Claude Code'`, 'foco no terminal');
    assert.deepEqual([(await j.pedidos()).criar, await j.abas()], [[[1, 'claude']], ['Claude Code']]);
  },

  async 'criar e fechar, ou trocar de projeto, muitas vezes não deixa ouvintes nem assinaturas para trás'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 2 })], { projetos: [projeto(1, 'exemplo'), projeto(2, 'outro')] });
    j.pagina.debugger.attach();
    const cdp = (m) => j.pagina.debugger.sendCommand(m);
    const contar = async () => {
      await j.assentar();
      for (let i = 0; i < 3; i++) { await cdp('HeapProfiler.collectGarbage'); await esperar(50); }
      return { ouvintes: (await cdp('Memory.getDOMCounters')).jsEventListeners, assinaturas: await j.js('window.falso.assinaturas()') };
    };
    const volta = async () => {
      await j.focar(MAIS); await j.tecla('Enter'); await j.tecla('Enter');
      await j.ate(`${TODOS('.xterm-screen')}.length === 2 && !!document.activeElement.closest('.ct-corpo')`, 'criado');
      await j.js(`window.falso.estado(document.activeElement.closest('.ct-corpo').id.slice(3, -6), 'encerrado')`);
      await j.tecla('F6'); await j.tecla('Delete');
      await j.ate(`${TODOS('.ab-aba')}.length === 1`, 'fechado');
      for (const [id, nome] of [[2, 'outro'], [1, 'exemplo']]) {
        await j.clicar(`[data-foco="projeto-${id}"]`);
        await j.ate(`${UM('.tt-rodape p')}?.textContent === '${nome}' && !!${UM('.xterm-screen')}`, `projeto ${id}`);
      }
    };
    for (let i = 0; i < 3; i++) await volta();
    const antes = await contar();
    for (let i = 0; i < 12; i++) await volta();
    const depois = await contar();
    escrever(`       ouvintes e assinaturas: ${JSON.stringify(antes)}; 12 voltas depois: ${JSON.stringify(depois)}`);
    assert.equal(depois.assinaturas, antes.assinaturas);
    assert.ok(depois.ouvintes <= antes.ouvintes + 5, JSON.stringify([antes, depois]));
  },
};

Object.assign(testes, require('./temas.cjs'), require('./cpu.cjs'), require('./atalhos.cjs'), require('./subagentes.cjs'), require('./chat.cjs'), require('./chat-ias.cjs'), require('./lados.cjs'),
  require('./medidor.cjs'), require('./pastas.cjs'), require('./configuracoes.cjs'), require('./clis.cjs'), require('./arquivos.cjs'), require('./adm.cjs'), require('./edicao.cjs'),
  require('./atualizacao.cjs'), require('./git.cjs'), require('./retomada.cjs'), require('./guardadas.cjs'), require('./listagens.cjs'), require('./rolagem.cjs'), require('./conta-pasta.cjs'), require('./grade.cjs'));

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const nomes = Object.keys(testes).filter((n) => n.includes(process.env.TELA_SO ?? '')); // TELA_SO="clique duplo": só esses
  let passaram = 0;
  for (const nome of nomes) {
    let j;
    try {
      await testes[nome](async (...a) => { j = await abrir(...a); return j; });
      passaram++;
      escrever(`ok     ${nome}`);
    } catch (e) {
      escrever(`FALHOU ${nome}\n       ${String(e?.stack ?? e).split('\n').slice(0, 24).join('\n       ')}`);
    } finally { j?.fechar(); }
  }
  escrever(`fim: ${passaram} de ${nomes.length} passaram`);
  app.exit(passaram === nomes.length ? 0 : 1);
});
