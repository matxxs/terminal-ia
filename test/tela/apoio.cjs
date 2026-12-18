// Abre a tela num Electron de verdade, com a window.api falsa: mouse e teclado entram pelo Chromium (sendInputEvent), e
// cada teste tem a sua janela, que nunca aparece. Nunca mande teclas de copiar, recortar ou colar: a área de transferência é a do usuário.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { appendFileSync, mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const PASTA = process.env.TELA_PASTA;
app.setPath('userData', path.join(PASTA, 'dados'));
app.setPath('sessionData', path.join(PASTA, 'dados'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {}); // entre um teste e outro não há janela

const escrever = (texto) => appendFileSync(process.env.TELA_SAIDA, texto + '\n');
const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });

const NOMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', comum: 'Terminal' };
/**
 * `pausada`: aba de IA que o main listou com conversa guardada e sem processo (ao reabrir o app); ela não tem estado.
 * `temConversa`: há conversa guardada, com o processo rodando. `conta`: o id da conta extra; null: a Principal.
 */
const term = (n, tipo, { estado = 'ocioso', nome = null, projetoId = 1, pausada = false, temConversa = pausada, conta = null } = {}) =>
  ({ id: `t${n}`, projetoId, tipo, titulo: `${n} · ${NOMES[tipo]}`, nome, criadoEm: n, conta, estado: pausada ? null : estado, temConversa, ...(pausada ? { pausada: true } : {}) });
const projeto = (id, nome) => ({ id, caminho: `C:\\projetos\\${nome}`, nome, ultimoUso: 1 });

const aba = (id) => `#ct-${id}-aba`;
/**
 * Na página, o primeiro elemento do seletor fora das telas de projeto guardadas (fora da vista: montadas, invisíveis e inertes,
 * telas/lados.ts), como quem olha a tela o acharia; null se não há.
 */
const UM = (seletor) => `([...document.querySelectorAll(${JSON.stringify(seletor)})].find((e) => !e.closest('.tt-guardada')) ?? null)`;
/** Os elementos do seletor fora das telas de projeto guardadas. */
const TODOS = (seletor) => `[...document.querySelectorAll(${JSON.stringify(seletor)})].filter((e) => !e.closest('.tt-guardada'))`;
/** O X da aba de um terminal: na grade, Recolher e Expandir ficam entre a aba e ele. */
const X = (id) => `${aba(id)} ~ .ab-x`;
const MAIS = '[aria-label="Novo terminal"].btn-icone';
const PROJETO = '.tt-projeto';

/** Teclas que o navegador trata como copiar, recortar ou colar, com a área de transferência do usuário. */
function usaTransferencia(keyCode, modifiers) {
  const [ctrl, shift] = [modifiers.some((m) => /^(control|ctrl|cmdorctrl)/i.test(m)), modifiers.includes('shift')];
  return (ctrl && /^([cxv]|insert)$/i.test(keyCode)) || (shift && /^(insert|delete)$/i.test(keyCode));
}

