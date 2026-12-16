// A rolagem e a seleção do terminal com o xterm de verdade: o que componentes/xterm-pausa.ts deixa de desenhar a cada linha que rola,
// e tudo o que não pode mudar por causa disso. O app não tem busca no terminal, "selecionar tudo" nem "limpar": esses três são
// feitos por programa, no xterm da página (guardarXterms, em preload-falso.cjs).
const assert = require('node:assert/strict');
const { aba, esperar, term } = require('./apoio.cjs');

const CORPO = '#ct-t1-corpo';

/** Na página: window.t1, com o xterm de t1 e o que a pessoa vê nele. */
const NA_PAGINA = `(() => {
  const x = window.xterms.find((t) => t.element.closest('${CORPO}'));
  const [tela, linhas, marca] = ['.xterm-screen', '.xterm-rows', '.xterm-selection'].map((s) => x.element.querySelector(s));
  const limpo = (t) => t.replace(/\\u00a0/g, ' ');
  const quadros = async (n) => { for (let i = 0; i < n; i++) await new Promise((f) => { requestAnimationFrame(() => { setTimeout(f, 0); }); }); };
  const html = () => [...linhas.children].map((d) => d.innerHTML);
  window.t1 = {
    x, quadros,
    /** Saída da CLI: volta depois de lida e desenhada. */
    async escrever(texto) { window.falso.dados('t1', texto); await new Promise((f) => { x.write('', f); }); await quadros(3); },
    linhas: () => [...linhas.children].map((d) => limpo(d.textContent).trimEnd()),
    /** [linhas acima do fim, primeira linha à vista no histórico]. */
    lugar: () => [x.buffer.active.baseY - x.buffer.active.viewportY, x.buffer.active.viewportY],
    celula: () => { const b = tela.getBoundingClientRect(); return { x: b.left, y: b.top, l: b.width / x.cols, a: b.height / x.rows }; },
    /** O que aparece marcado, linha a linha: o texto em cima do fundo da seleção e o das letras pintadas como marcadas. */
    marcado() {
      const c = window.t1.celula();
      const fundo = [...marca.children].map((d) => d.getBoundingClientRect()).filter((b) => b.width >= 1 && b.height >= 1).flatMap((b) => {
        const [l, n, de, ate] = [(b.top - c.y) / c.a, b.height / c.a, (b.left - c.x) / c.l, (b.right - c.x) / c.l].map(Math.round);
        return [...linhas.children].slice(l, l + n).map((d) => limpo(d.textContent).slice(de, ate).trimEnd());
      });
      const letras = [...linhas.children].map((d) => [...d.querySelectorAll('.xterm-decoration-top')]).filter((s) => s.length > 0)
        .map((s) => limpo(s.map((e) => e.textContent).join('')).trimEnd());
      return { fundo, letras };
    },
    /** As linhas que um desenho da tela toda mudaria: sem nenhuma, o que está na tela é o que o terminal guarda. */
    async velhas() {
      const antes = html();
      x.refresh(0, x.rows - 1); await quadros(2);
      return html().flatMap((h, i) => (h === antes[i] ? [] : [i]));
    },
    /** Quantas linhas cada desenho pintou durante \`acao\`, um número por desenho. */
    async desenhos(acao) {
      const pintadas = [];
      const o = new MutationObserver((ms) => { pintadas.push(new Set(ms.map((m) => m.target).filter((e) => e.parentElement === linhas)).size); });
      o.observe(linhas, { childList: true, subtree: true });
      await acao(); await quadros(2);
      o.disconnect();
      return pintadas;
    },
    /** Quantos quadros a tela leva para mudar depois de \`acao\`: o xterm desiste da saída sincronizada em 1 s, uns 60. */
    async espera(acao) {
      const tela = () => window.t1.linhas().join('\\n');
      const antes = tela();
      await acao();
      let n = 0;
      while (n < 90 && tela() === antes) { await quadros(1); n++; }
      return n;
    },
    /** Os textos sublinhados por causa do mouse, com a linha da tela em que estão. */
    sublinhados: () => [...linhas.children].flatMap((d, i) => [...d.querySelectorAll('span')].filter((s) => s.style.textDecoration.includes('underline')).map((s) => [i, limpo(s.textContent)])),
  };
  return 0;
})()`;

