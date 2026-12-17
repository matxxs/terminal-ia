// Testes da tela para a grade de terminais (Configurações › Parâmetros › "Dividir a tela entre os terminais do projeto",
// telas/grade-logica.ts). Quem roda é janela.cjs; só estes: env -u TERMINAL_IA_TERMINAL_ID TELA_SO="grade:" node test/tela/rodar.mjs.
// Nenhuma tecla de copiar, recortar ou colar.
const assert = require('node:assert/strict');
const { aba, esperar, ruins, term, X } = require('./apoio.cjs');

const TEMAS = ['classico', 'grafite', 'claro', 'dracula', 'nord', 'tokyo-night', 'catppuccin-mocha', 'one-dark', 'gruvbox-dark', 'solarized-dark',
  'solarized-light', 'github-light', 'catppuccin-latte'];
/** Janela em que a área dos terminais fica com uns 1688x1012: cabem os 6. Na de sempre (1280x800, uns 1048x732), cabem 4. */
const GRANDE = { largura: 1920, altura: 1080 };
const LIGADA = { 'terminais.grade': true };
/** Terminais comuns t1…tn do projeto 1. */
const comuns = (n, estado = 'ocioso') => Array.from({ length: n }, (_v, i) => term(i + 1, 'comum', { estado }));
const TELA = (id) => `#ct-${id}-corpo .xterm-screen`;
const FAIXA = (id) => `#ct-${id}-corpo .ct-faixa`;
/** A tela de projeto na posição i, da esquerda para a direita. As guardadas (montadas, fora da vista) não contam. */
const LADO = (i) => `#principal > :nth-child(${i + 1} of section.tt:not(.tt-guardada))`;

/**
 * As partes à vista numa tela de projeto, linha a linha, e as "tortas": as que não têm a largura da linha dividida em partes
 * iguais ou a altura da área dividida pelas linhas (com 1px de vão entre as partes e 1px de folga).
 */
const forma = (j, raiz = LADO(0)) => j.js(`(() => {
  const pilha = document.querySelector(${JSON.stringify(`${raiz} .tt-pilha`)});
  const p = pilha.getBoundingClientRect();
  const linhas = new Map();
  for (const c of pilha.querySelectorAll(':scope > .ct-corpo')) {
    if (!c.checkVisibility({ visibilityProperty: true })) continue;
    const b = c.getBoundingClientRect();
    const y = Math.round(b.top);
    if (!linhas.has(y)) linhas.set(y, []);
    linhas.get(y).push({ id: c.id.slice(3, -6), b });
  }
  const ordem = [...linhas.keys()].sort((a, b) => a - b).map((y) => linhas.get(y).sort((a, b) => a.b.left - b.b.left));
  const altura = (p.height - (ordem.length - 1)) / ordem.length;
  const tortas = [];
  for (const l of ordem) {
    const largura = (p.width - (l.length - 1)) / l.length;
    for (const { id, b } of l) if (Math.abs(b.width - largura) > 1 || Math.abs(b.height - altura) > 1) tortas.push(id + ' ' + Math.round(b.width) + 'x' + Math.round(b.height));
  }
  return { linhas: ordem.map((l) => l.map((x) => x.id)), tortas };
})()`);
/** O terminal da faixa destacada. */
const comFoco = (j, raiz = LADO(0)) => j.js(`document.querySelector(${JSON.stringify(`${raiz} .ct-faixa[data-foco]`)})?.closest('.ct-corpo').id.slice(3, -6) ?? null`);
/** O terminal em que está o teclado (fora deles, a classe do que tem o foco). */
const teclado = (j) => j.js(`document.activeElement.closest('.ct-corpo')?.id.slice(3, -6) ?? document.activeElement.className`);
/** Quem pediu tamanho ao PTY desde a última chamada, em ordem alfabética, com as repetições. */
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
/** Nenhum PTY recebeu tamanho 0 nem o mesmo tamanho duas vezes seguidas. */
async function semSobra(j) {
  const ultimo = new Map();
  for (const [id, c, l] of (await j.pedidos()).redimensionar) {
    assert.ok(c > 1 && l > 1, `${id}: tamanho medido sem espaço (${c}x${l})`);
    assert.notEqual(ultimo.get(id), `${c}x${l}`, `${id}: o mesmo tamanho duas vezes seguidas`);
    ultimo.set(id, `${c}x${l}`);
  }
}
/** Conta na página, a partir de agora, as mudanças nas linhas desenhadas de cada xterm (window.desenhos). Precisa de `desenhar: true`. */
const contarDesenhos = (j, ids) => j.js(`(() => {
  window.desenhos = {};
  for (const id of ${JSON.stringify(ids)}) {
    window.desenhos[id] = 0;
    new MutationObserver((ms) => { window.desenhos[id] += ms.length; })
      .observe(document.querySelector('#ct-' + id + '-corpo .xterm-rows'), { childList: true, subtree: true, characterData: true, attributes: true });
  }
  return 0;
})()`);
/** 120 linhas em cada terminal, uma a cada 10 ms. Volta depois de o xterm de `aVista` desenhar a última. */
async function saidaContinua(j, ids, aVista) {
  await j.js(`new Promise((fim) => { let i = 0; const t = setInterval(() => {
    i++; for (const id of ${JSON.stringify(ids)}) window.falso.dados(id, 'saída ' + i + '\\r\\n');
    if (i === 120) { clearInterval(t); fim(0); } }, 10); })`);
  await j.ate(`document.querySelector('#ct-${aVista}-corpo .xterm-rows').textContent.replace(/\\u00a0/g, ' ').includes('saída 120')`, `${aVista} desenhou a última linha`);
  await j.assentar();
}