async function abrir(terminais, {
  projetos = [projeto(1, 'exemplo')], instaladas = ['claude', 'codex', 'gemini', 'opencode'], emDuvida = [], tema = 'grafite', demoras = {}, largura = 1280,
  altura = 800, config = {}, xterms = null, lembrar = false, chat = {}, desenhar = false, arquivos = {}, atualizacao = {}, importadas = 0, git = {},
  guardarXterms = false, contas = {},
} = {}) {
  // desenhar: todos os quadros, como numa janela à vista, para medir tempo. A oculta desenha um por segundo, e a página espera por ele.
  const w = new BrowserWindow({
    width: largura, height: altura, useContentSize: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-falso.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false, offscreen: desenhar,
      additionalArguments: ['--cenario=' + encodeURIComponent(JSON.stringify({ projetos, terminais, instaladas, emDuvida, demoras, lembrar, chat, arquivos, atualizacao, importadas, git, guardarXterms, contas, config: { 'usuario.nome': 'Teste', tema, ...config } }))],
    },
  });
  const pagina = w.webContents;
  // Sem isto, a espera pela página caída só acabaria no limite de tempo de rodar.mjs, sem dizer o motivo.
  pagina.on('render-process-gone', (_e, d) => {
    escrever(`A página caiu: ${d.reason} (código ${d.exitCode}).`);
    app.exit(1);
  });
  const js = (codigo) => pagina.executeJavaScript(codigo);
  // Com o processo de desenho ainda abrindo (a primeira janela), a captura pode falhar com UnknownVizError: tenta de novo.
  const capturar = async (vezes = 20) => {
    try { return await pagina.capturePage(); } catch (e) {
      if (vezes === 0) throw e;
      await esperar(100);
      return capturar(vezes - 1);
    }
  };
  const j = {
    js, pagina, janela: w,
    pedidos: () => js('window.falso.pedidos()'),
    estado: (id, e) => js(`window.falso.estado('${id}', '${e}')`),
    nome: (id, nome) => js(`window.falso.nome('${id}', ${JSON.stringify(nome)})`),
    demorar: (qual, ms) => js(`window.falso.demorar('${qual}', ${ms})`),
    /**
     * Espera o fim das animações e do ajuste do xterm, antes de medir. Janela oculta só desenha quando pedem: sem isso o
     * ResizeObserver não dispara.
     */
    async assentar() {
      for (let i = 0; i < 3; i++) { await capturar(); await esperar(80); }
      // O ponto de "respondendo" pulsa sem fim: não é de se esperar.
      await j.ate(`document.getAnimations().every((a) => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity)`, 'fim das animações');
    },
    async ate(codigo, oQue) {
      for (let i = 0; i < 100; i++) { if (await js(codigo)) return; await esperar(50); }
      assert.fail(`não aconteceu em 5 s: ${oQue}`);
    },
    caixa: (seletor) => js(`(() => { const b = ${UM(seletor)}.getBoundingClientRect();
      return { x: b.left, y: b.top, largura: b.width, altura: b.height, direita: b.right, baixo: b.bottom }; })()`),
    async meio(seletor) {
      const b = await j.caixa(seletor);
      return { x: Math.round(b.x + b.largura / 2), y: Math.round(b.y + b.altura / 2) };
    },
    async mouse(seletor) { pagina.sendInputEvent({ type: 'mouseMove', ...(await j.meio(seletor)) }); await esperar(60); },
    apertar({ x, y }, clickCount = 1, button = 'left') {
      pagina.sendInputEvent({ type: 'mouseMove', x, y });
      for (const type of ['mouseDown', 'mouseUp']) pagina.sendInputEvent({ type, x, y, button, clickCount });
    },
    async clicar(seletor, button = 'left') { j.apertar(await j.meio(seletor), 1, button); await esperar(150); },
    /** "Remover do app" da pergunta "Pasta não encontrada", já à vista: o mouse só vale nele 500 ms depois de ela aparecer. */
    async clicarRemoverDoApp() { await esperar(550); await j.clicar('#modal-acoes .btn-primario'); },
    async cliqueDuplo(seletor) {
      const p = await j.meio(seletor);
      j.apertar(p, 1); await esperar(140); await j.assentar();
      j.apertar(p, 2); await esperar(200);
    },
    descer(keyCode, modifiers = []) {
      assert.ok(!usaTransferencia(keyCode, modifiers), `${[...modifiers, keyCode].join('+')} usaria a área de transferência do usuário: use j.sintetica`);
      pagina.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      // Como no Windows: com Ctrl, uma letra vira o caractere de controle dela (Ctrl+W = 0x17), que nenhum campo escreve.
      const soCtrl = modifiers.includes('control') && !modifiers.includes('alt');
      const letra = !soCtrl ? keyCode : /^[a-z]$/i.test(keyCode) ? String.fromCharCode(keyCode.charCodeAt(0) & 0x1f) : '';
      const char = { Enter: '\r', Space: ' ' }[keyCode] ?? (keyCode.length === 1 ? letra : '');
      if (char) pagina.sendInputEvent({ type: 'char', keyCode: char, modifiers });
    },
    async tecla(keyCode, modifiers = []) {
      j.descer(keyCode, modifiers);
      pagina.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await esperar(100);
    },
    /** Tecla segurada: a primeira vez e mais `repeticoes`, devagar para a tela responder no meio. */
    async segurar(keyCode, repeticoes = 5, modifiers = []) {
      j.descer(keyCode, modifiers);
      for (let i = 0; i < repeticoes; i++) { await esperar(80); j.descer(keyCode, [...modifiers, 'isAutoRepeat']); }
      pagina.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await esperar(100);
    },
    /**
     * Ctrl+letra por um evento criado na página, que nunca chega ao navegador: serve para as teclas de copiar e colar.
     * Devolve se a página ficou com a tecla (preventDefault).
     */
    sintetica: (letra, { shift = false } = {}) => js(`(() => {
      const dados = { key: '${shift ? letra : letra.toLowerCase()}', code: 'Key${letra}', keyCode: ${letra.charCodeAt(0)}, ctrlKey: true, shiftKey: ${shift}, bubbles: true, cancelable: true };
      const baixo = new KeyboardEvent('keydown', dados);
      document.activeElement.dispatchEvent(baixo);
      document.activeElement.dispatchEvent(new KeyboardEvent('keyup', dados));
      return baixo.defaultPrevented;
    })()`),
    /** O que foi "copiado": a área de transferência dos testes fica na própria página (ver preload-falso.cjs). */
    copiados: () => js('window.copiados'),
    cpu: (porTerminal) => js(`window.falso.medir(${JSON.stringify(porTerminal)})`),
    /** Medida inteira, como a do main: `m` com porTerminal, ramPorTerminal, projetoPorTerminal e computador. */
    consumo: ({ porTerminal, ...extra }) => js(`window.falso.medir(${JSON.stringify(porTerminal)}, ${JSON.stringify(extra)})`),
    falhar: (qual, sim = true) => js(`window.falso.falhar('${qual}', ${sim})`),
    dica: (seletor) => js(`${UM(seletor)}.title`),
    focar: (seletor) => js(`${UM(seletor)}.focus()`),
    /** Id do terminal com o corpo à vista. */
    vista: () => js(`[...document.querySelectorAll('.ct-corpo')].filter((c) => getComputedStyle(c).visibility === 'visible').map((c) => c.id.slice(3, -6)).join()`),
    /** Nome do que está com o foco, sem os desenhos (logo). */
    foco: () => js(`(() => { const e = document.activeElement; if (e === document.body) return 'body';
      return e.getAttribute('aria-label') ?? ([...e.children].filter((c) => c.ariaHidden !== 'true').map((c) => c.textContent).filter(Boolean).join(', ') || e.textContent.trim()); })()`),
    abas: () => js(`${TODOS('.ab-aba')}.map((a) => [...a.querySelectorAll('.ab-inicio, .ab-nome, .ab-numero')].map((s) => s.textContent).join(''))`),
    rotulo: (id) => js(`document.querySelector('${aba(id)}').getAttribute('aria-label')`),
    rodape: () => js(`${TODOS('.tt-rodape p:not([hidden])')}.map((p) => p.textContent).join(' · ')`),
    avisos: () => js(`[...document.querySelectorAll('.aviso')].map((a) => a.textContent)`),
    modal: () => js(`document.getElementById('modal-fundo').hidden ? null : document.getElementById('modal-titulo').textContent`),
    /** Opções do menu aberto; null se não há menu aberto. */
    menu: () => js(`(() => { const m = document.querySelector('.menu:popover-open');
      return m && [...m.querySelectorAll('[role="menuitem"]:not([hidden])')].map((i) => [...i.querySelectorAll('.op-nome, .op-nota, .op-situacao')].map((s) => s.textContent).filter(Boolean).join(', ') || i.firstChild.textContent); })()`),
    /**
     * Configurações, pelo menu lateral, na seção do menu interno dela: 'conta', 'tema', 'atalhos', 'parametros' ou 'sobre'. Aparência e
     * temas e Atalhos, que eram telas, são as seções 'tema' e 'atalhos'; as caixas de antes estão em 'parametros'.
     */
    async configuracoes(secao) {
      await js(`document.querySelector('[data-foco="nav-configuracoes"]').scrollIntoView({ block: 'nearest' })`);
      await j.clicar('[data-foco="nav-configuracoes"]');
      await j.clicar(`.cf-menu [data-secao="${secao}"]`);
    },
    fechar: () => w.destroy(),
    /** Com TELA_FOTOS (uma pasta), grava a janela inteira em <pasta>/<nome>.png, para olhar; sem ela, não faz nada. */
    async foto(nome) {
      const pasta = process.env.TELA_FOTOS;
      if (!pasta) return;
      await j.assentar();
      mkdirSync(pasta, { recursive: true });
      writeFileSync(path.join(pasta, `${nome}.png`), (await capturar()).toPNG());
    },
  };
  await w.loadFile(path.join(PASTA, 'renderer', 'index.html'));
  // Com dois projetos lado a lado, quem chama diz quantos xterms a tela abre.
  const doPrimeiro = xterms ?? terminais.filter((t) => t.projetoId === projetos[0].id).length;
  await j.ate(`document.querySelectorAll('.xterm-screen').length === ${doPrimeiro} && !document.querySelector('.tt-rodape').textContent.includes('Carregando')`, 'tela pronta');
  await j.assentar();
  pagina.focus();
  return j;
}