/** t1, do Codex, à vista e com `n` linhas: "linha 1 da saída", "linha 2 da saída"… */
async function comSaida(abre, n, { terminais = [term(1, 'codex')], ...extra } = {}) {
  const j = await abre(terminais, { desenhar: true, guardarXterms: true, ...extra });
  await j.js(NA_PAGINA);
  const t = {
    escrever: (texto) => j.js(`t1.escrever(${JSON.stringify(texto)})`),
    /** Linhas `de` a `ate`, numa remessa só, como a CLI as manda. */
    saida: (de, ate) => t.escrever(Array.from({ length: ate - de + 1 }, (_v, i) => `linha ${de + i} da saída\r\n`).join('')),
    linhas: () => j.js('t1.linhas()'),
    lugar: () => j.js('t1.lugar()'),
    marcado: () => j.js('t1.marcado()'),
    velhas: () => j.js('t1.velhas()'),
    /** Chama no xterm da página o que o app não tem. */
    xterm: async (codigo) => { const r = await j.js(`t1.x.${codigo}`); await j.js('t1.quadros(3)'); return r; },
    /** Um ponto da tela, na metade esquerda da célula: o xterm põe ali o começo (ou o fim) da seleção. */
    async ponto(coluna, linha) {
      const c = await j.js('t1.celula()');
      return { x: Math.round(c.x + (coluna + 0.2) * c.l), y: Math.round(c.y + (linha + 0.5) * c.a) };
    },
    async cliques(vezes, coluna, linha) {
      const p = await t.ponto(coluna, linha);
      for (let n = 1; n <= vezes; n++) j.apertar(p, n);
      await esperar(60); await j.js('t1.quadros(3)');
    },
    async arrastar(de, ate, modifiers = []) {
      const [a, b] = [await t.ponto(...de), await t.ponto(...ate)];
      const meio = { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) };
      j.pagina.sendInputEvent({ type: 'mouseMove', ...a, modifiers });
      j.pagina.sendInputEvent({ type: 'mouseDown', ...a, button: 'left', clickCount: 1, modifiers });
      for (const p of [meio, b]) { j.pagina.sendInputEvent({ type: 'mouseMove', ...p, button: 'left', modifiers: ['leftButtonDown', ...modifiers] }); await esperar(40); }
      j.pagina.sendInputEvent({ type: 'mouseUp', ...b, button: 'left', clickCount: 1, modifiers });
      await esperar(60); await j.js('t1.quadros(3)');
    },
    /** A roda do mouse: `voltas` para cima, uma por vez; negativo, para baixo. */
    async roda(voltas) {
      const p = await t.ponto(10, 10);
      for (let i = 0; i < Math.abs(voltas); i++) {
        j.pagina.sendInputEvent({ type: 'mouseWheel', ...p, deltaX: 0, deltaY: 120 * Math.sign(voltas), wheelTicksY: Math.sign(voltas), canScroll: true });
        await esperar(30);
      }
      await esperar(60); await j.js('t1.quadros(3)');
    },
    /** O fundo e as letras marcadas têm de ser as mesmas, e as de `esperado`. */
    async conferirMarcado(esperado, oQue) { assert.deepEqual(await t.marcado(), { fundo: esperado, letras: esperado }, oQue); },
    async semVelhas(oQue) { assert.deepEqual(await t.velhas(), [], `${oQue}: linhas velhas na tela`); },
  };
  await j.clicar(aba('t1'));
  if (n > 0) await t.saida(1, n);
  return { j, t };
}

/** As linhas `de` a `ate` da saída, como aparecem. */
const linhasDaSaida = (de, ate) => Array.from({ length: ate - de + 1 }, (_v, i) => `linha ${de + i} da saída`);

