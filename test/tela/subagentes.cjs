// Testes da tela para os painéis de subagente, ao lado do terminal do Claude. Quem roda é janela.cjs.
const assert = require('node:assert/strict');
const { aba, esperar, MAIS, primeiroQuadro, projeto, PROJETO, term, TODOS, X } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
const P = (agente, terminal = 't1') => `[id="sub:${terminal}:${agente}"]`;
const XP = (agente, terminal) => `${P(agente, terminal)} .sa-cab button`;
const MAIS_SUB = '.sa-mais';

/** O que os testes pedem à tela sobre os painéis. */
function sub(j) {
  const linhas = (agente, terminal) => `(document.querySelector('${P(agente, terminal)} .xterm-rows')?.textContent ?? '').replace(/\\u00a0/g, ' ').trim()`;
  return {
    iniciar: (agente, terminal = 't1', tipo = 'Explore') => j.js(`window.falso.iniciarSub('${terminal}', '${agente}', ${JSON.stringify(tipo)})`),
    escrever: (agente, texto, terminal = 't1') => j.js(`window.falso.textoSub('${terminal}', '${agente}', ${JSON.stringify(texto)})`),
    encerrar: (agente, terminal = 't1') => j.js(`window.falso.encerrarSub('${terminal}', '${agente}')`),
    /** Agentes com o painel à vista na coluna desse terminal, na ordem da tela. */
    paineis: (terminal = 't1') => j.js(`[...document.querySelectorAll('#ct-${terminal}-corpo .sa-painel')].filter((p) => !p.hidden).map((p) => p.id.split(':')[2]).join()`),
    titulos: () => j.js(`[...document.querySelectorAll('.sa-painel:not([hidden]) .sa-titulo')].map((t) => t.textContent)`),
    texto: (agente, terminal) => j.js(linhas(agente, terminal)),
    ateTexto: (agente, trecho, terminal) => j.ate(`${linhas(agente, terminal)}.includes(${JSON.stringify(trecho)})`, `texto "${trecho}" no painel ${agente}`),
    /** As linhas que se veem no painel, de cima para baixo. */
    linhas: (agente, terminal) => j.js(`[...document.querySelectorAll('${P(agente, terminal)} .xterm-rows > div')].map((d) => d.textContent.replace(/\\u00a0/g, ' ').trimEnd())`),
    falas: () => j.js(`[...document.querySelectorAll('#avisos .so-leitor')].map((a) => a.textContent)`),
    /** Onde está o foco: "terminal t1", "aba", o agente do painel ("a", ou "a X" no botão dele), "mais" ou o elemento. */
    onde: () => j.js(`(() => { const a = document.activeElement; const p = a.closest('.sa-painel'); const c = a.closest('.ct-corpo');
      if (p) return p.id.split(':')[2] + (a.tagName === 'BUTTON' ? ' X' : '');
      return a.matches('.sa-mais') ? 'mais' : c ? 'terminal ' + c.id.slice(3, -6) : a.matches('.ab-aba') ? 'aba' : a.tagName; })()`),
    medidas: async (terminal = 't1') => {
      const [linha, xterm, coluna] = await Promise.all(['.ct-linha', '.ct-xterm-caixa', '.sa'].map((c) => j.caixa(`#ct-${terminal}-corpo ${c}`)));
      return { linha, terminal: xterm, coluna };
    },
    /** Marca com o mouse, a partir da linha `n` do painel: 2 cliques, a palavra; 3, o parágrafo. Leva o foco ao painel. */
    marcar: async (agente, cliques, n = 0) => {
      const { x, y, altura } = await j.caixa(`${P(agente)} .xterm-rows > div:nth-child(${n + 1})`);
      for (let i = 1; i <= cliques; i++) j.apertar({ x: Math.round(x) + 12, y: Math.round(y + altura / 2) }, i);
      await esperar(200);
    },
    /** O copiar do próprio navegador (Ctrl+Insert), com um evento criado na página: se a tela ficou com ele e o que copiaria. */
    copiarDoNavegador: () => j.js(`(() => { const e = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
      document.activeElement.dispatchEvent(e); return [e.defaultPrevented, e.clipboardData.getData('text/plain')]; })()`),
    dica: () => j.js(`document.getElementById(document.activeElement.getAttribute('aria-describedby')).textContent`),
    colunas: () => j.js(`document.querySelectorAll('.sa').length`),
  };
}

/** Pedidos de tamanho ao PTY desde a última vez que se perguntou. */
async function contador(j) {
  let antes = (await j.pedidos()).redimensionar.length;
  return async () => {
    await j.assentar(); await j.assentar();
    const todos = (await j.pedidos()).redimensionar;
    const novos = todos.slice(antes);
    antes = todos.length;
    return novos;
  };
}