/**
 * Faz `acao` na página e devolve as linhas do xterm de `raiz` no primeiro quadro pintado com ele à vista. A mensagem mandada no
 * requestAnimationFrame só chega depois de o quadro ser pintado e antes do seguinte. Precisa de `desenhar: true` ao abrir.
 */
const primeiroQuadro = (j, acao, raiz) => j.js(`new Promise((fim) => {
  const raiz = document.querySelector(${JSON.stringify(raiz)});
  const quadro = () => {
    const aVista = raiz.closest('[inert], [hidden]') === null;
    const canal = new MessageChannel();
    canal.port1.onmessage = () => {
      if (!aVista) { requestAnimationFrame(quadro); return; }
      fim([...raiz.querySelector('.xterm-rows').children].map((d) => d.textContent.replace(/\\u00a0/g, ' ').trimEnd()));
    };
    canal.port2.postMessage(0);
  };
  ${acao};
  requestAnimationFrame(quadro);
})`);

/** Na página, o que não passa: texto com contraste abaixo de 4,5:1 ou menor que 12px. */
const ruins = (j, raiz) => j.js(`(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
  const cor = (c, sobre) => { g.clearRect(0, 0, 1, 1); if (sobre) { g.fillStyle = 'rgb(' + sobre.join() + ')'; g.fillRect(0, 0, 1, 1); } g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; };
  const fundo = (e) => { const pilha = []; for (let p = e; p; p = p.parentElement) pilha.unshift(getComputedStyle(p).backgroundColor); return pilha.reduce((s, c) => cor(c, s).slice(0, 3), [255, 255, 255]); };
  const lum = (c) => { const [r, v, b] = c.map((x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * v + .0722 * b; };
  const ruins = [];
  for (const e of document.querySelectorAll(${JSON.stringify(raiz)})) {
    if (!e.checkVisibility() || e.closest('.so-leitor') || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    const s = getComputedStyle(e), f = fundo(e), [a, b] = [lum(cor(s.color, f).slice(0, 3)), lum(f)].sort((x, y) => y - x), razao = (a + .05) / (b + .05);
    if (razao < 4.5 || parseFloat(s.fontSize) < 12) ruins.push(e.className + '|' + e.textContent.slice(0, 20) + ' ' + razao.toFixed(2) + ' ' + s.fontSize);
  }
  return ruins;
})()`);

module.exports = { abrir, aba, escrever, esperar, MAIS, primeiroQuadro, projeto, PROJETO, ruins, term, TODOS, UM, X };