module.exports = {
  // Antes, cada linha que rolava desenhava a tela toda duas vezes, e quem lia o histórico a via ser refeita sem nada ter mudado.
  async 'rolagem do terminal: sem nada marcado, a linha que chega e a volta da roda desenham a tela uma vez, e o histórico que a pessoa lê não é desenhado de novo'(abre) {
    const { j, t } = await comSaida(abre, 200);
    const altura = (await t.linhas()).length;
    const aoChegar = (n) => j.js(`t1.desenhos(() => t1.escrever('linha ${n} da saída\\r\\n'))`);
    const aoRolar = (n) => j.js(`t1.desenhos(() => t1.x.scrollLines(${n}))`); // a roda chama o mesmo
    assert.deepEqual(await aoChegar(201), [altura], 'no fim da saída');
    // Um clique no terminal deixa no xterm um ponto de partida sem texto: não é seleção.
    await t.cliques(1, 4, 5);
    assert.deepEqual(await aoChegar(202), [altura], 'depois de um clique');
    await t.cliques(2, 2, 5); await t.cliques(1, 4, 5);
    assert.deepEqual(await aoChegar(203), [altura], 'depois de marcar e desmarcar');
    assert.deepEqual(await aoRolar(-3), [altura], 'a roda, saindo do fim');
    assert.deepEqual(await aoRolar(-3), [altura], 'a roda, um pouco acima do fim');
    assert.deepEqual(await aoChegar(204), [altura], 'um pouco acima do fim');
    await t.escrever('\x1b[5;1H');
    assert.deepEqual(await j.js(`t1.desenhos(() => t1.escrever('\\r\\x1b[2Ktrabalhando'))`), [1], 'a CLI refaz uma linha, sem rolar');
    await t.escrever(`\x1b[${altura};1H`);
    await t.roda(20);
    assert.ok((await t.lugar())[0] > altura, 'lendo o histórico');
    assert.deepEqual(await aoRolar(-3), [altura], 'a roda, no histórico');
    const lendo = await t.linhas();
    assert.deepEqual(await aoChegar(205), [], 'quem lê o histórico');
    assert.deepEqual(await t.linhas(), lendo);
    await t.roda(-60);
    assert.deepEqual((await t.linhas()).slice(-3), ['linha 204 da saída', 'linha 205 da saída', '']);
  },

  async 'rolagem do terminal: uma volta da roda anda 3 linhas, com a saída parada ou chegando'(abre) {
    const { j, t } = await comSaida(abre, 300);
    const primeira = async () => Number((await t.linhas())[0].split(' ')[1]);
    const noFim = await primeira();
    for (const [voltas, andou] of [[1, 3], [1, 6], [2, 12], [-1, 9]]) {
      await t.roda(voltas);
      assert.equal(await primeira(), noFim - andou, `depois de ${voltas}`);
    }
    await j.js(`window.saida = setInterval(() => window.falso.dados('t1', 'mais uma\\r\\n'), 5)`);
    const antes = await primeira();
    await t.roda(5); // a vista não anda com a saída: só com a roda
    assert.equal(await primeira(), antes - 15, 'com a saída chegando');
    await j.js('clearInterval(window.saida)');
    await t.semVelhas('depois da roda');
  },

  // Cada caso aqui só se acertava na tela por causa do desenho a mais: a saída muda ou tira do lugar linhas à vista, e o xterm, pela
  // conta das linhas que mudaram, não as desenharia.
  async 'rolagem do terminal: com a vista um pouco acima do fim, no começo do histórico ou com ele apagado, a tela mostra o que o terminal guarda'(abre) {
    const { t } = await comSaida(abre, 300);
    const altura = (await t.linhas()).length;
    // O Codex escreve a conversa numa região acima da parte fixa dele: a região rola, e o que fica embaixo desce na vista.
    await t.roda(1);
    await t.escrever(`\x1b[1;${altura - 6}r\x1b[${altura - 6};1H\r\numa\r\nduas\x1b[r\x1b[${altura};1H`);
    await t.semVelhas('região que rola');
    // Uma CLI refaz uma linha dela e, na mesma remessa, escreve mais: a linha refeita sobe e sai da conta.
    await t.roda(-5); await t.roda(2);
    await t.escrever(`\x1b[2;1H\x1b[2Krefeita\x1b[${altura};1H` + 'mais\r\n'.repeat(8));
    assert.ok((await t.linhas()).includes('refeita'), JSON.stringify(await t.linhas()));
    await t.semVelhas('linha refeita que subiu');
    // O mesmo, com mais do que uma tela de saída na remessa: a vista fica só com histórico, e a linha refeita está nele.
    await t.roda(-20); await t.roda(2);
    await t.escrever(`\x1b[2;1H\x1b[2Krefeita de novo\x1b[${altura};1H` + 'mais\r\n'.repeat(altura + 5));
    assert.ok((await t.lugar())[0] >= altura);
    assert.ok((await t.linhas()).includes('refeita de novo'), JSON.stringify(await t.linhas()));
    await t.semVelhas('linha refeita que entrou no histórico');
    // O histórico apagado com a pessoa lendo: o que ela lia não existe mais.
    await t.roda(40);
    assert.ok((await t.lugar())[0] > altura);
    await t.escrever('\x1b[3J');
    assert.deepEqual((await t.lugar()), [0, 0]);
    await t.semVelhas('histórico apagado');
  },

  async 'rolagem do terminal: no começo de um histórico cheio, a saída que apaga as linhas mais antigas aparece'(abre) {
    const { t } = await comSaida(abre, 0);
    await t.xterm('options.scrollback = 100');
    await t.saida(1, 400);
    await t.xterm('scrollToTop()');
    const antes = await t.linhas();
    await t.saida(401, 403);
    assert.equal((await t.lugar())[1], 0);
    const [a, b] = [antes, await t.linhas()].map((l) => Number(l[0].split(' ')[1]));
    assert.equal(b, a + 3, 'as 3 mais antigas saíram');
    await t.semVelhas('começo do histórico');
    // Um pouco abaixo do começo, a vista fica no mesmo texto até ele sair do histórico.
    await t.xterm('scrollLines(2)');
    const lendo = await t.linhas();
    await t.saida(404, 405);
    assert.deepEqual(await t.linhas(), lendo);
    await t.saida(406, 410);
    assert.equal(Number((await t.linhas())[0].split(' ')[1]), Number(lendo[0].split(' ')[1]) + 5);
    await t.semVelhas('texto que saiu do histórico');
  },

  // O terminal encolhe com a conversa à vista, um programa abre em tela cheia e a janela cresce. O xterm falhava ao ler a região que rola
  // perto do fim, e daí em diante aquele terminal não mostrava mais nada: corrigirAlternativa, em componentes/xterm-pausa.ts.
  async 'rolagem do terminal: com um programa em tela cheia, a janela que cresce não cala o terminal, e a tela é a de um aberto já no tamanho'(abre) {
    const { j, t } = await comSaida(abre, 100);
    const janela = async (alto, chegou) => { j.janela.setContentSize(1280, alto); await j.ate(chegou, `janela com ${alto} de altura`); await j.js('t1.quadros(3)'); };
    const antes = await t.linhas();
    const altura = antes.length;
    await janela(500, `t1.x.rows < ${altura - 5}`);
    const baixa = await j.js('t1.x.rows');
    await t.escrever('\x1b[?1049h' + Array.from({ length: altura }, (_v, i) => `linha ${i}`).join('\r\n'));
    assert.deepEqual(await t.lugar(), [0, 0]);
    assert.equal(await j.js('t1.x.buffer.active.length'), baixa, 'a tela cheia não guarda histórico');
    await janela(700, `t1.x.rows > ${baixa + 5}`);
    const alta = await j.js('t1.x.rows');
    // Sem a resposta do xterm, a espera não acaba: 2 s bastam para saber que ele parou de ler.
    const leu = (texto) => j.js(`Promise.race([t1.escrever(${JSON.stringify(texto)}).then(() => true), new Promise((f) => { setTimeout(() => f(false), 2000); })])`);
    const regiao = `\x1b[${alta - 3};${alta - 1}r\x1b[${alta - 1};1H\r\numa\r\nduas\x1b[r`;
    assert.ok(await leu(regiao), 'a região que rola perto do fim');
    assert.deepEqual((await t.linhas()).slice(-4), ['', 'uma', 'duas', '']);
    await t.semVelhas('região que rola');
    // O programa redesenha no tamanho novo: o mesmo que num terminal que nunca mudou de tamanho.
    const redesenho = `\x1b[H\x1b[2J${Array.from({ length: alta + 4 }, (_v, i) => `conversa ${i}`).join('\r\n')}${regiao}`;
    assert.ok(await leu(redesenho), 'o redesenho');
    const novo = await j.js(`(async () => {
      const n = new t1.x.constructor({ cols: t1.x.cols, rows: t1.x.rows, windowsPty: t1.x.options.windowsPty });
      await new Promise((f) => { n.write(${JSON.stringify('\x1b[?1049h' + redesenho)}, f); });
      const b = n.buffer.active;
      const linhas = Array.from({ length: b.length }, (_v, i) => b.getLine(i).translateToString(true));
      n.dispose();
      return linhas;
    })()`);
    assert.deepEqual(await t.linhas(), novo);
    await t.semVelhas('redesenhada');
    // De volta à conversa: ela não mudou, e a saída continua aparecendo.
    assert.ok(await leu('\x1b[?1049l'), 'de volta');
    await janela(800, `t1.x.rows === ${altura}`);
    await t.escrever('\r\ndepois');
    const fim = (await t.linhas()).filter(Boolean);
    assert.deepEqual(fim.slice(-3), ['linha 99 da saída', 'linha 100 da saída', 'depois']);
    await t.semVelhas('de volta');
  },

  // O lugar da vista também muda sem ninguém rolar nem sair nada: a quebra das linhas é refeita, o histórico diminui… A saída seguinte, numa
  // remessa só, a leva de novo para longe do fim.
  async 'rolagem do terminal: quem lê o histórico vê a saída que chega depois de mudar a largura, a altura, as linhas guardadas ou a fonte, de apagar o histórico e de voltar à vista'(abre) {
    const { j, t } = await comSaida(abre, 0, { largura: 760, terminais: [term(1, 'codex'), term(2, 'claude')] });
    const [colunas, altura] = await j.js('[t1.x.cols, t1.x.rows]');
    const janela = async (largura, alto, chegou) => { j.janela.setContentSize(largura, alto); await j.ate(chegou, `janela de ${largura} x ${alto}`); await j.js('t1.quadros(3)'); };
    const alargar = () => janela(1500, 800, `t1.x.cols > ${colunas + 20}`);
    const casos = [
      ['mais larga', 16, alargar],
      ['mais estreita', 5, () => t.xterm(`resize(${colunas - 25}, ${altura})`)],
      ['mais alta', 16, () => janela(760, 1000, `t1.x.rows > ${altura}`)],
      ['mais baixa', 16, () => janela(760, 600, `t1.x.rows < ${altura}`)],
      ['menos linhas guardadas', 16, () => t.xterm('options.scrollback = 30')],
      ['mais linhas guardadas', 16, () => t.xterm('options.scrollback = 5000')],
      // A fonte menor cabe mais vezes na mesma largura.
      ['outra fonte', 16, async () => { await t.xterm('options.fontSize = 9'); await t.xterm(`resize(${colunas + 40}, ${altura})`); }],
      ['histórico apagado', 16, () => t.escrever('\x1b[3J')],
      ['mais larga, fora da vista', 16, async () => { await j.clicar(aba('t2')); await j.assentar(); j.janela.setContentSize(1500, 800); await j.assentar(); await j.clicar(aba('t1')); await j.ate(`t1.x.cols > ${colunas + 20}`, 'alargou'); await j.assentar(); }],
    ];
    const errados = [];
    for (const [nome, voltas, mudar] of casos) {
      await janela(760, 800, 'true');
      await j.js(`(() => { const { x } = t1; x.options.fontSize = 13; x.options.scrollback = 1000; x.reset(); x.resize(${colunas}, ${altura}); })()`);
      await t.escrever(Array.from({ length: 150 }, (_v, i) => `conversa ${i + 1} ${'x'.repeat(colunas)}\r\n`).join(''));
      await t.roda(voltas);
      await mudar();
      const linhas = await j.js('t1.x.rows');
      // A CLI reescreve a conversa na tela nova.
      await t.escrever('\x1b[H\x1b[J' + Array.from({ length: 2 * linhas + 10 }, (_v, i) => `reescrita ${i + 1}`).join('\r\n'));
      const velhas = await t.velhas();
      if (velhas.length > 0) errados.push(`${nome}: ${velhas.length} de ${linhas}`);
    }
    assert.deepEqual(errados, [], 'linhas velhas na tela');
  },

  // Entre abrir e fechar a saída sincronizada (modo 2026), o xterm segura o desenho das linhas por até 1 s. Só a seleção, que ele refaz a cada
  // rolagem, desenha nesse tempo.
  async 'rolagem do terminal: com a saída sincronizada aberta, a roda e a saída aparecem logo, mesmo com um bloco emendado no outro'(abre) {
    const { j, t } = await comSaida(abre, 300);
    const espera = async (acao, oQue) => { const n = await j.js(`t1.espera(() => ${acao})`); assert.ok(n <= 4, `${oQue}: ${n} quadros`); };
    await j.js(`new Promise((f) => { t1.x.write('\\x1b[?2026h\\x1b[H', f); })`);
    await espera('t1.x.scrollLines(-60)', 'a roda');
    await espera('t1.x.scrollLines(-3)', 'a roda, de novo');
    await t.escrever('\x1b[?2026l'); await t.xterm('scrollToBottom()');
    await espera(`new Promise((f) => { t1.x.write('\\x1b[?2026h\\x1b[' + t1.x.rows + ';1Huma\\r\\nduas\\r\\n', f); })`, 'a saída, no fim dela');
    // Cada remessa fecha um bloco e abre o seguinte: no quadro, há sempre um aberto.
    const mudou = (aCadaQuadro) => j.js(`(async () => {
      const tela = () => t1.linhas().join('\\n');
      let vezes = 0;
      for (let i = 0; i < 30; i++) {
        const antes = tela();
        await new Promise((f) => { t1.x.write('emendada ' + i + '\\r\\n\\x1b[?2026l\\x1b[?2026h', f); });
        ${aCadaQuadro}
        await t1.quadros(1);
        if (tela() !== antes) vezes++;
      }
      return vezes;
    })()`);
    const noFim = await mudou('');
    assert.ok(noFim >= 25, `blocos emendados, no fim da saída: a tela mudou em ${noFim} de 30 quadros`);
    await t.xterm('scrollLines(-100)');
    const lendo = await mudou('t1.x.scrollLines(-1);');
    assert.ok(lendo >= 25, `blocos emendados, com a roda: a tela mudou em ${lendo} de 30 quadros`);
    await t.escrever('\x1b[?2026l');
    await t.semVelhas('depois de fechar');
  },

  async 'rolagem do terminal: o sublinhado do link sob o mouse não fica preso quando a saída tira o link do lugar'(abre) {
    const { j, t } = await comSaida(abre, 0);
    const mouse = async (coluna, linha) => { j.pagina.sendInputEvent({ type: 'mouseMove', ...await t.ponto(coluna, linha) }); await esperar(100); await j.js('t1.quadros(2)'); };
    const sublinhados = () => j.js('t1.sublinhados()');
    const link = (n) => `\x1b]8;;https://exemplo.com/${n}\x1b\\link ${n}\x1b]8;;\x1b\\ fim`;
    // Histórico cheio: cada linha nova apaga a mais antiga, e o texto à vista muda de número no histórico sem sair do lugar na tela.
    await t.xterm('options.scrollback = 200');
    const altura = await j.js('t1.x.rows');
    await t.escrever(Array.from({ length: 400 }, (_v, i) => `${link(i + 1)}\r\n`).join(''));
    await t.xterm('scrollLines(-100)');
    const alvo = [10, (await t.linhas())[10].replace(' fim', '')];
    await mouse(2, 10);
    assert.deepEqual(await sublinhados(), [alvo]);
    await t.saida(1, 7);
    for (const s of await sublinhados()) assert.deepEqual(s, alvo, 'com a saída, só o que está sob o mouse');
    await mouse(60, 30);
    assert.deepEqual(await sublinhados(), [], 'no histórico, o mouse saiu');
    // No fim da saída: o link na parte fixa da CLI, e a região de cima rola.
    await t.xterm('scrollToBottom()');
    const regiao = (texto) => `\x1b[1;${altura - 6}r\x1b[${altura - 6};1H${texto}\x1b[r\x1b[${altura};1H`;
    await t.escrever(`\x1b[${altura - 2};1H\x1b[2K${link('fixo')}\x1b[${altura};1H`);
    await mouse(2, altura - 3);
    assert.deepEqual(await sublinhados(), [[altura - 3, 'link fixo']]);
    await t.escrever(regiao('\r\numa\r\nduas\r\ntrês'));
    await mouse(60, 5);
    assert.deepEqual(await sublinhados(), [], 'na parte fixa, o mouse saiu');
    await t.semVelhas('depois dos links');
  },

  async 'rolagem do terminal: em sequências sorteadas de saída, rolagem, tamanho e tela alternativa, a tela é sempre a de um desenho completo'(abre) {
    const { j } = await comSaida(abre, 120);
    const r = await j.js(`(async () => {
      const { x } = t1;
      x.options.scrollback = 150;
      const { cols, rows } = x;
      // mulberry32: só conta com inteiros de 32 bits, sem passar da precisão dos números do JavaScript, o que faria a sequência se repetir.
      let semente = 20261215;
      const sorte = (n) => {
        semente = (semente + 0x6D2B79F5) | 0;
        let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return Math.floor(((t ^ (t >>> 14)) >>> 0) / 4294967296 * n);
      };
      let n = 0;
      // Cada linha é diferente das outras: uma fora do lugar aparece. Uma em cada três é comprida, e a quebra dela muda com a largura.
      const texto = () => '\\x1b[3' + sorte(8) + 'mtexto ' + (++n) + (sorte(3) ? '' : ' ' + 'x'.repeat(60 + sorte(120))) + '\\x1b[0m';
      const varias = (quantas) => Array.from({ length: quantas }, () => texto() + '\\r\\n').join('');
      const saidas = [
        () => varias(1 + sorte(6)), () => varias(30 + sorte(60)), () => varias(60 + sorte(60)), () => varias(60 + sorte(200)), texto,
        () => '\\x1b[' + (1 + sorte(x.rows)) + ';' + (1 + sorte(20)) + 'H' + texto(), () => '\\x1b[' + (1 + sorte(x.rows)) + ';1H\\x1b[2K' + texto() + '\\x1b[' + x.rows + ';1H' + varias(sorte(2 * x.rows)),
        () => { const a = 1 + sorte(x.rows - 2), b = a + 1 + sorte(x.rows - a - 1); return '\\x1b[' + a + ';' + b + 'r\\x1b[' + b + ';1H' + varias(1 + sorte(4)) + '\\x1b[r\\x1b[' + x.rows + ';1H'; },
        () => { const b = 3 + sorte(x.rows - 4); return '\\x1b[1;' + b + 'r\\x1b[' + b + ';1H' + varias(1 + sorte(40)) + '\\x1b[r\\x1b[' + x.rows + ';1H'; },
        () => '\\x1b[' + (1 + sorte(3)) + 'S' + texto(), () => '\\x1b[H\\x1bM' + texto(), () => '\\x1b[' + (1 + sorte(5)) + 'L' + texto(), () => '\\x1b[' + (1 + sorte(5)) + 'M',
        () => '\\x1b[3J', () => '\\x1b[H\\x1b[2J' + texto(), () => '\\x1b[H\\x1b[J' + varias(1 + sorte(80)), () => '\\x1b[?1049h' + varias(1 + sorte(50)), () => '\\x1b[?1049l' + texto(),
        () => '\\x1b[?2026h' + varias(1 + sorte(10)) + '\\x1b[?2026l', () => '\\x1b[?2026h' + varias(sorte(4)), () => varias(sorte(4)) + '\\x1b[?2026l',
      ];
      const acoes = {
        roda: () => x.scrollLines(-3), sobe: () => x.scrollLines(-1 - sorte(2 * x.rows)), sobeUmaTela: () => x.scrollLines(-x.rows - sorte(6)), desce: () => x.scrollLines(1 + sorte(x.rows)), comeco: () => x.scrollToTop(), fim: () => x.scrollToBottom(),
        largura: () => x.resize(40 + sorte(100), x.rows), altura: () => x.resize(x.cols, 15 + sorte(30)), guardadas: () => { x.options.scrollback = [60, 150, 400][sorte(3)]; },
      };
      const nomes = Object.keys(acoes);
      const mandar = (s) => new Promise((f) => { feito.push(s.length > 120 ? s.slice(0, 120) + '… ' + s.length : s); x.write(s, f); });
      // Sozinhas, estas quase nunca saem em seguida: uma conversa, a pessoa sobe, só a largura muda e a CLI escreve.
      const mudarLendo = async () => {
        feito.push('lendo'); x.scrollToBottom(); x.options.scrollback = 400; x.resize(50 + sorte(40), x.rows); await mandar('\\x1b[?2026l\\x1b[?1049l\\x1b[r' + varias(160)); await t1.quadros(1);
        x.scrollLines(-1 - sorte(2 * x.rows)); await t1.quadros(2); x.resize(50 + sorte(110), x.rows); await t1.quadros(2);
        await mandar(['', '\\x1b[H\\x1b[J', '\\x1b[2;1H\\x1b[2K'][sorte(3)] + varias(1 + sorte(2 * x.rows)));
      };
      const errados = [];
      let [feito, conferidas] = [[], 0];
      for (let passo = 0; passo < 150; passo++) {
        if (sorte(4) === 0) await mudarLendo(); else for (let k = 1 + sorte(3); k > 0; k--) {
          if (sorte(5) < 2) { const nome = nomes[sorte(nomes.length)]; feito.push(nome); acoes[nome](); await t1.quadros(sorte(2)); continue; }
          await mandar(saidas[sorte(saidas.length)]());
        }
        // Com a saída sincronizada aberta, a tela ainda não está pronta; ao fechar, o xterm desenha tudo.
        if (x.modes.synchronizedOutputMode) { if (sorte(2)) await mandar('\\x1b[?2026l'); continue; }
        if (sorte(4) === 0) continue; // conferir acerta a tela: nem sempre, para um erro antigo também aparecer
        await t1.quadros(2);
        const velhas = await t1.velhas();
        conferidas++;
        if (velhas.length > 0) errados.push({ passo, feito: feito.slice(-12), velhas: velhas.length, vista: [x.buffer.active.baseY, x.buffer.active.viewportY, x.cols, x.rows] });
        feito = [];
      }
      x.resize(cols, rows);
      return { errados: errados.slice(0, 3), quantos: errados.length, conferidas };
    })()`);
    assert.deepEqual([r.quantos, r.errados], [0, []]);
    assert.ok(r.conferidas > 60, `só ${r.conferidas} conferidas`);
  },

  async 'seleção no terminal: arrastar, clique duplo, clique triplo e por coluna (Alt) marcam na tela o texto que se copia; um clique desmarca'(abre) {
    const { j, t } = await comSaida(abre, 100);
    const tela = await t.linhas();
    const copiavel = () => j.js('t1.x.getSelection()').then((s) => s.split('\r\n'));
    const conferir = async (esperado, oQue) => {
      await t.conferirMarcado(esperado, oQue);
      assert.deepEqual(await copiavel(), esperado, `${oQue}: o que se copia`);
      await t.cliques(1, 30, 3);
      await t.conferirMarcado([], `${oQue}: desmarcou`);
      assert.equal(await j.js('t1.x.hasSelection()'), false);
    };
    await t.arrastar([6, 4], [5, 7]);
    await conferir([tela[4].slice(6), tela[5], tela[6], tela[7].slice(0, 5)], 'arrastar');
    await t.arrastar([8, 9], [2, 8]); // de baixo para cima
    await conferir([tela[8].slice(2), tela[9].slice(0, 8)], 'arrastar para cima');
    await t.cliques(2, 2, 6);
    await conferir(['linha'], 'clique duplo');
    await t.cliques(3, 2, 6);
    await conferir([tela[6]], 'clique triplo');
    await t.arrastar([2, 10], [8, 13], ['alt']);
    // Uma peça só de fundo, e as letras de cada linha nela.
    await conferir([10, 11, 12, 13].map((l) => tela[l].slice(2, 8)), 'por coluna');
    assert.deepEqual((await j.pedidos()).escrever, [], 'nada disso chega à CLI');
    await t.semVelhas('depois das seleções');
  },

  async 'seleção no terminal: selecionar tudo e selecionar por programa marcam na tela, saem ao limpar e voltam ao marcar de novo'(abre) {
    const { j, t } = await comSaida(abre, 100);
    const tela = await t.linhas();
    await t.xterm('selectAll()');
    await t.conferirMarcado(tela, 'tudo');
    await t.roda(5); // a vista toda continua marcada em qualquer lugar do histórico
    await t.conferirMarcado(linhasDaSaida(Number(tela[0].split(' ')[1]) - 15, Number(tela[0].split(' ')[1]) - 16 + tela.length), 'tudo, no histórico');
    await t.xterm('clearSelection()');
    await t.conferirMarcado([], 'limpou');
    // Como uma busca faria: vai à linha e marca o achado; o seguinte toma o lugar dele.
    await t.xterm('scrollToLine(20)');
    await t.xterm('select(6, 25, 2)');
    await t.conferirMarcado(['26'], 'o primeiro achado');
    await t.xterm('select(0, 27, 8)');
    await t.conferirMarcado(['linha 28'], 'o seguinte');
    await t.saida(101, 110); // quem lê o histórico vê o achado no mesmo lugar, com a saída chegando
    await t.conferirMarcado(['linha 28'], 'com a saída chegando');
    await t.xterm('selectLines(29, 30)');
    await t.conferirMarcado(['linha 30 da saída', 'linha 31 da saída'], 'linhas inteiras');
    await t.xterm('clearSelection()');
    await t.conferirMarcado([], 'limpou de novo');
    await t.cliques(2, 2, 6);
    await t.conferirMarcado(['linha'], 'marcado de novo, com o mouse');
    assert.equal(await j.js('t1.x.getSelection()'), 'linha');
    await t.semVelhas('depois das seleções');
  },

  async 'seleção no terminal: a marca anda com o texto na roda e na saída, sai da vista e volta no mesmo lugar'(abre) {
    const { j, t } = await comSaida(abre, 200);
    const tela = await t.linhas();
    const marcado = [tela[10].slice(3), tela[11].slice(0, 9)];
    const onde = () => j.js(`Math.round((t1.x.element.querySelector('.xterm-selection > div').getBoundingClientRect().top - t1.celula().y) / t1.celula().a)`);
    await t.arrastar([3, 10], [9, 11]);
    await t.conferirMarcado(marcado, 'marcado');
    await t.roda(2);
    assert.deepEqual([await t.marcado(), await onde()], [{ fundo: marcado, letras: marcado }, 16], 'a roda: 6 linhas para baixo');
    await t.saida(201, 205);
    assert.deepEqual([await t.marcado(), await onde()], [{ fundo: marcado, letras: marcado }, 16], 'a saída não tira a vista do lugar');
    await t.roda(20); // sai da vista, por baixo
    await t.conferirMarcado([], 'fora da vista');
    await t.roda(-40); // ao fim da saída: 5 linhas acima de onde foi marcado
    assert.deepEqual([await t.marcado(), await onde()], [{ fundo: marcado, letras: marcado }, 5], 'de volta ao fim');
    await t.saida(206, 208);
    assert.deepEqual([await t.marcado(), await onde()], [{ fundo: marcado, letras: marcado }, 2], 'sobe com a saída');
    await t.saida(209, 212);
    await t.conferirMarcado([], 'saiu por cima');
    await t.roda(1);
    await t.conferirMarcado(marcado, 'a roda a traz de volta');
    assert.equal(await j.js('t1.x.getSelection()'), marcado.join('\r\n'));
    await t.semVelhas('depois de rolar');
  },

  async 'seleção no terminal: copiar pelo atalho tira a marca da tela, e nem a saída nem outro tamanho de janela a trazem de volta'(abre) {
    const { j, t } = await comSaida(abre, 100, { config: { atalhos: { 'terminal.copiar': 'Ctrl+C' } } });
    const tela = await t.linhas();
    await t.arrastar([0, 5], [7, 6]);
    await t.conferirMarcado([tela[5], tela[6].slice(0, 7)], 'marcado');
    assert.equal(await j.sintetica('C'), true);
    await j.js('t1.quadros(3)');
    assert.deepEqual(await j.copiados(), [['copy', `${tela[5]}\r\n${tela[6].slice(0, 7)}`]]);
    await t.conferirMarcado([], 'copiado');
    const colunas = await j.js('t1.x.cols');
    j.janela.setContentSize(1000, 800);
    await j.ate(`t1.x.cols < ${colunas}`, 'o terminal estreitou');
    await t.saida(101, 103);
    await t.conferirMarcado([], 'outra largura');
    await t.arrastar([0, 5], [7, 6]);
    assert.equal((await t.marcado()).fundo.length, 2, 'marcar de novo');
    const linhas = await j.js('t1.x.rows');
    j.janela.setContentSize(1000, 600); // outra altura: o xterm desmarca
    await j.ate(`t1.x.rows < ${linhas}`, 'o terminal perdeu linhas');
    await t.saida(104, 106);
    await t.conferirMarcado([], 'outra altura');
    await t.semVelhas('depois dos tamanhos');
  },

  async 'seleção no terminal: com o histórico cheio, um clique não vira marca com a saída, e a marca cujo texto saiu do histórico some'(abre) {
    const { j, t } = await comSaida(abre, 0);
    await t.xterm('options.scrollback = 50');
    await t.saida(1, 300);
    await t.cliques(2, 2, 5); await t.cliques(1, 4, 5);
    for (const [de, ate] of [[301, 303], [304, 320]]) { await t.saida(de, ate); await t.conferirMarcado([], `clique, e até a linha ${ate}`); }
    const tela = await t.linhas();
    await t.arrastar([3, 2], [9, 4]);
    await t.roda(40); // ao começo do histórico
    assert.equal((await t.lugar())[1], 0);
    await t.saida(321, 350);
    assert.equal(await j.js('t1.x.hasSelection()'), true, 'o texto ainda está no histórico');
    await t.saida(351, 450);
    assert.equal(await j.js('t1.x.hasSelection()'), false, `${tela[2]} saiu do histórico`);
    await t.conferirMarcado([], 'saiu do histórico');
    // A marca que fica sem texto: a primeira linha dela sai, e o fim passa a ser o mesmo ponto do começo.
    await t.arrastar([3, 0], [3, 1]);
    assert.equal((await t.marcado()).fundo.length, 2);
    await t.saida(451, 451);
    assert.equal(await j.js('t1.x.hasSelection()'), false);
    await t.conferirMarcado([], 'ficou sem texto');
    await t.semVelhas('depois de sair do histórico');
    await t.xterm('scrollToBottom()');
    await t.cliques(2, 2, 6);
    await t.conferirMarcado(['linha'], 'marcar de novo');
  },

  async 'seleção no terminal: limpar com texto marcado e entrar e sair da tela alternativa não deixam marca nem linha velha'(abre) {
    const { j, t } = await comSaida(abre, 100);
    const tela = await t.linhas();
    const altura = tela.length;
    await t.cliques(2, 2, 6);
    await t.escrever('\x1b[?1049h\x1b[Htela alternativa');
    await t.conferirMarcado([], 'na tela alternativa');
    assert.deepEqual((await t.linhas()).filter(Boolean), ['tela alternativa']);
    await t.escrever('\r\n' + Array.from({ length: altura + 5 }, (_v, i) => `alternativa ${i}`).join('\r\n'));
    assert.equal((await t.linhas()).at(-1), `alternativa ${altura + 4}`);
    await t.cliques(2, 2, 6);
    await t.conferirMarcado(['alternativa'], 'marcado nela');
    await t.escrever('\x1b[?1049l');
    await t.conferirMarcado([], 'de volta');
    assert.deepEqual(await t.linhas(), tela);
    // Limpar não desmarca: o xterm guarda o lugar da marca, e o que se escreve nele depois aparece marcado. Com clear(), o lugar fica além do
    // fim, porque ele conta desde o começo do histórico; com o que a CLI manda, continua o mesmo na tela.
    const casos = [['pelo xterm', () => t.xterm('clear()'), []], ['pela CLI', () => t.escrever('\x1b[H\x1b[2J\x1b[3J'), ['nha 7 da saída', 'linha']]];
    for (const [como, limpar, noLugar] of casos) {
      await t.saida(1, 100);
      await t.arrastar([2, 6], [5, 7]);
      assert.equal((await t.marcado()).fundo.length, 2, `${como}: marcado antes de limpar`);
      await limpar();
      assert.deepEqual((await t.linhas()).filter(Boolean), [], `${como}: limpo`);
      assert.deepEqual((await t.marcado()).letras.filter(Boolean), [], `${como}: nenhuma letra marcada`);
      await t.semVelhas(`${como}: limpo`);
      await t.saida(1, 10);
      await t.conferirMarcado(noLugar, `${como}: com mais saída`);
      await t.xterm('clearSelection()');
      await t.saida(11, 60);
      await t.conferirMarcado([], `${como}: desmarcado`);
      assert.equal((await t.linhas()).at(-2), 'linha 60 da saída');
      await t.semVelhas(`${como}: saída depois de limpar`);
    }
  },

  async 'seleção no terminal: ao trocar de tema, as letras e a marca ganham as cores novas, e a marca fica no lugar'(abre) {
    const { j, t } = await comSaida(abre, 100);
    const cores = () => j.js(`(() => { const cor = (s, p) => getComputedStyle(t1.x.element.querySelector(s))[p];
      return { texto: cor('.xterm-rows', 'color'), fundo: cor('.xterm-scrollable-element', 'backgroundColor'), marca: cor('.xterm-selection > div', 'backgroundColor'), letra: cor('.xterm-decoration-top', 'backgroundColor') }; })()`);
    await t.cliques(2, 2, 6);
    const antes = await cores();
    assert.equal(antes.marca, antes.letra);
    // Pela tela do app: Configurações > Tema > Instalados > Claro, e de volta ao terminal.
    await j.configuracoes('tema');
    await j.clicar('#ap-aba-instalados');
    await j.js(`[...document.querySelectorAll('.ap-tema')].find((c) => c.querySelector('.ap-nome').textContent === 'Claro').querySelector('.ap-acao').click()`);
    await j.clicar('[data-foco="nav-terminais"]');
    await j.ate(`getComputedStyle(document.documentElement).colorScheme === 'light' && !t1.x.element.closest('[inert], [hidden]')`, 'de volta ao terminal, no tema claro');
    await j.assentar();
    const depois = await cores();
    for (const c of ['texto', 'fundo', 'marca']) assert.notEqual(depois[c], antes[c], c);
    assert.equal(depois.marca, depois.letra);
    await t.conferirMarcado(['linha'], 'no outro tema');
    // Com o terminal à vista, o tema chega pelo mesmo aviso.
    await t.cliques(1, 30, 3);
    await j.js(`document.documentElement.style.setProperty('--texto', '#102030'); document.dispatchEvent(new CustomEvent('tema-aplicado')); t1.quadros(3)`);
    assert.equal(await j.js(`getComputedStyle(t1.x.element.querySelector('.xterm-rows')).color`), 'rgb(16, 32, 48)');
    await t.saida(101, 103);
    await t.conferirMarcado([], 'desmarcou');
    await t.semVelhas('no outro tema');
  },

  // O que estava marcado antes de esconder e continua marcado: "terminais escondidos", em guardadas.cjs.
  async 'seleção no terminal: marcado ou desmarcado fora da vista, o terminal volta com a marca de agora, e ela ainda sai'(abre) {
    const { j, t } = await comSaida(abre, 100, { terminais: [term(1, 'codex'), term(2, 'claude')] });
    const tela = await t.linhas();
    const fora = async (acao) => {
      await j.clicar(aba('t2')); await j.assentar();
      assert.equal(await j.js(`t1.x.element.closest('.ct-corpo').inert`), true);
      await acao();
      await j.clicar(aba('t1')); await j.assentar();
    };
    await t.arrastar([3, 10], [9, 11]);
    await fora(async () => { await t.xterm('clearSelection()'); await t.saida(101, 105); });
    await t.conferirMarcado([], 'desmarcado fora da vista');
    assert.equal((await t.linhas()).at(-2), 'linha 105 da saída');
    await t.semVelhas('desmarcado fora da vista');
    const linha = (await t.lugar())[1] + 4;
    await fora(() => t.xterm(`select(0, ${linha}, 8)`));
    await t.conferirMarcado([`linha ${Number(tela[4].split(' ')[1]) + 5}`], 'marcado fora da vista');
    await t.saida(106, 107);
    await t.conferirMarcado([`linha ${Number(tela[4].split(' ')[1]) + 5}`], 'com mais saída');
    await t.cliques(1, 30, 3);
    await t.conferirMarcado([], 'desmarcado à vista');
    await t.saida(108, 110);
    await t.conferirMarcado([], 'com mais saída, desmarcado');
    await t.semVelhas('depois de voltar');
  },
};