const cenarios = {
  async 'grade: formas de 1 a 6 terminais em partes iguais, e a grade se refaz ao fechar'(abre) {
    const j = await abre(comuns(6, 'encerrado'), { ...GRANDE, config: LIGADA }); // encerrados fecham sem perguntar
    assert.equal(await j.js(`!!document.querySelector('.tt-pilha.tt-grade')`), true);
    const esperadas = [
      [['t1', 't2', 't3'], ['t4', 't5', 't6']], [['t1', 't2', 't3'], ['t4', 't5']], [['t1', 't2'], ['t3', 't4']], [['t1', 't2'], ['t3']],
      [['t1', 't2']], [['t1']],
    ];
    for (const [i, linhas] of esperadas.entries()) {
      assert.deepEqual(await forma(j), { linhas, tortas: [] }, `${6 - i} terminais`);
      // a faixa de cada parte diz o mesmo que a aba
      assert.deepEqual(await j.js(`[...document.querySelectorAll('.ct-corpo:not([inert]) .ct-faixa-nome')].map((n) => n.textContent)`), await j.abas());
      if (i === esperadas.length - 1) break;
      const fechar = `t${6 - i}`;
      await j.clicar(X(fechar));
      await j.ate(`!document.getElementById('ct-${fechar}-corpo')`, `fechou ${fechar}`);
      await j.assentar();
    }
    assert.deepEqual((await j.pedidos()).fechar, ['t6', 't5', 't4', 't3', 't2']);
  },

  async 'grade: a parte com o foco tem a faixa destacada, não só pela cor; o teclado vai para ela, e clicar em outra parte muda o foco'(abre) {
    const j = await abre(comuns(3), { config: LIGADA }); // 1280x800: cabem os 3, [2, 1]
    assert.deepEqual(await forma(j), { linhas: [['t1', 't2'], ['t3']], tortas: [] });
    assert.equal(await comFoco(j), 't3'); // o criado por último, como hoje
    const estilo = (id) => j.js(`(() => { const f = document.querySelector('${FAIXA(id)}'); const s = getComputedStyle(f);
      return [s.backgroundColor, s.boxShadow !== 'none', getComputedStyle(f.querySelector('.ct-faixa-nome')).fontWeight]; })()`);
    const [com, sem] = [await estilo('t3'), await estilo('t1')];
    assert.deepEqual([com[1], com[2], sem[1], sem[2]], [true, '600', false, '400'], 'a barra em cima e o negrito, além da cor');
    assert.notEqual(com[0], sem[0], 'e a cor de destaque');
    // Cada parte é um grupo com o nome do terminal; a faixa não é parada do Tab.
    assert.deepEqual(await j.js(`['t1', 't2', 't3'].map((id) => { const c = document.getElementById('ct-' + id + '-corpo'); return [c.getAttribute('role'), c.getAttribute('aria-label')]; })`),
      [['group', await j.rotulo('t1')], ['group', await j.rotulo('t2')], ['group', await j.rotulo('t3')]]);
    // A faixa em si não é parada do Tab nem tem papel (os botões que ela ganha na Task 8 são botões comuns).
    assert.equal(await j.js(`document.querySelectorAll('.ct-faixa[tabindex], .ct-faixa[role], .ct-faixa [tabindex]').length`), 0);
    for (const id of ['t1', 't2', 't3']) assert.ok((await j.caixa(FAIXA(id))).altura >= 32, id);
    const medir = await contador(j);
    // Clicar no terminal de uma parte: a faixa e a aba passam para ela, e o que se digita vai para o PTY dela.
    await j.clicar(TELA('t1'));
    assert.deepEqual([await comFoco(j), await teclado(j), await j.js(`document.querySelector('${aba('t1')}').ariaSelected`)], ['t1', 't1', 'true']);
    await j.tecla('a');
    // Clicar na faixa de outra parte também.
    await j.clicar(FAIXA('t2'));
    assert.deepEqual([await comFoco(j), await teclado(j)], ['t2', 't2']);
    await j.tecla('b');
    assert.deepEqual((await j.pedidos()).escrever, [['t1', 'a'], ['t2', 'b']]);
    assert.deepEqual((await forma(j)).linhas, [['t1', 't2'], ['t3']], 'clicar não muda a grade');
    assert.deepEqual(await medir(), [], 'nem o tamanho de ninguém');
  },

  async 'grade: cada PTY à vista recebe o tamanho da sua parte, e de novo quando a janela muda'(abre) {
    const j = await abre(comuns(4), { ...GRANDE, config: LIGADA });
    const ids = ['t1', 't2', 't3', 't4'];
    assert.deepEqual(await forma(j), { linhas: [['t1', 't2'], ['t3', 't4']], tortas: [] });
    /** O último tamanho que cada um mandou ao PTY, as linhas que o xterm dele mostra e a altura que sobra na parte. */
    const medir = async () => {
      const r = (await j.pedidos()).redimensionar;
      const tela = await j.js(`${JSON.stringify(ids)}.map((id) => { const c = document.getElementById('ct-' + id + '-corpo');
        return [c.querySelectorAll('.xterm-rows > div').length, c.querySelector('.ct-xterm').getBoundingClientRect().height,
          c.querySelector('.xterm-screen').getBoundingClientRect().height]; })`);
      return ids.map((id, i) => {
        const [, cols, rows] = r.filter(([x]) => x === id).at(-1) ?? [];
        const [linhas, area, usada] = tela[i];
        return { id, cols, rows, linhas, sobra: area - usada, celula: usada / linhas };
      });
    };
    const conferir = (m, quando) => {
      for (const x of m) {
        assert.equal(x.rows, x.linhas, `${quando}: ${x.id} mandou ao PTY as linhas que mostra`);
        assert.ok(x.sobra > -1 && x.sobra < x.celula + 1, `${quando}: ${x.id} ocupa a altura da parte (sobram ${x.sobra}px)`);
      }
      assert.equal(new Set(m.map((x) => `${x.cols}x${x.rows}`)).size, 1, `${quando}: partes iguais, tamanhos iguais`);
    };
    const grande = await medir();
    conferir(grande, '1920x1080');
    const pediram = await contador(j);
    j.janela.setContentSize(1280, 800);
    assert.deepEqual(await pediram(), ids, 'um pedido por terminal à vista');
    assert.deepEqual((await forma(j)).linhas, [['t1', 't2'], ['t3', 't4']], 'cabem os 4 também');
    const menor = await medir();
    conferir(menor, '1280x800');
    for (const [i, x] of menor.entries()) assert.ok(x.cols < grande[i].cols && x.rows < grande[i].rows, x.id);
    await semSobra(j);
  },

  async 'grade: ao criar e fechar, só pede tamanho quem mudou de forma, uma vez; quem sai da grade e quem volta igual não pedem'(abre) {
    const j = await abre(comuns(1), { ...GRANDE, config: LIGADA });
    await j.clicar(TELA('t1'));
    const medir = await contador(j);
    // Do 1 ao 7. No 7º não cabe mais ninguém: sai o t1, usado há mais tempo, sem pedir nada.
    const criados = [['p1n2', ['p1n2', 't1']], ['p1n3', ['p1n2', 'p1n3', 't1']], ['p1n4', ['p1n3', 'p1n4']], ['p1n5', ['p1n2', 'p1n3', 'p1n5', 't1']],
      ['p1n6', ['p1n4', 'p1n5', 'p1n6']], ['p1n7', ['p1n7']]];
    for (const [id, pediram] of criados) {
      await j.tecla('T', ['control', 'shift']); // novo terminal da mesma CLI
      await j.ate(`!!document.querySelector('${TELA(id)}')`, `${id} na tela`);
      assert.deepEqual(await medir(), pediram, `ao criar ${id}`);
    }
    assert.deepEqual(await forma(j), { linhas: [['p1n2', 'p1n3', 'p1n4'], ['p1n5', 'p1n6', 'p1n7']], tortas: [] });
    // Do 7 ao 1, fechando sempre o último. Ao fechar o 7º, o t1 volta do mesmo tamanho: ninguém pede.
    const fechados = [['p1n7', []], ['p1n6', ['p1n4', 'p1n5']], ['p1n5', ['p1n2', 'p1n3', 't1']], ['p1n4', ['p1n3']], ['p1n3', ['p1n2', 't1']], ['p1n2', ['t1']]];
    for (const [id, pediram] of fechados) {
      await j.estado(id, 'encerrado'); // assim fecha sem perguntar
      await j.clicar(X(id));
      await j.ate(`!document.getElementById('ct-${id}-corpo')`, `fechou ${id}`);
      assert.deepEqual(await medir(), pediram, `ao fechar ${id}`);
    }
    await semSobra(j);
  },

  async 'grade: quem não cabe fica invisível no lugar da primeira parte, do tamanho dela: mede-se uma vez, entra sem pedir nada e não desenha'(abre) {
    let j = await abre(comuns(7), { ...GRANDE, config: LIGADA });
    assert.deepEqual(await forma(j), { linhas: [['t1', 't2', 't3'], ['t4', 't5', 't7']], tortas: [] });
    const t6 = () => j.js(`(() => { const c = document.getElementById('ct-t6-corpo'); const s = getComputedStyle(c); return [c.inert, s.visibility, s.display]; })()`);
    assert.deepEqual(await t6(), [true, 'hidden', 'flex'], 'fora da vista, nunca fora do layout');
    const primeiros = (await j.pedidos()).redimensionar;
    assert.deepEqual(primeiros.map(([id]) => id).sort(), ['t1', 't2', 't3', 't4', 't5', 't6', 't7'], 'um pedido por terminal, o de fora também');
    assert.equal(new Set(primeiros.map(([, c, l]) => `${c}x${l}`)).size, 1, `todos do tamanho de uma parte: ${JSON.stringify(primeiros)}`);
    const medir = await contador(j);
    await j.clicar(aba('t6'));
    assert.deepEqual((await forma(j)).linhas, [['t1', 't2', 't3'], ['t4', 't6', 't7']], 'entra o t6, sai o t5');
    assert.deepEqual(await medir(), [], 'nem quem entrou nem quem saiu pede tamanho');
    j.fechar();
    // O de fora recebe a saída sem desenhá-la, como qualquer terminal escondido; os da grade, com ou sem o foco, desenham.
    j = await abre(comuns(5), { config: LIGADA, desenhar: true });
    assert.deepEqual((await forma(j)).linhas, [['t1', 't2'], ['t3', 't5']]);
    const ids = ['t1', 't4', 't5'];
    await contarDesenhos(j, ids);
    await saidaContinua(j, ids, 't5');
    const { t1, t4, t5 } = await j.js('window.desenhos');
    assert.ok(t1 >= 30 && t5 >= 30, `a contagem precisa ver os da grade desenharem: ${t1}, ${t5}`);
    assert.equal(t4, 0, 'mudanças nas linhas desenhadas do que ficou de fora');
  },

  async 'grade: faixas com contraste AA nos 13 temas, texto de 12px ou mais e 32px de altura'(abre) {
    for (const tema of TEMAS) {
      const j = await abre([term(1, 'claude'), term(2, 'comum')], { tema, config: LIGADA });
      assert.equal(await comFoco(j), 't2');
      assert.deepEqual(await ruins(j, '.ct-faixa, .ct-faixa *'), [], `${tema}: faixas com e sem o foco`);
      for (const id of ['t1', 't2']) assert.ok((await j.caixa(FAIXA(id))).altura >= 32, `${tema}: ${id}`);
      j.fechar();
    }
  },
};

module.exports = cenarios;