module.exports = {
  async 'subagente: painel numa aba fora da vista recebe o texto sem desenhar, e o mostra inteiro ao voltar'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')], { desenhar: true }); // todos os quadros: sem eles, nada desenharia
    const s = sub(j);
    const escrever = (de, ate) => j.js(`new Promise((fim) => { let i = ${de}; const t = setInterval(() => {
      window.falso.textoSub('t1', 'a1', 'achado ' + i + '\\r\\n'); if (i++ === ${ate}) { clearInterval(t); fim(0); } }, 10); })`);
    await j.clicar(aba('t1')); await s.iniciar('a1');
    await j.ate(`!!document.querySelector('${P('a1')} .xterm-rows > div')`, 'painel aberto');
    await j.assentar();
    await j.js(`window.desenhos = 0; new MutationObserver((ms) => { window.desenhos += ms.length; })
      .observe(document.querySelector('${P('a1')} .xterm-rows'), { childList: true, subtree: true, characterData: true, attributes: true }); 0`);
    await escrever(1, 60); await s.ateTexto('a1', 'achado 60');
    assert.ok(await j.js('window.desenhos') >= 60, 'a contagem precisa ver o painel à vista desenhar');
    await j.clicar(aba('t2')); await j.assentar();
    await j.js('window.desenhos = 0');
    await escrever(61, 180); await j.assentar();
    assert.equal(await j.js('window.desenhos'), 0, 'mudanças nas linhas desenhadas do painel escondido');
    await j.clicar(aba('t1')); await s.ateTexto('a1', 'achado 180');
    const linhas = (await s.linhas('a1')).filter(Boolean);
    assert.deepEqual(linhas, linhas.map((_l, i) => `achado ${181 - linhas.length + i}`), 'as últimas linhas, sem sobra da tela antiga');
  },

  async 'subagente: painel que perde linhas numa aba fora da vista volta no fim do texto e continua acompanhando'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')]);
    const s = sub(j);
    const achados = (de, ate) => Array.from({ length: ate - de + 1 }, (_v, i) => `achado ${de + i}\r\n`).join('');
    const conferir = async (ultimo, quando) => {
      const linhas = (await s.linhas('a1')).filter(Boolean); // a última fica em branco: o texto acaba com uma quebra de linha
      assert.ok(linhas.length > 15, `${quando}: ${linhas.length} linhas`);
      assert.deepEqual(linhas, linhas.map((_l, i) => `achado ${ultimo - linhas.length + 1 + i}`), quando);
    };
    await j.clicar(aba('t1')); await s.iniciar('a1');
    await j.ate(`!!document.querySelector('${P('a1')} .xterm-rows > div')`, 'painel aberto');
    await s.escrever('a1', achados(1, 200)); await s.ateTexto('a1', 'achado 200'); await j.assentar();
    await conferir(200, 'antes de esconder');
    const antes = (await s.linhas('a1')).length;
    await j.clicar(aba('t2')); await j.assentar();
    j.janela.setContentSize(1280, 560);
    await j.ate(`document.querySelector('${P('a1')} .xterm-rows').children.length < ${antes}`, 'o painel, escondido, perdeu linhas');
    await j.assentar();
    await s.escrever('a1', achados(201, 240)); await j.assentar();
    await j.clicar(aba('t1')); await j.assentar();
    await conferir(240, 'ao voltar');
    await s.escrever('a1', achados(241, 260)); await j.assentar();
    await conferir(260, 'à vista');
  },

  async 'subagente: o primeiro quadro do painel que reaparece já tem o texto de agora, ao voltar à aba e pelo "+N subagentes"'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')], { desenhar: true });
    const s = sub(j);
    const clicar = (seletor) => `document.querySelector(${JSON.stringify(seletor)}).click()`;
    const achados = (de, ate) => Array.from({ length: ate - de + 1 }, (_v, i) => `achado ${de + i}\r\n`).join('');
    const conferir = async (oQue, acao, ultimo) => {
      const linhas = (await primeiroQuadro(j, acao, P('a'))).filter(Boolean);
      assert.ok(linhas.length > 5, `${oQue}: ${linhas.length} linhas`);
      assert.deepEqual(linhas, linhas.map((_l, i) => `achado ${ultimo - linhas.length + 1 + i}`), oQue);
    };
    await j.clicar(aba('t1'));
    for (const a of ['a', 'b', 'c', 'd']) await s.iniciar(a);
    await s.escrever('a', achados(1, 5)); await s.ateTexto('a', 'achado 5');
    await j.clicar(aba('t2')); await j.assentar();
    await s.escrever('a', achados(6, 100)); await j.assentar();
    await conferir('ao voltar à aba', clicar(aba('t1')), 100);
    await j.assentar();
    await j.clicar(MAIS_SUB); await j.assentar();
    assert.ok(!(await s.paineis()).split(',').includes('a'), 'o painel saiu da vista');
    await s.escrever('a', achados(101, 200)); await j.assentar();
    await conferir('ao voltar à página dele', clicar(MAIS_SUB), 200);
  },

  async 'subagente: o painel abre sozinho à direita do Claude, recebe o texto e fecha sozinho; um pedido ao PTY ao abrir e um ao fechar'(abre) {
    const j = await abre([term(1, 'claude', { nome: 'Corrigir login' })]);
    const s = sub(j);
    const pedidos = await contador(j);
    await j.clicar(aba('t1'));
    const inteiro = (await j.pedidos()).redimensionar.at(-1);
    await s.iniciar('a1');
    assert.deepEqual([await s.titulos(), await s.onde()], [['Subagente · Explore'], 'terminal t1']);
    const { linha, terminal, coluna } = await s.medidas();
    assert.ok(Math.abs(coluna.largura / linha.largura - 0.4) < 0.01 && coluna.largura >= 320 && terminal.largura >= 400, JSON.stringify([linha, terminal, coluna]));
    assert.deepEqual([coluna.x, coluna.y, coluna.altura], [terminal.direita, terminal.y, terminal.altura], 'ao lado, com a mesma altura');
    const abriu = await pedidos();
    assert.deepEqual([abriu.length, abriu[0]?.[0], abriu[0]?.[1] < inteiro[1], abriu[0]?.[2]], [1, 't1', true, inteiro[2]]);
    for (let i = 0; i < 40; i++) await s.escrever('a1', `\x1b[36mFerramenta Read\x1b[39m: arquivo ${i}.ts\r\n`);
    await s.escrever('a1', 'Encontrei 2 arquivos.\r\n');
    await s.ateTexto('a1', 'Encontrei 2 arquivos.');
    assert.deepEqual(await pedidos(), [], 'o texto não muda o tamanho do terminal');
    assert.deepEqual([await s.falas(), await j.avisos()], [['Subagente Explore iniciado'], []], 'só falado: um aviso à vista taparia o painel');
    await s.escrever('a1', 'Última linha.\r\n'); await s.ateTexto('a1', 'Última linha.');
    // O último texto e o fim também podem chegar juntos: o painel sai na mesma hora.
    const noFim = await j.js(`(() => { const ha = () => document.querySelectorAll('.sa').length; window.falso.textoSub('t1', 'a1', 'fim'); const antes = ha(); window.falso.encerrarSub('t1', 'a1'); return [antes, ha()]; })()`);
    assert.deepEqual(noFim, [1, 0]);
    assert.deepEqual(await pedidos(), [inteiro]);
    assert.deepEqual([await s.onde(), (await j.pedidos()).escrever], ['terminal t1', []]);
  },

  async 'subagentes: 6 de uma vez, 3 à vista e os outros em "+3 subagentes"; um pedido ao PTY no começo e um no fim'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    const pedidos = await contador(j);
    await j.clicar(aba('t1'));
    await j.js(`for (let i = 1; i <= 6; i++) { window.falso.iniciarSub('t1', 'a' + i, i % 2 ? 'Explore' : 'general-purpose'); window.falso.textoSub('t1', 'a' + i, 'tarefa ' + i + '\\r\\n'); }`);
    assert.equal((await pedidos()).length, 1);
    const botao = () => j.js(`(() => { const b = document.querySelector('.sa-mais'); return b && !b.hidden ? [b.textContent, b.getAttribute('aria-label')] : null; })()`);
    const rotulo = (pagina) => ['+3 subagentes', `+3 subagentes. Mostrar outros subagentes: 3 ocultos (página ${pagina} de 2)`];
    assert.deepEqual([await s.paineis(), await botao(), await s.falas()], ['a1,a2,a3', rotulo(1), ['6 subagentes iniciados']]);
    const caixas = await Promise.all(['a1', 'a2', 'a3'].map((a) => j.caixa(P(a))));
    assert.ok(caixas.every((c) => c.altura >= 120 && Math.abs(c.altura - caixas[0].altura) <= 1 && c.largura === caixas[0].largura), JSON.stringify(caixas));
    const [mais, { coluna }] = [await j.caixa(MAIS_SUB), await s.medidas()];
    assert.ok(mais.baixo <= coluna.baixo && mais.altura >= 32, JSON.stringify([mais, coluna]));
    await j.clicar(MAIS_SUB);
    assert.deepEqual([await s.paineis(), await botao(), await s.onde()], ['a4,a5,a6', rotulo(2), 'terminal t1'], 'com o mouse, o teclado continua no terminal');
    await s.ateTexto('a5', 'tarefa 5');
    await s.escrever('a1', 'fora da vista\r\n');
    await j.focar(MAIS_SUB); await j.tecla('Enter');
    assert.deepEqual([await s.paineis(), await s.onde()], ['a1,a2,a3', 'mais'], 'as páginas dão a volta');
    await s.ateTexto('a1', 'fora da vista');
    await j.tecla('Enter');
    await s.encerrar('a5');
    assert.equal(await s.paineis(), 'a4,a6');
    await s.encerrar('a4'); await s.encerrar('a6'); // a página 2 acabou, e com ela o botão que tinha o foco
    assert.deepEqual([await s.paineis(), await botao(), await s.onde()], ['a1,a2,a3', null, 'terminal t1']);
    await s.iniciar('a7'); await s.encerrar('a1');
    assert.equal(await s.paineis(), 'a2,a3,a7');
    assert.deepEqual(await pedidos(), [], 'entre o primeiro e o último, nada');
    for (const a of ['a2', 'a3', 'a7']) await s.encerrar(a);
    assert.deepEqual([(await pedidos()).length, await s.colunas()], [1, 0]);
  },

  async 'subagentes: o painel com o foco continua à vista quando outros terminam e as páginas andam'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    for (const a of ['a', 'b', 'c', 'd', 'e']) await s.iniciar(a);
    await j.assentar();
    await j.clicar(MAIS_SUB); await j.assentar();
    await j.clicar(`${P('d')} .xterm-screen`);
    await s.encerrar('a');
    assert.deepEqual([await s.paineis(), await s.onde()], ['b,c,d', 'd']);
    await j.assentar(); await j.clicar(MAIS_SUB); // mas quem pede a outra página sai dele
    assert.deepEqual([await s.paineis(), await s.onde()], ['e', 'terminal t1']);
  },

  async 'só o Claude tem painéis de subagente'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'comum')]);
    const s = sub(j);
    for (const t of ['t1', 't2', 't3']) await s.iniciar('a', t);
    assert.deepEqual([await s.paineis('t1'), await s.colunas()], ['a', 1]);
  },

  async 'subagentes: os que começam e terminam em menos de 150 ms contam como um só para o PTY'(abre) {
    const j = await abre([term(1, 'claude')]);
    const pedidos = await contador(j);
    // Janela oculta só desenha quando pedem: sem quadros no meio, o teste passaria sem provar nada.
    const durante = async (ms, ...acoes) => {
      const passos = j.js(`(async () => { for (const [espera, f, a] of ${JSON.stringify(acoes)}) { await new Promise((r) => setTimeout(r, espera)); window.falso[f]('t1', a); } })()`);
      for (const fim = Date.now() + ms; Date.now() < fim;) await j.pagina.capturePage();
      await passos;
      return pedidos();
    };
    assert.deepEqual(await durante(500, [0, 'iniciarSub', 'a'], [100, 'encerrarSub', 'a']), [], 'abriu e fechou');
    assert.equal((await durante(500, [0, 'iniciarSub', 'b'], [60, 'iniciarSub', 'c'], [60, 'iniciarSub', 'd'])).length, 1, 'três seguidos');
    assert.deepEqual(await durante(600, [0, 'encerrarSub', 'b'], [0, 'encerrarSub', 'c'], [0, 'encerrarSub', 'd'], [130, 'iniciarSub', 'e']), [], 'acabou o último e logo começou outro');
    assert.equal((await durante(500, [0, 'encerrarSub', 'e'])).length, 1);
  },

  async 'subagente numa aba fora da vista: abre e fecha lá, sem mexer na vista, no foco nem na barra; trocar de aba não redimensiona nada'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'claude')]);
    const s = sub(j);
    const pedidos = await contador(j);
    await j.clicar(aba('t2'));
    const barra = () => j.js(`document.querySelector('.tt-barra').outerHTML`);
    const antes = await barra();
    await s.iniciar('a'); await s.escrever('a', 'trabalhando escondido\r\n');
    assert.deepEqual([(await pedidos()).map(([id]) => id), await j.vista(), await s.onde()], [['t1'], 't2', 'terminal t2']);
    assert.equal(await barra(), antes);
    const tamanho = await s.medidas();
    const meio = await j.meio('#ct-t1-corpo .sa');
    assert.equal(await j.js(`document.elementFromPoint(${meio.x}, ${meio.y}).closest('.ct-corpo').id`), 'ct-t2-corpo');
    assert.equal(await j.js(`[...document.querySelectorAll('#ct-t1-corpo *')].every((e) => getComputedStyle(e).visibility === 'hidden')`), true, 'nada da aba escondida aparece');
    assert.deepEqual([await s.falas(), await j.avisos()], [[], []]);
    for (const id of ['t1', 't3', 't2', 't1']) { await j.clicar(aba(id)); assert.equal(await j.vista(), id); }
    assert.deepEqual([await pedidos(), await s.paineis()], [[], 'a']);
    await s.ateTexto('a', 'trabalhando escondido');
    assert.deepEqual(await s.medidas(), tamanho);
    await j.clicar(aba('t3'));
    await s.encerrar('a');
    assert.deepEqual([(await pedidos()).map(([id]) => id), await s.colunas(), await j.vista(), await s.onde()], [['t1'], 0, 't3', 'terminal t3']);
    await j.clicar(aba('t1'));
    assert.deepEqual(await pedidos(), []);
  },

  async 'subagente: o foco nunca vai sozinho a um painel; se estava no que fechou, volta ao terminal do Claude'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')]);
    const s = sub(j);
    await j.clicar(aba('t1')); await j.focar(aba('t1'));
    await s.iniciar('a'); await s.iniciar('b'); await j.assentar();
    assert.equal(await s.onde(), 'aba');
    await s.encerrar('a');
    assert.equal(await s.onde(), 'aba', 'o painel que fechou não tinha o foco');
    await j.assentar(); await j.clicar(`${P('b')} .xterm-screen`);
    assert.equal(await s.onde(), 'b');
    await s.encerrar('b');
    assert.equal(await s.onde(), 'terminal t1');
    await s.iniciar('c'); await s.iniciar('d'); await j.assentar();
    for (const alvo of ['.sa-titulo', '.sa-cab']) { await j.clicar(`${P('c')} ${alvo}`); assert.equal(await s.onde(), 'terminal t1', 'clicar no título não tira o teclado do terminal'); }
    await j.clicar(`${P('c')} .xterm-screen`); await j.clicar('.tt-rodape'); await j.clicar(`${P('d')} .sa-titulo`);
    assert.equal(await s.onde(), 'c', 'nem do painel');
    await j.tecla('Tab'); assert.equal(await s.onde(), 'd X', 'Tab sai do painel');
    await s.encerrar('d');
    assert.equal(await s.onde(), 'terminal t1', 'estava no X');
    await j.tecla('a');
    assert.deepEqual((await j.pedidos()).escrever, [['t1', 'a']]);
  },

  async 'F6: terminal → painéis à vista → aba; Shift+F6 ao contrário'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')]);
    const s = sub(j);
    await j.clicar(aba('t1'));
    for (const a of ['a', 'b', 'c', 'd']) await s.iniciar(a);
    await j.assentar();
    const andar = async (modificadores, vezes) => { const r = []; for (let i = 0; i < vezes; i++) { await j.tecla('F6', modificadores); r.push(await s.onde()); } return r; };
    assert.deepEqual(await andar([], 6), ['a', 'b', 'c', 'aba', 'terminal t1', 'a']);
    assert.deepEqual(await andar(['shift'], 6), ['terminal t1', 'aba', 'c', 'b', 'a', 'terminal t1']);
    await j.focar(MAIS_SUB); assert.deepEqual(await andar([], 1), ['aba']);
    await j.focar(MAIS_SUB); assert.deepEqual(await andar(['shift'], 1), ['c']);
    await j.focar(MAIS); assert.deepEqual(await andar([], 1), ['terminal t1'], 'do "+", como da aba');
    await j.clicar(aba('t2'));
    assert.deepEqual(await andar([], 2), ['aba', 'terminal t2'], 'sem painéis, só os dois');
    assert.deepEqual((await j.pedidos()).escrever, []);
  },

  async 'X do painel: some, e o subagente continua; não volta ao trocar de aba, de projeto ou de tela'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'codex', { projetoId: 2 })], { projetos });
    const s = sub(j);
    const pedidos = await contador(j);
    await j.clicar(aba('t1'));
    for (const a of ['a', 'b', 'c']) await s.iniciar(a);
    await pedidos();
    assert.equal(await j.js(`document.querySelector('${XP('a')}').getAttribute('aria-label')`), 'Fechar painel: Subagente Explore de Claude Code');
    await j.cliqueDuplo(XP('a')); // o segundo clique cai no X do painel que subiu
    assert.deepEqual([await s.paineis(), await s.onde()], ['b,c', 'terminal t1']);
    await s.escrever('a', 'continua\r\n');
    const voltar = () => j.ate(`${TODOS('.ab-aba')}.length === 2 && ${TODOS('.sa-painel .xterm-screen')}.length > 0`, 'de volta');
    await j.clicar(aba('t2')); await j.clicar(aba('t1')); assert.equal(await s.paineis(), 'b,c', 'aba');
    await j.clicar('[data-foco="projeto-2"]'); await j.ate(`${TODOS('.ab-aba')}.length === 1`, 'outro projeto');
    await j.clicar('[data-foco="projeto-1"]'); await voltar(); assert.equal(await s.paineis(), 'b,c', 'projeto');
    await j.configuracoes('tema'); await j.clicar('[data-foco="nav-terminais"]'); await voltar(); assert.equal(await s.paineis(), 'b,c', 'tela');
    await pedidos();
    await j.focar(XP('b')); await j.tecla('Enter');
    assert.deepEqual([await s.paineis(), await s.onde(), await pedidos()], ['c', 'terminal t1', []]);
    await j.clicar(XP('c'));
    assert.deepEqual([await s.colunas(), (await pedidos()).length], [0, 1], 'sem painéis, o terminal volta a ter a área toda');
    assert.deepEqual((await j.pedidos()).dispensar, [['t1', 'a'], ['t1', 'b'], ['t1', 'c']], 'o main para de ler o registro de cada um');
    await s.encerrar('a'); await s.iniciar('d');
    assert.equal(await s.paineis(), 'd');
  },

  async 'sair da tela e voltar: os painéis seguem com o texto, sem repetir nem perder; fechar o projeto e abrir de novo: o terminal já nasce com o tamanho certo'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 2 })], { projetos });
    const s = sub(j);
    const pedidos = await contador(j);
    await s.iniciar('a'); await s.iniciar('b'); await s.escrever('a', 'um\r\n');
    const [estreito] = await pedidos();
    const sair = () => j.configuracoes('tema');
    await sair();
    await s.escrever('a', 'dois\r\n'); await s.encerrar('b'); await s.iniciar('c');
    await j.clicar('[data-foco="nav-terminais"]');
    await j.ate(`document.querySelectorAll('.sa-painel .xterm-screen').length === 2`, 'de volta');
    await s.escrever('a', 'três\r\n'); await s.ateTexto('a', 'três');
    assert.deepEqual([await s.paineis(), await s.texto('a'), await s.falas()], ['a,c', 'umdoistrês', ['2 subagentes iniciados']], 'sem falar dos que já estavam');
    assert.deepEqual(await pedidos(), [], 'nenhum: a tela ficou montada, guardada, e o terminal tem o mesmo tamanho');
    // Fechado o projeto, a tela é desmontada; aberta de novo, pede os painéis em andamento. A resposta demora, e o que chega
    // nesse meio tempo espera por ela: texto novo, um fim e dois começos.
    await j.clicar(PROJETO); await j.tecla('Enter'); // "Fechar projeto"
    await j.ate(`!document.querySelector('.tt')`, 'fechado');
    await j.demorar('subagentes', 700);
    await j.clicar('[data-foco="projeto-1"]');
    await s.escrever('a', 'quatro\r\n'); await s.encerrar('c');
    await s.iniciar('d'); await s.escrever('d', 'novo\r\n');
    await s.iniciar('e'); await s.encerrar('e');
    await j.ate(`document.querySelectorAll('.sa-painel .xterm-screen').length === 2`, 'resposta');
    await s.escrever('a', 'cinco\r\n'); await s.ateTexto('a', 'cinco'); await s.ateTexto('d', 'novo');
    assert.deepEqual([await s.paineis(), await s.texto('a'), await s.texto('d')], ['a,d', 'umdoistrêsquatrocinco', 'novo']);
    assert.deepEqual(await pedidos(), [estreito]);
  },

  async 'painel: o nome falado segue o nome do Claude, menos no texto que está com o foco'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')]);
    const s = sub(j);
    await j.clicar(aba('t1'));
    await s.iniciar('a'); await j.assentar();
    const nomes = () => j.js(`(() => { const p = document.querySelector('${P('a')}'); return [p.getAttribute('aria-label'), p.querySelector('textarea').getAttribute('aria-label'), p.querySelector('button').getAttribute('aria-label')]; })()`);
    const todos = (pai) => [`Subagente Explore de ${pai}`, `Saída: Subagente Explore de ${pai}`, `Fechar painel: Subagente Explore de ${pai}`];
    assert.deepEqual(await nomes(), todos('Claude Code #1'));
    await j.nome('t1', 'Corrigir login do app');
    assert.deepEqual(await nomes(), todos('Claude Code - Corrigir login do app'));
    await j.tecla('F6');
    await j.nome('t1', 'Outro nome');
    assert.equal((await nomes())[1], 'Saída: Subagente Explore de Claude Code - Corrigir login do app');
    await j.tecla('F6');
    assert.deepEqual([await nomes(), await s.titulos()], [todos('Claude Code - Outro nome'), ['Subagente · Explore']]);
    j.pagina.debugger.attach();
    const { nodes } = await j.pagina.debugger.sendCommand('Accessibility.getFullAXTree');
    const com = (papel, nome) => nodes.filter((n) => !n.ignored && n.role?.value === papel && n.name?.value === nome).length;
    assert.deepEqual([com('group', 'Subagente Explore de Claude Code - Outro nome'), com('textbox', 'Saída: Subagente Explore de Claude Code - Outro nome')], [1, 1]);
  },

  async 'texto do subagente: não responde a perguntas, não abre link, não muda o título nem chega a um PTY; nada se digita no painel'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    const abertos = [];
    j.pagina.setWindowOpenHandler(({ url }) => { abertos.push(url); return { action: 'deny' }; });
    await j.js(`window.perguntas = []; window.confirm = (t) => { window.perguntas.push(t); return true; }; 0`);
    const titulo = await j.js('document.title');
    await s.iniciar('a', 't1', '<img src=x onerror=alert(1)>'); await j.assentar();
    await s.escrever('a', '\x1b]8;;https://exemplo.com\x07clique aqui\x1b]8;;\x07\r\n\x1b[6n\x1b[c\x1b[>c\x1b[5n\x1b[?1$p\x1b]10;?\x07\x1b]0;outro título\x07\x1b]52;c;YQ==\x07fim');
    await s.ateTexto('a', 'fim'); await j.assentar();
    const { x, y } = await j.caixa(`${P('a')} .xterm-rows > div`);
    const noLink = { x: Math.round(x) + 20, y: Math.round(y) + 8 };
    j.pagina.sendInputEvent({ type: 'mouseMove', ...noLink, x: noLink.x + 4 }); await esperar(150);
    j.apertar(noLink); await esperar(150);
    assert.equal(await s.onde(), 'a');
    for (const t of ['a', 'Enter', 'Up']) await j.tecla(t);
    assert.deepEqual([(await j.pedidos()).escrever, abertos, await j.js('window.perguntas'), await j.js('document.title')], [[], [], [], titulo]);
    assert.deepEqual([await s.titulos(), await j.js(`document.querySelector('.sa img')`)], [['Subagente · <img src=x onerror=alert(1)>'], null]);
  },

  async 'texto do painel: quebra entre palavras em qualquer largura, e quem rolou para cima fica no lugar'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    const frase = 'O teste cobre o erro de senha e a função que abre a sessão em src/main/sessao.ts quando o usuário volta.';
    const inteiras = new Set(frase.split(' '));
    const cortadas = (linhas) => linhas.join(' ').split(' ').filter((p) => p && !inteiras.has(p) && !/^marca\d+$/.test(p));
    const largura = async () => { await j.clicar('[data-foco="lateral-alternar"]'); await j.assentar(); await j.assentar(); };
    const marca = (linhas) => Number(/marca(\d+)/.exec(linhas.join(' '))[1]);
    await s.iniciar('a'); await j.assentar();
    await s.escrever('a', Array.from({ length: 90 }, (_, i) => `marca${i} ${frase}`).join('\r\n'));
    await s.ateTexto('a', 'marca89');
    const estreito = await s.linhas('a');
    assert.deepEqual([cortadas(estreito), estreito.at(-1).endsWith('volta.')], [[], true]);
    await largura();
    const largo = await s.linhas('a');
    assert.deepEqual([cortadas(largo), largo.at(-1).endsWith('volta.')], [[], true], 'no fim do texto, continua no fim');
    assert.ok(Math.max(...largo.map((l) => l.length)) > Math.max(...estreito.map((l) => l.length)), 'usa a largura nova');

    await j.clicar(`${P('a')} .xterm-screen`);
    await j.tecla('PageUp', ['shift']); await j.tecla('PageUp', ['shift']); await j.assentar();
    const antes = await s.linhas('a');
    assert.ok(marca(antes) < marca(largo), 'rolou');
    await s.escrever('a', ` ${frase}`); await s.escrever('a', `\r\nmarca90 O teste cobre o erro de sen`); await s.escrever('a', 'ha'); await j.assentar();
    assert.deepEqual(await s.linhas('a'), antes, 'texto novo não tira do lugar');
    await largura();
    const depois = await s.linhas('a');
    assert.deepEqual([cortadas(depois), depois[0].split(' ').includes(antes[0].split(' ')[0])], [[], true], JSON.stringify([antes[0], depois[0]]));
    assert.ok(marca(antes) - marca(depois) <= 1 && marca(depois) <= marca(antes), `${marca(antes)} → ${marca(depois)}`);
    await s.escrever('a', ' e a'); await j.assentar();
    assert.deepEqual(await s.linhas('a'), depois);
    await j.clicar(`${P('a')} .xterm-screen`);
    for (let i = 0; i < 8; i++) await j.tecla('PageDown', ['shift']);
    await s.ateTexto('a', 'marca90 O teste cobre o erro de senha e a');
    assert.equal(await s.onde(), 'a');
  },

  async 'texto que chega enquanto o painel abre e muda de largura não se perde, não se repete e fica na ordem'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    // O xterm escreve num setTimeout sem espera: com 60 ms, muito texto chega no meio de cada mudança.
    await j.js(`{ const original = window.setTimeout; window.setTimeout = (f, ms, ...a) => original(f, ms || 60, ...a); } 0`);
    await s.iniciar('a');
    await j.js(`window.acabou = false; { let n = 0; const mandar = () => {
      for (let i = 0; i < 3; i++) window.falso.textoSub('t1', 'a', 'n' + n++ + (n % 10 ? ' ' : '\\r\\n'));
      if (n < 300) setTimeout(mandar, 8); else window.acabou = true; }; mandar(); } 0`);
    while (!(await j.js('window.acabou'))) { await j.clicar('[data-foco="lateral-alternar"]'); await esperar(130); }
    await s.ateTexto('a', 'n299'); await j.assentar(); await j.assentar();
    assert.equal((await s.linhas('a')).join(' ').split(' ').filter(Boolean).join(' '), Array.from({ length: 300 }, (_, i) => `n${i}`).join(' '));
  },

  async 'copiar: a seleção de onde está o foco, com o parágrafo do painel numa linha só; sem ela, a que está à vista do outro lado'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    const paragrafo = 'O teste cobre o erro de senha e a função que abre a sessão em src/main/sessao.ts quando o usuário volta.';
    await j.clicar(aba('t1')); await j.js(`window.falso.dados('t1', 'palavra')`);
    await s.iniciar('a'); await j.assentar(); await s.escrever('a', `${paragrafo}\r\n\r\nfim`); await s.ateTexto('a', 'fim'); await j.assentar();
    const noTerminal = async () => {
      const { x, y } = await j.caixa('#ct-t1-corpo .ct-xterm-caixa .xterm-screen');
      for (const n of [1, 2]) j.apertar({ x: Math.round(x) + 12, y: Math.round(y) + 8 }, n);
      await esperar(200);
    };
    const copiar = () => j.sintetica('C', { shift: true });
    await noTerminal(); // "palavra" fica marcada no terminal
    await s.marcar('a', 1);
    await copiar();
    assert.deepEqual([await s.onde(), await j.copiados()], ['a', [['copy', 'palavra']]], 'sem seleção no painel, vale a do terminal');
    await s.marcar('a', 3);
    assert.deepEqual(await s.copiarDoNavegador(), [true, paragrafo]);
    assert.equal(await copiar(), true);
    assert.deepEqual([(await j.copiados())[1], await s.onde()], [['copy', paragrafo], 'a']);
    await copiar();
    assert.equal((await j.copiados()).length, 2, 'copiar desfaz a seleção');
    const linhas = (await s.linhas('a')).length;
    await s.marcar('a', 2, linhas - 2); // no vazio: uma seleção em branco não troca o que o usuário tinha copiado
    assert.deepEqual([await s.copiarDoNavegador(), await copiar(), (await j.copiados()).length], [[false, ''], false, 2]);
    await s.marcar('a', 3); await j.focar(XP('a'));
    await copiar();
    assert.equal((await j.copiados()).length, 2, 'no X do painel não há o que copiar');
    // Quem mais ouve o copiar dentro do terminal (o próprio xterm) não troca o texto que o app escolheu.
    await j.js(`document.querySelector('#ct-t1-corpo .ct-xterm-caixa .xterm').addEventListener('copy', (e) => { e.clipboardData.setData('text/plain', 'trocado'); }); 0`);
    await noTerminal(); await copiar();
    assert.deepEqual((await j.copiados())[2], ['copy', 'palavra'], 'com seleção dos dois lados, vale a de quem tem o foco');
    await copiar();
    assert.equal((await j.copiados()).length, 3, 'copiar desfaz as duas: apertar de novo não troca o texto pelo do outro lado');
    await s.marcar('a', 3); await j.tecla('F6', ['shift']);
    assert.deepEqual([await s.onde(), await copiar(), (await j.copiados())[3]], ['terminal t1', true, ['copy', paragrafo]], 'a do painel, com o foco no terminal');
    assert.deepEqual((await j.pedidos()).escrever, []);
  },

  async 'Ctrl+C no terminal do Claude, sem seleção nele: interrompe, mesmo com texto marcado num painel e com essa tecla para copiar'(abre) {
    for (const config of [{}, { atalhos: { 'terminal.copiar': 'Ctrl+C' } }]) {
      const j = await abre([term(1, 'claude')], { config });
      const s = sub(j);
      await j.clicar(aba('t1')); await s.iniciar('a'); await j.assentar(); await s.escrever('a', 'uma frase\r\n'); await s.ateTexto('a', 'uma frase');
      await s.marcar('a', 3); await j.tecla('F6', ['shift']);
      assert.equal(await s.onde(), 'terminal t1');
      await j.sintetica('C');
      assert.deepEqual([(await j.pedidos()).escrever, await j.copiados()], [[['t1', '\x03']], []], JSON.stringify(config));
    }
  },

  async 'Configurações: "Abrir painéis dos subagentes do Claude" vem ligada, grava na hora e, se não gravar, volta ao que vale'(abre) {
    const CAIXA = '#cf-paineis';
    const j = await abre([term(1, 'claude')]);
    const marcada = () => j.js(`document.querySelector('${CAIXA}').checked`);
    const gravadas = async () => (await j.pedidos()).salvar.filter(([c]) => c === 'subagentes.paineis').map(([, v]) => v);
    const abrirConfig = async () => { await j.configuracoes('parametros'); await j.assentar(); };
    await abrirConfig();
    assert.deepEqual(await j.js(`(() => { const c = document.querySelector('${CAIXA}');
      return [c.checked, c.labels[0].textContent, document.getElementById(c.getAttribute('aria-describedby')).textContent]; })()`),
    [true, 'Abrir painéis dos subagentes do Claude', 'Vale para os próximos terminais do Claude que você abrir.']);
    const [cpu, paineis] = [await j.caixa('label:has(#cf-cpu)'), await j.caixa(`label:has(${CAIXA})`)];
    assert.ok(paineis.y > cpu.baixo && paineis.x === cpu.x && paineis.altura >= 32, JSON.stringify([cpu, paineis]));
    await j.clicar(`label:has(${CAIXA})`);
    assert.deepEqual([await marcada(), await gravadas()], [false, [false]]);
    await j.clicar('[data-foco="nav-inicio"]'); await abrirConfig();
    assert.equal(await marcada(), false);
    await j.falhar('salvar'); await j.focar(CAIXA); await j.tecla('Space');
    assert.deepEqual([await marcada(), await j.avisos()], [false, ['Não foi possível salvar a opção dos painéis de subagente.']]);
    const k = await abre([term(1, 'claude')], { config: { 'subagentes.paineis': false } });
    await k.configuracoes('parametros'); await k.assentar();
    assert.equal(await k.js(`document.querySelector('${CAIXA}').checked`), false, 'a opção gravada, ao abrir o app');
  },

  async 'Ctrl+C com o foco num painel: copia a seleção dele; sem ela não faz nada, e nunca chega ao Claude'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    await j.clicar(aba('t1')); await s.iniciar('a'); await j.assentar(); await s.escrever('a', 'uma frase\r\n'); await s.ateTexto('a', 'uma frase');
    await s.marcar('a', 3);
    assert.deepEqual([await j.sintetica('C'), await j.copiados()], [true, [['copy', 'uma frase']]]);
    assert.deepEqual([await j.sintetica('C'), (await j.copiados()).length, await s.onde()], [true, 1, 'a'], 'a seleção já foi desfeita');
    // O painel fecha com a tecla segurada: as repetições caem no terminal do Claude e não podem interrompê-lo.
    const segurada = `{ const d = { key: 'c', code: 'KeyC', keyCode: 67, ctrlKey: true, bubbles: true, cancelable: true };
      const apertar = (repeat) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { ...d, repeat })); apertar(false);
      window.falso.encerrarSub('t1', 'a'); apertar(true); apertar(true); document.activeElement.dispatchEvent(new KeyboardEvent('keyup', d)); } 0`;
    await j.js(segurada); await esperar(50);
    assert.deepEqual([await s.onde(), (await j.pedidos()).escrever], ['terminal t1', []]);
  },

  async 'painel: o campo do xterm é só leitura, e o título longo cabe inteiro ao lado do "somente leitura"'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    await s.iniciar('a', 't1', 'altis-impact-analyzer-agent'); await j.assentar();
    assert.equal(await j.js(`document.querySelector('${P('a')} textarea').readOnly`), true, 'disableStdin');
    const [cabe, aVista] = await j.js(`(() => { const t = document.querySelector('${P('a')} .sa-titulo'); return [t.scrollWidth <= t.clientWidth, document.querySelector('${P('a')} .sa-estado').innerText]; })()`);
    assert.deepEqual([cabe, aVista], [true, 'somente leitura']);
  },

  async 'área de 719 px: painéis embaixo; de 720 px: ao lado, com o terminal em 400 px'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    await s.iniciar('a'); await s.iniciar('b');
    const fora = 1280 - (await s.medidas()).linha.largura;
    for (const area of [719, 720]) {
      j.janela.setContentSize(area + fora, 800); await j.assentar(); await j.assentar();
      const { linha, terminal, coluna } = await s.medidas();
      assert.equal(linha.largura, area);
      const [x, y, largura, altura] = area === 719
        ? [linha.x, terminal.baixo, 719, linha.altura * 0.4]
        : [terminal.direita, linha.y, 320, linha.altura];
      for (const [k, v] of Object.entries({ x, y, largura, altura })) assert.ok(Math.abs(coluna[k] - v) < 1, `${area}: ${k} ${coluna[k]}, e não ${v}`);
      assert.equal(terminal.largura, area === 719 ? 719 : 400);
      for (const a of ['a', 'b']) { const p = await j.caixa(P(a)); assert.ok(p.altura >= 120 && p.largura >= 300, JSON.stringify(p)); }
    }
  },

  async 'colar com o foco num painel não faz nada, nem se ele fechar em seguida'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    await j.clicar(aba('t1')); await s.iniciar('a'); await j.assentar(); await s.marcar('a', 1);
    assert.equal(await j.sintetica('V', { shift: true }), true, 'a tecla para no painel');
    await j.js(`{ const d = new DataTransfer(); d.setData('text/plain', 'texto colado');
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); } 0`);
    await s.encerrar('a'); await esperar(100);
    assert.deepEqual([await s.onde(), (await j.pedidos()).colar, (await j.pedidos()).escrever], ['terminal t1', 0, []]);
    await j.sintetica('V', { shift: true }); await esperar(50);
    assert.equal((await j.pedidos()).colar, 1, 'no terminal, cola');
  },

  async 'com o foco num painel, os outros atalhos agem como no terminal; as dicas faladas dizem as teclas e aonde elas levam'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')], { config: { atalhos: { 'terminal.sairProximo': 'F8' } } });
    const s = sub(j);
    const CS = ['control', 'shift'];
    await j.clicar(aba('t1'));
    const semPaineis = await s.dica();
    await s.iniciar('a'); await j.assentar();
    assert.equal(await s.dica(), semPaineis, 'com o foco no terminal, a dica não muda: seria lida por cima de quem digita');
    await j.tecla('F8');
    assert.equal(await s.onde(), 'a');
    assert.match(await s.dica(), /F8 vai ao próximo painel ou, do último, à aba do Claude\. Shift mais F6 vai ao painel anterior/);
    await j.tecla('F6', ['shift']);
    assert.equal(await s.onde(), 'terminal t1');
    assert.match(await s.dica(), /F8 vai aos painéis de subagente e, depois deles, à aba do terminal\./);
    await j.tecla('F8');
    await j.tecla('N', CS); assert.equal((await j.menu())?.length, 7);
    await j.tecla('Escape'); assert.equal(await s.onde(), 'a', 'o foco volta ao painel');
    await j.tecla('W', CS); assert.equal(await j.modal(), 'Fechar Claude Code?');
    await j.tecla('Escape'); assert.equal(await s.onde(), 'a');
    await j.tecla('F2'); assert.match((await j.avisos()).join(), /O nome do terminal do Claude Code vem da própria conversa/);
    await j.tecla('Tab', ['control']);
    assert.deepEqual([await j.vista(), await s.onde()], ['t2', 'terminal t2']);
    await j.clicar(aba('t1')); await s.encerrar('a'); await j.assentar();
    await j.tecla('F8'); await j.tecla('F8');
    assert.deepEqual([await s.onde(), await s.dica()], ['terminal t1', semPaineis]);
    assert.deepEqual((await j.pedidos()).escrever, []);
  },

  async 'CPU no rodapé: igual com e sem painéis; o subagente já conta no valor do Claude'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')], { config: { 'cpu.mostrar': true } });
    const s = sub(j);
    await j.cpu({ t1: 8, t2: 4 }); await j.assentar();
    const rodape = () => j.js(`[...document.querySelectorAll('.tt-rodape, .tt-rodape *')].map((e) => { const b = e.getBoundingClientRect(); return [e.className, e.textContent, b.x, b.y, b.width, b.height]; })`);
    const antes = await rodape();
    for (const a of ['a', 'b', 'c', 'd']) await s.iniciar(a);
    await j.cpu({ t1: 8, t2: 4 }); await j.assentar();
    assert.deepEqual([await s.paineis(), await rodape()], ['a,b,c', antes]);
  },

  async 'área estreita: os painéis vão para baixo do terminal, 2 à vista; quem decide é a área, não a janela'(abre) {
    const j = await abre([term(1, 'claude')], { largura: 884, altura: 561 });
    const s = sub(j);
    const pedidos = await contador(j);
    for (const a of ['a', 'b', 'c']) await s.iniciar(a);
    assert.equal((await pedidos()).length, 1);
    let m = await s.medidas();
    assert.ok(m.coluna.y === m.terminal.baixo && m.coluna.largura === m.linha.largura && Math.abs(m.coluna.altura / m.linha.altura - 0.4) < 0.01, JSON.stringify(m));
    assert.deepEqual([await s.paineis(), await j.js(`document.querySelector('.sa-mais').textContent`)], ['a,b', '+1 subagente']);
    for (const a of ['a', 'b']) { const c = await j.caixa(P(a)); assert.ok(c.altura >= 120 && c.largura >= 320, JSON.stringify(c)); }
    await s.encerrar('b'); await s.encerrar('c');
    assert.deepEqual([await pedidos(), await s.medidas()], [[], m], 'com um painel só, o mesmo tamanho');
    await s.iniciar('d'); await s.iniciar('e');
    await j.clicar('[data-foco="lateral-alternar"]'); // a mesma janela, com a barra lateral recolhida
    await j.assentar(); await j.assentar();
    m = await s.medidas();
    assert.ok(m.coluna.x === m.terminal.direita && m.coluna.largura >= 320 && m.terminal.largura >= 400, JSON.stringify(m));
    assert.equal(await s.paineis(), 'a,d,e', 'ao lado cabem 3');
    for (const a of ['a', 'd', 'e']) assert.ok((await j.caixa(P(a))).altura >= 120);
    assert.equal(await j.js('document.scrollingElement.scrollHeight - innerHeight'), 0);
  },

  async 'fechar a aba com subagentes: a pergunta de sempre, e os painéis vão junto'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')]);
    const s = sub(j);
    await j.clicar(aba('t1'));
    await s.iniciar('a'); await s.iniciar('b', 't2'); await j.assentar();
    await j.clicar(`${P('a')} .xterm-screen`);
    await j.clicar(X('t1'));
    assert.equal(await j.modal(), 'Fechar Claude Code #1?');
    await j.tecla('Escape');
    assert.deepEqual([await s.paineis(), await s.onde()], ['a', 'a'], 'desistir deixa tudo como estava');
    await j.clicar(X('t1')); await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`document.querySelectorAll('.ab-aba').length === 1`, 'fechou');
    assert.deepEqual([await j.vista(), await s.paineis('t2'), await s.colunas(), await s.onde()], ['t2', 'b', 1, 'terminal t2']);
  },

  async 'painéis indisponíveis: o motivo fica no "⋯" só do Claude que abriu sem eles, e some quando outro Claude abre com eles'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')]);
    const nota = async (id) => {
      if (id) await j.clicar(aba(id));
      await j.clicar(PROJETO);
      const r = await j.js(`(() => { const n = document.querySelector('#tt-menu-projeto .menu-nota'); return n.checkVisibility() ? n.textContent : null; })()`);
      await j.tecla('Escape');
      return r;
    };
    const criar = async (opcao) => { await j.clicar(MAIS); await j.clicar(`#tt-menu-novo .op:nth-child(${opcao})`); await esperar(150); };
    const aviso = 'Painéis de subagente indisponíveis: Node.js não encontrado no PATH.';
    await j.js(`window.falso.semPaineis('Node.js não encontrado no PATH.')`);
    assert.deepEqual([await nota('t1'), await nota('t2')], [null, null]);
    await criar(2); assert.equal(await nota(), null, 'Codex nunca tem painéis');
    await criar(1);
    const pedidos = await contador(j);
    assert.deepEqual([await nota(), await nota('t1'), await nota('t2'), await nota('p1n4')], [aviso, null, null, aviso]);
    await j.configuracoes('tema'); await j.clicar('[data-foco="nav-terminais"]');
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 4`, 'de volta');
    assert.deepEqual([await nota('p1n4'), await nota('t1')], [aviso, null], 'continua depois de sair da tela');
    await pedidos();
    await j.js(`window.falso.semPaineis(null)`);
    assert.equal(await nota('p1n4'), aviso);
    await criar(1);
    assert.deepEqual([await nota(), await nota('p1n4')], [null, null]);
    assert.deepEqual((await pedidos()).map(([id]) => id), ['p1n5'], 'o aviso nunca muda o tamanho de um terminal');
    assert.deepEqual(await j.avisos(), []);
  },

  async 'muitos subagentes, um depois do outro, não deixam ouvintes nem elementos para trás'(abre) {
    const j = await abre([term(1, 'claude')]);
    const s = sub(j);
    j.pagina.debugger.attach();
    const contar = async () => {
      await j.assentar();
      for (let i = 0; i < 3; i++) { await j.pagina.debugger.sendCommand('HeapProfiler.collectGarbage'); await esperar(50); }
      const { jsEventListeners, nodes } = await j.pagina.debugger.sendCommand('Memory.getDOMCounters');
      return { ouvintes: jsEventListeners, nos: nodes };
    };
    const volta = async (i) => {
      for (const a of ['x', 'y', 'z', 'w']) { await s.iniciar(a + i); await s.escrever(a + i, 'texto\r\n'); }
      await j.ate(`document.querySelectorAll('.sa-painel .xterm-screen').length === 3`, 'abertos');
      for (const a of ['x', 'y', 'z', 'w']) await s.encerrar(a + i);
    };
    for (let i = 0; i < 3; i++) await volta(i);
    const antes = await contar();
    for (let i = 3; i < 15; i++) await volta(i);
    const depois = await contar();
    assert.ok(depois.ouvintes <= antes.ouvintes + 5 && depois.nos <= antes.nos + 60, JSON.stringify([antes, depois]));
  },
};
