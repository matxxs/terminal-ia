// Testes das telas de projeto guardadas: trocar de pasta, ir a outra tela do app e voltar não refazem a tela do projeto nem
// reproduzem a saída de novo; a tela fora da vista fica montada, escondida e parada; a reprodução vai em pedaços. Quem roda é
// janela.cjs. Nenhuma tecla de copiar, recortar ou colar.
const assert = require('node:assert/strict');
const { escrever, esperar, primeiroQuadro, projeto, term } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro'), projeto(3, 'terceiro')];
const de = (projetoId) => (n, tipo, o = {}) => term(n, tipo, { projetoId, ...o });
const [p1, p2, p3] = [de(1), de(2), de(3)];
/** exemplo com dois terminais; outro com quatro (os que reproduzem muito); terceiro com um. */
const todos = () => [p1(1, 'claude'), p1(2, 'codex'), p2(3, 'claude'), p2(4, 'codex'), p2(5, 'claude'), p2(6, 'comum'), p3(7, 'codex')];
const DE_OUTRO = ['t3', 't4', 't5', 't6'];
const ligada = (ids, emUso = 0) => ({ 'projetos.ladoALado': true, 'projetos.lados': { ids, proporcao: 0.5, emUso } });
const estadoGit = { repositorio: true, ramo: 'main', servidor: 'origin/main', temRemoto: true, remotos: ['origin'], puxar: 0, enviar: 0, mudancas: [], cortado: false, recusados: 0, juncao: null };
const ARQS = { git: true, escondidas: {}, arquivos: { 'README.md': { texto: '# outro\n', marca: 'M', trechos: [] } } };

/**
 * A saída guardada de cada terminal, como a de uma CLI de tela cheia: `n` caracteres com cor, negrito, cursor posto e linha
 * apagada; no fim, a tela limpa e a marca `FIM <id>` na primeira linha. Gerada na página: grande demais para a linha de comando.
 */
const reproducoes = (j, ids, n) => j.js(`(() => {
  const gerar = (id) => { const partes = []; let tam = 0;
    for (let i = 0; tam < ${n}; i++) {
      const pergunta = i === 100 ? '\\x1b[6n' : ''; // a posição do cursor, que a CLI perguntou e já teve resposta
      const l = pergunta + '\\x1b[' + ((i % 40) + 1) + ';1H\\x1b[38;5;' + (i % 256) + 'm' + '─'.repeat(12) + ' linha ' + i + ' \\x1b[1mnegrito\\x1b[22m \\x1b[48;5;' + ((i * 7) % 256) + 'mfundo\\x1b[0m\\x1b[K\\r\\n';
      partes.push(l); tam += l.length;
    }
    return partes.join('') + '\\x1b[0m\\x1b[2J\\x1b[HFIM ' + id + '\\r\\n';
  };
  for (const id of ${JSON.stringify(ids)}) window.falso.reproducao(id, gerar(id));
  return 0;
})()`);

/** O que os testes perguntam à tela sobre as telas de projeto. */
function tl(j) {
  const nome = `(s) => s.querySelector('h1').textContent.slice('Terminais de '.length)`;
  return {
    /** Cada tela de projeto na área, na ordem do DOM: o nome e, fora da vista, "guardada" (montada, invisível e inerte). */
    telas: () => j.js(`[...document.querySelectorAll('#principal > section.tt')].map((s) => (${nome})(s)
      + (s.classList.contains('tt-guardada') ? (s.inert && !s.checkVisibility({ visibilityProperty: true }) ? ' guardada' : ' guardada à vista?!') : ''))`),
    /** A tela que aparece (uma, com a opção de lado a lado desligada). */
    aVista: () => j.js(`[...document.querySelectorAll('#principal > section.tt')].filter((s) => s.checkVisibility({ visibilityProperty: true })).map(${nome})`),
    async pronto(nomeProjeto, xterms) {
      const s = `[...document.querySelectorAll('#principal > section.tt')].find((s) => s.checkVisibility({ visibilityProperty: true }) && (${nome})(s) === '${nomeProjeto}')`;
      await j.ate(`(() => { const s = ${s}; return !!s && s.querySelectorAll('.xterm-screen').length === ${xterms} && !s.querySelector('.tt-rodape').textContent.includes('Carregando') && !s.querySelector('[aria-busy="true"]'); })()`, `${nomeProjeto} à vista e pronto`);
      await j.assentar();
    },
    /** Guarda os elementos dos terminais: `mesmos` diz quais foram recriados (ou saíram). */
    marcar: () => j.js(`window.marcados = [...document.querySelectorAll('.ct-corpo')].map((c) => [c.id, c]); window.marcados.length`),
    mesmos: () => j.js(`window.marcados.filter(([id, c]) => document.getElementById(id) !== c).map(([id]) => id)`),
    reproduzidos: async () => [...(await j.pedidos()).reproduzir].sort(),
    gitDe: async (id) => (await j.pedidos()).git.filter(([n, p]) => n === 'estado' && p === id).length,
    vigias: async (id) => (await j.pedidos()).vigiar.filter(([p]) => p === id).map(([, ligar]) => ligar),
  };
}
const ir = (j, id) => j.clicar(`[data-foco="projeto-${id}"]`);
/** Clica no projeto do menu e mede, na página, quanto leva até a tela dele estar à vista e pronta (os xterms, sem reprodução em andamento). */
const medirTroca = (j, id, nome, xterms) => j.js(`new Promise((fim) => {
  const inicio = performance.now();
  document.querySelector('[data-foco="projeto-${id}"]').click();
  const ver = () => {
    const s = [...document.querySelectorAll('#principal > section.tt')].find((s) => s.checkVisibility({ visibilityProperty: true }) && s.querySelector('h1').textContent === 'Terminais de ${nome}');
    if (s && s.querySelectorAll('.xterm-screen').length === ${xterms} && !s.querySelector('.tt-rodape').textContent.includes('Carregando') && !s.querySelector('[aria-busy="true"]')) fim(Math.round(performance.now() - inicio));
    else setTimeout(ver, 5);
  };
  ver();
})`);

