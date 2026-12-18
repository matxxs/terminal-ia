// Testes da tela para a grade de terminais (Configurações › Parâmetros › "Dividir a tela entre os terminais do projeto",
// telas/grade-logica.ts). Quem roda é janela.cjs; só estes: env -u TERMINAL_IA_TERMINAL_ID TELA_SO="grade:" node test/tela/rodar.mjs.
// Nenhuma tecla de copiar, recortar ou colar.
const assert = require('node:assert/strict');
const { aba, esperar, primeiroQuadro, projeto, ruins, term, X } = require('./apoio.cjs');

const TEMAS = ['classico', 'grafite', 'claro', 'dracula', 'nord', 'tokyo-night', 'catppuccin-mocha', 'one-dark', 'gruvbox-dark', 'solarized-dark',
  'solarized-light', 'github-light', 'catppuccin-latte'];
/** Janela em que a área dos terminais fica com uns 1688x1012: cabem os 6. Na de sempre (1280x800, uns 1048x732), cabem 4. */
const GRANDE = { largura: 1920, altura: 1080 };
const LIGADA = { 'terminais.grade': true };
/** Terminais comuns t1…tn do projeto 1. */
const comuns = (n, estado = 'ocioso') => Array.from({ length: n }, (_v, i) => term(i + 1, 'comum', { estado }));
const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
/** Terminal comum do projeto 2. */
const doOutro = (n) => term(n, 'comum', { projetoId: 2 });
/** Os dois projetos lado a lado, meio a meio, com a grade ligada. */
const LADOS = { ...LIGADA, 'projetos.ladoALado': true, 'projetos.lados': { ids: [1, 2], proporcao: 0.5, emUso: 0 } };
const TELA = (id) => `#ct-${id}-corpo .xterm-screen`;
/** A tela de projeto na posição i, da esquerda para a direita. As guardadas (montadas, fora da vista) não contam. */
const LADO = (i) => `#principal > :nth-child(${i + 1} of section.tt:not(.tt-guardada))`;
/** O botão Recolher (—) da aba de um terminal. */
const RECOLHER = (id) => `${aba(id)} ~ .ab-recolher`;
/** O botão Expandir (□) da aba de um terminal; no expandido, Restaurar a divisão (❐). */
const EXPANDIR = (id) => `${aba(id)} ~ .ab-expandir`;
/**
 * Os botões que se veem na aba de um terminal, na ordem da tela: — (Recolher), □ (Expandir), ❐ (Restaurar a divisão) e × (Fechar).
 * O de Expandir é □ ou ❐ pelo desenho: o Restaurar tem os dois quadrados (dois traços no caminho).
 */
const botoes = (j, id) => j.js(`[...document.querySelectorAll(${JSON.stringify(`${aba(id)} ~ .ab-botao`)})]
  .filter((b) => b.checkVisibility({ visibilityProperty: true })).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
  .map((b) => b.classList.contains('ab-recolher') ? '—' : b.classList.contains('ab-x') ? '×'
    : b.querySelector('path').getAttribute('d').split('M').length === 3 ? '❐' : '□').join(' ')`);
/** Tira o mouse de cima das abas (para o meio da parte do terminal): os botões das abas que não estão à vista somem. */
const longeDasAbas = async (j, id) => { await j.mouse(TELA(id)); await j.assentar(); };
/** O mouse em cima da aba (e a tela redesenhada: na janela oculta, o :hover só vale no quadro seguinte). */
const sobreAAba = async (j, id) => { await j.mouse(aba(id)); await j.assentar(); };
/** Recolher pela aba, com o mouse, como a pessoa: passa por cima da aba (nas outras, os botões só aparecem assim) e clica no —. */
const recolherPelaAba = async (j, id) => { await j.mouse(aba(id)); await j.clicar(RECOLHER(id)); };
/** Expandir (ou Restaurar a divisão) pela aba, com o mouse: o □ (ou o ❐). */
const expandirPelaAba = async (j, id) => { await j.mouse(aba(id)); await j.clicar(EXPANDIR(id)); };
/** Quantas partes com a borda estão à vista numa tela de projeto. */
const bordasAVista = (j, raiz = LADO(0)) => j.js(`[...document.querySelectorAll(${JSON.stringify(`${raiz} .ct-corpo`)})]
  .filter((c) => c.checkVisibility({ visibilityProperty: true }) && getComputedStyle(c, '::after').borderTopStyle === 'solid').length`);
/** Não sobrou nada da faixa que ficava em cima de cada parte. */
const semFaixa = async (j) => assert.equal(await j.js(`document.querySelectorAll('.ct-faixa, .ct-recolher, .ct-expandir, .tt-restaurar').length`), 0, 'sem faixa');
/**
 * A borda de cada parte à vista: 'acento' (--acento-texto), 'comum' (--borda) ou 'sem'; e se o xterm fica inteiro dentro dela.
 * Pelo ::after de cada parte, que é desenhado por cima da margem do xterm.
 */
const bordas = (j, raiz = LADO(0)) => j.js(`(() => {
  const cor = (v) => { const i = document.createElement('i'); i.style.color = 'var(' + v + ')'; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
  const [acento, comum] = [cor('--acento-texto'), cor('--borda')];
  return Object.fromEntries([...document.querySelectorAll(${JSON.stringify(`${raiz} .ct-corpo`)})].filter((c) => c.checkVisibility({ visibilityProperty: true })).map((c) => {
    const s = getComputedStyle(c, '::after');
    const tipo = s.borderTopStyle !== 'solid' ? 'sem' : s.borderTopColor === acento ? 'acento' : s.borderTopColor === comum ? 'comum' : s.borderTopColor;
    const [p, t] = [c.getBoundingClientRect(), c.querySelector('.xterm-screen').getBoundingClientRect()];
    const dentro = t.left >= p.left + 1 && t.top >= p.top + 1 && t.right <= p.right - 1 && t.bottom <= p.bottom - 1;
    return [c.id.slice(3, -6), tipo + (s.borderTopStyle === 'solid' ? ' ' + s.borderTopWidth : '') + (dentro ? '' : ' (o xterm passa da borda)')];
  }));
})()`);
/** Fecha o único terminal à vista (o terminal já encerrado, pelo × da aba): com os outros recolhidos, um deles volta no lugar dele. */
async function fecharOUnico(j, id) {
  await j.estado(id, 'encerrado');
  await j.clicar(X(id));
  await j.ate(`!document.getElementById('ct-${id}-corpo')`, 'fechou');
  await j.assentar();
}
/** O último tamanho que o PTY de `id` recebeu, como "colunas x linhas". */
const ultimoTamanho = async (j, id) => { const t = (await j.pedidos()).redimensionar.filter(([x]) => x === id).at(-1); return t ? `${t[1]}x${t[2]}` : null; };
/** As abas marcadas "recolhido" numa tela de projeto, em ordem alfabética. */
const recolhidos = (j, raiz = LADO(0)) => j.js(`[...document.querySelectorAll(${JSON.stringify(`${raiz} .ab-recolhido`)})]
  .filter((r) => !r.hidden).map((r) => r.closest('.ab-aba').id.slice(3, -4)).sort()`);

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
/** O terminal com o foco na grade: o da aba selecionada (a parte dele tem a borda de acento, com 2 ou mais na tela). */
const comFoco = (j, raiz = LADO(0)) => j.js(`document.querySelector(${JSON.stringify(`${raiz} .ab-aba[aria-selected="true"]`)})?.id.slice(3, -4) ?? null`);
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
/**
 * De cada terminal: o último tamanho que mandou ao PTY, as linhas que o xterm mostra e o que sobra da parte, na altura e na largura,
 * em px e em células.
 */
async function tamanhos(j, ids) {
  await j.assentar(); await esperar(250); await j.assentar();
  const r = (await j.pedidos()).redimensionar;
  const tela = await j.js(`${JSON.stringify(ids)}.map((id) => { const c = document.getElementById('ct-' + id + '-corpo');
    const [a, t] = [c.querySelector('.ct-xterm').getBoundingClientRect(), c.querySelector('.xterm-screen').getBoundingClientRect()];
    return [c.querySelectorAll('.xterm-rows > div').length, a.width, a.height, t.width, t.height]; })`);
  return ids.map((id, i) => {
    const [, cols, rows] = r.filter(([x]) => x === id).at(-1) ?? [];
    const [linhas, largura, altura, usadaL, usadaA] = tela[i];
    return { id, cols, rows, linhas, sobra: altura - usadaA, celula: usadaA / linhas, sobraL: largura - usadaL, celulaL: usadaL / cols };
  });
}
/**
 * Sem perder linha nem coluna: cada um mandou ao PTY as linhas que mostra e ocupa a parte toda (sobra menos de uma célula na altura
 * e, na largura, menos de uma além dos 14px que o xterm guarda para a barra de rolagem).
 */
