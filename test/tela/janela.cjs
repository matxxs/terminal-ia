// Processo principal do teste da tela (quem chama é rodar.mjs). Só comportamento: mouse e teclado entram pelo
// Chromium (sendInputEvent), e cada teste abre a sua janela, que nunca aparece.
const { app, BrowserWindow, Menu } = require('electron');
const assert = require('node:assert/strict');
const { appendFileSync } = require('node:fs');
const path = require('node:path');

const PASTA = process.env.TELA_PASTA;
app.setPath('userData', path.join(PASTA, 'dados'));
app.setPath('sessionData', path.join(PASTA, 'dados'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {}); // entre um teste e outro não há janela

const escrever = (texto) => appendFileSync(process.env.TELA_SAIDA, texto + '\n');
const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });
const NOMES = { claude: 'Claude Code', codex: 'Codex', comum: 'Terminal' };
const term = (n, tipo, estado = 'ocioso') =>
  ({ id: `t${n}`, projetoId: 1, tipo, titulo: `${n} · ${NOMES[tipo]}`, nome: null, criadoEm: n, estado });

const TITULO = '.ct-btn-titulo';
const RECOLHER = '.ct-btn[aria-expanded]';
const MAXIMIZAR = '.ct-btn[aria-pressed]';
const FECHAR = '.ct-btn[aria-label^="Fechar"]';
const em = (tipo, seletor) => `[data-painel="${tipo}"] ${seletor}`;
const aba = (id) => `[data-aba="${id}"]`;

async function abrir(terminais, largura = 1640) {
  const w = new BrowserWindow({
    width: largura, height: 800, useContentSize: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-falso.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false,
      additionalArguments: ['--terminais=' + encodeURIComponent(JSON.stringify(terminais))],
    },
  });
  const pagina = w.webContents;
  const js = (codigo) => pagina.executeJavaScript(codigo);
  const j = {
    js,
    pedidos: () => js('window.falso.pedidos()'),
    estado: (id, e) => js(`window.falso.estado('${id}', '${e}')`),
    nome: (id, nome) => js(`window.falso.nome('${id}', ${JSON.stringify(nome)})`),
    /** Janela oculta só desenha quando pedem: sem isso o ResizeObserver não dispara. Cobre a espera do ajuste do xterm. */
    async assentar() { for (let i = 0; i < 3; i++) { await pagina.capturePage(); await esperar(80); } },
    async ate(codigo, oQue) {
      for (let i = 0; i < 100; i++) { if (await js(codigo)) return; await esperar(50); }
      assert.fail(`não aconteceu em 5 s: ${oQue}`);
    },
    meio: (seletor) => js(`(() => { const b = document.querySelector(${JSON.stringify(seletor)}).getBoundingClientRect();
      return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`),
    apertar({ x, y }, clickCount = 1) {
      for (const type of ['mouseDown', 'mouseUp']) pagina.sendInputEvent({ type, x, y, button: 'left', clickCount });
    },
    async clicar(seletor) { j.apertar(await j.meio(seletor)); await esperar(150); },
    async tecla(keyCode) {
      pagina.sendInputEvent({ type: 'keyDown', keyCode });
      if (keyCode === 'Enter') pagina.sendInputEvent({ type: 'char', keyCode: '\r' });
      if (keyCode.length === 1) pagina.sendInputEvent({ type: 'char', keyCode });
      pagina.sendInputEvent({ type: 'keyUp', keyCode });
      await esperar(100);
    },
    /** Terminal com o corpo à vista no painel. */
    vista: (tipo) => js(`[...document.querySelectorAll('${em(tipo, '.ct-corpo')}')].filter((c) => getComputedStyle(c).visibility === 'visible').map((c) => c.id).join()`),
    foco: () => js(`document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent.trim()`),
    avisos: () => js(`[...document.querySelectorAll('.aviso')].map((a) => a.textContent)`),
    fechar: () => w.destroy(),
  };
  await w.loadFile(path.join(PASTA, 'renderer', 'index.html'));
  await j.ate(`document.querySelectorAll('.xterm-screen').length === ${terminais.length}`, 'xterms abertos');
  await j.assentar();
  pagina.focus();
  return j;
}

