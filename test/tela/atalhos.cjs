// Testes dos atalhos de teclado e da tela Atalhos. Quem roda é janela.cjs. Copiar e colar só com eventos criados na página
// (j.sintetica) e uma área de transferência de mentira.
const assert = require('node:assert/strict');
const { aba, esperar, MAIS, projeto, PROJETO, term, X } = require('./apoio.cjs');

const CS = ['control', 'shift'];
const C = ['control'];
const MENU_LATERAL = '[data-foco="nav-inicio"]';
/** Na janela baixa, o item do menu ou a linha da tela Atalhos pode estar fora do que a rolagem mostra. */
const clicarRolando = async (j, s) => { await j.js(`document.querySelector(${JSON.stringify(s)}).scrollIntoView({ block: 'center' })`); await j.clicar(s); };
// Aparência e temas e Atalhos viraram seções de Configurações. "configuracoes" vai sempre à Conta (onde está #cf-nome):
// pelo item do menu, Configurações abriria a última seção usada, que pode ser Atalhos, e repetiria a ida anterior.
const SECAO = { aparencia: 'tema', atalhos: 'atalhos', configuracoes: 'conta' };
const ir = (j, tela) => (SECAO[tela] ? j.configuracoes(SECAO[tela]) : clicarRolando(j, `[data-foco="nav-${tela}"]`));
const titulo = (j) => j.js(`document.querySelector('#principal h1').textContent`);
const entrada = (nome) => `Entrada do terminal ${nome}`;
const linha = (id) => `[data-acao="${id}"]`;
const alterar = (id) => `${linha(id)} .at-acoes .btn`;
const tres = () => [term(1, 'claude'), term(2, 'codex'), term(3, 'comum')];
/** O primeiro terminal à vista, com o foco nele. */
const noTerminal = (j) => j.clicar(aba('t1'));
const NADA_ESCRITO = async (j) => assert.deepEqual((await j.pedidos()).escrever, [], 'nenhuma tecla de atalho chega à CLI');