function conferirTamanhos(m, quando) {
  for (const x of m) {
    assert.equal(x.rows, x.linhas, `${quando}: ${x.id} mandou ao PTY as linhas que mostra`);
    assert.ok(x.sobra > -1 && x.sobra < x.celula + 1, `${quando}: ${x.id} ocupa a altura da parte (sobram ${x.sobra}px)`);
    assert.ok(x.sobraL > -1 && x.sobraL < x.celulaL + 15, `${quando}: ${x.id} ocupa a largura da parte (sobram ${x.sobraL}px)`);
  }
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

/** Clica no projeto do menu e espera a tela dele à vista, com os `xterms` terminais abertos. */
async function irAo(j, id, xterms) {
  await j.clicar(`[data-foco="projeto-${id}"]`);
  await j.ate(`(() => { const s = document.querySelector('${LADO(0)}'); return !!s && s.querySelector('h1').textContent === 'Terminais de ${projetos[id - 1].nome}'
    && s.querySelectorAll('.xterm-screen').length === ${xterms} && !s.querySelector('.tt-rodape').textContent.includes('Carregando'); })()`, `projeto ${id} à vista`);
  await j.assentar();
}
/** As linhas na tela de um xterm, de cima a baixo, com as vazias. */
const linhasDe = (j, id) => j.js(`[...document.querySelectorAll('#ct-${id}-corpo .xterm-rows > div')].map((d) => d.textContent.replace(/\\u00a0/g, ' ').trimEnd())`);
/** Manda a um terminal as linhas `de` a `ate`, sem quebra depois da última: a tela fica cheia, sem linha em branco no fim. */
const enviarLinhas = (j, id, de, ate) => j.js(`(() => { let s = ''; for (let i = ${de}; i <= ${ate}; i++) s += (i > 1 ? '\\r\\n' : '') + 'linha ' + i; window.falso.dados('${id}', s); return 0; })()`);
/** Uma tela de `n` linhas que acaba na linha `ultima`. */
const telaAte = (ultima, n) => Array.from({ length: n }, (_v, i) => `linha ${ultima - n + 1 + i}`);

/** A janela com o tamanho de GRANDE de verdade: numa tela menor, o sistema a abre menor, e a primeira medida sairia diferente da de depois. */
async function cheia(j) {
  j.janela.setContentSize(GRANDE.largura, GRANDE.altura);
  await j.assentar(); await esperar(400); await j.assentar();
}

/** Uma aba do Claude que volta ao reabrir o app, sem processo ainda. */
const pausada = (n) => term(n, 'claude', { pausada: true });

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
      // Com 2 ou mais na tela, cada parte tem a borda; com 1 só, nenhuma. Nunca a faixa em cima.
      assert.equal(await bordasAVista(j), 6 - i > 1 ? 6 - i : 0, `${6 - i} terminais: as bordas`);
      await semFaixa(j);
      if (i === esperadas.length - 1) break;
      const fechar = `t${6 - i}`;
      await j.clicar(X(fechar));
      await j.ate(`!document.getElementById('ct-${fechar}-corpo')`, `fechou ${fechar}`);
      await j.assentar();
    }
    assert.deepEqual((await j.pedidos()).fechar, ['t6', 't5', 't4', 't3', 't2']);
  },

  async 'grade: a parte com o foco tem a borda de acento, e as outras a borda comum, sem faixa em cima; o teclado vai para ela, e clicar em outra parte muda o foco sem mudar o tamanho de ninguém'(abre) {
    const j = await abre(comuns(3), { config: LIGADA }); // 1280x800: cabem os 3, [2, 1]
    assert.deepEqual(await forma(j), { linhas: [['t1', 't2'], ['t3']], tortas: [] });
    assert.equal(await comFoco(j), 't3'); // o criado por último, como hoje
    assert.deepEqual(await bordas(j), { t1: 'comum 1px', t2: 'comum 1px', t3: 'acento 1px' });
    await semFaixa(j);
    // Cada parte é um grupo com o nome do terminal; a borda não é parada do Tab.
    assert.deepEqual(await j.js(`['t1', 't2', 't3'].map((id) => { const c = document.getElementById('ct-' + id + '-corpo'); return [c.getAttribute('role'), c.getAttribute('aria-label')]; })`),
      [['group', await j.rotulo('t1')], ['group', await j.rotulo('t2')], ['group', await j.rotulo('t3')]]);
    // O xterm começa logo abaixo da barra de abas, sem nada em cima dele.
    const [corpo, linha] = [await j.caixa('#ct-t1-corpo'), await j.caixa('#ct-t1-corpo .ct-linha')];
    assert.ok(Math.abs(corpo.y - linha.y) <= 1 && Math.abs(corpo.altura - linha.altura) <= 1, JSON.stringify([corpo, linha]));
    const medir = await contador(j);
    // Clicar no terminal de uma parte: a borda e a aba passam para ela, e o que se digita vai para o PTY dela.
    await j.clicar(TELA('t1'));
    assert.deepEqual([await comFoco(j), await teclado(j), await bordas(j)], ['t1', 't1', { t1: 'acento 1px', t2: 'comum 1px', t3: 'comum 1px' }]);
    await j.tecla('a');
    // Clicar na margem de outra parte também.
    const t2 = await j.caixa('#ct-t2-corpo');
    j.apertar({ x: Math.round(t2.x + 4), y: Math.round(t2.y + t2.altura / 2) });
    await esperar(150);
    assert.deepEqual([await comFoco(j), await teclado(j), await bordas(j)], ['t2', 't2', { t1: 'comum 1px', t2: 'acento 1px', t3: 'comum 1px' }]);
    await j.tecla('b');
    assert.deepEqual((await j.pedidos()).escrever, [['t1', 'a'], ['t2', 'b']]);
    assert.deepEqual((await forma(j)).linhas, [['t1', 't2'], ['t3']], 'clicar não muda a grade');
    assert.deepEqual(await medir(), [], 'nem o tamanho de ninguém: a borda não ocupa lugar');
  },

  async 'grade: cada PTY à vista recebe o tamanho da sua parte, e de novo quando a janela muda'(abre) {
    const j = await abre(comuns(4), { ...GRANDE, config: LIGADA });
    const ids = ['t1', 't2', 't3', 't4'];
    assert.deepEqual(await forma(j), { linhas: [['t1', 't2'], ['t3', 't4']], tortas: [] });
    const medir = () => tamanhos(j, ids);
    const conferir = (m, quando) => {
      conferirTamanhos(m, quando);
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

  async 'grade: ligar e desligar em Parâmetros vale na hora nas telas já abertas; nada é refeito, e cada PTY só pede tamanho ao aparecer, uma vez'(abre) {
    const j = await abre([...comuns(7), doOutro(8), doOutro(9)], { ...GRANDE, projetos });
    await irAo(j, 2, 2); await irAo(j, 1, 7);
    const grades = () => j.js(`document.querySelectorAll('.tt-pilha.tt-grade').length`);
    assert.deepEqual([await grades(), await j.vista()], [0, 't7'], 'desligada: como sempre');
    await j.js(`window.marcados = [...document.querySelectorAll('.ct-corpo')]; 0`);
    const reproduzidos = (await j.pedidos()).reproduzir.length;
    const medir = await contador(j);
    const trocar = async () => {
      await j.configuracoes('parametros');
      await j.js(`document.getElementById('cf-grade').scrollIntoView({ block: 'center' })`);
      await j.clicar('label:has(#cf-grade)');
    };
    await trocar();
    assert.equal(await grades(), 2, 'as duas telas guardadas já são grades');
    assert.deepEqual(await medir(), [], 'guardadas, nenhum pedido');
    await irAo(j, 1, 7);
    assert.deepEqual(await medir(), ['t1', 't2', 't3', 't4', 't5', 't7'], 'um por terminal à vista; o t6, de fora, nenhum');
    assert.deepEqual([await forma(j), await comFoco(j)], [{ linhas: [['t1', 't2', 't3'], ['t4', 't5', 't7']], tortas: [] }, 't7']);
    await irAo(j, 2, 2);
    assert.deepEqual(await medir(), ['t8', 't9']);
    assert.deepEqual(await forma(j), { linhas: [['t8', 't9']], tortas: [] });
    await j.clicar(TELA('t8'));

    await trocar();
    assert.deepEqual([await grades(), await medir()], [0, []]);
    await irAo(j, 2, 2);
    assert.deepEqual([await medir(), await j.vista()], [['t8', 't9'], 't8'], 'desligada: fica o que tinha o foco');
    await irAo(j, 1, 7);
    assert.deepEqual([await medir(), await j.vista()], [['t1', 't2', 't3', 't4', 't5', 't7'], 't7'], 'o t6 nunca mudou de tamanho');
    // Cada corpo volta a ser o painel da aba, na área toda e sem borda.
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.ct-corpo')].filter((c) => c.getAttribute('role') !== 'tabpanel' || c.hasAttribute('aria-label')
      || c.getAttribute('aria-labelledby') !== c.id.replace(/corpo$/, 'aba') || c.style.gridArea !== '' || c.hasAttribute('data-borda') || c.hasAttribute('data-ativa')).map((c) => c.id)`), []);
    assert.equal(await j.js(`window.marcados.length === 9 && window.marcados.every((c) => c.isConnected)`), true, 'nenhum terminal foi refeito');
    const p = await j.pedidos();
    assert.equal(p.reproduzir.length, reproduzidos, 'nem reproduzido de novo');
    assert.deepEqual(p.salvar.filter(([k]) => k === 'terminais.grade'), [['terminais.grade', true], ['terminais.grade', false]]);
    await semSobra(j);
  },

  async 'grade: se a janela mudou com a pasta guardada, ela volta já na forma nova, com um pedido por terminal à vista'(abre) {
    const j = await abre([...comuns(6), doOutro(7)], { ...GRANDE, projetos, config: LIGADA });
    await irAo(j, 2, 1);
    const medir = await contador(j);
    j.janela.setContentSize(1280, 800);
    assert.deepEqual(await medir(), ['t7'], 'só o que está à vista');
    await irAo(j, 1, 6);
    assert.deepEqual(await medir(), ['t1', 't2', 't3', 't6']);
    assert.deepEqual(await forma(j), { linhas: [['t1', 't2'], ['t3', 't6']], tortas: [] });
    await semSobra(j);
  },

  async 'grade: a janela que muda de tamanho muda quantos aparecem (6, 4, 1, 6); quem sai guarda o tamanho e continua na aba'(abre) {
    const j = await abre(comuns(6), { ...GRANDE, config: LIGADA });
    await cheia(j);
    const seis = [['t1', 't2', 't3'], ['t4', 't5', 't6']];
    assert.deepEqual(await forma(j), { linhas: seis, tortas: [] });
    const medir = await contador(j);
    // Cabem os usados mais recentemente: o t6, com o foco, e depois os outros na ordem das abas.
    for (const [largura, altura, linhas, pediram] of [
      [1280, 800, [['t1', 't2'], ['t3', 't6']], ['t1', 't2', 't3', 't6']], [884, 561, [['t6']], ['t6']], [1920, 1080, seis, ['t1', 't2', 't3', 't6']],
    ]) {
      j.janela.setContentSize(largura, altura);
      assert.deepEqual([await medir(), await forma(j)], [pediram, { linhas, tortas: [] }], `${largura}x${altura}`);
      assert.deepEqual([(await j.abas()).length, await comFoco(j)], [6, 't6']);
    }
    await semSobra(j);
  },

  async 'grade: com a divisória dos dois lados na mão a grade se refaz, mas ninguém pede tamanho; ao soltar, um pedido por terminal à vista'(abre) {
    const j = await abre([...comuns(3), ...[4, 5, 6, 7, 8].map(doOutro)], { ...GRANDE, projetos, config: LADOS, xterms: 8 });
    const formas = async () => [(await forma(j, LADO(0))).linhas, (await forma(j, LADO(1))).linhas];
    const [dois, quatro] = [[['t1', 't2'], ['t3']], [['t4', 't5'], ['t6', 't8']]];
    assert.deepEqual(await formas(), [dois, quatro]);
    const medir = await contador(j);
    const { x, y } = await j.meio('.ld-divisoria');
    j.pagina.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    for (let d = 10; d <= 150; d += 10) { j.pagina.sendInputEvent({ type: 'mouseMove', x: x - d, y, button: 'left', modifiers: ['leftButtonDown'] }); await esperar(40); }
    assert.deepEqual(await medir(), [], 'na mão, nenhum pedido');
    assert.deepEqual(await formas(), [[['t3']], quatro], 'à esquerda, duas partes não têm mais 360px cada');
    j.pagina.sendInputEvent({ type: 'mouseUp', x: x - 150, y, button: 'left', clickCount: 1 });
    assert.deepEqual(await medir(), ['t3', 't4', 't5', 't6', 't8']);
    await j.cliqueDuplo('.ld-divisoria'); // de volta ao meio
    const devolta = await medir();
    assert.deepEqual(devolta, [...new Set(devolta)], 'no máximo um por terminal');
    assert.ok(!devolta.includes('t7'), 'o de fora, nenhum');
    assert.deepEqual(await formas(), [dois, quatro]);
    await semSobra(j);
  },

  async 'grade: o primeiro quadro de cada parte já tem o conteúdo e o tamanho de agora (a pasta que volta, a aba que entra, a janela que mudou)'(abre) {
    const j = await abre([...comuns(7), doOutro(8)], { ...GRANDE, projetos, config: LIGADA, desenhar: true });
    const voltar = `document.querySelector('[data-foco="projeto-1"]').click()`;
    const conferir = async (id, acao, ultima, oQue) => {
      const quadro = await primeiroQuadro(j, acao, `#ct-${id}-corpo`);
      await j.assentar();
      const n = (await linhasDe(j, id)).length;
      assert.ok(n > 10, `${oQue}: ${n} linhas na tela`);
      // Terminal que ganha linhas ganha também linhas em branco no fim (o xterm só puxa o histórico para baixo quando a tela não está cheia).
      const brancas = quadro.length - quadro.findLastIndex((l) => l !== '') - 1;
      assert.ok(quadro.length - brancas > 10, `${oQue}: o quadro veio em branco`);
      assert.deepEqual(quadro, [...telaAte(ultima, n - brancas), ...Array(brancas).fill('')], oQue);
    };
    // As seis partes aparecem juntas; a cada volta confere-se uma, com a saída que chegou enquanto a pasta estava guardada.
    for (const id of ['t1', 't5', 't7']) {
      await irAo(j, 2, 1);
      await enviarLinhas(j, id, 1, 300); await j.assentar();
      await conferir(id, voltar, 300, `${id}, na pasta que volta`);
    }
    await enviarLinhas(j, 't6', 1, 300); await j.assentar();
    await conferir('t6', `document.querySelector('${aba('t6')}').click()`, 300, 't6, que entra na grade');
    await irAo(j, 2, 1);
    const antes = (await linhasDe(j, 't8')).length;
    j.janela.setContentSize(884, 561);
    await j.ate(`document.querySelectorAll('#ct-t8-corpo .xterm-rows > div').length < ${antes}`, 'o terminal à vista encolheu');
    await enviarLinhas(j, 't6', 301, 600); await j.assentar();
    await conferir('t6', voltar, 600, 't6, sozinho na janela que encolheu');
    assert.deepEqual((await forma(j)).linhas, [['t6']]);
  },

  async 'grade: do 7º em diante só na aba; trazê-lo (clique na aba, Ctrl+Tab, Ctrl+Shift+Tab) tira o usado há mais tempo'(abre) {
    const j = await abre(comuns(7), { ...GRANDE, config: LIGADA });
    assert.deepEqual(await forma(j), { linhas: [['t1', 't2', 't3'], ['t4', 't5', 't7']], tortas: [] });
    assert.equal((await j.abas()).length, 7);
    const ver = async () => [(await forma(j)).linhas, await comFoco(j), await teclado(j)];
    await j.clicar(aba('t6'));
    assert.deepEqual(await ver(), [[['t1', 't2', 't3'], ['t4', 't6', 't7']], 't6', 't6'], 'sai o t5');
    await j.clicar(aba('t3')); // já à vista: só o foco muda
    assert.deepEqual(await ver(), [[['t1', 't2', 't3'], ['t4', 't6', 't7']], 't3', 't3']);
    const andar = async (mods, vezes) => { for (let i = 0; i < vezes; i++) await j.tecla('Tab', mods); await j.assentar(); };
    await andar(['control'], 3); // t4 (à vista), t5 (de fora: sai o t2), t6 (à vista)
    assert.deepEqual(await ver(), [[['t1', 't3', 't4'], ['t5', 't6', 't7']], 't6', 't6'], 'Ctrl+Tab');
    await andar(['control', 'shift'], 4); // t5, t4, t3 (à vista), t2 (de fora: sai o t1)
    assert.deepEqual(await ver(), [[['t2', 't3', 't4'], ['t5', 't6', 't7']], 't2', 't2'], 'Ctrl+Shift+Tab');
    assert.deepEqual((await j.pedidos()).escrever, []);
  },

  async 'grade: o terminal novo entra na grade com o foco; fechar o que tem o foco leva ao usado mais recentemente'(abre) {
    const j = await abre(comuns(4), { ...GRANDE, config: LIGADA });
    await j.clicar(TELA('t2'));
    await j.tecla('T', ['control', 'shift']);
    await j.ate(`!!document.querySelector('${TELA('p1n5')}')`, 'o terminal novo');
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j)], [[['t1', 't2', 't3'], ['t4', 'p1n5']], 'p1n5', 'p1n5']);
    // Ele termina e é fechado pelo X: o foco vai para o t2 (usado antes dele), não para o vizinho na barra (t4).
    await j.estado('p1n5', 'encerrado');
    await j.clicar(X('p1n5'));
    await j.ate(`!document.getElementById('ct-p1n5-corpo')`, 'fechou');
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j)], [[['t1', 't2'], ['t3', 't4']], 't2', 't2']);
  },

  async 'grade: o terminal (ou a conversa nova) que chega com o foco em outra parte aparece mesmo assim, sem tirar o foco'(abre) {
    let j = await abre(comuns(7), { ...GRANDE, config: LIGADA });
    await j.clicar(TELA('t7'));
    await j.demorar('criar', 700);
    await j.tecla('T', ['control', 'shift']);
    await j.clicar(TELA('t2')); // enquanto ele é criado
    await j.ate(`!!document.querySelector('${TELA('p1n8')}')`, 'o terminal novo');
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j)], [[['t1', 't2', 't3'], ['t4', 't7', 'p1n8']], 't2', 't2']);
    j.fechar();
    // O mesmo com "Começar uma nova": a conversa nova toma o lugar da antiga também na ordem de uso.
    j = await abre([pausada(1), ...comuns(7).slice(1)], { ...GRANDE, config: { ...LIGADA, 'terminais.ativo': 't1' } });
    await j.js(`window.falso.retomadaFalhou('t1', null)`);
    await j.ate(`document.querySelector('#ct-t1-corpo .ct-retomada').checkVisibility()`, 'o aviso');
    await j.demorar('criar', 700);
    await j.clicar('#ct-t1-corpo .ct-retomada-nova');
    await j.clicar(TELA('t2'));
    await j.ate(`!!document.querySelector('${TELA('t1r')}')`, 'a conversa nova');
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j)], [[['t1r', 't2', 't3'], ['t4', 't5', 't6']], 't2']);
  },

  async 'grade: a aba de arquivo ocupa a área inteira e a grade volta pela aba do terminal, sem mudar o tamanho dos PTYs'(abre) {
    const arquivos = { 1: { git: false, escondidas: {}, arquivos: { 'leia.md': { texto: 'oi\r\n' } } } };
    const j = await abre(comuns(2), { ...GRANDE, config: LIGADA, arquivos });
    await j.clicar('.tt-arquivos');
    await j.ate(`!!document.querySelector('.aq-item[data-caminho="leia.md"]')`, 'a árvore');
    const medir = await contador(j);
    await medir(); // o painel tirou largura da área: os PTYs se ajustaram
    await j.clicar('.aq-item[data-caminho="leia.md"]');
    await j.ate(`!!document.querySelector('.aq-vista:not([hidden])')`, 'o arquivo');
    await j.assentar();
    const [vista, pilha] = [await j.caixa('.aq-vista:not([hidden])'), await j.caixa('.tt-pilha')];
    assert.ok(['x', 'y', 'largura', 'altura'].every((k) => Math.abs(vista[k] - pilha[k]) <= 1), JSON.stringify([vista, pilha]));
    assert.deepEqual((await forma(j)).linhas, [], 'a grade fica escondida');
    assert.equal(await j.js(`[...document.querySelectorAll('.ct-corpo')].every((c) => c.inert)`), true);
    await j.clicar(aba('t1'));
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j)], [[['t1', 't2']], 't1', 't1']);
    assert.deepEqual(await medir(), [], 'nenhum PTY mudou de tamanho');
  },

  async 'grade: dois projetos lado a lado, cada um com a sua grade e a sua parte com o foco'(abre) {
    const j = await abre([...comuns(3), ...[4, 5, 6, 7, 8].map(doOutro)], { ...GRANDE, projetos, config: LADOS, xterms: 8 });
    // Cada metade tem uns 842x976: cabem 4 em cada lado (o t7, usado há mais tempo, fica só na aba).
    assert.deepEqual(await forma(j, LADO(0)), { linhas: [['t1', 't2'], ['t3']], tortas: [] });
    assert.deepEqual(await forma(j, LADO(1)), { linhas: [['t4', 't5'], ['t6', 't8']], tortas: [] });
    assert.deepEqual([await comFoco(j, LADO(0)), await comFoco(j, LADO(1))], ['t3', 't8']);
    await j.clicar(TELA('t5')); await j.tecla('z');
    assert.deepEqual([await comFoco(j, LADO(0)), await comFoco(j, LADO(1)), await teclado(j)], ['t3', 't5', 't5']);
    assert.deepEqual((await j.pedidos()).escrever, [['t5', 'z']]);
  },

  async 'grade: guardada ao reabrir o app, com a grade montada e o foco no terminal ativo'(abre) {
    const j = await abre(comuns(3), { ...GRANDE, lembrar: true });
    await j.configuracoes('parametros');
    await j.js(`document.getElementById('cf-grade').scrollIntoView({ block: 'center' })`);
    await j.clicar('label:has(#cf-grade)');
    await j.clicar('[data-foco="nav-terminais"]');
    await j.assentar();
    await j.clicar(TELA('t2'));
    await j.ate(`window.falso.pedidos().salvar.some(([k, v]) => k === 'terminais.ativo' && v === 't2')`, 't2 gravado como ativo');
    const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
    j.pagina.reload();
    await pronta;
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 3 && !document.querySelector('.tt-rodape').textContent.includes('Carregando')`, 'de volta');
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j)], [[['t1', 't2'], ['t3']], 't2']);
  },

  async 'grade: com 1 só na tela, a capa da retomada e o aviso de falha ocupam o corpo todo, sem nada em cima'(abre) {
    const j = await abre([pausada(1)], { config: LIGADA });
    await j.ate(`window.falso.pedidos().criar.length === 1`, 'retoma');
    const corpo = await j.caixa('#ct-t1-corpo');
    const capa = await j.caixa('#ct-t1-corpo .ct-capa');
    assert.ok(Math.abs(capa.y - corpo.y) <= 1, JSON.stringify([corpo, capa]));
    await j.js(`window.falso.retomadaFalhou('t1', null)`);
    await j.ate(`document.querySelector('#ct-t1-corpo .ct-retomada').checkVisibility()`, 'o aviso');
    const aviso = await j.caixa('#ct-t1-corpo .ct-retomada');
    assert.ok(Math.abs(aviso.y - corpo.y) <= 1, JSON.stringify([corpo, aviso]));
  },

  async 'grade: as abas pausadas à vista retomam juntas, com a capa no corpo todo, dentro da borda; "Começar uma nova" fica na mesma parte'(abre) {
    const j = await abre([pausada(1), pausada(2)], { config: { ...LIGADA, 'terminais.ativo': 't1' } });
    await j.ate(`window.falso.pedidos().criar.length === 2`, 'as duas retomam');
    assert.deepEqual((await j.pedidos()).criar.map(([, , o]) => o.retomar).sort(), ['t1', 't2']);
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j)], [[['t1', 't2']], 't1']);
    const [corpo, capa] = [await j.caixa('#ct-t2-corpo'), await j.caixa('#ct-t2-corpo .ct-capa')];
    assert.ok(Math.abs(capa.y - corpo.y) <= 1, JSON.stringify([corpo, capa]));
    assert.deepEqual(await j.js(`[getComputedStyle(document.getElementById('ct-t2-corpo'), '::after').zIndex, getComputedStyle(document.querySelector('#ct-t2-corpo .ct-capa')).zIndex]`)
      .then(([b, c]) => Number(b) > (Number(c) || 0)), true, 'a borda fica por cima da capa');
    await j.js(`window.falso.retomadaFalhou('t2', null)`);
    await j.ate(`document.querySelector('#ct-t2-corpo .ct-retomada').checkVisibility()`, 'o aviso');
    await j.clicar('#ct-t2-corpo .ct-retomada-nova');
    await j.ate(`!!document.querySelector('${TELA('t2r')}')`, 'a conversa nova');
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), (await j.pedidos()).criar.at(-1)],
      [[['t1', 't2r']], 't2r', [1, 'claude', { substituir: 't2' }]]);
  },

  async 'grade: andando pelas abas com o teclado, nenhuma pausada retoma até ele parar; aí retomam as que ficaram à vista'(abre) {
    const j = await abre([1, 2, 3, 4, 5, 6].map(pausada), { config: { ...LIGADA, 'terminais.ativo': 't6' } }); // 1280x800: cabem 4
    const retomadas = async () => (await j.pedidos()).criar.map(([, , o]) => o.retomar).sort();
    await j.ate(`window.falso.pedidos().criar.length === 4`, 'as 4 à vista retomam');
    assert.deepEqual([await retomadas(), (await forma(j)).linhas], [['t1', 't2', 't3', 't6'], [['t1', 't2'], ['t3', 't6']]]);
    await j.focar(aba('t6'));
    await j.tecla('Tab', ['control', 'shift']); // t5: entra, sai o t3
    await j.tecla('Tab', ['control', 'shift']); // t4: entra, sai o t2
    assert.equal((await retomadas()).length, 4, 'passar por elas não retoma nenhuma, mesmo à vista');
    await j.ate(`window.falso.pedidos().criar.length === 6`, 'parou: as duas retomam');
    assert.deepEqual([await retomadas(), (await forma(j)).linhas, await comFoco(j)],
      [['t1', 't2', 't3', 't4', 't5', 't6'], [['t1', 't4'], ['t5', 't6']], 't4']);
  },

  async 'grade: a conversa que termina de abrir depois de a aba sair da grade recebe o tamanho mesmo assim'(abre) {
    const j = await abre([pausada(1), term(2, 'comum')], { largura: 884, altura: 561, config: { ...LIGADA, 'terminais.ativo': 't2' } }); // cabe 1
    assert.deepEqual([(await forma(j)).linhas, (await j.pedidos()).criar], [[['t2']], []]);
    await j.demorar('criar', 1500);
    await j.clicar(aba('t1')); // entra e começa a retomar
    await j.clicar(aba('t2')); // sai antes de o processo abrir
    const de = async (id) => (await j.pedidos()).redimensionar.filter(([x]) => x === id);
    const antes = (await de('t1')).length;
    await j.ate(`window.falso.pedidos().redimensionar.filter(([x]) => x === 't1').length > ${antes}`, 'o processo do t1 recebe o tamanho');
    assert.deepEqual((await de('t1')).at(-1).slice(1), (await de('t2')).at(-1).slice(1), 'o da parte em que ele vai aparecer');
  },

  async 'grade: os painéis de subagente ficam na parte do Claude, embaixo dele com a parte estreita; F6 circula dentro da parte'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')], { config: LIGADA }); // 1280x800: duas partes de uns 523px
    await j.clicar(TELA('t1'));
    const medir = await contador(j);
    await j.js(`window.falso.iniciarSub('t1', 'a', 'Explore')`);
    await j.ate(`!!document.querySelector('#ct-t1-corpo .sa-painel:not([hidden])')`, 'o painel');
    assert.deepEqual(await medir(), ['t1'], 'só o terminal dele muda de tamanho');
    const [parte, xterm, coluna] = [await j.caixa('#ct-t1-corpo'), await j.caixa('#ct-t1-corpo .ct-xterm-caixa'), await j.caixa('#ct-t1-corpo .sa')];
    assert.ok(coluna.y >= xterm.baixo - 1 && coluna.x >= parte.x - 1 && coluna.direita <= parte.direita + 1, JSON.stringify([parte, xterm, coluna]));
    const onde = () => j.js(`(() => { const a = document.activeElement; const p = a.closest('.sa-painel'); const c = a.closest('.ct-corpo');
      return p ? p.id.split(':')[2] : c ? 'terminal ' + c.id.slice(3, -6) : a.matches('.ab-aba') ? 'aba ' + a.id.slice(3, -4) : a.tagName; })()`);
    const caminho = [];
    for (let i = 0; i < 4; i++) { await j.tecla('F6'); caminho.push(await onde()); }
    assert.deepEqual(caminho, ['a', 'aba t1', 'terminal t1', 'a']);
    assert.equal(await comFoco(j), 't1');
  },
  async 'grade: F6 e Shift+F6 não passam por faixa (terminal, aba, terminal); da aba, o Tab passa por Recolher, Expandir e o X, e Enter no Recolher recolhe sem a CLI saber'(abre) {
    const j = await abre(comuns(3), { config: LIGADA });
    await j.clicar(TELA('t1'));
    await j.tecla('Tab', ['control']); // para a 2ª parte
    assert.equal(await comFoco(j), 't2');
    const onde = () => j.js(`(() => { const a = document.activeElement; return a.matches('.ab-botao') ? a.getAttribute('aria-label') : a.matches('.ab-aba') ? 'aba' : a.closest('.ct-corpo') ? 'terminal' : a.tagName; })()`);
    const caminho = [];
    for (const shift of [false, false, true, true]) { await j.tecla('F6', shift ? ['shift'] : []); caminho.push(await onde()); }
    assert.deepEqual(caminho, ['aba', 'terminal', 'aba', 'terminal']);
    await semFaixa(j);
    await j.tecla('F6');
    for (const nome of ['Recolher (Ctrl+Shift+M)', 'Expandir (Ctrl+Shift+Enter)', 'Fechar Terminal #2']) { await j.tecla('Tab'); assert.equal(await onde(), nome); }
    await j.tecla('Tab', ['shift']);
    await j.tecla('Tab', ['shift']);
    assert.equal(await onde(), 'Recolher (Ctrl+Shift+M)');
    await j.tecla('Enter');
    assert.deepEqual([await recolhidos(j), (await forma(j)).linhas.flat()], [['t2'], ['t1', 't3']], 'o terminal sai da grade');
    assert.deepEqual([await comFoco(j), await onde()], ['t1', 'aba'], 'pelo teclado na aba, o foco continua nas abas: na do usado mais recentemente que ficou');
    assert.deepEqual((await j.pedidos()).escrever, [], 'o Enter não chega à CLI');
    await semSobra(j);
  },

  async 'grade: com a grade desligada, o F6 vai do terminal à aba, e a aba não tem Recolher nem Expandir; o X, como sempre'(abre) {
    const j = await abre(comuns(2)); // sem a grade, à vista só o t2, o criado por último
    await j.clicar(TELA('t2'));
    const onde = () => j.js(`(() => { const a = document.activeElement; return a.matches('.ab-aba') ? 'aba' : a.closest('.ct-corpo') ? 'terminal' : a.tagName; })()`);
    const caminho = [];
    for (let i = 0; i < 3; i++) { await j.tecla('F6'); caminho.push(await onde()); }
    assert.deepEqual(caminho, ['aba', 'terminal', 'aba']);
    await longeDasAbas(j, 't2');
    assert.deepEqual([await botoes(j, 't1'), await botoes(j, 't2')], ['', '×']);
    await sobreAAba(j, 't1');
    assert.deepEqual([await botoes(j, 't1'), await botoes(j, 't2')], ['×', '×']);
    assert.equal(await j.js(`document.querySelectorAll('.ab-recolher:not([hidden]), .ab-expandir:not([hidden])').length`), 0);
    await semFaixa(j);
  },

  async 'grade: com 4 na tela, a aba selecionada tem —, □ e ×, e as outras só com o mouse; com 1 só na tela, nem — nem □'(abre) {
    const j = await abre(comuns(4), { config: LIGADA }); // 1280x800: cabem os 4, [2, 2]
    await j.clicar(TELA('t2'));
    await longeDasAbas(j, 't2');
    assert.deepEqual(await Promise.all(['t1', 't2', 't3', 't4'].map((id) => botoes(j, id))), ['', '— □ ×', '', '']);
    await sobreAAba(j, 't3');
    assert.deepEqual(await Promise.all(['t1', 't2', 't3', 't4'].map((id) => botoes(j, id))), ['', '— □ ×', '— □ ×', ''], 'com o mouse em cima');
    // Os nomes e as dicas trazem as teclas da tabela de atalhos; os desenhos não são lidos.
    assert.deepEqual(await j.js(`[...document.querySelectorAll(${JSON.stringify(`${aba('t2')} ~ .ab-botao`)})].map((b) => [b.tagName, b.getAttribute('aria-label'), b.title, b.querySelector('svg').getAttribute('aria-hidden'), b.parentElement === document.querySelector('${aba('t2')}').parentElement])`),
      [['BUTTON', 'Recolher (Ctrl+Shift+M)', 'Recolher (Ctrl+Shift+M)', 'true', true], ['BUTTON', 'Expandir (Ctrl+Shift+Enter)', 'Expandir (Ctrl+Shift+Enter)', 'true', true],
        ['BUTTON', 'Fechar Terminal #2', 'Fechar Terminal #2', 'true', true]]);
    // Do mesmo tamanho, de 32px, em fila, sem passar da aba; o nome não fica embaixo deles.
    const [b, nome] = [await j.js(`[...document.querySelectorAll(${JSON.stringify(`${aba('t2')} ~ .ab-botao`)})].map((e) => { const r = e.getBoundingClientRect(); const i = e.querySelector('svg').getBoundingClientRect(); return [r.left, r.right, r.width, r.height, i.width, i.height]; })`),
      await j.caixa(`${aba('t2')} .ab-nome`)];
    const item = await j.caixa(`.ab-item:has(> ${aba('t2')})`);
    assert.ok(b.every(([, , l, a, il, ia]) => l >= 32 && a >= 32 && il === b[0][4] && ia === b[0][5]), JSON.stringify(b));
    assert.ok(b[0][1] <= b[1][0] && b[1][1] <= b[2][0] && b[2][1] <= item.direita && nome.direita <= b[0][0], JSON.stringify([b, nome, item]));
    // Recolher até sobrar 1 na tela: nem — nem □, só o × de sempre.
    await recolherPelaAba(j, 't4');
    await recolherPelaAba(j, 't3');
    await recolherPelaAba(j, 't1');
    await longeDasAbas(j, 't2');
    assert.deepEqual([(await forma(j)).linhas, await botoes(j, 't2')], [[['t2']], '×']);
    assert.equal(await j.js(`document.querySelectorAll('.ab-recolher:not([hidden]), .ab-expandir:not([hidden])').length`), 0);
    await semFaixa(j);
  },

  async 'grade: Recolher pela aba tira o terminal da grade; a aba diz "recolhido" (no texto e no nome) e o foco vai para o usado mais recentemente que ficou'(abre) {
    const j = await abre(comuns(4), { ...GRANDE, config: LIGADA });
    await j.clicar(TELA('t2'));
    await j.clicar(TELA('t3'));
    const medir = await contador(j);
    await recolherPelaAba(j, 't3');
    assert.deepEqual([await forma(j), await comFoco(j), await teclado(j)], [{ linhas: [['t1', 't2'], ['t4']], tortas: [] }, 't2', 't2']);
    assert.deepEqual([await recolhidos(j), await j.rotulo('t3'), await j.js(`(() => { const r = document.querySelector('#ct-t3-aba .ab-recolhido'); return [r.textContent, r.title, !!r.querySelector('svg'), r.compareDocumentPosition(document.querySelector('#ct-t3-aba ~ .ab-x')) & 4 ? 'antes do X' : 'depois do X']; })()`)],
      [['t3'], 'Terminal #3, recolhido', ['', 'Recolhido: clique para mostrar', true, 'antes do X']]);
    assert.deepEqual(await medir(), ['t4'], 'o recolhido guarda o tamanho; pede quem mudou de forma');
    // Recolher um que não tem o foco: a aba ativa e o foco ficam onde estavam (o clique no botão não ativa a aba dele).
    await recolherPelaAba(j, 't4');
    assert.deepEqual([await forma(j), await comFoco(j), await teclado(j), await recolhidos(j)],
      [{ linhas: [['t1', 't2']], tortas: [] }, 't2', 't2', ['t3', 't4']]);
    assert.deepEqual(await medir(), ['t1', 't2']);
    assert.deepEqual((await j.pedidos()).escrever, []);
    conferirTamanhos(await tamanhos(j, ['t1', 't2']), 'depois de recolher');
    await semSobra(j);
  },

  async 'grade: clicar em Recolher ou Expandir de outra aba não muda a aba ativa nem tira o foco do terminal; o Expandir da própria aba deixa o foco no terminal'(abre) {
    const j = await abre(comuns(4), { config: LIGADA }); // 1280x800: [2, 2]
    await j.clicar(TELA('t1'));
    await recolherPelaAba(j, 't3');
    assert.deepEqual([await comFoco(j), await teclado(j), await recolhidos(j)], ['t1', 't1', ['t3']]);
    await expandirPelaAba(j, 't1');
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j)], [[['t1']], 't1', 't1'], 'o foco nunca saiu do terminal');
    await j.tecla('a');
    assert.deepEqual((await j.pedidos()).escrever, [['t1', 'a']]);
  },

  async 'grade: a aba, Ctrl+Tab e Ctrl+Shift+Tab trazem o recolhido de volta, com o foco, no lugar do usado há mais tempo'(abre) {
    const j = await abre(comuns(7), { ...GRANDE, config: LIGADA });
    const ver = async () => [(await forma(j)).linhas, await recolhidos(j), await comFoco(j), await teclado(j)];
    await j.clicar(TELA('t7'));
    await recolherPelaAba(j, 't2');
    // 7 terminais, 1 recolhido: os outros 6 cabem (o t6, que estava só na aba, entra sem a marca)
    assert.deepEqual(await ver(), [[['t1', 't3', 't4'], ['t5', 't6', 't7']], ['t2'], 't7', 't7']);
    await j.clicar(aba('t2'));
    assert.deepEqual(await ver(), [[['t1', 't2', 't3'], ['t4', 't5', 't7']], [], 't2', 't2'], 'a aba: sai o t6, usado há mais tempo');
    await recolherPelaAba(j, 't3');
    assert.deepEqual((await forma(j)).linhas, [['t1', 't2', 't4'], ['t5', 't6', 't7']]);
    await j.tecla('Tab', ['control']); // do t2 para o t3
    assert.deepEqual(await ver(), [[['t1', 't2', 't3'], ['t4', 't5', 't7']], [], 't3', 't3'], 'Ctrl+Tab');
    await recolherPelaAba(j, 't2');
    await j.tecla('Tab', ['control', 'shift']); // do t3 para o t2
    assert.deepEqual(await ver(), [[['t1', 't2', 't3'], ['t4', 't5', 't7']], [], 't2', 't2'], 'Ctrl+Shift+Tab');
    assert.deepEqual((await j.pedidos()).escrever, []);
  },

  async 'grade: os recolhidos não contam no limite de 6; quem fica de fora por falta de lugar não tem a marca'(abre) {
    const j = await abre(comuns(8), { ...GRANDE, config: LIGADA });
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j), await j.rotulo('t6')], [[['t1', 't2', 't3'], ['t4', 't5', 't8']], [], 'Terminal #6']);
    await recolherPelaAba(j, 't1'); // 7 sem marca: cabem 6, e o t7 continua de fora
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j)], [[['t2', 't3', 't4'], ['t5', 't6', 't8']], ['t1']]);
    await recolherPelaAba(j, 't2'); // 6 sem marca: todos à vista
    assert.deepEqual([await forma(j), await recolhidos(j)], [{ linhas: [['t3', 't4', 't5'], ['t6', 't7', 't8']], tortas: [] }, ['t1', 't2']]);
  },

  async 'grade: pelo teclado, Enter no Expandir da aba expande e o foco fica no botão, que vira Restaurar a divisão; Enter de novo restaura; nada chega ao terminal'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'comum')], { config: LIGADA });
    await j.clicar(TELA('t1'));
    await j.focar(aba('t1'));
    await j.tecla('Tab');
    await j.tecla('Tab');
    assert.equal(await j.foco(), 'Expandir (Ctrl+Shift+Enter)');
    await j.tecla('Enter');
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await j.foco(), await botoes(j, 't1')],
      [[['t1']], 't1', 'Restaurar a divisão (Ctrl+Shift+Enter)', '❐ ×']);
    await j.tecla('Enter');
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await j.foco(), await botoes(j, 't1')],
      [[['t1', 't2']], 't1', 'Expandir (Ctrl+Shift+Enter)', '— □ ×']);
    assert.deepEqual((await j.pedidos()).escrever, [], 'o Enter que apertou o botão não chega ao terminal');
    conferirTamanhos(await tamanhos(j, ['t1', 't2']), 'depois de restaurar');
  },

  async 'grade: com 1 só terminal na tela, sem borda e ele ocupa a área toda; recolher até sobrar 1 tira as bordas e ele fica do tamanho de quem está sozinho desde o começo; mostrar outro as devolve'(abre) {
    // O tamanho de um terminal que está sozinho desde o começo: o que o que sobrou tem de ter, sem uma coluna ou linha a menos.
    const ref = await abre(comuns(1), { config: LIGADA });
    assert.deepEqual([await bordasAVista(ref), await bordas(ref)], [0, { t1: 'sem' }], 'um só: sem borda desde o começo');
    await ref.assentar(); await esperar(250); await ref.assentar();
    const sozinho = await ultimoTamanho(ref, 't1');
    conferirTamanhos(await tamanhos(ref, ['t1']), 'sozinho');
    ref.fechar();
    const j = await abre(comuns(3), { config: LIGADA }); // 1280x800: [2, 1]
    assert.equal(await bordasAVista(j), 3);
    await recolherPelaAba(j, 't3');
    assert.equal(await bordasAVista(j), 2, 'dois na tela: as bordas ficam');
    await j.assentar(); await esperar(250); await j.assentar(); // os dois que ficaram já se ajustaram
    const medir = await contador(j);
    await recolherPelaAba(j, 't2');
    assert.deepEqual([(await forma(j)).linhas, await bordasAVista(j), await recolhidos(j)], [[['t1']], 0, ['t2', 't3']]);
    const [corpo, linha] = [await j.caixa('#ct-t1-corpo'), await j.caixa('#ct-t1-corpo .ct-linha')];
    assert.ok(Math.abs(corpo.altura - linha.altura) <= 1 && Math.abs(corpo.y - linha.y) <= 1, `o xterm ocupa a altura toda: ${JSON.stringify([corpo, linha])}`);
    assert.deepEqual(await medir(), ['t1'], 'sozinho na tela, o que sobrou se ajusta uma vez');
    assert.equal(await ultimoTamanho(j, 't1'), sozinho, 'o mesmo tamanho de quem está sozinho desde o começo');
    conferirTamanhos(await tamanhos(j, ['t1']), 'o que sobrou');
    // O F6: terminal, aba, terminal.
    await j.clicar(TELA('t1'));
    const onde = () => j.js(`(() => { const a = document.activeElement; return a.matches('.ab-aba') ? 'aba' : a.closest('.ct-corpo') ? 'terminal' : a.tagName; })()`);
    const caminho = [];
    for (let i = 0; i < 3; i++) { await j.tecla('F6'); caminho.push(await onde()); }
    assert.deepEqual(caminho, ['aba', 'terminal', 'aba']);
    // Mostrar outro: as bordas voltam, e o terminal se ajusta de novo.
    await j.clicar(aba('t2'));
    assert.deepEqual([(await forma(j)).linhas, await bordasAVista(j), await recolhidos(j)], [[['t1', 't2']], 2, ['t3']]);
    await j.assentar(); await esperar(250); await j.assentar();
    assert.notEqual(await ultimoTamanho(j, 't1'), sozinho, 'com a metade da largura, outro tamanho');
    conferirTamanhos(await tamanhos(j, ['t1', 't2']), 'dois de novo');
    await semSobra(j);
    await semFaixa(j);
  },

  async 'grade: a aba recolhida só tem o traço no fim, apagado e com o desenho do Recolher, sem a palavra e sem — nem □, com a dica; clicar nela traz o terminal de volta'(abre) {
    const j = await abre(comuns(3), { config: LIGADA });
    await recolherPelaAba(j, 't3');
    assert.deepEqual(await j.js(`(() => { const a = document.querySelector('#ct-t3-aba'); const r = a.querySelector('.ab-recolhido');
      return [a.textContent.includes('recolhido'), r.hidden, r.title, a.getAttribute('aria-label'), r === a.lastElementChild, document.querySelector('#ct-t1-aba .ab-recolhido').hidden]; })()`),
    [false, false, 'Recolhido: clique para mostrar', 'Terminal #3, recolhido', true, true]);
    // O traço é o mesmo desenho do Recolher, na cor apagada (a secundária).
    assert.deepEqual(await j.js(`(() => { const r = document.querySelector('#ct-t3-aba .ab-recolhido'); const s = document.createElement('i'); s.style.color = 'var(--suave)'; document.body.append(s);
      const suave = getComputedStyle(s).color; s.remove();
      return [r.querySelector('path').getAttribute('d') === document.querySelector('.ab-recolher path').getAttribute('d'), getComputedStyle(r).color === suave]; })()`), [true, true]);
    // Longe do mouse, nenhum botão; com o mouse em cima, só o × de sempre (o Recolher e o Expandir não aparecem nela).
    await longeDasAbas(j, 't1');
    assert.equal(await botoes(j, 't3'), '');
    await sobreAAba(j, 't3');
    assert.equal(await botoes(j, 't3'), '×');
    await longeDasAbas(j, 't1');
    // Na tela, o traço está na ponta direita da aba (e não colado no nome).
    const [ab, ic, nome] = [await j.caixa('#ct-t3-aba'), await j.caixa('#ct-t3-aba .ab-recolhido svg'), await j.caixa('#ct-t3-aba .ab-nome')];
    assert.ok(ab.x + ab.largura - (ic.x + ic.largura) <= 30 && ic.x - (nome.x + nome.largura) > 40, JSON.stringify([ab, ic, nome]));
    await j.clicar(aba('t3'));
    assert.deepEqual([await recolhidos(j), (await forma(j)).linhas.flat().includes('t3')], [[], true]);
  },

  async 'grade: fechar o único terminal à vista, com os outros recolhidos, traz o recolhido usado por último, ativo, sem borda e sem área vazia; os outros continuam recolhidos'(abre) {
    const j = await abre(comuns(4), { config: LIGADA }); // 1280x800: cabem os 4, [2, 2]
    await j.clicar(aba('t2'));
    await j.clicar(aba('t4'));
    await j.clicar(aba('t3'));
    await j.clicar(aba('t1')); // ordem de uso: t1, t3, t4, t2: o usado por último não é o primeiro recolhido (t2) nem o vizinho de aba do t1 (t2)
    await recolherPelaAba(j, 't4');
    await recolherPelaAba(j, 't3');
    await recolherPelaAba(j, 't2');
    assert.deepEqual([(await forma(j)).linhas, await bordasAVista(j), await recolhidos(j)], [[['t1']], 0, ['t2', 't3', 't4']]);
    await fecharOUnico(j, 't1');
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j), await bordasAVista(j)], [[['t3']], ['t2', 't4'], 0]);
    const [corpo, pilha] = [await j.caixa('#ct-t3-corpo'), await j.caixa(`${LADO(0)} .tt-pilha`)];
    assert.equal(await j.js("document.querySelector('#ct-t3-corpo').checkVisibility()"), true, 'o terminal que voltou está à vista');
    assert.ok(['x', 'y', 'largura', 'altura'].every((c) => Math.abs(corpo[c] - pilha[c]) <= 1), JSON.stringify([corpo, pilha]));
    assert.equal(await teclado(j), 't3', 'o foco de teclado vai para o terminal que voltou');
    assert.equal((await j.abas()).length, 3);
  },

  async 'grade: Expandir faz o terminal ocupar a área inteira, com o foco; os outros ficam escondidos, sem a marca e sem mudar de tamanho; Restaurar devolve a grade'(abre) {
    const j = await abre(comuns(4), { ...GRANDE, config: LIGADA });
    await j.clicar(TELA('t1'));
    const medir = await contador(j);
    await medir();
    const nomeDoBotao = (id) => j.js(`document.querySelector('${EXPANDIR(id)}').getAttribute('aria-label')`);
    await expandirPelaAba(j, 't2');
    await longeDasAbas(j, 't2');
    // Na aba do expandido, o ❐ e o ×, sem o —; nas outras, nenhum (com o mouse, só o ×).
    assert.deepEqual([await bordasAVista(j), await Promise.all(['t1', 't2', 't3', 't4'].map((id) => botoes(j, id))), await nomeDoBotao('t2'), await j.dica(EXPANDIR('t2'))],
      [0, ['', '❐ ×', '', ''], 'Restaurar a divisão (Ctrl+Shift+Enter)', 'Restaurar a divisão (Ctrl+Shift+Enter)'], 'expandido: sem borda, e o Restaurar na aba');
    const [parte, pilha] = [await j.caixa('#ct-t2-corpo'), await j.caixa(`${LADO(0)} .tt-pilha`)];
    assert.ok(['x', 'y', 'largura', 'altura'].every((k) => Math.abs(parte[k] - pilha[k]) <= 1), JSON.stringify([parte, pilha]));
    assert.deepEqual([await forma(j), await comFoco(j), await teclado(j), await recolhidos(j)],
      [{ linhas: [['t2']], tortas: [] }, 't2', 't2', []]);
    assert.equal(await j.js(`['t1', 't3', 't4'].every((id) => { const c = document.getElementById('ct-' + id + '-corpo');
      return c.inert && !c.checkVisibility({ visibilityProperty: true }); })`), true, 'os outros: escondidos e inertes, ainda no layout');
    assert.deepEqual(await medir(), ['t2'], 'só o expandido muda de tamanho');
    conferirTamanhos(await tamanhos(j, ['t2']), 'expandido');
    // O ❐ da aba restaura.
    await expandirPelaAba(j, 't2');
    await longeDasAbas(j, 't2');
    assert.deepEqual([await bordas(j), await botoes(j, 't2'), await nomeDoBotao('t2')],
      [{ t1: 'comum 1px', t2: 'acento 1px', t3: 'comum 1px', t4: 'comum 1px' }, '— □ ×', 'Expandir (Ctrl+Shift+Enter)']);
    assert.deepEqual([await forma(j), await comFoco(j), await teclado(j)],
      [{ linhas: [['t1', 't2'], ['t3', 't4']], tortas: [] }, 't2', 't2']);
    assert.deepEqual(await medir(), ['t2'], 'ele volta ao tamanho da parte; os outros nem se mexeram');
    conferirTamanhos(await tamanhos(j, ['t1', 't2', 't3', 't4']), 'restaurado');
    assert.deepEqual((await j.pedidos()).escrever, []);
    await semSobra(j);
    await semFaixa(j);
  },

  async 'grade: com um expandido, a aba de outro terminal troca o expandido; com a aba de arquivo à vista, o ❐ continua na aba e traz a grade de volta; fechar o expandido devolve a grade'(abre) {
    const arquivos = { 1: { git: false, escondidas: {}, arquivos: { 'leia.md': { texto: 'oi\r\n' } } } };
    const j = await abre(comuns(3), { ...GRANDE, config: LIGADA, arquivos });
    await j.clicar(TELA('t1'));
    await expandirPelaAba(j, 't2');
    await j.clicar(aba('t3'));
    await longeDasAbas(j, 't3');
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j), await botoes(j, 't3'), await botoes(j, 't2')],
      [[['t3']], 't3', 't3', '❐ ×', '']);
    await j.clicar('.tt-arquivos');
    await j.ate(`!!document.querySelector('.aq-item[data-caminho="leia.md"]')`, 'a árvore');
    await j.clicar('.aq-item[data-caminho="leia.md"]');
    await j.ate(`!!document.querySelector('.aq-vista:not([hidden])')`, 'o arquivo');
    await j.assentar();
    // O arquivo esconde o expandido; a aba dele fica com o ❐ à vista (e sem o ×, que é da aba à vista ou do mouse).
    assert.deepEqual([(await forma(j)).linhas, await botoes(j, 't3')], [[], '❐'], 'o arquivo esconde o expandido');
    await j.clicar(aba('t3'));
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j)], [[['t3']], 't3', 't3'], 'a aba do terminal o traz de volta');
    // De novo o arquivo; o ❐ da aba do expandido restaura a divisão e traz a grade para a frente dele.
    await j.clicar('.ab-item-arquivo .ab-aba');
    await j.ate(`!!document.querySelector('.aq-vista:not([hidden])')`, 'o arquivo de novo');
    await j.assentar();
    await expandirPelaAba(j, 't3');
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas.flat().sort(), await comFoco(j), await teclado(j)], [['t1', 't2', 't3'], 't3', 't3']);
    await expandirPelaAba(j, 't3');
    // Fechar o expandido: a grade volta, com o foco no usado mais recentemente que ficou (o t2).
    await j.estado('t3', 'encerrado');
    await j.clicar(X('t3'));
    await j.ate(`!document.getElementById('ct-t3-corpo')`, 'fechou');
    await j.assentar();
    await longeDasAbas(j, 't2');
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j), await botoes(j, 't2')],
      [[['t1', 't2']], 't2', 't2', '— □ ×']);
  },

  async 'grade: Ctrl+Shift+Enter expande e restaura o terminal com o foco, e a dica do Expandir diz a tecla (também a trocada); sem a grade, a tecla chega ao terminal'(abre) {
    let j = await abre(comuns(3), { config: LIGADA }); // 1280x800: [2, 1]
    await j.clicar(TELA('t2'));
    assert.equal(await j.dica(EXPANDIR('t2')), 'Expandir (Ctrl+Shift+Enter)');
    await j.tecla('Enter', ['control', 'shift']);
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j), await j.dica(EXPANDIR('t2'))],
      [[['t2']], 't2', 't2', 'Restaurar a divisão (Ctrl+Shift+Enter)']);
    await j.tecla('Enter', ['control', 'shift']);
    assert.deepEqual([(await forma(j)).linhas, await comFoco(j), await teclado(j)], [[['t1', 't2'], ['t3']], 't2', 't2']);
    assert.deepEqual((await j.pedidos()).escrever, [], 'a tecla não chega ao terminal');
    j.fechar();
    // Trocada na tela Atalhos: a dica diz a tecla nova, e é ela que expande.
    j = await abre(comuns(3), { config: { ...LIGADA, atalhos: { 'terminal.expandir': 'F8', 'terminal.recolher': 'F9' } } });
    await j.clicar(TELA('t2'));
    assert.deepEqual([await j.dica(EXPANDIR('t2')), await j.dica(RECOLHER('t2'))], ['Expandir (F8)', 'Recolher (F9)']);
    await j.tecla('F8');
    assert.deepEqual((await forma(j)).linhas, [['t2']]);
    assert.equal(await j.dica(EXPANDIR('t2')), 'Restaurar a divisão (F8)');
    j.fechar();
    // Sem a grade, a tecla é da CLI, como hoje.
    j = await abre(comuns(2));
    await j.clicar(TELA('t2'));
    await j.tecla('Enter', ['control', 'shift']);
    assert.deepEqual((await j.pedidos()).escrever, [['t2', '\r']]);
  },

  async 'grade: Ctrl+Shift+M recolhe o terminal com o foco, com 2 ou mais na tela; com 1 só, expandido ou sem a grade, não faz nada; nada chega ao terminal'(abre) {
    let j = await abre(comuns(3), { config: LIGADA }); // 1280x800: [2, 1]
    await j.clicar(TELA('t2'));
    const medir = await contador(j);
    await j.tecla('M', ['control', 'shift']);
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j), await comFoco(j), await teclado(j)], [[['t1', 't3']], ['t2'], 't3', 't3'],
      'o foco vai para o usado mais recentemente que ficou');
    assert.deepEqual(await medir(), ['t1', 't3'], 'o recolhido guarda o tamanho');
    await j.tecla('M', ['control', 'shift']);
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j), await comFoco(j), await teclado(j)], [[['t1']], ['t2', 't3'], 't1', 't1']);
    await j.tecla('M', ['control', 'shift']); // 1 só na tela: nada
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j), await teclado(j)], [[['t1']], ['t2', 't3'], 't1']);
    await j.clicar(aba('t2'));
    await j.tecla('Enter', ['control', 'shift']); // expandido: nada
    await j.tecla('M', ['control', 'shift']);
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j), await teclado(j)], [[['t2']], ['t3'], 't2']);
    assert.deepEqual((await j.pedidos()).escrever, [], 'a tecla não chega ao terminal');
    conferirTamanhos(await tamanhos(j, ['t2']), 'expandido');
    j.fechar();
    // Sem a grade, a tecla não faz nada no app, e a CLI não recebe nada (o xterm não manda Ctrl+Shift+letra).
    j = await abre(comuns(2));
    await j.clicar(TELA('t2'));
    await j.tecla('M', ['control', 'shift']);
    assert.deepEqual([await j.vista(), await j.abas(), (await j.pedidos()).escrever], ['t2', ['Terminal #1', 'Terminal #2'], []]);
  },

  async 'grade: recolher e expandir: desligar a grade desfaz os dois; ligar de novo começa pela grade inteira, com o foco onde estava'(abre) {
    const j = await abre(comuns(4), { ...GRANDE, config: LIGADA });
    await j.clicar(TELA('t1'));
    await recolherPelaAba(j, 't3');
    await expandirPelaAba(j, 't2');
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j)], [[['t2']], ['t3']]);
    const trocar = async () => {
      await j.configuracoes('parametros');
      await j.js(`document.getElementById('cf-grade').scrollIntoView({ block: 'center' })`);
      await j.clicar('label:has(#cf-grade)');
      await j.clicar('[data-foco="nav-terminais"]');
      await j.assentar();
    };
    await trocar(); // desligada
    assert.deepEqual([await j.vista(), await recolhidos(j), await j.rotulo('t3')], ['t2', [], 'Terminal #3']);
    assert.equal(await j.js(`document.querySelectorAll('.ab-recolher:not([hidden]), .ab-expandir:not([hidden]), .ab-item[data-botoes]').length`), 0, 'sem a grade, só o ×');
    assert.equal(await bordasAVista(j), 0, 'nem borda');
    await semFaixa(j);
    await trocar(); // ligada de novo
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j), await comFoco(j)], [[['t1', 't2'], ['t3', 't4']], [], 't2']);
  },

  async 'grade: recolher e expandir: reabrir o app não guarda nenhum dos dois; a grade volta inteira, com o foco no terminal ativo'(abre) {
    const j = await abre(comuns(3), { ...GRANDE, lembrar: true });
    await j.configuracoes('parametros');
    await j.js(`document.getElementById('cf-grade').scrollIntoView({ block: 'center' })`);
    await j.clicar('label:has(#cf-grade)');
    await j.clicar('[data-foco="nav-terminais"]');
    await j.assentar();
    await j.clicar(TELA('t2'));
    await j.ate(`window.falso.pedidos().salvar.some(([k, v]) => k === 'terminais.ativo' && v === 't2')`, 't2 gravado como ativo');
    await recolherPelaAba(j, 't1');
    await expandirPelaAba(j, 't2');
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j)], [[['t2']], ['t1']]);
    const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
    j.pagina.reload();
    await pronta;
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 3 && !document.querySelector('.tt-rodape').textContent.includes('Carregando')`, 'de volta');
    await j.assentar();
    assert.deepEqual([(await forma(j)).linhas, await recolhidos(j), await comFoco(j)], [[['t1', 't2'], ['t3']], [], 't2']);
  },

  async 'grade: recolher e expandir: dois projetos lado a lado, cada um com os seus recolhidos, o seu expandido e o seu Restaurar na aba'(abre) {
    const j = await abre([...comuns(3), ...[4, 5, 6].map(doOutro)], { ...GRANDE, projetos, config: LADOS, xterms: 6 });
    const formas = async () => [(await forma(j, LADO(0))).linhas, (await forma(j, LADO(1))).linhas];
    const marcados = async () => [await recolhidos(j, LADO(0)), await recolhidos(j, LADO(1))];
    assert.deepEqual(await formas(), [[['t1', 't2'], ['t3']], [['t4', 't5'], ['t6']]]);
    await recolherPelaAba(j, 't1');
    await expandirPelaAba(j, 't5');
    await longeDasAbas(j, 't5');
    assert.deepEqual([await formas(), await marcados()], [[[['t2', 't3']], [['t5']]], [['t1'], []]]);
    assert.deepEqual([await bordasAVista(j, LADO(0)), await bordasAVista(j, LADO(1))], [2, 0]);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.ab-item[data-botoes="expandido"] > .ab-aba')].map((a) => a.id.slice(3, -4))`), ['t5'], 'só um Restaurar, na aba do t5');
    assert.equal(await botoes(j, 't5'), '❐ ×');
    await expandirPelaAba(j, 't5');
    assert.deepEqual([await formas(), await marcados()], [[[['t2', 't3']], [['t4', 't5'], ['t6']]], [['t1'], []]]);
    assert.deepEqual([await bordasAVista(j, LADO(0)), await bordasAVista(j, LADO(1))], [2, 3]);
    conferirTamanhos(await tamanhos(j, ['t4', 't5', 't6']), 'restaurado'); // e espera o t5 voltar ao tamanho da parte
    // A borda de acento: a da parte com o foco do lado em uso; o outro lado guarda a dele.
    assert.deepEqual([await bordas(j, LADO(1)), Object.values(await bordas(j, LADO(0))).filter((b) => b.startsWith('acento')).length],
      [{ t4: 'comum 1px', t5: 'acento 1px', t6: 'comum 1px' }, 1]);
    await semFaixa(j);
  },

  async 'grade: os botões da aba e o traço do recolhido com 3:1 sobre o fundo nos 13 temas, e alvos de 32px; a borda de acento com 3:1 sobre o terminal'(abre) {
    /** Os desenhos (sem texto) à vista que ficam abaixo de 3:1 sobre o fundo de trás deles. */
    const fracos = (j, seletor) => j.js(`(() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
      const cor = (c, sobre) => { g.clearRect(0, 0, 1, 1); if (sobre) { g.fillStyle = 'rgb(' + sobre.join() + ')'; g.fillRect(0, 0, 1, 1); } g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; };
      const fundo = (e) => { const pilha = []; for (let p = e; p; p = p.parentElement) pilha.unshift(getComputedStyle(p).backgroundColor); return pilha.reduce((s, c) => cor(c, s).slice(0, 3), [255, 255, 255]); };
      const lum = (c) => { const [r, v, b] = c.map((x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * v + .0722 * b; };
      const razao = (c, f) => { const [a, b] = [lum(cor(c, f).slice(0, 3)), lum(f)].sort((x, y) => y - x); return (a + .05) / (b + .05); };
      const fracos = [];
      for (const e of document.querySelectorAll(${JSON.stringify(seletor)})) {
        if (!e.checkVisibility({ visibilityProperty: true })) continue;
        const icone = e.querySelector('svg') ?? e;
        // O botão fica por cima da aba, que é irmã dele: o fundo de trás é o dela.
        const atras = e.matches('.ab-botao') ? e.parentElement.querySelector(':scope > .ab-aba') : icone;
        const r = razao(getComputedStyle(icone).color, fundo(atras));
        if (r < 3) fracos.push(e.className + ' ' + r.toFixed(2));
      }
      return fracos;
    })()`);
    for (const tema of TEMAS) {
      const j = await abre([term(1, 'claude'), term(2, 'comum'), term(3, 'codex')], { tema, config: LIGADA }); // 1280x800: [2, 1]
      await j.clicar(TELA('t1'));
      await recolherPelaAba(j, 't3');
      await longeDasAbas(j, 't1');
      assert.deepEqual([await comFoco(j), await recolhidos(j)], ['t1', ['t3']]);
      assert.deepEqual(await fracos(j, '.ab-botao, .ab-recolhido'), [], `${tema}: os botões da aba à vista e o traço do recolhido`);
      await sobreAAba(j, 't2');
      assert.deepEqual(await fracos(j, '.ab-botao'), [], `${tema}: os botões de outra aba, com o mouse`);
      for (const sel of [RECOLHER('t2'), EXPANDIR('t2'), X('t2')]) { const b = await j.caixa(sel); assert.ok(b.largura >= 32 && b.altura >= 32, `${tema}: ${sel}`); }
      // A borda de acento sobre o fundo do terminal, ao lado dela.
      assert.ok(await j.js(`(() => {
        const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
        const rgb = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        const lum = (c) => { const [r, v, b] = c.map((x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * v + .0722 * b; };
        const c = document.getElementById('ct-t1-corpo');
        const [a, b] = [lum(rgb(getComputedStyle(c, '::after').borderTopColor)), lum(rgb(getComputedStyle(c.querySelector('.ct-xterm-caixa')).backgroundColor))].sort((x, y) => y - x);
        return (a + .05) / (b + .05) >= 3;
      })()`), `${tema}: a borda de acento`);
      await expandirPelaAba(j, 't1');
      await longeDasAbas(j, 't1');
      assert.deepEqual(await fracos(j, '.ab-botao'), [], `${tema}: Restaurar a divisão`);
      const r = await j.caixa(EXPANDIR('t1'));
      assert.ok(r.largura >= 32 && r.altura >= 32, `${tema}: o Restaurar da aba ${r.largura}x${r.altura}`);
      j.fechar();
    }
  },
};