/** Conta na página, a partir de agora, as mudanças nas linhas desenhadas de cada xterm: { t1: 12, … }. */
const contarDesenhos = (j, ids) => j.js(`(() => {
  window.desenhos = {};
  for (const id of ${JSON.stringify(ids)}) {
    window.desenhos[id] = 0;
    new MutationObserver((ms) => { window.desenhos[id] += ms.length; })
      .observe(document.querySelector('#ct-' + id + '-corpo .xterm-rows'), { childList: true, subtree: true, characterData: true, attributes: true });
  }
  return 0;
})()`);
/**
 * Saída contínua nos terminais: `n` linhas em cada um, uma a cada 10 ms. Passam da altura da tela: rolar e escrever sem rolar são
 * dois caminhos de desenho no xterm. Volta depois de o xterm de `aVista` desenhar a última.
 */
async function saidaContinua(j, ids, aVista, n = 120) {
  await j.js(`new Promise((fim) => { let i = 0; const t = setInterval(() => {
    i++; for (const id of ${JSON.stringify(ids)}) window.falso.dados(id, 'saída ' + i + '\\r\\n');
    if (i === ${n}) { clearInterval(t); fim(0); } }, 10); })`);
  await j.ate(`document.querySelector('#ct-${aVista}-corpo .xterm-rows').textContent.replace(/\\u00a0/g, ' ').includes('saída ${n}')`, `${aVista} desenhou a última linha`);
  await j.assentar();
}
/** As linhas na tela de um xterm, de cima a baixo, com as vazias. */
const linhasDe = (j, id) => j.js(`[...document.querySelectorAll('#ct-${id}-corpo .xterm-rows > div')].map((d) => d.textContent.replace(/\\u00a0/g, ' ').trimEnd())`);

/** Manda a um terminal as linhas `de` a `ate`, sem quebra depois da última: a tela fica cheia, sem linha em branco no fim. */
const enviarLinhas = (j, id, de, ate) => j.js(`(() => { let s = ''; for (let i = ${de}; i <= ${ate}; i++) s += (i > 1 ? '\\r\\n' : '') + 'linha ' + i; window.falso.dados('${id}', s); return 0; })()`);
/** Uma tela de `n` linhas que acaba na linha `ultima`. */
const telaAte = (ultima, n) => Array.from({ length: n }, (_v, i) => `linha ${ultima - n + 1 + i}`);
/**
 * t1, aba de exemplo, enche a tela, sai da vista (t2 no lugar dele) e, em `encolher`, perde linhas. A saída que chega depois tem de
 * estar no fim da tela quando ele volta, e a seguinte também: ninguém rolou nada. Começa e acaba com exemplo na tela.
 */
async function perderLinhasEscondido(j, encolher) {
  await j.clicar('#ct-t1-aba');
  await enviarLinhas(j, 't1', 1, 300); await j.assentar();
  const antes = (await linhasDe(j, 't1')).length;
  assert.deepEqual(await linhasDe(j, 't1'), telaAte(300, antes), 'antes de esconder');
  await j.clicar('#ct-t2-aba'); await j.assentar();
  await encolher();
  await j.ate(`document.querySelector('#ct-t1-corpo .xterm-rows').children.length < ${antes}`, 't1, escondido, perdeu linhas');
  await j.assentar();
  await enviarLinhas(j, 't1', 301, 340); await j.assentar();
  assert.equal(await j.js(`document.getElementById('ct-t1-corpo').inert`), true, 't1 continua escondido');
  await j.clicar('#ct-t1-aba'); await j.assentar();
  const agora = (await linhasDe(j, 't1')).length;
  assert.deepEqual(await linhasDe(j, 't1'), telaAte(340, agora), 'ao voltar: as últimas linhas');
  await enviarLinhas(j, 't1', 341, 360); await j.assentar();
  assert.deepEqual(await linhasDe(j, 't1'), telaAte(360, agora), 'à vista: continua acompanhando a saída');
}