const testes = {
  async 'trocar de terminal, abrir a fila e mudar o status não redimensiona nenhum PTY'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude'), term(3, 'claude'), term(4, 'codex')]);
    const inicio = (await j.pedidos()).redimensionar;
    const tamanhos = new Map(inicio.map(([id, ...t]) => [id, t.join('x')]));
    assert.equal(tamanhos.size, 4);
    assert.equal(new Set(['t1', 't2', 't3'].map((id) => tamanhos.get(id))).size, 1);
    await j.clicar(em('claude', TITULO));
    for (const id of ['t1', 't2', 't3']) {
      await j.clicar(aba(id));
      assert.equal(await j.vista('claude'), `ct-${id}-corpo`);
    }
    for (const e of ['ocupado', 'pergunta', 'ocioso']) { await j.estado('t3', e); await j.estado('t1', e); await j.assentar(); }
    await j.clicar(em('claude', TITULO));
    await j.assentar();
    assert.deepEqual((await j.pedidos()).redimensionar.slice(inicio.length), []);
  },

  async 'terminal fora da vista: não recebe teclado nem foco, e a saída dele aparece quando volta'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude')]);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.ct-corpo')].map((c) => [c.id, c.inert])`), [['ct-t1-corpo', true], ['ct-t2-corpo', false]]);
    await j.clicar(em('claude', '#ct-t2-corpo .xterm-screen'));
    await j.js(`document.querySelector('#ct-t1-corpo textarea').focus()`);
    await j.tecla('a');
    assert.deepEqual((await j.pedidos()).escrever, [['t2', 'a']]);
    await j.js(`window.falso.dados('t1', 'chegou escondido')`);
    await j.clicar(em('claude', TITULO));
    await j.clicar(aba('t1'));
    await j.assentar();
    await j.ate(`document.querySelector('#ct-t1-corpo .xterm-rows').textContent.replace(/\\u00a0/g, ' ').includes('chegou escondido')`, 'saída do terminal escondido');
    assert.equal(await j.foco(), 'Entrada do terminal Claude Code #1');
  },

  async 'painel recolhido ou atrás de um maximizado não manda tamanho ao PTY'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')]);
    const doClaude = async () => (await j.pedidos()).redimensionar.filter(([id]) => id === 't1').length;
    const antes = await doClaude();
    await j.clicar(em('claude', RECOLHER));
    await j.assentar();
    assert.equal(await doClaude(), antes, 'recolhido');
    await j.clicar(em('claude', RECOLHER));
    await j.assentar();
    await j.clicar(em('codex', MAXIMIZAR));
    await j.assentar();
    assert.equal(await doClaude(), antes, 'atrás do maximizado');
  },

  async 'X fecha o terminal à vista, mostra o seguinte e deixa o foco no cabeçalho'(abre) {
    const j = await abre([1, 2, 3, 4].map((n) => term(n, 'claude', 'encerrado')).concat(term(5, 'codex', 'encerrado')));
    await j.clicar(em('claude', TITULO));
    await j.clicar(aba('t2'));
    await j.clicar(em('claude', FECHAR));
    assert.deepEqual((await j.pedidos()).fechar, ['t2']);
    assert.equal(await j.vista('claude'), 'ct-t3-corpo');
    assert.equal(await j.foco(), 'Claude Code, 3 terminais');
    await j.clicar(em('codex', FECHAR)); // último do painel: o painel some
    assert.equal(await j.js(`document.querySelector('[data-painel="codex"]')`), null);
    assert.equal(await j.foco(), 'Claude Code, 3 terminais');
  },

  async 'clique duplo no X fecha um terminal só; cliques separados e teclado fecham cada um o seu'(abre) {
    const j = await abre([1, 2, 3, 4].map((n) => term(n, 'claude', 'encerrado')).concat(term(5, 'codex', 'encerrado')));
    const fechados = async () => (await j.pedidos()).fechar.join();
    let x = await j.meio(em('codex', FECHAR));
    j.apertar(x, 1); await esperar(140); await j.assentar(); // o painel some e o X do vizinho cai debaixo do mouse
    assert.equal(await j.js(`document.elementFromPoint(${x.x}, ${x.y}).closest('button')?.getAttribute('aria-label')`), 'Fechar Claude Code #4');
    j.apertar(x, 2); await esperar(200);
    assert.equal(await fechados(), 't5');
    x = await j.meio(em('claude', FECHAR));
    j.apertar(x, 1); await esperar(140); j.apertar(x, 2); await esperar(200);
    assert.equal(await fechados(), 't5,t4');
    j.apertar(x, 1); await esperar(200);
    assert.equal(await fechados(), 't5,t4,t3');
    await j.js(`document.querySelector('${em('claude', FECHAR)}').focus()`);
    await j.tecla('Enter');
    assert.equal(await fechados(), 't5,t4,t3,t2');
  },

  async 'avisa quando um terminal fora da vista termina; vários juntos num aviso só; o da vista não'(abre) {
    const j = await abre([1, 2, 3, 4, 5].map((n) => term(n, 'claude')).concat(term(6, 'codex'), term(7, 'comum')));
    await j.estado('t5', 'encerrado'); // à vista
    await esperar(1300);
    assert.deepEqual(await j.avisos(), []);
    await j.nome('t1', 'Corrigir login do app');
    await j.estado('t1', 'encerrado');
    await j.ate(`document.querySelector('.aviso')`, 'aviso');
    assert.deepEqual(await j.avisos(), ['Claude Code #1 - Corrigir login do app foi encerrado']);
    await j.clicar(em('codex', RECOLHER)); // recolhido
    await j.clicar(em('claude', MAXIMIZAR)); // o comum fica atrás do maximizado
    await j.js(`for (const id of ['t2', 't6', 't7']) window.falso.estado(id, 'encerrado')`);
    await j.ate(`document.querySelectorAll('.aviso').length > 1`, 'segundo aviso');
    await esperar(1300);
    assert.deepEqual((await j.avisos()).slice(1), ['Claude Code #2, Codex e Terminal foram encerrados']);
  },

  async 'Esc no título ou na fila fecha só a fila; o seguinte restaura o painel maximizado'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude'), term(3, 'codex')]);
    const tela = () => j.js(`[document.querySelector('${em('claude', TITULO)}').getAttribute('aria-expanded'), document.querySelector('.tt-max') !== null]`);
    await j.clicar(em('claude', MAXIMIZAR));
    await j.clicar(em('claude', TITULO));
    assert.deepEqual(await tela(), ['true', true]);
    await j.tecla('Escape');
    assert.deepEqual([await tela(), await j.foco()], [['false', true], 'Claude Code, 2 terminais']);
    await j.tecla('Enter'); await j.tecla('Tab');
    assert.equal(await j.foco(), 'Claude Code #2, Aguardando');
    await j.tecla('Escape');
    assert.deepEqual([await tela(), await j.foco()], [['false', true], 'Claude Code, 2 terminais']);
    await j.tecla('Escape');
    assert.deepEqual(await tela(), ['false', false]);
  },

  async 'status do terminal à vista não tira os itens da fila de baixo do mouse'(abre) {
    // painel de 509px em que os itens não cabem todos, com o último à vista: o espaço do status os empurraria
    const j = await abre([1, 2, 3, 4, 5].map((n) => term(n, 'claude')).concat(term(6, 'codex')), 1280);
    await j.clicar(em('claude', TITULO));
    const itens = () => j.js(`[...document.querySelectorAll('.ct-aba')].map((a) => { const b = a.getBoundingClientRect(); return [b.left, b.width]; })`);
    await j.ate(`document.querySelector('.ct-trilho').getAnimations().length === 0`, 'fim da animação de abrir'); // ela desloca os itens
    const antes = await itens();
    for (const e of ['ocupado', 'pergunta', 'encerrado', 'indisponivel']) {
      await j.estado('t5', e);
      await j.assentar();
      assert.deepEqual(await itens(), antes, e);
    }
  },
};

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const nomes = Object.keys(testes);
  let passaram = 0;
  for (const nome of nomes) {
    let j;
    try {
      await testes[nome](async (...a) => { j = await abrir(...a); return j; });
      passaram++;
      escrever(`ok     ${nome}`);
    } catch (e) {
      escrever(`FALHOU ${nome}\n       ${String(e?.stack ?? e).split('\n').slice(0, 14).join('\n       ')}`);
    } finally { j?.fechar(); }
  }
  escrever(`fim: ${passaram} de ${nomes.length} passaram`);
  app.exit(passaram === nomes.length ? 0 : 1);
});