// Fotos para conferir a olho com o desenho (.superpowers/documentos/desenho/terminais.png): TELA_FOTOS=<pasta>, TELA_SO="grade: fotos".
if (process.env.TELA_FOTOS) {
  Object.assign(cenarios, {
    async 'grade: fotos das abas com os botões (4 na tela, expandido, recolhido e 1 só), em Grafite e em Claro'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const um = await abre([term(1, 'claude', { nome: 'Corrigir login' })], { ...GRANDE, tema, config: LIGADA });
        await longeDasAbas(um, 't1');
        assert.deepEqual([await bordasAVista(um), await botoes(um, 't1')], [0, '×']);
        await um.foto(`abas-um-${tema}`);
        um.fechar();
        const j = await abre([term(1, 'claude', { nome: 'Corrigir login' }), term(2, 'codex'), term(3, 'claude', { estado: 'ocupado' }), term(4, 'comum')],
          { ...GRANDE, tema, config: LIGADA });
        await j.clicar(TELA('t2'));
        assert.deepEqual([(await forma(j)).linhas, await botoes(j, 't2'), (await bordas(j)).t2], [[['t1', 't2'], ['t3', 't4']], '— □ ×', 'acento 1px']);
        await j.foto(`abas-quatro-${tema}`);
        await recolherPelaAba(j, 't4');
        await longeDasAbas(j, 't2');
        assert.deepEqual([(await forma(j)).linhas, await recolhidos(j), await botoes(j, 't4')], [[['t1', 't2'], ['t3']], ['t4'], '']);
        await j.foto(`abas-recolhido-${tema}`);
        await expandirPelaAba(j, 't2');
        await longeDasAbas(j, 't2');
        assert.deepEqual([(await forma(j)).linhas, await botoes(j, 't2')], [[['t2']], '❐ ×']);
        await j.foto(`abas-expandido-${tema}`);
        j.fechar();
      }
    },
  });
}

module.exports = cenarios;