const cenarios = {
  async 'terminais escondidos: a saída não desenha nada na aba fora da vista nem na pasta guardada; o terminal à vista continua desenhando'(abre) {
    const j = await abre(todos(), { projetos, desenhar: true }); // todos os quadros: sem eles, nem o terminal à vista desenharia
    const t = tl(j);
    await ir(j, 2); await t.pronto('outro', 4);
    await ir(j, 1); await t.pronto('exemplo', 2);
    const ids = ['t1', 't2', 't3', 't6']; // t2 à vista; t1, outra aba dele; em outro, guardado, t6 é a aba que estava à vista
    await contarDesenhos(j, ids);
    await saidaContinua(j, ids, 't2');
    const { t2, ...escondidos } = await j.js('window.desenhos');
    assert.ok(t2 >= 30, `a contagem precisa ver o terminal à vista desenhar: ${t2}`);
    assert.deepEqual(escondidos, { t1: 0, t3: 0, t6: 0 }, 'mudanças nas linhas desenhadas dos escondidos');
  },

  async 'terminais escondidos: em janela estreita, o lado que não aparece também não desenha'(abre) {
    const j = await abre(todos(), { projetos, config: ligada([1, 2]), largura: 884, altura: 561, xterms: 6, desenhar: true });
    assert.deepEqual(await tl(j).aVista(), ['exemplo'], 'só o lado em uso aparece');
    await contarDesenhos(j, ['t2', 't6']);
    await saidaContinua(j, ['t2', 't6'], 't2');
    const { t2, t6 } = await j.js('window.desenhos');
    assert.ok(t2 >= 30, `a contagem precisa ver o terminal à vista desenhar: ${t2}`);
    assert.equal(t6, 0, 'mudanças nas linhas desenhadas do lado escondido');
  },

  async 'terminais escondidos: ao aparecer, a tela tem as últimas linhas, sem sobra da antiga nem linha em branco, e as primeiras estão no histórico'(abre) {
    const j = await abre(todos(), { projetos });
    const t = tl(j);
    const enviar = (id, de, ate) => enviarLinhas(j, id, de, ate);
    const conferir = async (id) => {
      const linhas = await linhasDe(j, id);
      assert.ok(linhas.length > 20, `${id}: ${linhas.length} linhas na tela`);
      assert.deepEqual(linhas, telaAte(300, linhas.length), `${id}: a tela ao aparecer`);
      for (let i = 0; i < 20; i++) j.descer('PageUp', ['shift']); // uma página do histórico por vez, até o começo
      await j.ate(`document.querySelector('#ct-${id}-corpo .xterm-rows > div').textContent.replace(/\\u00a0/g, ' ').trim() === 'linha 1'`, `${id}: a primeira linha no histórico`);
      assert.deepEqual(await linhasDe(j, id), linhas.map((_l, i) => `linha ${i + 1}`), `${id}: o começo do histórico`);
    };
    // t6 fica com um quadro antigo na tela quando outro é guardado; t3, aba dele que nunca apareceu, nunca desenhou nada.
    await ir(j, 2); await t.pronto('outro', 4);
    await enviar('t6', 1, 10); await j.assentar();
    assert.equal((await linhasDe(j, 't6'))[9], 'linha 10', 'o quadro antigo');
    await ir(j, 1); await t.pronto('exemplo', 2);
    await enviar('t6', 11, 300);
    for (const id of ['t1', 't3']) await enviar(id, 1, 300);
    await j.clicar('#ct-t1-aba'); await j.assentar(); await conferir('t1');
    await ir(j, 2); await t.pronto('outro', 4); await conferir('t6');
    await j.clicar('#ct-t3-aba'); await j.assentar(); await conferir('t3');
  },

  async 'terminais escondidos: o primeiro quadro ao aparecer já tem o conteúdo atual, sem passar pelo antigo nem por uma tela vazia'(abre) {
    const j = await abre(todos(), { projetos, desenhar: true });
    const t = tl(j);
    const seta = (id, tecla) => `document.querySelector('#ct-${id}-aba').dispatchEvent(new KeyboardEvent('keydown', { key: '${tecla}', bubbles: true }))`;
    const clicar = (seletor) => `document.querySelector('${seletor}').click()`;
    // t2 e t6 já apareceram e ficam com 10 linhas antigas na tela; t1 e t3 nunca apareceram.
    await enviarLinhas(j, 't2', 1, 10);
    await ir(j, 2); await t.pronto('outro', 4);
    await enviarLinhas(j, 't6', 1, 10); await j.assentar();
    await ir(j, 1); await t.pronto('exemplo', 2);
    for (const id of ['t1', 't3']) await enviarLinhas(j, id, 1, 300);
    await enviarLinhas(j, 't6', 11, 300); await j.assentar();
    const [atuais, inteiras] = [{}, {}]; // por caso: quantas linhas do quadro são as de agora, e quantas ele tem
    const conferir = async (id, oQue, acao) => {
      const linhas = await primeiroQuadro(j, acao, `#ct-${id}-corpo`);
      assert.ok(linhas.length > 20, `${id}: ${linhas.length} linhas na tela`);
      const certas = telaAte(300, linhas.length);
      atuais[oQue] = linhas.filter((l, i) => l === certas[i]).length;
      inteiras[oQue] = linhas.length;
      await j.assentar();
    };
    await conferir('t1', 'aba que nunca apareceu, com o foco no terminal', clicar('#ct-t1-aba'));
    await enviarLinhas(j, 't2', 11, 300); await j.assentar();
    await conferir('t2', 'aba que já apareceu, com o foco na barra', seta('t1', 'ArrowRight'));
    await conferir('t6', 'terminal à vista da pasta que volta', clicar('[data-foco="projeto-2"]'));
    await conferir('t3', 'aba que nunca apareceu, com o foco na barra', seta('t6', 'Home'));
    assert.deepEqual(atuais, inteiras);
  },

  async 'terminais escondidos: se a janela mudou de tamanho com a pasta guardada, o primeiro quadro já tem o tamanho e o conteúdo de agora'(abre) {
    const j = await abre(todos(), { projetos, desenhar: true });
    const t = tl(j);
    await ir(j, 2); await t.pronto('outro', 4);
    await enviarLinhas(j, 't6', 1, 300); await j.assentar();
    const antes = (await linhasDe(j, 't6')).length;
    await ir(j, 1); await t.pronto('exemplo', 2);
    j.janela.setContentSize(1000, 620);
    const linhasDeAgora = `document.querySelector('#ct-t2-corpo .xterm-rows').children.length`;
    await j.ate(`${linhasDeAgora} < ${antes}`, 'o terminal à vista encolheu'); await j.assentar();
    assert.deepEqual(await primeiroQuadro(j, `document.querySelector('[data-foco="projeto-2"]').click()`, '#ct-t6-corpo'), telaAte(300, await j.js(linhasDeAgora)));
  },

  async 'terminais escondidos: mostrado e escondido no mesmo quadro, o terminal não volta a desenhar'(abre) {
    const j = await abre(todos(), { projetos, desenhar: true });
    await enviarLinhas(j, 't1', 1, 60); await j.assentar();
    // As duas trocas numa tarefa só: o IntersectionObserver do xterm não vê diferença de um quadro para o outro.
    await j.js(`document.querySelector('#ct-t1-aba').click(); document.querySelector('#ct-t2-aba').click(); 0`);
    await j.assentar();
    assert.equal(await j.vista(), 't2');
    await contarDesenhos(j, ['t1', 't2']);
    await saidaContinua(j, ['t1', 't2'], 't2');
    const { t1, t2 } = await j.js('window.desenhos');
    assert.ok(t2 >= 30, `a contagem precisa ver o terminal à vista desenhar: ${t2}`);
    assert.equal(t1, 0, 'mudanças nas linhas desenhadas do escondido');
  },

  async 'terminais escondidos: o que estava marcado antes de esconder volta marcado, na linha certa, depois de a saída rolar'(abre) {
    const j = await abre(todos(), { projetos });
    const enviar = (de, ate) => j.js(`(() => { for (let i = ${de}; i <= ${ate}; i++) window.falso.dados('t1', 'linha' + i + '\\r\\n'); return 0; })()`);
    /** O texto da linha atrás do fundo da seleção, e a largura dele; null se nada está marcado. */
    const marcado = () => j.js(`(() => { const s = document.querySelector('#ct-t1-corpo .xterm-selection > div'); if (!s) return null;
      const [b, linhas] = [s.getBoundingClientRect(), [...document.querySelectorAll('#ct-t1-corpo .xterm-rows > div')]];
      return [linhas.find((l) => Math.abs(l.getBoundingClientRect().top - b.top) < 2)?.textContent.replace(/\\u00a0/g, ' ').trim(), Math.round(b.width)]; })()`);
    await j.clicar('#ct-t1-aba');
    await enviar(1, 60); await j.assentar();
    const { x, y, altura } = await j.caixa('#ct-t1-corpo .xterm-rows > div:nth-child(20)');
    for (const n of [1, 2]) j.apertar({ x: Math.round(x) + 12, y: Math.round(y + altura / 2) }, n);
    await j.assentar();
    const antes = await marcado();
    assert.match(antes?.[0] ?? '', /^linha\d+$/, 'uma palavra marcada');
    await j.clicar('#ct-t2-aba'); await j.assentar();
    await enviar(61, 70); await j.assentar();
    await j.clicar('#ct-t1-aba'); await j.assentar();
    assert.ok((await linhasDe(j, 't1')).includes('linha70'), 'a tela rolou');
    assert.deepEqual(await marcado(), antes);
  },

  async 'terminais escondidos: esconder e mostrar não muda o tamanho de nenhum, e nada passa a rolar de lado'(abre) {
    const j = await abre(todos(), { projetos });
    const t = tl(j);
    await ir(j, 2); await t.pronto('outro', 4);
    const antes = (await j.pedidos()).redimensionar;
    assert.deepEqual(antes.map(([id]) => id).sort(), ['t1', 't2', 't3', 't4', 't5', 't6'], 'um tamanho por terminal, ao abrir');
    const deLado = () => j.js(`['html', 'body', '#app', '#principal'].map((s) => document.querySelector(s)).filter((e) => e.scrollWidth > e.clientWidth || e.scrollLeft !== 0).map((e) => e.id || e.tagName)`);
    const corpo = () => j.caixa('.ct-corpo:not([inert])');
    const lugar = await corpo();
    assert.deepEqual(await deLado(), []);
    for (const [oQue, acao] of [
      ['aba t3', () => j.clicar('#ct-t3-aba')], ['aba t6', () => j.clicar('#ct-t6-aba')], ['pasta exemplo', () => ir(j, 1)],
      ['aba t1', () => j.clicar('#ct-t1-aba')], ['pasta outro', () => ir(j, 2)],
    ]) {
      await acao(); await j.assentar();
      assert.deepEqual([await deLado(), await corpo()], [[], lugar], oQue);
    }
    // Nas outras telas, a área rola: as telas guardadas estão dentro dela.
    await j.configuracoes('parametros'); await j.assentar();
    assert.deepEqual(await deLado(), [], 'Configurações');
    await j.clicar('[data-foco="nav-terminais"]'); await t.pronto('outro', 4);
    assert.deepEqual((await j.pedidos()).redimensionar, antes, 'nenhum pedido de tamanho');
  },

  async 'terminais escondidos: perde linhas fora da vista e volta no fim da saída: outra aba, com a janela diminuindo'(abre) {
    const j = await abre(todos(), { projetos });
    await perderLinhasEscondido(j, async () => { j.janela.setContentSize(1280, 560); });
  },

  async 'terminais escondidos: perde linhas fora da vista e volta no fim da saída: outra aba de uma pasta guardada, com a janela diminuindo'(abre) {
    const j = await abre(todos(), { projetos });
    const t = tl(j);
    await perderLinhasEscondido(j, async () => {
      await ir(j, 2); await t.pronto('outro', 4);
      j.janela.setContentSize(1280, 560); await j.assentar(); await j.assentar();
      await ir(j, 1); await t.pronto('exemplo', 2); // só aqui t1 ganha o tamanho novo, ainda atrás de t2
    });
  },

  async 'terminais escondidos: perde linhas fora da vista e volta no fim da saída: outra aba, com o segundo projeto aberto ao lado'(abre) {
    const j = await abre(todos(), { projetos, config: ligada([1]) });
    await perderLinhasEscondido(j, async () => {
      await ir(j, 2); // a linha com o nome de cada projeto tira altura dos dois
      await j.ate(`document.querySelectorAll('#principal > section.tt:not([inert]) .xterm-screen').length === 6`, 'os dois projetos à vista');
    });
  },

  async 'terminais escondidos: quem rolou para cima antes de esconder volta ao mesmo lugar, mesmo com menos linhas e mais saída'(abre) {
    const j = await abre(todos(), { projetos });
    await j.clicar('#ct-t1-aba');
    await enviarLinhas(j, 't1', 1, 300); await j.assentar();
    j.descer('PageUp', ['shift']); await j.assentar();
    const antes = await linhasDe(j, 't1');
    const ultima = Number(antes.at(-1).replace('linha ', ''));
    assert.ok(ultima < 300 && antes.length > 20, `rolou para cima: ${antes.at(-1)}`);
    assert.deepEqual(antes, telaAte(ultima, antes.length));
    await j.clicar('#ct-t2-aba'); await j.assentar();
    j.janela.setContentSize(1280, 560);
    await j.ate(`document.querySelector('#ct-t1-corpo .xterm-rows').children.length < ${antes.length}`, 't1, escondido, perdeu linhas');
    await j.assentar();
    await enviarLinhas(j, 't1', 301, 340); await j.assentar();
    await j.clicar('#ct-t1-aba'); await j.assentar();
    // Com menos linhas, o xterm mantém a de baixo no lugar: é o que faz também com o terminal à vista.
    const agora = (await linhasDe(j, 't1')).length;
    assert.deepEqual(await linhasDe(j, 't1'), telaAte(ultima, agora), 'ao voltar');
    await enviarLinhas(j, 't1', 341, 360); await j.assentar();
    assert.deepEqual(await linhasDe(j, 't1'), telaAte(ultima, agora), 'com mais saída à vista');
  },

  async 'troca de pasta: a tela do projeto que sai fica montada e escondida; voltar a ela não reproduz a saída de novo nem refaz os terminais'(abre) {
    const j = await abre(todos(), { projetos, desenhar: true }); // todos os quadros, como numa janela à vista: mede o tempo
    const t = tl(j);
    await reproducoes(j, DE_OUTRO, 400_000);
    const primeira = await medirTroca(j, 2, 'outro', 4); await t.pronto('outro', 4);
    assert.deepEqual(await t.reproduzidos(), ['t1', 't2', 't3', 't4', 't5', 't6'], 'a primeira vez de cada terminal reproduz');
    assert.equal(await j.js(`document.querySelector('#ct-t6-corpo .xterm-rows').textContent.replace(/\\u00a0/g, ' ').trim()`), 'FIM t6', 'a reprodução chegou inteira');
    await t.marcar();
    const volta = await medirTroca(j, 1, 'exemplo', 2); await t.pronto('exemplo', 2);
    const segunda = await medirTroca(j, 2, 'outro', 4); await t.pronto('outro', 4);
    escrever(`       trocar para outro (4 terminais de 400 mil caracteres): a primeira vez ${primeira} ms; voltar a exemplo ${volta} ms; a segunda vez ${segunda} ms`);
    assert.deepEqual(await t.reproduzidos(), ['t1', 't2', 't3', 't4', 't5', 't6'], 'a segunda visita não reproduz nada');
    assert.deepEqual(await t.mesmos(), [], 'os terminais de outro são os mesmos elementos');
    assert.deepEqual([await t.telas(), await t.aVista()], [['outro', 'exemplo guardada'], ['outro']]);
    // O foco vai para o terminal à vista do projeto que aparece.
    await j.ate(`document.activeElement.closest('.ct-corpo')?.id === 'ct-t6-corpo'`, 'foco no terminal à vista de outro');
    // A tela escondida não pega o teclado nem o leitor de tela, e o X da aba à vista dela não aparece.
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.tt-guardada .ab-x')].filter((x) => x.checkVisibility({ visibilityProperty: true })).length`), 0);
  },

  async 'troca de pasta: ir a Configurações e voltar não refaz a tela nem reproduz de novo; a área de Configurações não mostra as telas guardadas'(abre) {
    const j = await abre(todos(), { projetos });
    const t = tl(j);
    await reproducoes(j, DE_OUTRO, 100_000);
    await ir(j, 2); await t.pronto('outro', 4);
    await t.marcar();
    const antes = await t.reproduzidos();
    await j.configuracoes('parametros');
    const telas = await t.telas();
    const [titulo, margem] = [await j.js(`document.querySelector('#principal h1')?.textContent`), await j.js(`getComputedStyle(document.getElementById('principal')).paddingTop`)];
    await j.clicar('[data-foco="nav-terminais"]'); await t.pronto('outro', 4);
    assert.deepEqual([await t.reproduzidos(), await t.mesmos(), await t.aVista()], [antes, [], ['outro']], 'voltar não reproduz nem refaz');
    // Em Configurações, as telas de projeto continuam montadas, sem aparecer, e a área tem a margem dela.
    assert.deepEqual([titulo, margem, telas], ['Configurações', '24px', ['outro guardada', 'exemplo guardada']]);
    await j.clicar('[data-foco="nav-inicio"]');
    await j.clicar('[data-foco="nav-terminais"]'); await t.pronto('outro', 4);
    assert.deepEqual([await t.reproduzidos(), await t.mesmos()], [antes, []]);
  },

  async 'troca de pasta: a reprodução grande vai em pedaços, inteira e em ordem, e a página responde no meio dela'(abre) {
    const j = await abre(todos(), { projetos });
    await reproducoes(j, DE_OUTRO, 400_000);
    await j.js('window.falso.segurarReproduzir()');
    await ir(j, 2);
    await j.ate(`window.falso.pedidos().reproduzir.includes('t6')`, 'reproduzir pedido');
    // Chegam enquanto a reprodução é pedida: vão depois dela, em ordem.
    await j.js(`window.falso.dados('t3', 'PENDENTE 1\\r\\n'); window.falso.dados('t3', 'PENDENTE 2\\r\\n'); 0`);
    // Como num computador 6 vezes mais lento: a leitura do xterm passa do tempo que ele se dá antes de devolver a página.
    j.pagina.debugger.attach();
    await j.pagina.debugger.sendCommand('Emulation.setCPUThrottlingRate', { rate: 6 });
    // A cada volta da página (um setTimeout), conta se alguma reprodução ainda está em andamento (aria-busy).
    await j.js(`(() => {
      const m = window.medida = { voltas: 0, maior: 0, longas: [], fim: false };
      new PerformanceObserver((l) => { for (const e of l.getEntries()) m.longas.push(Math.round(e.duration)); }).observe({ type: 'longtask' });
      let ultimo = performance.now();
      const volta = () => {
        const agora = performance.now();
        m.maior = Math.max(m.maior, Math.round(agora - ultimo));
        ultimo = agora;
        if (document.querySelector('.ct-corpo[aria-busy="true"]')) m.voltas++;
        if (!m.fim) setTimeout(volta, 0);
      };
      setTimeout(volta, 0);
      window.falso.soltarReproduzir();
      return 0;
    })()`);
    await esperar(300);
    await j.ate(`!document.querySelector('.ct-corpo[aria-busy="true"]')`, 'reproduções no fim');
    const m = await j.js(`(() => { window.medida.fim = true; return window.medida; })()`);
    await j.pagina.debugger.sendCommand('Emulation.setCPUThrottlingRate', { rate: 1 });
    j.pagina.debugger.detach();
    escrever(`       reprodução de 4 terminais de 400 mil caracteres, CPU 6 vezes mais lenta: ${m.voltas} voltas da página com ela em andamento; `
      + `maior espera ${m.maior} ms; tarefas longas ${JSON.stringify(m.longas)}`);
    assert.ok(m.voltas >= 5, `a página não respondeu no meio da reprodução: ${JSON.stringify(m)}`);
    await tl(j).pronto('outro', 4);
    await j.clicar('#ct-t3-aba'); await j.assentar();
    const linhas = await j.js(`[...document.querySelectorAll('#ct-t3-corpo .xterm-rows > div')].map((d) => d.textContent.replace(/\\u00a0/g, ' ').trim()).filter(Boolean)`);
    assert.deepEqual(linhas, ['FIM t3', 'PENDENTE 1', 'PENDENTE 2']);
    assert.deepEqual((await j.pedidos()).escrever, [], 'a pergunta ao terminal (posição do cursor) da reprodução não foi respondida de novo');
  },

  async 'troca de pasta: quem sai antes de a lista carregar não deixa os terminais em 80 colunas: escondidos, medem-se antes da reprodução'(abre) {
    const j = await abre(todos(), { projetos });
    const t = tl(j);
    const [, cols, linhas] = (await j.pedidos()).redimensionar.find(([id]) => id === 't1');
    assert.ok(cols > 110 && linhas !== 24, `a janela precisa dar um tamanho diferente de 80x24: ${cols}x${linhas}`);
    // Como uma CLI que redesenha no lugar (apaga, sobe e escreve), no tamanho que o processo já tinha: lidos num terminal mais
    // estreito que as linhas, os quadros antigos sobram na tela e no histórico, e aumentar o terminal depois não os tira.
    const quadro = (n) => Array.from({ length: 8 }, (_v, i) => `quadro ${n} linha ${i} `.padEnd(110, '.')).join('\r\n');
    const saida = [1, 2, 3, 4, 5].map(quadro).join('\x1b[2K\x1b[1A'.repeat(7) + '\x1b[2K\x1b[G');
    await j.js(`window.falso.reproducao('t3', ${JSON.stringify(saida)}); window.falso.segurarReproduzir(); 0`);
    await j.demorar('listar', 1200);
    await ir(j, 2); await ir(j, 1);
    assert.deepEqual([await t.telas(), await j.js(`document.querySelectorAll('.tt-guardada .ct-corpo').length`)], [['outro guardada', 'exemplo'], 0], 'outro guardado antes de a lista dele chegar');
    await j.ate(`${JSON.stringify(DE_OUTRO)}.every((id) => window.falso.pedidos().reproduzir.includes(id))`, 'reproduções de outro pedidas');
    // Com a reprodução ainda por chegar, cada xterm escondido já ocupa a área dele: o mesmo tamanho do que está à vista.
    const tamanho = (id) => j.js(`(() => { const c = document.getElementById('ct-${id}-corpo'); return [c.querySelector('.xterm-rows').children.length, Math.round(c.querySelector('.xterm-screen').getBoundingClientRect().width)]; })()`);
    const certo = await tamanho('t1');
    for (const id of DE_OUTRO) assert.deepEqual(await tamanho(id), certo, `${id}: linhas e largura`);
    const deOutro = async () => (await j.pedidos()).redimensionar.filter(([id]) => DE_OUTRO.includes(id));
    assert.deepEqual(await deOutro(), DE_OUTRO.map((id) => [id, cols, linhas]), 'um tamanho por terminal, o de verdade');
    await j.js('window.falso.soltarReproduzir(); 0');
    await ir(j, 2); await t.pronto('outro', 4);
    await j.clicar('#ct-t3-aba'); await j.assentar();
    const texto = await j.js(`[...document.querySelectorAll('#ct-t3-corpo .xterm-rows > div')].map((d) => d.textContent.replace(/\\u00a0/g, ' ').replace(/[ .]+$/, '')).filter(Boolean)`);
    assert.deepEqual(texto, Array.from({ length: 8 }, (_v, i) => `quadro 5 linha ${i}`), 'só o último quadro, no lugar');
    assert.equal((await deOutro()).length, 4, 'aparecer não repete o tamanho');
  },

  async 'troca de pasta: a janela que muda de tamanho com a tela guardada não chega aos terminais dela; ao aparecer, um pedido por terminal'(abre) {
    const j = await abre(todos(), { projetos });
    const t = tl(j);
    await ir(j, 2); await t.pronto('outro', 4);
    await ir(j, 1); await t.pronto('exemplo', 2);
    const antes = (await j.pedidos()).redimensionar.length;
    j.janela.setContentSize(1000, 620); await j.assentar(); await j.assentar();
    const guardada = (await j.pedidos()).redimensionar.slice(antes);
    assert.deepEqual(guardada.map(([id]) => id).sort(), ['t1', 't2'], 'só os do projeto à vista');
    await ir(j, 2); await t.pronto('outro', 4); await j.assentar();
    const aoMostrar = (await j.pedidos()).redimensionar.slice(antes + guardada.length);
    const [, ...novo] = guardada[0];
    assert.deepEqual(aoMostrar.sort(), DE_OUTRO.map((id) => [id, ...novo]), 'um por terminal, com o tamanho de agora');
    assert.ok((await j.pedidos()).redimensionar.every(([, c, l]) => c > 1 && l > 1), 'nunca um tamanho medido sem espaço');
  },

  async 'troca de pasta: a tela guardada não lê o git nem vigia a pasta; ao aparecer, lê na hora'(abre) {
    const j = await abre(todos(), { projetos, git: { 1: estadoGit, 2: estadoGit }, arquivos: { 2: ARQS }, config: { 'arquivos.painel': [2] } });
    const t = tl(j);
    await ir(j, 2); await t.pronto('outro', 4);
    await j.ate(`window.falso.pedidos().vigiar.some(([p, l]) => p === 2 && l)`, 'vigia de outro ligada');
    await ir(j, 1); await t.pronto('exemplo', 2);
    assert.deepEqual(await t.vigias(2), [true, false], 'guardada, a vigia da pasta desliga');
    await esperar(500);
    const git = await t.gitDe(2);
    // Tudo o que faria a tela de outro ler o git: um terminal dela fica ocioso, a janela volta a ter o foco, a pasta muda.
    await j.estado('t3', 'ocupado'); await j.estado('t3', 'ocioso');
    await j.js(`window.dispatchEvent(new Event('focus')); window.falso.avisoArquivos(2, { caminhos: null, git: true }); 0`);
    await esperar(2200);
    assert.equal(await t.gitDe(2), git, 'guardada, não lê o git');
    assert.deepEqual(await t.vigias(2), [true, false]);
    await ir(j, 2);
    await j.ate(`window.falso.pedidos().git.filter(([n, p]) => n === 'estado' && p === 2).length > ${git}`, 'o git lido assim que aparece');
    await t.pronto('outro', 4);
    assert.deepEqual(await t.vigias(2), [true, false, true]);
  },

  async 'troca de pasta: "Remover do app…" desmonta a tela guardada de verdade (sem vigia nem assinaturas)'(abre) {
    const j = await abre(todos(), { projetos, git: { 2: estadoGit }, arquivos: { 2: ARQS }, config: { 'arquivos.painel': [2] } });
    const t = tl(j);
    await ir(j, 2); await t.pronto('outro', 4);
    await ir(j, 1); await t.pronto('exemplo', 2);
    const assinaturas = await j.js('window.falso.assinaturas()');
    await j.clicar('[data-foco="projeto-2"]', 'right');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu da pasta');
    const item = await j.js(`(() => { const b = [...document.querySelectorAll('.menu:popover-open [role="menuitem"]')].find((e) => e.textContent.startsWith('Remover do app')).getBoundingClientRect();
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
    j.apertar(item); await esperar(150);
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta');
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`![...document.querySelectorAll('#principal > section.tt h1')].some((h) => h.textContent === 'Terminais de outro')`, 'a tela de outro saiu');
    assert.deepEqual((await j.pedidos()).estadoTerminal.sort(), DE_OUTRO, 'pergunta só o estado, sem a saída guardada');
    assert.deepEqual(await t.reproduzidos(), ['t1', 't2', 't3', 't4', 't5', 't6']);
    assert.deepEqual(await t.telas(), ['exemplo']);
    assert.equal(await j.js(`document.querySelectorAll('#ct-t3-corpo, #ct-t4-corpo, #ct-t5-corpo, #ct-t6-corpo').length`), 0);
    assert.ok((await j.js('window.falso.assinaturas()')) < assinaturas, 'as assinaturas da tela de outro saíram');
    assert.deepEqual(await t.vigias(2), [true, false]);
  },

  async 'troca de pasta, lado a lado: trocar um lado guarda o que sai e mostra de novo o que já estava montado; o outro lado não muda'(abre) {
    const j = await abre(todos(), { projetos, config: ligada([1, 2]), xterms: 6 });
    const t = tl(j);
    await t.marcar();
    // O lado em uso (exemplo, à esquerda) passa a mostrar terceiro; outro, à direita, fica como está.
    await j.clicar('#ct-t2-corpo .xterm-screen');
    await ir(j, 3);
    await j.ate(`document.querySelectorAll('#principal > section.tt:not(.tt-guardada) .xterm-screen').length === 5`, 'terceiro à esquerda');
    await j.ate(`document.activeElement.closest('.ct-corpo')?.id === 'ct-t7-corpo'`, 'foco no terminal de terceiro');
    assert.deepEqual(await t.mesmos(), [], 'nada recriado: exemplo guardado e outro intacto');
    assert.deepEqual(await t.telas(), ['terceiro', 'exemplo guardada', 'outro']);
    // exemplo volta no lugar de terceiro: é a mesma tela, sem reproduzir de novo.
    const antes = await t.reproduzidos();
    await ir(j, 1);
    await j.ate(`document.activeElement.closest('.ct-corpo')?.id === 'ct-t2-corpo'`, 'foco no terminal à vista de exemplo');
    assert.deepEqual([await t.mesmos(), await t.reproduzidos(), await t.telas()], [[], antes, ['terceiro guardada', 'exemplo', 'outro']]);
  },
};

module.exports = cenarios;