module.exports = {
  async 'atalho Novo terminal: abre o "+" com o foco na primeira opção, de dentro do terminal, da barra lateral e de outra tela'(abre) {
    const j = await abre(tres());
    await noTerminal(j);
    await j.segurar('N', 3, CS);
    assert.deepEqual([await j.menu(), await j.foco()], [['Claude Code', 'Codex', 'Gemini', 'OpenCode', 'Terminal', 'PowerShell como administrador', 'Prompt de Comando como administrador'], 'Claude Code']);
    await j.tecla('Escape');
    assert.deepEqual([await j.menu(), await j.foco()], [null, entrada('Claude Code')]);
    await j.focar(MENU_LATERAL); await j.tecla('N', CS); await j.tecla('Down'); await j.tecla('Enter');
    await j.ate(`document.activeElement.getAttribute('aria-label') === '${entrada('Codex')} #4'`, 'foco no terminal novo');
    for (const tela of ['inicio', 'aparencia', 'atalhos', 'configuracoes']) {
      await ir(j, tela); await j.tecla('N', CS);
      assert.deepEqual([await titulo(j), await j.foco(), (await j.menu())?.length], ['Terminais de exemplo', 'Claude Code', 7], tela);
      await j.tecla('Escape');
      assert.notEqual(await j.foco(), 'body', tela);
    }
    assert.deepEqual((await j.pedidos()).criar, [[1, 'codex']]);
    await NADA_ESCRITO(j);
  },

  async 'atalho Novo terminal no editor de tema com mudanças: pergunta antes de sair; sem projeto aberto, avisa'(abre) {
    const j = await abre(tres());
    await ir(j, 'aparencia'); await j.clicar('#ap-aba-criar'); await j.clicar('#ed-nome'); await j.tecla('a');
    await j.tecla('N', CS);
    assert.equal(await j.modal(), 'Sair sem salvar?');
    await j.tecla('Escape');
    assert.deepEqual([await j.modal(), await j.js(`document.getElementById('ed-nome').value`)], [null, 'a']);
    await j.tecla('N', CS); await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu aberto');
    assert.equal(await titulo(j), 'Terminais de exemplo');
    await j.tecla('Escape');
    for (const id of ['t1', 't2', 't3']) await j.estado(id, 'encerrado');
    await j.clicar(PROJETO);
    await j.js(`[...document.querySelectorAll('.menu:popover-open [role="menuitem"]')].at(-1).click()`);
    await esperar(200);
    if (await j.modal()) await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`!document.querySelector('.tt-rodape')`, 'projeto fechado');
    const aviso = 'Para criar um terminal, primeiro abra uma pasta ou escolha um projeto na barra lateral.';
    await j.tecla('N', CS);
    assert.ok((await j.avisos()).includes(aviso));
    await ir(j, 'terminais'); await j.tecla('T', CS);
    assert.equal((await j.avisos()).filter((a) => a === aviso).length >= 1, true);
    assert.deepEqual((await j.pedidos()).criar, []);
  },

  async 'atalhos da aba à vista: mesma CLI, fechar e renomear, uma vez só com a tecla segurada; nas outras telas não fazem nada'(abre) {
    const j = await abre(tres());
    await j.clicar(aba('t2'));
    await j.segurar('T', 4, CS);
    await j.ate(`document.querySelectorAll('.ab-aba').length === 4`, 'terminal novo');
    assert.deepEqual([(await j.pedidos()).criar, await j.foco()], [[[1, 'codex']], entrada('Codex #4')]);
    await j.segurar('W', 4, CS);
    assert.deepEqual([await j.modal(), (await j.pedidos()).fechar], ['Fechar Codex #4?', []]);
    await j.tecla('Escape');
    const pelaTecla = await j.foco();
    await j.clicar(X('p1n4')); assert.equal(await j.modal(), 'Fechar Codex #4?', 'a mesma pergunta do X');
    await j.clicar('#modal-acoes .btn-primario'); await esperar(200);
    assert.deepEqual([pelaTecla, (await j.pedidos()).fechar], [entrada('Codex #4'), ['p1n4']]);
    await j.clicar(aba('t2')); await j.segurar('F2', 3);
    assert.equal(await j.modal(), 'Renomear Codex');
    await j.tecla('Escape');
    // Com o foco na barra lateral, valem para a aba à vista.
    await j.focar(MENU_LATERAL); await j.tecla('W', CS);
    assert.equal(await j.modal(), 'Fechar Codex?');
    await j.tecla('Escape');
    await ir(j, 'configuracoes');
    for (const [k, m] of [['W', CS], ['T', CS], ['F2', []], ['F6', []], ['Tab', C]]) {
      await j.tecla(k, m);
      assert.deepEqual([await j.modal(), await titulo(j)], [null, 'Configurações'], k);
    }
    assert.equal((await j.pedidos()).criar.length, 1);
    await NADA_ESCRITO(j);
  },

  async 'próxima aba e aba anterior: dão a volta, repetem com a tecla segurada, levam o foco e não redimensionam nada'(abre) {
    const j = await abre(tres());
    await noTerminal(j); await j.assentar();
    const antes = (await j.pedidos()).redimensionar.length;
    const passos = [];
    for (const m of [C, C, C, CS, CS]) { await j.tecla('Tab', m); passos.push([await j.vista(), await j.foco()]); }
    const [c, x, t] = [['t1', entrada('Claude Code')], ['t2', entrada('Codex')], ['t3', entrada('Terminal')]];
    assert.deepEqual(passos, [x, t, c, t, x]);
    await j.segurar('Tab', 3, C); // quatro passos a partir de t2
    assert.equal(await j.vista(), 't3');
    await j.focar(MENU_LATERAL); await j.tecla('Tab', C);
    assert.deepEqual([await j.vista(), await j.foco()], c);
    await j.assentar();
    assert.equal((await j.pedidos()).redimensionar.length, antes);
    await NADA_ESCRITO(j);
  },

  async 'com o menu do "+" aberto, outro atalho fecha o menu: nada fica por cima da pergunta nem do terminal'(abre) {
    const j = await abre(tres());
    await noTerminal(j);
    await j.tecla('N', CS); await j.tecla('W', CS);
    assert.deepEqual([await j.menu(), await j.modal()], [null, 'Fechar Claude Code?']);
    await j.tecla('Escape');
    assert.equal(await j.foco(), entrada('Claude Code'));
    await j.tecla('N', CS); await j.tecla('Tab', C);
    assert.deepEqual([await j.menu(), await j.foco()], [null, entrada('Codex')]);
    await j.tecla('N', CS); await j.tecla('F6');
    assert.deepEqual([await j.menu(), await j.foco()], [null, entrada('Codex')]);
  },

  async 'sair do terminal: F6 e Shift+F6, com as teclas trocadas também; a tecla que deixou de ser atalho volta à CLI'(abre) {
    const j = await abre(tres(), { config: { atalhos: { 'terminal.sairProximo': 'F8' } } });
    await noTerminal(j);
    await j.tecla('F8'); assert.equal(await j.foco(), 'Claude Code, Aguardando');
    await j.tecla('F8'); assert.equal(await j.foco(), entrada('Claude Code'));
    await j.tecla('F6', ['shift']); assert.equal(await j.foco(), 'Claude Code, Aguardando');
    await j.tecla('F6', ['shift']);
    await NADA_ESCRITO(j);
    assert.match(await j.js(`document.getElementById(document.activeElement.getAttribute('aria-describedby')).textContent`), /\. F8 sai do terminal para a aba dele\./);
    await j.tecla('F6'); // sem ação: volta a ser da CLI
    assert.deepEqual([await j.foco(), (await j.pedidos()).escrever], [entrada('Claude Code'), [['t1', '\x1b[17~']]]);
  },

  async 'copiar no terminal: só com seleção, que depois some; sem ela a tecla chega à CLI'(abre) {
    const j = await abre(tres(), { config: { atalhos: { 'terminal.copiar': 'Ctrl+C' } } });
    await noTerminal(j); await j.js(`window.falso.dados('t1', 'palavra')`); await j.assentar();
    const { x, y } = await j.caixa('#ct-t1-corpo .xterm-screen');
    const selecionar = async () => { for (const n of [1, 2]) j.apertar({ x: Math.round(x) + 12, y: Math.round(y) + 8 }, n); await esperar(200); };
    await selecionar();
    assert.equal(await j.sintetica('C'), true);
    assert.deepEqual([await j.copiados(), (await j.pedidos()).escrever], [[['copy', 'palavra']], []]);
    assert.equal(await j.foco(), entrada('Claude Code'));
    await j.sintetica('C');
    assert.deepEqual([(await j.copiados()).length, (await j.pedidos()).escrever], [1, [['t1', '\x03']]]);
    // Uma seleção em branco não é seleção: não toca no que o usuário tinha copiado, e a tecla continua interrompendo.
    const vazio = { x: Math.round(x) + 200, y: Math.round(y) + 120 };
    const arrastar = () => {
      j.pagina.sendInputEvent({ type: 'mouseDown', ...vazio, button: 'left', clickCount: 1 });
      for (const d of [10, 30, 60]) j.pagina.sendInputEvent({ type: 'mouseMove', x: vazio.x + d, y: vazio.y, button: 'left', modifiers: ['leftButtonDown'] });
      j.pagina.sendInputEvent({ type: 'mouseUp', x: vazio.x + 60, y: vazio.y, button: 'left', clickCount: 1 });
    };
    for (const [como, marcar] of [['clique duplo', () => { for (const n of [1, 2]) j.apertar(vazio, n); }], ['arrastar', arrastar]]) {
      const antes = (await j.pedidos()).escrever.length;
      marcar(); await esperar(200);
      // O copiar do próprio navegador (Ctrl+Insert) chega ao xterm como um evento copy; este é criado na página.
      assert.deepEqual(await j.js(`(() => { const e = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
        document.activeElement.dispatchEvent(e); return [e.defaultPrevented, e.clipboardData.types.length]; })()`), [false, 0], `${como}: copiar do navegador`);
      await j.sintetica('C');
      assert.deepEqual([(await j.copiados()).length, (await j.pedidos()).escrever.slice(antes)], [1, [['t1', '\x03']]], como);
    }
    // Ctrl+Shift+C, que deixou de ser a tecla, não copia.
    await selecionar(); await j.sintetica('C', { shift: true });
    assert.equal((await j.copiados()).length, 1);
  },

  async 'colar no terminal: pede ao main só com o foco num terminal que roda; o Ctrl+Shift+V do navegador nunca cola por conta própria'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex', { estado: 'encerrado' })]);
    const colar = () => j.sintetica('V', { shift: true });
    const pedidos = async () => { await esperar(50); return (await j.pedidos()).colar; };
    await noTerminal(j);
    assert.deepEqual([await colar(), await pedidos()], [true, 1]);
    // O que o main faz em seguida chega como um evento paste (aqui, com um texto inventado): vai para a CLI.
    await j.js(`{ const d = new DataTransfer(); d.setData('text/plain', 'texto colado');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); } 0`);
    assert.deepEqual((await j.pedidos()).escrever, [['t1', 'texto colado']]);
    await j.tecla('Tab', C);
    assert.deepEqual([await colar(), await pedidos()], [true, 1], 'terminal encerrado');
    await j.tecla('Tab', C); await j.tecla('F6');
    assert.deepEqual([await colar(), await pedidos()], [false, 1], 'foco na aba');
    await ir(j, 'configuracoes'); await j.focar('#cf-nome');
    assert.deepEqual([await colar(), await pedidos()], [false, 1], 'num campo, é o colar do navegador');
    await ir(j, 'terminais'); await noTerminal(j); await j.falhar('colar'); await colar();
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent === 'Falhou.')`, 'aviso da falha');
    assert.equal(await j.foco(), entrada('Claude Code'));
  },

  async 'colar sem tecla: Ctrl+Shift+V não cola no terminal, e a dica não fala dele'(abre) {
    const j = await abre(tres(), { config: { atalhos: { 'terminal.colar': null } } });
    await noTerminal(j);
    assert.equal(await j.sintetica('V', { shift: true }), true);
    await esperar(50);
    assert.deepEqual([(await j.pedidos()).colar, (await j.pedidos()).escrever], [0, []]);
    assert.doesNotMatch(await j.js(`document.getElementById(document.activeElement.getAttribute('aria-describedby')).textContent`), /cola/);
  },

  async 'atalhos do app: abrir pasta, recolher a barra lateral e Configurações, de dentro do terminal e de outra tela'(abre) {
    const j = await abre(tres());
    const recolhida = () => j.js(`document.getElementById('app').classList.contains('lateral-recolhida')`);
    await noTerminal(j);
    await j.segurar('O', 3, CS);
    assert.equal((await j.pedidos()).escolher, 1);
    await j.segurar('B', 3, CS); await j.assentar();
    assert.deepEqual([await recolhida(), await j.foco()], [true, entrada('Claude Code')]);
    await j.tecla('B', CS);
    await j.tecla(',', C);
    assert.deepEqual([await recolhida(), await titulo(j)], [false, 'Configurações']);
    await j.clicar('#cf-nome'); await j.tecla('a'); await j.tecla(',', C);
    assert.equal(await j.js(`document.getElementById('cf-nome').value`), 'Testea', 'o que se digita não se perde');
    await NADA_ESCRITO(j);
  },

  async 'um atalho trocado na tela Atalhos vale na hora, e toda dica passa a mostrá-lo'(abre) {
    const j = await abre(tres());
    assert.deepEqual([await j.dica(MAIS), await j.dica('[aria-label="Recolher barra lateral"]')], ['Novo terminal (Ctrl+Shift+N)', 'Recolher barra lateral (Ctrl+Shift+B)']);
    await ir(j, 'atalhos');
    await clicarRolando(j, alterar('terminal.novo')); await j.tecla('Y', CS);
    await j.ate(`!document.querySelector('.at-aberta')`, 'salvo');
    await clicarRolando(j, alterar('app.lateral')); await j.tecla('F9');
    await j.ate(`!document.querySelector('.at-aberta')`, 'salvo');
    assert.deepEqual((await j.pedidos()).salvar.at(-1), ['atalhos', { 'terminal.novo': 'Ctrl+Shift+Y', 'app.lateral': 'F9' }]);
    assert.equal(await j.dica('[aria-label="Recolher barra lateral"]'), 'Recolher barra lateral (F9)');
    await j.tecla('Y', CS);
    assert.deepEqual([await titulo(j), (await j.menu())?.length], ['Terminais de exemplo', 7]);
    await j.tecla('Escape');
    assert.equal(await j.dica(MAIS), 'Novo terminal (Ctrl+Shift+Y)');
    await noTerminal(j); await j.tecla('N', CS);
    assert.equal(await j.menu(), null, 'a tecla antiga não vale mais');
    // Sem tecla: a dica fica só com o nome.
    await ir(j, 'atalhos');
    for (const acao of ['Novo terminal', 'Renomear o terminal à vista']) await clicarRolando(j, `[aria-label="Remover o atalho de ${acao}"]`);
    await ir(j, 'terminais');
    assert.equal(await j.dica(MAIS), 'Novo terminal');
    await j.clicar(aba('t2')); await j.clicar(PROJETO);
    assert.deepEqual(await j.js(`(() => { const t = document.querySelector('.menu:popover-open .menu-tecla'); return [t.parentElement.firstChild.textContent, t.textContent]; })()`), ['Renomear terminal', '']);
  },

  async 'pergunta aberta, campo de texto e a tela Atalhos escutando: os atalhos não agem'(abre) {
    const j = await abre(tres(), { config: { atalhos: { 'app.lateral': 'Ctrl+A' } } });
    const recolhida = () => j.js(`document.getElementById('app').classList.contains('lateral-recolhida')`);
    await j.clicar(aba('t2')); await j.tecla('W', CS);
    for (const [k, m] of [['N', CS], ['T', CS], ['Tab', C], [',', C], ['O', CS], ['F2', []]]) await j.tecla(k, m);
    assert.deepEqual([await j.modal(), await j.vista(), await j.menu(), (await j.pedidos()).criar, (await j.pedidos()).escolher], ['Fechar Codex?', 't2', null, [], 0]);
    await j.tecla('Escape');
    // Num campo, Ctrl+A continua selecionando o texto; fora dele, é o atalho.
    await ir(j, 'configuracoes'); await j.clicar('#cf-nome'); await j.tecla('A', C);
    assert.deepEqual([await recolhida(), await j.js(`(() => { const c = document.getElementById('cf-nome'); return c.selectionEnd - c.selectionStart; })()`)], [false, 5]);
    await j.configuracoes('parametros'); await j.focar('#cf-cpu'); await j.tecla('A', C); // a caixa está em Parâmetros
    assert.equal(await recolhida(), true);
    await j.tecla('A', C);
    // Escutando, Ctrl+Shift+W é a tecla escolhida, e não "fechar".
    await ir(j, 'atalhos'); await clicarRolando(j, alterar('terminal.novo')); await j.tecla('W', CS);
    assert.match(await j.js(`document.querySelector('.at-aberta .at-msg').textContent`), /já é o atalho de “Fechar o terminal à vista”/);
    assert.equal(await j.modal(), null);
    await j.tecla('Escape');
    assert.equal(await j.foco(), 'Alterar o atalho de Novo terminal');
  },

  async 'tela Atalhos: o clique duplo não tira o foco de onde o primeiro clique o pôs, e nada passa da largura'(abre) {
    const j = await abre(tres(), { projetos: [projeto(1, 'exemplo')], largura: 884, altura: 561 });
    await ir(j, 'atalhos');
    const duplo = async (s) => { const p = await j.meio(s); j.apertar(p, 1); await esperar(100); j.apertar(p, 2); await esperar(200); };
    await duplo(alterar('terminal.novo'));
    assert.equal(await j.foco(), 'Nova combinação para Novo terminal');
    await duplo(alterar('terminal.novo')); // agora é o Cancelar
    assert.equal(await j.foco(), 'Alterar o atalho de Novo terminal');
    await duplo(`[aria-label="Remover o atalho de Novo terminal"]`);
    assert.equal(await j.foco(), 'Alterar o atalho de Novo terminal');
    for (const largura of [1280, 884, 640]) {
      j.janela.setContentSize(largura, 561); await j.assentar();
      assert.deepEqual(await j.js(`(() => { const p = document.getElementById('principal');
        return [p.scrollWidth <= p.clientWidth, [...document.querySelectorAll('.at button')].filter((b) => b.checkVisibility() && b.getBoundingClientRect().height < 32).length]; })()`), [true, 0], String(largura));
    }
  },

  // Pedido do usuário: as teclas do editor de arquivo, como no VS Code, à vista e sem Alterar.
  async 'tela Atalhos: "No editor de arquivo" mostra Ctrl+S, Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z e Ctrl+F, fixas, sem Alterar; a busca as acha'(abre) {
    const j = await abre(tres(), { projetos: [projeto(1, 'exemplo')] });
    await ir(j, 'atalhos');
    const fixas = () => j.js(`[...document.querySelectorAll('.at-fixa')].filter((l) => l.checkVisibility())
      .map((l) => l.querySelector('.at-nome').textContent + ': ' + [...l.querySelectorAll('.at-teclas .so-leitor')].map((s) => s.textContent).join(' ou '))`);
    assert.deepEqual(await fixas(), ['Salvar o arquivo: Control mais S', 'Desfazer: Control mais Z', 'Refazer: Control mais Y ou Control mais Shift mais Z', 'Procurar no arquivo: Control mais F']);
    assert.deepEqual(await j.js(`(() => { const g = document.querySelector('.at-grupo-fixo'); const n = g.querySelector('.at-grupo-nota');
      return [g.querySelector('h3').textContent, n.textContent, g.getAttribute('aria-describedby') === n.id, g.querySelectorAll('button').length, g === document.querySelector('.at-grupo:last-of-type')]; })()`),
    ['No editor de arquivo', 'Fixas, como no VS Code: não dá para trocar.', true, 0, true]);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.at-fixa .at-teclas')].map((c) => [...c.querySelectorAll('.at-combinacao')].map((v) => v.textContent).join(' | '))`),
      ['Ctrl+S', 'Ctrl+Z', 'Ctrl+Y | Ctrl+Shift+Z', 'Ctrl+F']);
    assert.equal(await j.js(`document.querySelector('.at-contagem').textContent`), '23 atalhos');
    // A ação de recolher, da grade, com a tecla de fábrica, no grupo dos terminais.
    assert.deepEqual(await j.js(`(() => { const l = document.querySelector('.at-linha[data-acao="terminal.recolher"]');
      return [l.querySelector('.at-nome > span').textContent, l.querySelector('.at-combinacao').textContent, l.closest('.at-grupo').querySelector('.at-grupo-t').textContent]; })()`),
    ['Recolher terminal', 'Ctrl+Shift+M', 'Terminais']);
    // a busca acha pela ação e pela tecla; o que não acha some, e o grupo vazio também
    await j.clicar('#at-busca');
    for (const c of 'refaz') await j.tecla(c);
    assert.deepEqual([await fixas(), await j.js(`document.querySelector('.at-contagem').textContent`)], [['Refazer: Control mais Y ou Control mais Shift mais Z'], '1 de 23 atalhos']);
    for (let i = 0; i < 5; i++) await j.tecla('Backspace');
    for (const c of 'f6') await j.tecla(c);
    assert.deepEqual([await fixas(), await j.js(`document.querySelector('.at-grupo-fixo').hidden`)], [[], true]);
  },
};
