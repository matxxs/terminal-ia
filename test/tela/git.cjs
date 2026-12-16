// Painel Commit, menu do ramo, ramo no rodapé e junção parada (src/renderer/git/), com o git do projeto em memória
// (preload-falso.cjs). Nenhum git de verdade roda aqui: isso está em test/git-servico.test.ts.
const assert = require('node:assert/strict');
const { aba, esperar, projeto, term } = require('./apoio.cjs');

const BOTAO = '.tt-commit';
const ARQUIVOS = '.tt-arquivos';
const PAINEL = '.gc-painel';
const PAINEL_ARQ = '.aq-painel:not(.gc-painel)';
const LINHA = (c) => `.gc-item[data-caminho="${c}"]`;
const CAIXA = (c) => `${LINHA(c)} .gc-caixa`;
const VISTA = '.aq-vista:not([hidden])';
const TEMAS = ['classico', 'grafite', 'claro', 'dracula', 'nord', 'tokyo-night', 'catppuccin-mocha', 'one-dark', 'gruvbox-dark', 'solarized-dark',
  'solarized-light', 'github-light', 'catppuccin-latte'];

const MUDANCAS = [
  { caminho: 'src/Vendas/uPedido.pas', marca: 'M' },
  { caminho: 'src/Vendas/uCliente.pas', marca: 'M' },
  { caminho: 'src/Banco/uConexao.pas', marca: 'D' },
  { caminho: 'scripts/pedidos.sql', marca: 'A' },
  { caminho: 'README.md', marca: 'M' },
];
const estado = (o = {}) => ({
  repositorio: true, ramo: 'main', servidor: 'origin/main', temRemoto: true, remotos: ['origin'], puxar: 2, enviar: 1, mudancas: MUDANCAS, cortado: false,
  recusados: 0, juncao: null, ...o,
});
/** Mudanças que não vão pelo painel, e um arquivo com parte já no índice. */
const FIXOS = [{ caminho: 'vendor/lib', marca: 'A', fixo: 'repositorio' }, { caminho: 'src/Banco/uAntigo.pas', marca: 'D', fixo: 'tirado' }];
const COM_FIXOS = [...MUDANCAS.map((m) => (m.caminho === 'src/Vendas/uCliente.pas' ? { ...m, parcial: true } : m)), ...FIXOS];
/** Conflitos que não são de texto. */
const BINARIO = { caminho: 'img/logo.png', pronto: false, tipo: 'binario' };
const APAGADO = { caminho: 'src/Banco/uConexao.pas', pronto: false, tipo: 'apagado', apagou: 'chega' };
const SUBMODULO = { caminho: 'libs/comum', pronto: false, tipo: 'submodulo' };
const CONFLITO = ['unit uPedido;', '', 'function TPedido.Total: Currency;', 'begin', '<<<<<<< HEAD', '  Result := Soma * 0.95; // desconto à vista',
  '=======', '  Result := SomaValidada; // só itens válidos', '>>>>>>> feature/desconto', 'end;', ''].join('\r\n');
const JUNCAO = { chega: 'feature/desconto', conflitos: [{ caminho: 'src/Vendas/uPedido.pas', pronto: false }, { caminho: 'scripts/pedidos.sql', pronto: true }] };
/** Dois conflitos: começam nas linhas 5 e 14. */
const CONFLITO2 = ['unit uPedido;', '', 'function TPedido.Total: Currency;', 'begin',
  '<<<<<<< HEAD', '  Result := Soma * 0.95;', '=======', '  Result := SomaValidada;', '>>>>>>> feature/desconto', 'end;', '',
  'procedure TPedido.Gravar;', 'begin',
  '<<<<<<< HEAD', '  Salvar(True);', '=======', '  Salvar(False);', '>>>>>>> feature/desconto', 'end;', ''].join('\r\n');
const ARQS = {
  1: {
    git: true, escondidas: {},
    arquivos: {
      'src/Vendas/uPedido.pas': { texto: 'unit uPedido;\r\n\r\ninterface\r\n\r\nend.\r\n', marca: 'M', trechos: [{ linha: 2, novas: 1, antigas: ['implementation'] }] },
      'src/Vendas/uCliente.pas': { texto: 'unit uCliente;\r\nend.\r\n', marca: 'M', trechos: [{ linha: 1, novas: 1, antigas: [] }] },
      'scripts/pedidos.sql': { texto: 'alter table pedidos add desconto_vista number(5,2);\n', marca: 'A' },
      'README.md': { texto: '# erp-vendas\n', marca: 'M', trechos: [] },
    },
  },
};
const projetos = [projeto(1, 'erp-vendas')];
const base = (o = {}, g = {}) => ({ projetos, arquivos: ARQS, git: { 1: estado(g) }, ...o });

/** Os avisos falados e à vista até agora. */
const falas = (j) => j.js(`[...document.querySelectorAll('#avisos .so-leitor, #avisos .aviso')].map((a) => a.textContent)`);
/** Junção parada com uPedido.pas em conflito (CONFLITO2), aberto pelo painel Commit. */
async function abreConflitos(abre) {
  const arquivos = { 1: { ...ARQS[1], arquivos: { ...ARQS[1].arquivos, 'src/Vendas/uPedido.pas': { texto: CONFLITO2, marca: 'C', trechos: [] } } } };
  const j = await abre([term(1, 'claude')], base({ arquivos }, { juncao: JUNCAO, mudancas: [] }));
  await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
  await j.clicar(BOTAO);
  await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção parada');
  await j.clicar('.gc-conflito[data-caminho="src/Vendas/uPedido.pas"]');
  await j.ate(`document.querySelectorAll('${VISTA} .aq-l.cj').length > 0`, 'conflito marcado');
  return j;
}
/** Leva o mouse à linha `l` do editor à vista, a um terço da largura do texto. */
async function mouseNoEditor(j, l) {
  const p = await j.js(`(() => { const t = document.querySelector('${VISTA} .ed-texto'); const b = t.getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 3), y: Math.round(b.top + 10 + ${l} * 21 + 10 - t.scrollTop) }; })()`);
  j.pagina.sendInputEvent({ type: 'mouseMove', ...p });
  await esperar(60);
}
/** O editor à vista não oferece "Desfazer este trecho". */
const semDesfazerEditando = (j) => j.js(`document.querySelector('${VISTA} .ed-desfazer').hidden`);

/** A árvore das mudanças como se vê: recuo, marcação ([x], [-], [ ]), nome e marca. */
const arvore = (j) => j.js(`[...document.querySelectorAll('.gc-item')].map((i) => '  '.repeat(Number(i.getAttribute('aria-level')) - 1)
  + ({ true: '[x]', false: '[ ]', mixed: '[-]' })[i.getAttribute('aria-checked')] + ' ' + i.querySelector('.aq-nome').textContent
  + (i.querySelector('.aq-marca') ? ' ' + i.querySelector('.aq-marca').textContent : ''))`);
/** O que a caixa mostra em cada linha (✓, − ou nada): a marcação não está só na cor. */
const caixas = (j) => j.js(`[...document.querySelectorAll('.gc-item .gc-caixa > span')].map((s) => s.textContent || '_').join('')`);
const pedidosGit = async (j, nome) => (await j.pedidos()).git.filter(([n]) => n === nome);
/** O nome acessível do botão da sugestão (ele só mostra o ícone). */
const nomeSugerir = (j) => j.js(`document.querySelector('.gc-sugerir')?.getAttribute('aria-label') ?? null`);
const texto = (j, s) => j.js(`document.querySelector(${JSON.stringify(s)})?.textContent ?? null`);
const visivel = (j, s) => j.js(`!!document.querySelector(${JSON.stringify(s)})?.checkVisibility()`);
/** Clica, com o mouse, no botão do modal (ou no item do menu aberto) com este texto. */
async function clicarTexto(j, raiz, rotulo) {
  const ok = await j.js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(raiz)})].find((x) => x.textContent.trim().startsWith(${JSON.stringify(rotulo)}));
    if (!b) return false; document.querySelectorAll('[data-teste]').forEach((x) => delete x.dataset.teste); b.dataset.teste = 'alvo'; return true; })()`);
  assert.ok(ok, `"${rotulo}" em ${raiz}`);
  await j.clicar('[data-teste="alvo"]');
}
const noModal = (j, rotulo) => clicarTexto(j, '#modal-acoes button', rotulo);
const noMenu = (j, rotulo) => clicarTexto(j, '.menu:popover-open [role="menuitem"]', rotulo);
const corpoModal = (j) => j.js(`[...document.querySelectorAll('#modal-corpo p, #modal-corpo pre')].map((p) => p.textContent)`);
/** Rola só o painel, o mínimo, até a linha ficar inteira à vista (como a roda do mouse), e clica na caixa dela. */
async function marcar(j, c) {
  await j.js(`(() => { const r = document.querySelector('.gc-rolagem'); const a = r.getBoundingClientRect();
    const i = document.querySelector(${JSON.stringify(LINHA(c))}).getBoundingClientRect();
    r.scrollTop += i.top < a.top ? i.top - a.top : i.bottom > a.bottom ? i.bottom - a.bottom : 0; })()`);
  await j.clicar(CAIXA(c));
}
async function abrirPainel(j) {
  await j.clicar(BOTAO);
  await j.ate(`!!document.querySelector('${PAINEL}')?.checkVisibility() && document.querySelectorAll('.gc-item').length > 0`, 'painel Commit com a árvore');
}

/** Medidas de rolagem: o documento, o corpo e cada ancestral da parte que rola do painel Commit. */
const MEDIR_ROLAGEM = `(() => {
  const r = [];
  const ver = (e) => { const n = e === document.scrollingElement ? 'documento' : e.id ? '#' + e.id : '.' + [...e.classList].join('.');
    r.push({ n, sh: e.scrollHeight, ch: e.clientHeight, sw: e.scrollWidth, cw: e.clientWidth, st: e.scrollTop, sl: e.scrollLeft }); };
  ver(document.scrollingElement); ver(document.body);
  for (let e = document.querySelector('.gc-rolagem').parentElement; e && e !== document.body; e = e.parentElement) ver(e);
  return r;
})()`;

/** Na página, o que não passa: texto com contraste abaixo de 4,5:1 ou menor que 12px (como em configuracoes.cjs). */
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
/** Alvos de clique menores que 32px (o ramo do rodapé fica de fora: o rodapé tem 28px; a exceção está na spec do git). */
const pequenos = (j, raiz) => j.js(`[...document.querySelectorAll(${JSON.stringify(raiz)})].filter((e) => e.checkVisibility())
  .map((e) => { const b = e.getBoundingClientRect(); return [e.className || e.tagName, Math.round(b.width), Math.round(b.height)]; }).filter(([, l, a]) => l < 32 || a < 32)`);

const cenarios = {
  async 'git: o botão Commit (só ícone, logo depois do Arquivos) só numa pasta com git, com o número de mudados no canto e no nome'(abre) {
    const j = await abre([term(1, 'claude')], base());
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    const [arq, com, proj] = [await j.caixa(ARQUIVOS), await j.caixa(BOTAO), await j.caixa('.tt-projeto')];
    assert.ok(com.x >= arq.direita && com.direita <= proj.x, JSON.stringify([arq, com, proj]));
    assert.ok(com.largura >= 32 && com.altura >= 32, JSON.stringify(com));
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${BOTAO}');
      return [b.getAttribute('aria-label'), b.title, b.getAttribute('aria-pressed'), b.querySelector('.tt-selo').textContent, b.querySelector('.tt-selo').ariaHidden, b.querySelector('svg') !== null]; })()`),
    ['Commit, 5 arquivos mudados', 'Commit', 'false', '5', 'true', true]);
    // o selo some sem mudanças, e o nome diz só "Commit"
    await j.js(`window.falso.git.mudar(1, { mudancas: [] })`);
    await j.ate(`document.querySelector('${BOTAO} .tt-selo').hidden`, 'selo some');
    assert.equal(await j.js(`document.querySelector('${BOTAO}').getAttribute('aria-label')`), 'Commit');
    await j.js(`window.falso.git.mudar(1, { mudancas: [${JSON.stringify(MUDANCAS[0])}] })`);
    await j.ate(`document.querySelector('${BOTAO}').getAttribute('aria-label') === 'Commit, 1 arquivo mudado'`, 'um arquivo');
    // o ramo no rodapé vira botão com ↓n ↑n
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('.tt-ramo'); return [b.textContent, b.getAttribute('aria-label'), b.getAttribute('aria-haspopup'), b.checkVisibility()]; })()`),
      ['main ↓2 ↑1', 'Ramo main, 2 commits para puxar, 1 para enviar: menu do ramo', 'menu', true]);
    // o texto do rodapé é só o que se vê nele: o ramo uma vez só, e o menu do ramo fora do rodapé
    assert.deepEqual([await j.rodape(), await j.js(`document.querySelector('.tt-rodape .menu') === null`)], ['erp-vendas · main ↓2 ↑1 · 1 terminal', true]);
    j.fechar();
    // fora do git: nem botão, nem ramo-botão; o rodapé mostra o ramo como texto, como antes
    const k = await abre([term(1, 'claude')], { projetos, arquivos: ARQS });
    await esperar(300);
    assert.deepEqual([await k.js(`document.querySelector('${BOTAO}').hidden`), await k.js(`document.querySelector('.tt-ramo') === null`)], [true, true]);
    assert.equal(await k.rodape(), 'erp-vendas · ramo main · 1 terminal');
    assert.ok((await k.pedidos()).git.some(([n]) => n === 'estado'));
    k.fechar();
  },

  async 'git: quando não dá para ler o estado do git, o botão aparece e o painel diz o erro em vez de "Carregando…" ou de uma lista velha calada; o erro some na leitura que der certo'(abre) {
    const FALHA = { ok: false, erro: 'O git demorou demais para responder.', detalhe: 'fatal: demorou' };
    const ERRO = `document.querySelector('.gc-erro').checkVisibility()`;
    const lido = async (j, f) => { // muda o git, e espera a leitura que isso causa
      const antes = (await pedidosGit(j, 'estado')).length;
      await f();
      await j.ate(`window.falso.pedidos().git.filter(([n]) => n === 'estado').length > ${antes}`, 'releu');
      await j.assentar();
    };
    const carregando = (j) => j.js(`[...document.querySelectorAll('${PAINEL} .gc-nota')].some((p) => p.textContent === 'Carregando…' && p.checkVisibility())`);
    const j = await abre([term(1, 'claude')], base({}, { falha: FALHA }));
    // a primeira leitura falha: o botão aparece, sem número, e nenhuma janela
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${BOTAO}'); return [b.getAttribute('aria-label'), b.querySelector('.tt-selo').hidden, document.getElementById('modal-fundo').hidden]; })()`), ['Commit', true, true]);
    await j.clicar(BOTAO);
    await j.ate(ERRO, 'erro no painel');
    assert.deepEqual([await texto(j, '.gc-erro-resumo'), await texto(j, '.gc-erro-texto'), await carregando(j)], [FALHA.erro, FALHA.detalhe, false]);
    // a leitura volta a dar certo: o erro some e a lista aparece, e é aí que busca novidades
    assert.deepEqual(await pedidosGit(j, 'buscar'), []);
    await j.js(`window.falso.git.mudar(1, { falha: null })`);
    await j.ate(`document.querySelectorAll('.gc-item').length > 0 && !${ERRO}`, 'lista');
    assert.equal(await j.js(`document.querySelector('${BOTAO} .tt-selo').textContent`), '5');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'buscar')`, 'buscou novidades');
    await j.assentar();
    // com a lista à vista, a leitura falha: a lista e o número ficam, com o erro em cima
    await lido(j, () => j.js(`window.falso.git.mudar(1, { falha: ${JSON.stringify(FALHA)} })`));
    await j.ate(ERRO, 'erro com a lista');
    assert.deepEqual([await j.js(`document.querySelectorAll('.gc-item').length`), await j.js(`document.querySelector('${BOTAO} .tt-selo').textContent`)], [9, '5']);
    // fechado pela pessoa, o mesmo erro não volta a cada releitura; ao reabrir o painel, volta
    await j.clicar('.gc-erro-fechar');
    await lido(j, () => j.js(`window.falso.git.mudar(1, {})`));
    await esperar(300);
    assert.equal(await j.js(ERRO), false, 'não repete');
    await j.clicar(BOTAO); await j.clicar(BOTAO);
    await j.ate(ERRO, 'de novo ao reabrir');
    // o erro de uma ação não é trocado pelo da leitura
    await j.js(`window.falso.git.responder('buscar', { ok: false, erro: 'Sem rede.' })`);
    await j.clicar('[aria-label="Buscar novidades no servidor"]');
    await j.ate(`document.querySelector('.gc-erro-resumo').textContent === 'Sem rede.'`, 'erro da ação');
    await lido(j, () => j.js(`window.falso.git.mudar(1, {})`));
    await esperar(300);
    assert.equal(await texto(j, '.gc-erro-resumo'), 'Sem rede.');
    // a ação que começa tira o erro da leitura; se ela é cancelada e a leitura falha de novo, ele volta
    await j.clicar('.gc-erro-fechar');
    await lido(j, () => j.js(`window.falso.git.mudar(1, { falha: { ok: false, erro: 'Outra falha.' } })`));
    await j.ate(ERRO, 'erro da leitura');
    await j.js(`window.falso.git.responder('buscar', { ok: false, erro: '', codigo: 'cancelado' })`);
    await j.clicar('[aria-label="Buscar novidades no servidor"]');
    assert.equal(await j.js(ERRO), false, 'a ação começou');
    await lido(j, () => j.js(`window.falso.git.mudar(1, {})`));
    await j.ate(ERRO, 'voltou');
    // o canal que quebra também é uma falha
    await j.clicar('.gc-erro-fechar');
    await lido(j, () => j.js(`window.falso.git.mudar(1, { falha: 'quebra' })`));
    await j.ate(ERRO, 'erro do canal');
    assert.equal(await texto(j, '.gc-erro-resumo'), 'Não foi possível ler o estado do git.');
    j.fechar();
    // a pasta que não é do git continua sem o botão, mesmo se depois a leitura falha
    const k = await abre([term(1, 'claude')], { projetos, arquivos: ARQS, git: { 1: { repositorio: false } } });
    await k.ate(`window.falso.pedidos().git.some(([n]) => n === 'estado')`, 'leu');
    await lido(k, () => k.js(`window.falso.git.mudar(1, { falha: ${JSON.stringify(FALHA)} })`));
    await esperar(300);
    assert.equal(await k.js(`document.querySelector('${BOTAO}').hidden`), true);
    k.fechar();
  },

  async 'git: Commit e Arquivos dividem o lugar: um abre e fecha o outro; clicar no aberto fecha; o app lembra qual; abrir busca novidades'(abre) {
    const j = await abre([term(1, 'claude')], base({ lembrar: true }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    const [painel, terminal] = [await j.caixa(PAINEL), await j.caixa('.tt-pilha')];
    assert.deepEqual([painel.largura, painel.x >= terminal.direita], [296, true]);
    assert.deepEqual([await j.js(`document.querySelector('${BOTAO}').getAttribute('aria-pressed')`), await visivel(j, PAINEL_ARQ)], ['true', false]);
    assert.equal(await texto(j, `${PAINEL} h2`), 'Commit');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'buscar')`, 'buscou ao abrir');
    // Arquivos: troca
    await j.clicar(ARQUIVOS);
    await j.ate(`document.querySelector('${PAINEL_ARQ}').checkVisibility()`, 'painel Arquivos');
    assert.deepEqual([await visivel(j, PAINEL), await j.js(`document.querySelector('${BOTAO}').getAttribute('aria-pressed')`), await j.js(`document.querySelector('${ARQUIVOS}').getAttribute('aria-pressed')`)], [false, 'false', 'true']);
    let salvos = (await j.pedidos()).salvar.filter(([k]) => k === 'arquivos.painel' || k === 'commit.painel');
    assert.deepEqual(salvos.slice(-2), [['arquivos.painel', [1]], ['commit.painel', []]]);
    // de volta ao Commit e recarregar: ele volta aberto
    await j.clicar(BOTAO);
    await j.ate(`document.querySelector('${PAINEL}').checkVisibility()`, 'Commit de novo');
    const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
    j.pagina.reload();
    await pronta;
    await j.ate(`document.querySelector('${PAINEL}')?.checkVisibility() && document.querySelectorAll('.gc-item').length > 0 && document.querySelectorAll('.xterm-screen').length === 1`, 'de volta, com o Commit');
    assert.deepEqual([await visivel(j, PAINEL_ARQ), await j.js(`document.querySelector('${BOTAO}').getAttribute('aria-pressed')`)], [false, 'true']);
    // clicar no aberto fecha; o X fecha e devolve o foco ao botão pelo teclado
    await j.clicar(BOTAO);
    assert.equal(await visivel(j, PAINEL), false);
    salvos = (await j.pedidos()).salvar.filter(([k]) => k === 'commit.painel');
    assert.deepEqual(salvos.at(-1), ['commit.painel', []]);
    await j.focar(BOTAO); await j.tecla('Enter');
    await j.ate(`document.activeElement.closest('${PAINEL}') !== null`, 'foco no painel pelo teclado');
    assert.equal(await j.foco(), 'Mensagem do commit');
    await j.focar(`${PAINEL} [aria-label="Fechar o painel Commit"]`); await j.tecla('Enter');
    assert.deepEqual([await visivel(j, PAINEL), await j.foco()], [false, 'Commit, 5 arquivos mudados']);
    // F6 dá a volta pelo painel aberto
    await j.tecla('Enter');
    await j.ate(`document.activeElement.closest('${PAINEL}') !== null`, 'painel aberto pelo teclado');
    await j.tecla('F6'); assert.equal(await j.foco(), 'Entrada do terminal Claude Code');
    await j.tecla('F6', ['shift']); assert.equal(await j.foco(), 'Mensagem do commit');
  },

  async 'git: árvore das mudanças toda marcada no começo; pasta em parte fica "−"; nada marcado não faz commit; sem mensagem pede a mensagem; vai só o marcado'(abre) {
    const j = await abre([term(1, 'claude')], base());
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    assert.equal(await texto(j, `${PAINEL} .gc-mudancas h3`), 'Mudanças (5)');
    assert.deepEqual(await arvore(j), [
      '[x] scripts', '  [x] pedidos.sql A', '[x] src', '  [x] Banco', '    [x] uConexao.pas D', '  [x] Vendas', '    [x] uCliente.pas M', '    [x] uPedido.pas M', '[x] README.md M',
    ]);
    assert.equal(await caixas(j), '✓✓✓✓✓✓✓✓✓');
    assert.equal(await texto(j, '.gc-fazer'), 'Commit de 5 arquivos');
    // tirar um arquivo: a pasta dele e a de cima ficam em parte ("−", e mixed para o leitor de tela)
    await marcar(j, ('src/Vendas/uPedido.pas'));
    assert.deepEqual((await arvore(j)).slice(2, 8), ['[-] src', '  [x] Banco', '    [x] uConexao.pas D', '  [-] Vendas', '    [x] uCliente.pas M', '    [ ] uPedido.pas M']);
    assert.equal(await caixas(j), '✓✓−✓✓−✓_✓');
    assert.equal(await texto(j, '.gc-fazer'), 'Commit de 4 arquivos');
    // espaço na pasta em parte: põe tudo dela; de novo: tira tudo
    await j.focar(LINHA('src')); await j.tecla('Space');
    assert.deepEqual((await arvore(j)).slice(2, 8), ['[x] src', '  [x] Banco', '    [x] uConexao.pas D', '  [x] Vendas', '    [x] uCliente.pas M', '    [x] uPedido.pas M']);
    await j.tecla('Space');
    assert.equal((await arvore(j))[2], '[ ] src');
    assert.equal(await j.foco(), 'src');
    // setas e Enter: fechar a pasta esconde o de dentro; abrir mostra
    await j.tecla('Left');
    assert.deepEqual([(await arvore(j)).length, await j.js(`document.querySelector('${LINHA('src')}').ariaExpanded`)], [4, 'false']);
    await j.tecla('Right');
    assert.deepEqual((await arvore(j)).length, 9);
    await j.tecla('Down');
    assert.equal(await j.foco(), 'Banco');
    // nada marcado: o botão diz o que fazer e não faz nada
    await marcar(j, ('scripts'));
    await marcar(j, ('README.md'));
    assert.deepEqual([await texto(j, '.gc-fazer'), await j.js(`document.querySelector('.gc-fazer').getAttribute('aria-disabled')`)], ['Marque o que vai no commit', 'true']);
    await j.clicar('.gc-fazer');
    assert.equal(await texto(j, '.gc-aviso'), 'Marque o que vai no commit.');
    assert.deepEqual(await pedidosGit(j, 'commit'), []);
    // marca de novo uma pasta e um arquivo; sem mensagem, pede a mensagem
    await marcar(j, ('src/Vendas'));
    await marcar(j, ('README.md'));
    assert.equal(await texto(j, '.gc-fazer'), 'Commit de 3 arquivos');
    await j.clicar('.gc-fazer');
    assert.deepEqual([await texto(j, '.gc-aviso'), await j.foco()], ['Escreva a mensagem do commit.', 'Mensagem do commit']);
    assert.deepEqual(await pedidosGit(j, 'commit'), []);
    for (const c of 'desconto no pedido') await j.tecla(c === ' ' ? 'Space' : c);
    assert.equal(await texto(j, '.gc-aviso'), '');
    await j.clicar('.gc-fazer');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'commit')`, 'commit pedido');
    assert.deepEqual(await pedidosGit(j, 'commit'), [['commit', 1, 'desconto no pedido', ['src/Vendas/uPedido.pas', 'src/Vendas/uCliente.pas', 'README.md']]]);
    await j.ate(`document.querySelectorAll('.gc-item').length === 5`, 'árvore depois do commit');
    assert.deepEqual(await arvore(j), ['[x] scripts', '  [x] pedidos.sql A', '[x] src', '  [x] Banco', '    [x] uConexao.pas D']);
    assert.deepEqual([await j.js(`document.querySelector('.gc-mensagem').value`), await texto(j, '.gc-situacao')], ['', 'Commit feito: 3 arquivos.']);
    assert.equal(await j.js(`document.querySelector('${BOTAO}').getAttribute('aria-label')`), 'Commit, 2 arquivos mudados');
  },

  async 'git: commit e concluir a junção com texto não salvo no editor: pergunta com os nomes; Cancelar e o que não salva deixam a mensagem no campo; "Salvar e continuar" grava antes; com "Salvar sozinho", sem pergunta'(abre) {
    const PEDIDO = 'src/Vendas/uPedido.pas';
    const TITULO = 'Há arquivos não salvos';
    const PERGUNTOU = `!document.getElementById('modal-fundo').hidden && document.getElementById('modal-titulo').textContent === '${TITULO}'`;
    const preparar = async (config = {}) => {
      const j = await abre([term(1, 'claude')], base({ config }));
      await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
      await abrirPainel(j);
      await j.cliqueDuplo(LINHA(PEDIDO));
      await j.ate(`document.activeElement?.matches('${VISTA} .ed-texto')`, 'editor');
      return j;
    };
    const digitar = async (j, letra) => { await j.focar(`${VISTA} .ed-texto`); await j.tecla('Home', ['control']); await j.tecla(letra); };
    const disco = (j) => j.js(`window.falso.textoArquivo(1, '${PEDIDO}')`);
    const mensagem = (j) => j.js(`document.querySelector('.gc-mensagem').value`);
    const commits = async (j) => (await pedidosGit(j, 'commit')).length;
    const semNada = `document.getElementById('modal-fundo').hidden && document.querySelector('.gc-erro').hidden`;
    let j = await preparar();
    const original = await disco(j);
    await digitar(j, 'x');
    await j.focar('.gc-mensagem');
    for (const c of 'abc') await j.tecla(c);
    await j.clicar('.gc-fazer');
    await j.ate(PERGUNTOU, 'a pergunta');
    assert.deepEqual([await j.js(`[...document.querySelectorAll('#modal-acoes button')].map((b) => b.textContent)`), await j.foco()],
      [['Cancelar', 'Continuar sem salvar', 'Salvar e continuar'], 'Salvar e continuar']);
    assert.ok((await corpoModal(j))[0].startsWith('uPedido.pas tem mudanças que ainda não estão no disco'));
    await j.foto('commit-nao-salvos');
    await j.tecla('Escape');
    assert.deepEqual([await j.js(semNada), await commits(j), await mensagem(j), await j.foco()], [true, 0, 'abc', 'Commit de 5 arquivos'], 'Cancelar');
    // o Enter segurado que abriu a pergunta não a responde; solto e apertado de novo, sim
    await j.segurar('Enter', 8);
    assert.deepEqual([await j.js(PERGUNTOU), await commits(j), await disco(j)], [true, 0, original], 'Enter segurado');
    await j.focar('#modal-acoes button');
    await j.tecla('Enter');
    assert.deepEqual([await j.js(semNada), await commits(j)], [true, 0]);
    // não grava: o commit não segue, o painel diz qual arquivo e a mensagem fica
    await j.falhar('gravar');
    await j.clicar('.gc-fazer');
    await j.ate(PERGUNTOU, 'a pergunta');
    await noModal(j, 'Salvar e continuar');
    await j.ate(`!document.querySelector('.gc-erro').hidden`, 'erro no painel');
    assert.deepEqual([await texto(j, '.gc-erro-resumo'), await commits(j), await mensagem(j), await disco(j)], ['“uPedido.pas” não foi salvo. O commit não foi feito: salve o arquivo ou feche a aba dele e tente de novo.', 0, 'abc', original]);
    await j.falhar('gravar', false);
    // salva e continua: o commit só é pedido com o texto já no disco
    await j.demorar('gravar', 500);
    await j.clicar('.gc-fazer');
    await j.ate(PERGUNTOU, 'a pergunta');
    await noModal(j, 'Salvar e continuar');
    assert.deepEqual([await commits(j), await disco(j)], [0, original], 'ainda gravando');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'commit')`, 'commit pedido');
    assert.equal(await disco(j), 'x' + original);
    await j.ate(`document.querySelector('.gc-mensagem').value === ''`, 'a mensagem recomeça');
    // continuar sem salvar: o commit segue com o que está no disco, e o texto fica no editor
    await j.js(`window.falso.git.mudar(1, { mudancas: ${JSON.stringify(MUDANCAS)} })`);
    await j.ate(`document.querySelector('.gc-fazer').textContent === 'Commit de 5 arquivos'`, 'mudanças de novo');
    await digitar(j, 'y');
    await j.focar('.gc-mensagem');
    await j.tecla('d');
    await j.clicar('.gc-fazer');
    await j.ate(PERGUNTOU, 'a pergunta');
    await noModal(j, 'Continuar sem salvar');
    await j.ate(`window.falso.pedidos().git.filter(([n]) => n === 'commit').length === 2`, 'segundo commit');
    assert.deepEqual([await disco(j), await j.js(`document.querySelector('${VISTA} .ed-texto').value[0]`)], ['x' + original, 'y']);
    // concluir a junção: a mesma pergunta
    await j.js(`window.falso.git.mudar(1, { juncao: ${JSON.stringify({ ...JUNCAO, conflitos: JUNCAO.conflitos.map((c) => ({ ...c, pronto: true })) })} })`);
    await j.ate(`document.querySelector('.gc-concluir')?.checkVisibility() && document.querySelector('.gc-concluir').getAttribute('aria-disabled') === 'false'`, 'concluir livre');
    await j.clicar('.gc-concluir');
    await j.ate(PERGUNTOU, 'a pergunta');
    await noModal(j, 'Cancelar');
    assert.deepEqual([await j.js(semNada), await pedidosGit(j, 'concluirJuncao')], [true, []]);
    await j.clicar('.gc-concluir');
    await j.ate(PERGUNTOU, 'a pergunta');
    await noModal(j, 'Salvar e continuar');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'concluirJuncao')`, 'concluiu');
    assert.equal(await disco(j), 'yx' + original);
    j.fechar();
    // "Salvar sozinho": grava na hora, sem esperar o segundo de pausa e sem perguntar
    j = await preparar({ 'arquivos.salvarSozinho': true });
    await j.focar('.gc-mensagem');
    await j.tecla('a');
    await digitar(j, 'z');
    await j.clicar('.gc-fazer');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'commit')`, 'commit pedido');
    assert.deepEqual([await disco(j), await j.modal()], ['z' + original, null]);
  },

  async 'git: o que se digita e se desmarca durante o commit (um gancho demorado) fica; sem nada digitado, o campo recomeça vazio e o que tinha ficado de fora volta marcado'(abre) {
    const j = await abre([term(1, 'claude')], base({ demoras: { 'git.commit': 1500 } }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    const digitar = async (t) => { await j.focar('.gc-mensagem'); await j.tecla('End', ['control']); for (const c of t) await j.tecla(c); };
    const mensagem = () => j.js(`document.querySelector('.gc-mensagem').value`);
    const marcacao = (c) => j.js(`document.querySelector('${LINHA(c)}').getAttribute('aria-checked')`);
    const PRONTO = `document.querySelector('.gc-situacao').textContent.startsWith('Commit feito')`;
    await marcar(j, 'scripts/pedidos.sql');
    await marcar(j, 'README.md');
    await digitar('abc');
    await j.clicar('.gc-fazer');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'commit')`, 'commit pedido');
    // com o commit em andamento: escreve a próxima mensagem por cima e tira outro arquivo (que já foi no commit, mas mudou de novo)
    await digitar('def');
    await marcar(j, 'src/Vendas/uCliente.pas');
    assert.equal(await j.js(PRONTO), false, 'ainda no commit');
    await j.ate(PRONTO, 'commit feito');
    assert.deepEqual(await pedidosGit(j, 'commit'), [['commit', 1, 'abc', ['src/Vendas/uPedido.pas', 'src/Vendas/uCliente.pas', 'src/Banco/uConexao.pas']]]);
    assert.deepEqual([await mensagem(), await marcacao('scripts/pedidos.sql'), await marcacao('README.md')], ['abcdef', 'true', 'true'], 'o que estava fora antes volta marcado');
    // o mesmo, com o arquivo desmarcado que não ia no commit
    await marcar(j, 'scripts/pedidos.sql');
    await j.js(`window.falso.git.mudar(1, { mudancas: ${JSON.stringify(MUDANCAS.slice(0, 4))}.concat({ caminho: 'README.md', marca: 'M' }) })`);
    await j.ate(`document.querySelector('.gc-fazer').textContent === 'Commit de 4 arquivos'`, 'mudanças novas');
    await j.clicar('.gc-fazer');
    await j.ate(`window.falso.pedidos().git.filter(([n]) => n === 'commit').length === 2`, 'segundo commit');
    // a vigia traz uma mudança nova no meio, e a pessoa a tira do próximo commit
    await j.js(`window.falso.git.mudar(1, { mudancas: ${JSON.stringify([...MUDANCAS, { caminho: 'docs/notas.txt', marca: 'A' }])} })`);
    await j.ate(`!!document.querySelector('${LINHA('docs/notas.txt')}')`, 'mudança nova');
    await marcar(j, 'docs/notas.txt');
    await j.ate(`document.querySelectorAll('.gc-item').length === 4`, 'segundo commit feito');
    assert.deepEqual([await marcacao('docs/notas.txt'), await marcacao('scripts/pedidos.sql'), await mensagem()], ['false', 'true', '']);
  },

  async 'git: um clique no nome abre a pré-visualização com as mudanças marcadas; clique duplo e Enter, a aba fixa que edita; a linha do arquivo à vista fica marcada'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const abas = () => j.js(`[...document.querySelectorAll('.ab-item-arquivo .ab-aba')].map((a) => a.getAttribute('aria-label') + (a.ariaSelected === 'true' ? ' *' : ''))`);
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    await j.clicar(`${LINHA('src/Vendas/uPedido.pas')} .aq-nome`);
    await j.ate(`!!document.querySelector('${VISTA}') && document.querySelectorAll('${VISTA} .aq-l').length > 0`, 'aba de leitura');
    assert.equal(await j.js(`document.querySelector('${VISTA} .aq-caminho strong').textContent`), 'uPedido.pas');
    assert.equal(await j.js(`document.querySelectorAll('${VISTA} .aq-l.alterada, ${VISTA} .aq-l.apagada').length`), 2);
    assert.equal(await texto(j, `${VISTA} .aq-conta`), '1 trecho desde o último commit');
    assert.equal(await j.js(`document.querySelector('${LINHA('src/Vendas/uPedido.pas')}').getAttribute('aria-current')`), 'true');
    assert.deepEqual(await abas(), ['uPedido.pas, pré-visualização *']);
    assert.equal(await j.js(`!!document.querySelector('${VISTA} .ed-texto')`), false, 'só para ler');
    // clicar na caixa não abre nada
    const antes = (await j.pedidos()).ler.length;
    await marcar(j, ('README.md'));
    assert.equal((await j.pedidos()).ler.length, antes);
    // um clique em outro: a mesma pré-visualização mostra ele
    await j.clicar(`${LINHA('src/Vendas/uCliente.pas')} .aq-nome`);
    await j.ate(`document.querySelector('${VISTA} .aq-caminho strong')?.textContent === 'uCliente.pas'`, 'uCliente.pas');
    assert.deepEqual(await abas(), ['uCliente.pas, pré-visualização *']);
    // clique duplo: a aba fixa, editando, com o foco no editor
    await j.cliqueDuplo(`${LINHA('src/Vendas/uCliente.pas')} .aq-nome`);
    await j.ate(`document.activeElement?.matches('${VISTA} .ed-texto')`, 'editor com o foco');
    assert.deepEqual(await abas(), ['uCliente.pas, editando *']);
    // Enter num arquivo: a aba fixa, editando, com o foco no editor
    await j.focar(LINHA('scripts/pedidos.sql')); await j.tecla('Enter');
    await j.ate(`document.querySelector('${VISTA} .aq-caminho strong')?.textContent === 'pedidos.sql' && document.activeElement?.matches('${VISTA} .ed-texto')`, 'pedidos.sql');
    assert.deepEqual(await abas(), ['uCliente.pas, editando', 'pedidos.sql, editando *']);
    assert.equal(await j.js(`document.activeElement.getAttribute('aria-label')`), 'Texto de pedidos.sql, editando');
  },

  // Achado da revisão final: com o painel Commit escondido (abriu o Arquivos), a sugestão que chegava era digitada, por
  // execCommand, no elemento que tinha o foco (o filtro, o editor, o terminal), e o ícone ficava à vista ao lado do texto.
  async 'git: a sugestão que chega com o painel Commit escondido não é digitada no campo ou no terminal que tem o foco; ao voltar, o texto está no campo e o ícone, escondido'(abre) {
    const j = await abre([term(1, 'claude')], base({ demoras: { 'git.sugerir': 400 } }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    const msg = 'feat: 5 arquivo(s) com desconto à vista';
    const valor = (s) => j.js(`document.querySelector(${JSON.stringify(s)}).value`);
    // 1) o foco no filtro do painel Arquivos
    await j.clicar('.gc-sugerir');
    await j.clicar(ARQUIVOS);
    await j.ate(`document.querySelectorAll('.aq-item').length > 0 && !document.querySelector('${PAINEL}')?.checkVisibility()`, 'Arquivos aberto, Commit escondido');
    await j.focar('.aq-filtro input');
    await j.ate(`document.querySelector('.gc-sugerida').textContent.startsWith('Mensagem sugerida')`, 'a sugestão chegou');
    assert.equal(await valor('.aq-filtro input'), '', 'o filtro ficou como estava');
    assert.equal(await j.js(`document.activeElement === document.querySelector('.aq-filtro input')`), true, 'o foco não saiu do filtro');
    await abrirPainel(j);
    assert.deepEqual([await valor('.gc-mensagem'), await j.js(`document.querySelector('.gc-sugerir').checkVisibility({ visibilityProperty: true })`)], [msg, false],
      'ao voltar, o texto está no campo e o ícone de sugerir, escondido');
    // 2) o foco no terminal: nada vai ao PTY
    await j.js(`(() => { const m = document.querySelector('.gc-mensagem'); m.focus(); m.select(); document.execCommand('delete'); })()`);
    await j.ate(`document.querySelector('.gc-sugerir').checkVisibility({ visibilityProperty: true })`, 'ícone de volta');
    const antes = (await j.pedidos()).escrever.length;
    await j.clicar('.gc-sugerir');
    await j.clicar(ARQUIVOS);
    await j.ate(`!document.querySelector('${PAINEL}')?.checkVisibility()`, 'Commit escondido');
    await j.js(`document.querySelector('.xterm-helper-textarea').focus()`);
    await j.ate(`document.querySelector('.gc-mensagem').value !== ''`, 'a sugestão chegou');
    await j.assentar();
    assert.deepEqual((await j.pedidos()).escrever.slice(antes).filter((e) => JSON.stringify(e).includes('feat:')), [], 'nada da mensagem foi ao terminal');
    await abrirPainel(j);
    assert.deepEqual([await valor('.gc-mensagem'), await j.js(`document.querySelector('.gc-sugerir').checkVisibility({ visibilityProperty: true })`)], [msg, false]);
  },

  async 'git: a região de anúncio da sugestão fica na árvore de acessibilidade mesmo vazia, sem ocupar espaço'(abre) {
    const j = await abre([term(1, 'claude')], base());
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    assert.deepEqual(await j.js(`(() => { const s = document.querySelector('.gc-sugerida'), r = s.getBoundingClientRect();
      return [s.textContent, getComputedStyle(s).display !== 'none', r.width <= 1 && r.height <= 1, s.getAttribute('role')]; })()`), ['', true, true, 'status']);
    const cx = await j.caixa('.gc-sugerir'), campo = await j.caixa('.gc-campo');
    await j.js(`document.querySelector('.gc-sugerida').textContent = 'x'; document.querySelector('.gc-sugerida').classList.add('so-leitor')`);
    assert.deepEqual([await j.caixa('.gc-sugerir'), await j.caixa('.gc-campo')], [cx, campo], 'o aviso (só para o leitor) também não mexe no layout');
  },

  async 'git: a IA sugere a mensagem só com o que está marcado, e nada vai para o commit sem o clique'(abre) {
    const j = await abre([term(1, 'claude')], base({ demoras: { 'git.sugerir': 300 } }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    assert.equal(await j.js(`document.querySelector('.gc-sugerir').closest('.gc-campo') !== null`), true, 'o botão fica dentro do campo');
    assert.equal(await nomeSugerir(j), 'Sugerir a mensagem com a IA');
    // só o ícone: nenhum texto visível, a dica é o mesmo texto do nome, o alvo tem 32px e o desenho muda ao parar
    const forma = () => j.js(`(() => { const b = document.querySelector('.gc-sugerir'); return [b.textContent, b.dataset.dica, b.title, b.querySelectorAll('svg').length, b.querySelector('svg path').getAttribute('d')]; })()`);
    const [txt0, dica0, titulo0, svgs0, desenho0] = await forma();
    assert.deepEqual([txt0, dica0, titulo0, svgs0], ['', 'Sugerir a mensagem com a IA', '', 1]);
    const cx = await j.caixa('.gc-sugerir');
    assert.ok(cx.largura >= 32 && cx.altura >= 32, JSON.stringify(cx));
    await marcar(j, ('src/Banco'));
    await j.clicar('.gc-sugerir');
    // enquanto a IA escreve, o mesmo botão para a sugestão
    assert.deepEqual([await nomeSugerir(j), await texto(j, '.gc-sugerida')], ['Parar a sugestão', 'A IA está escrevendo a mensagem…']);
    const [txt1, dica1, , , desenho1] = await forma();
    assert.deepEqual([txt1, dica1], ['', 'Parar a sugestão']);
    assert.notEqual(desenho1, desenho0, 'o desenho muda: o estado não é só cor');
    await j.ate(`document.querySelector('.gc-mensagem').value !== ''`, 'mensagem sugerida');
    assert.equal(await nomeSugerir(j), 'Sugerir a mensagem com a IA');
    assert.equal((await forma())[1], 'Sugerir a mensagem com a IA');
    assert.deepEqual(await pedidosGit(j, 'sugerir'), [['sugerir', 1, ['src/Vendas/uPedido.pas', 'src/Vendas/uCliente.pas', 'scripts/pedidos.sql', 'README.md']]]);
    // só o texto no campo: o aviso de revisar é só para o leitor de tela (região viva, sem ocupar espaço) e não há caixa "outra sugestão"
    assert.deepEqual([await j.js(`document.querySelector('.gc-mensagem').value`), await texto(j, '.gc-sugerida'), await j.foco()],
      ['feat: 4 arquivo(s) com desconto à vista', 'Mensagem sugerida pelo Claude. Revise antes do commit.', 'Mensagem do commit']);
    assert.deepEqual(await j.js(`(() => { const s = document.querySelector('.gc-sugerida'), m = document.querySelector('.gc-mensagem'); return [s.checkVisibility(), s.getBoundingClientRect().width <= 1 && s.getBoundingClientRect().height <= 1, s.getAttribute('role'), document.querySelector('.gc-outra'), m.selectionStart === m.value.length && m.selectionEnd === m.value.length]; })()`),
      [true, true, 'status', null, true]);
    assert.deepEqual(await pedidosGit(j, 'commit'), []);
    // com texto no campo (o sugerido) o ícone some sem mexer no layout, fora do Tab e da árvore de acessibilidade; apagar o texto o traz de volta
    const aparece = () => j.js(`(() => { const b = document.querySelector('.gc-sugerir'); return b.checkVisibility({ visibilityProperty: true }); })()`);
    const digitar = (t) => j.js(`(() => { const m = document.querySelector('.gc-mensagem'); m.focus(); m.select(); document.execCommand(${JSON.stringify(t === '' ? 'delete' : 'insertText')}, false, ${JSON.stringify(t)}); })()`);
    assert.equal(await aparece(), false, 'com a mensagem sugerida no campo o ícone some');
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('.gc-sugerir'); return [b.inert, b.tabIndex]; })()`), [true, 0]);
    assert.deepEqual(await j.caixa('.gc-sugerir'), cx, 'esconder não desloca o layout');
    await digitar('');
    assert.deepEqual([await aparece(), await j.js(`document.querySelector('.gc-mensagem').value`)], [true, ''], 'sem texto o ícone volta');
    await digitar('   ');
    assert.equal(await aparece(), true, 'só espaços conta como vazio');
    await digitar('minha mensagem');
    assert.equal(await aparece(), false, 'digitar esconde o ícone');
    await digitar('');
    // erro da IA: o resumo e o texto original
    await j.js(`window.falso.git.responder('sugerir', { ok: false, erro: 'O Claude não respondeu.', detalhe: 'claude: exit 1' })`);
    await j.clicar('.gc-sugerir');
    await digitar('minha mensagem');
    await j.js(`document.querySelector('.gc-sugerir').focus()`);
    await j.ate(`!document.querySelector('.gc-erro').hidden`, 'erro');
    assert.deepEqual([await texto(j, '.gc-erro-resumo'), await texto(j, '.gc-erro-texto')], ['O Claude não respondeu.', 'claude: exit 1']);
    assert.deepEqual([await j.js(`document.querySelector('.gc-mensagem').value`), await aparece(), await j.foco()], ['minha mensagem', false, 'Mensagem do commit'], 'com texto no campo o ícone some e o foco vai ao campo');
    await digitar('');
    assert.deepEqual(await pedidosGit(j, 'commit'), []);
    // durante a sugestão, digitar não esconde o botão de parar; a sugestão que chega substitui o que foi digitado e Ctrl+Z o traz de volta
    await j.clicar('.gc-sugerir');
    assert.equal(await nomeSugerir(j), 'Parar a sugestão');
    await digitar('minha mensagem');
    assert.deepEqual([await aparece(), await nomeSugerir(j), await texto(j, '.gc-sugerida')], [true, 'Parar a sugestão', 'A IA está escrevendo a mensagem…'], 'o botão de parar e a linha da IA ficam à vista com texto no campo');
    await j.ate(`document.querySelector('.gc-mensagem').value === 'feat: 4 arquivo(s) com desconto à vista'`, 'a sugestão substituiu');
    assert.deepEqual([await texto(j, '.gc-sugerida'), await visivel(j, '.gc-outra'), await aparece(), await j.foco()], ['Mensagem sugerida pelo Claude. Revise antes do commit.', false, false, 'Mensagem do commit']);
    await j.tecla('z', ['control']);
    assert.equal(await j.js(`document.querySelector('.gc-mensagem').value`), 'minha mensagem', 'Ctrl+Z traz o texto anterior');
    await j.tecla('y', ['control']);
    assert.equal(await j.js(`document.querySelector('.gc-mensagem').value`), 'feat: 4 arquivo(s) com desconto à vista');
    // sugestão em campo vazio: Ctrl+Z volta ao vazio e o ícone volta
    await digitar('');
    await j.clicar('.gc-sugerir');
    await j.ate(`document.querySelector('.gc-mensagem').value !== ''`, 'mensagem sugerida de novo');
    await j.tecla('z', ['control']);
    assert.deepEqual([await j.js(`document.querySelector('.gc-mensagem').value`), await aparece()], ['', true], 'Ctrl+Z volta ao campo vazio e o ícone volta');
    // parar a sugestão: o pedido de parar vai, o campo fica como está e o botão volta
    await j.clicar('.gc-sugerir');
    assert.equal(await nomeSugerir(j), 'Parar a sugestão');
    await j.clicar('.gc-sugerir');
    await j.ate(`document.querySelector('.gc-situacao').textContent === 'Sugestão parada.'`, 'parada');
    assert.deepEqual([await pedidosGit(j, 'cancelarSugestao'), await nomeSugerir(j), await j.js(`document.querySelector('.gc-mensagem').value`), await aparece()],
      [[['cancelarSugestao', 1]], 'Sugerir a mensagem com a IA', '', true]);
    // parar com texto digitado no meio-tempo: o ícone some e o foco (que estava no botão de parar) vai ao campo
    await j.clicar('.gc-sugerir');
    await digitar('minha mensagem');
    await j.js(`document.querySelector('.gc-sugerir').focus()`);
    await j.clicar('.gc-sugerir');
    await j.ate(`!document.querySelector('.gc-sugerir').checkVisibility({ visibilityProperty: true })`, 'ícone escondido');
    assert.deepEqual([await j.js(`document.querySelector('.gc-mensagem').value`), await j.foco()], ['minha mensagem', 'Mensagem do commit']);
    assert.ok(!(await j.js(`document.querySelector('.gc-erro').checkVisibility()`)), 'parar não é erro');
    assert.deepEqual(await pedidosGit(j, 'commit'), []);
  },

  async 'git: repositório dentro da pasta e arquivo tirado do git aparecem sem marcação e não vão no commit; nota da parte no índice'(abre) {
    const j = await abre([term(1, 'claude')], base({}, { mudancas: COM_FIXOS }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    assert.equal(await texto(j, '.gc-fazer'), 'Commit de 5 arquivos');
    const fixos = () => j.js(`[...document.querySelectorAll('.gc-item-fixo')].map((i) => [i.dataset.caminho, i.getAttribute('aria-checked'), i.getAttribute('aria-disabled'),
      i.querySelector('.gc-fixo')?.textContent ?? null, i.querySelector('.aq-marca') === null, i.querySelector('.gc-caixa > span').textContent])`);
    assert.deepEqual(await fixos(), [
      ['src/Banco/uAntigo.pas', 'false', 'true', 'tirado do git — faça o commit pelo terminal', true, ''],
      ['vendor', 'false', 'true', null, true, ''],
      ['vendor/lib', 'false', 'true', 'repositório dentro da pasta', true, ''],
    ]);
    // a pasta com o fixo dentro continua marcada pelo resto
    assert.equal(await j.js(`document.querySelector('${LINHA('src/Banco')}').getAttribute('aria-checked')`), 'true');
    // marcar o fixo não faz nada (diz por quê); a pasta que só tem ele também não
    await marcar(j, 'vendor/lib');
    assert.equal(await texto(j, '.gc-situacao'), 'vendor/lib não vai pelo painel Commit. Faça este pelo terminal.');
    await j.focar(LINHA('vendor')); await j.tecla('Space');
    assert.equal(await texto(j, '.gc-fazer'), 'Commit de 5 arquivos');
    // a nota da parte no índice: só com o arquivo parcial marcado
    assert.deepEqual([await visivel(j, '.gc-parcial'), await texto(j, '.gc-parcial')], [true, 'Arquivos marcados entram inteiros, como estão na pasta.']);
    await marcar(j, 'src/Vendas/uCliente.pas');
    assert.equal(await visivel(j, '.gc-parcial'), false);
    await marcar(j, 'src/Vendas/uCliente.pas');
    assert.equal(await visivel(j, '.gc-recusados'), false, 'sem nome que o Windows não aceita, nenhum aviso');
    // o commit leva só o que se marca
    await j.js(`(() => { const m = document.querySelector('.gc-mensagem'); m.value = 'tudo'; m.dispatchEvent(new Event('input')); })()`);
    await j.clicar('.gc-fazer');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'commit')`, 'commit');
    const [[, , , caminhos]] = await pedidosGit(j, 'commit');
    assert.deepEqual([...caminhos].sort(), MUDANCAS.map((m) => m.caminho).sort());
  },

  async 'git: com nome que o Windows não aceita no repositório, o aviso vem antes e o commit fica só pelo terminal (o painel o apagaria)'(abre) {
    const j = await abre([term(1, 'claude')], base({}, { recusados: 2 }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    const AVISO = 'Há 2 arquivos com nome que o Windows não aceita neste repositório; um commit pelo painel os apagaria. '
      + 'Faça este commit pelo terminal (git add e git commit, sem nomes de arquivo).';
    // o aviso fica no bloco do commit, antes do botão, e o botão diz o porquê de não fazer nada
    assert.deepEqual(await j.js(`(() => { const a = document.querySelector('.gc-recusados'), b = document.querySelector('.gc-fazer');
      return [a.textContent, a.closest('.gc-commit') !== null, !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING), b.textContent,
        b.getAttribute('aria-disabled'), b.getAttribute('aria-describedby').split(' ').includes(a.id),
        document.querySelector('.gc-mais').getAttribute('aria-disabled')]; })()`),
    [AVISO, true, true, 'Commit só pelo terminal', 'true', true, 'true']);
    await j.js(`(() => { const m = document.querySelector('.gc-mensagem'); m.value = 'tudo'; m.dispatchEvent(new Event('input')); })()`);
    await j.clicar('.gc-fazer');
    assert.equal(await texto(j, '.gc-aviso'), 'Faça este commit pelo terminal.');
    assert.deepEqual(await pedidosGit(j, 'commit'), []);
    // a sugestão da mensagem continua valendo
    assert.equal(await j.js(`document.querySelector('.gc-sugerir').getAttribute('aria-disabled')`), null);
    // tirado o nome pelo terminal, o botão volta
    await j.js(`window.falso.git.mudar(1, { recusados: 0 })`);
    await j.ate(`document.querySelector('.gc-fazer').textContent === 'Commit de 5 arquivos'`, 'botão de volta');
    assert.deepEqual([await visivel(j, '.gc-recusados'), await j.js(`document.querySelector('.gc-fazer').getAttribute('aria-disabled')`),
      await j.js(`document.querySelector('.gc-fazer').getAttribute('aria-describedby').split(' ').length`)], [false, 'false', 1]);
  },

  async 'git: puxar, enviar e publicar perguntam antes, com as contas; ramos que mudaram dos dois lados perguntam se juntam'(abre) {
    const j = await abre([term(1, 'claude')], base({}, { diverge: true }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.gc-contas > button')].map((b) => [b.getAttribute('aria-label'), b.title, b.textContent])`),
      [['Buscar novidades no servidor', 'Buscar novidades', ''], ['Puxar 2 commits', 'Puxar', '2'], ['Enviar 1 commit', 'Enviar', '1']]);
    // puxar: o servidor e o ramo mudaram; a pergunta, e "Agora não" não junta
    await j.clicar('[aria-label="Puxar 2 commits"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta de juntar');
    assert.equal(await j.modal(), 'Juntar com o servidor');
    assert.equal((await corpoModal(j))[0], 'Seu ramo e o do servidor mudaram. Juntar agora?');
    await noModal(j, 'Agora não');
    assert.deepEqual((await pedidosGit(j, 'puxar')).map(([, , juntar]) => juntar), [false]);
    await j.clicar('[aria-label="Puxar 2 commits"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta de juntar');
    await noModal(j, 'Juntar');
    await j.ate(`window.falso.pedidos().git.filter(([n]) => n === 'puxar').length === 3`, 'juntou');
    assert.deepEqual((await pedidosGit(j, 'puxar')).map(([, , juntar]) => juntar), [false, false, true]);
    await j.ate(`document.querySelector('.gc-situacao').textContent === 'Junção feita com o servidor.'`, 'aviso da junção');
    // enviar: a pergunta com as contas; Cancelar não envia
    await j.ate(`!!document.querySelector('[aria-label="Enviar 2 commits"]')`, 'dois para enviar');
    await j.clicar('[aria-label="Enviar 2 commits"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta de enviar');
    assert.equal((await corpoModal(j))[0], 'Enviar 2 commits para origin/main?');
    await noModal(j, 'Cancelar');
    assert.deepEqual(await pedidosGit(j, 'enviar'), []);
    await j.clicar('[aria-label="Enviar 2 commits"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta de enviar');
    await noModal(j, 'Enviar');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'enviar')`, 'enviou');
    // ramo sem par no servidor: publicar, com a pergunta
    await j.js(`window.falso.git.mudar(1, { ramo: 'feature/desconto', servidor: null, enviar: 0, puxar: 0 })`);
    await j.ate(`!!document.querySelector('[aria-label="Publicar o ramo"]')`, 'publicar');
    await j.clicar('[aria-label="Publicar o ramo"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta de publicar');
    assert.equal((await corpoModal(j))[0], 'Publicar o ramo feature/desconto em origin?');
    await noModal(j, 'Publicar');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'publicar')`, 'publicou');
    assert.deepEqual(await pedidosGit(j, 'publicar'), [['publicar', 1, 'origin']]);
    // erro do envio: resumido em português, com o texto do git logo abaixo
    await j.js(`window.falso.git.mudar(1, { enviar: 1 })`);
    await j.js(`window.falso.git.responder('enviar', { ok: false, erro: 'O servidor tem commits que você ainda não tem. Puxe antes de enviar.', detalhe: ' ! [rejected]        HEAD -> feature/desconto (fetch first)' })`);
    await j.ate(`!!document.querySelector('[aria-label="Enviar 1 commit"]')`, 'um para enviar');
    await j.clicar('[aria-label="Enviar 1 commit"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta de enviar');
    await noModal(j, 'Enviar');
    await j.ate(`!document.querySelector('.gc-erro').hidden`, 'erro do envio');
    assert.deepEqual([await texto(j, '.gc-erro-resumo'), await texto(j, '.gc-erro-git-titulo'), await texto(j, '.gc-erro-texto')],
      ['O servidor tem commits que você ainda não tem. Puxe antes de enviar.', 'O git disse:', ' ! [rejected]        HEAD -> feature/desconto (fetch first)']);
    assert.equal(await j.js(`document.querySelector('.gc-erro').getAttribute('role')`), 'alert');
  },

  async 'git: enquanto puxar e enviar estão na rede, o botão vira "Cancelar" (no painel e no menu do ramo); cancelar não é erro e relê o estado; na gravação dos arquivos o botão só espera'(abre) {
    const j = await abre([term(1, 'claude')], base({ demoras: { 'git.puxar': 60_000, 'git.puxar.gravar': 1200 } }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'buscar')`, 'buscou ao abrir');
    await j.assentar();
    /** Os três botões do alto: [nome, texto à vista, parado]. */
    const contas = () => j.js(`[...document.querySelectorAll('.gc-contas > button')].map((b) => [b.getAttribute('aria-label'), b.textContent, b.getAttribute('aria-disabled') === 'true'])`);
    const [BUSCAR, PUXAR, ENVIAR] = [['Buscar novidades no servidor', ''], ['Puxar 2 commits', '2'], ['Enviar 1 commit', '1']];
    const [PARAR_PUXAR, PARAR_ENVIAR] = [['Cancelar: parar de puxar', 'Cancelar'], ['Cancelar: parar de enviar', 'Cancelar']];
    const livres = [[...BUSCAR, false], [...PUXAR, false], [...ENVIAR, false]];
    const CANCELAR = (n) => `document.querySelector('.gc-contas > button:nth-child(${n})').textContent === 'Cancelar'`;
    const quantos = async (nome) => (await pedidosGit(j, nome)).length;
    const semErro = () => j.js(`document.querySelector('.gc-erro').hidden && document.getElementById('modal-fundo').hidden`);
    // o clique duplo em "Puxar" não cancela o que o primeiro clique começou
    await j.cliqueDuplo('.gc-contas > button:nth-child(2)');
    assert.deepEqual([await contas(), await quantos('puxar'), await quantos('cancelar')], [[[...BUSCAR, true], [...PARAR_PUXAR, false], [...ENVIAR, true]], 1, 0]);
    assert.deepEqual(await ruins(j, '.gc-topo *'), []);
    assert.deepEqual(await pequenos(j, '.gc-topo button'), []);
    await j.foto('git-cancelar-puxar');
    // outra ação não começa
    await j.clicar('.gc-contas > button:nth-child(1)');
    assert.equal(await texto(j, '.gc-situacao'), 'Aguarde: o git ainda está trabalhando.');
    // cancelar: a situação, sem erro, e o estado lido de novo
    const lidos = await quantos('estado');
    await j.focar('.gc-contas > button:nth-child(2)');
    await j.tecla('Enter');
    await j.ate(`document.querySelector('.gc-situacao').textContent === 'Puxar cancelado.'`, 'cancelado');
    assert.deepEqual([await contas(), await quantos('puxar'), await quantos('cancelar'), await semErro(), await j.foco()], [livres, 1, 1, true, 'Puxar 2 commits']);
    await j.ate(`window.falso.pedidos().git.filter(([n]) => n === 'estado').length > ${lidos}`, 'releu');
    assert.equal(await texto(j, '.gc-situacao'), 'Puxar cancelado.', 'a releitura não apaga o que aconteceu');
    // a tecla segurada que começa a puxar não é a que cancela
    await j.segurar('Enter', 8);
    assert.deepEqual([await quantos('puxar'), await quantos('cancelar')], [2, 1]);
    await j.ate(CANCELAR(2), 'de novo na rede');
    await j.clicar('.gc-contas > button:nth-child(2)');
    await j.ate(`document.querySelector('.gc-situacao').textContent === 'Puxar cancelado.'`, 'cancelado pelo mouse');
    // a rede acaba: grava os arquivos, com o botão parado e sem "Cancelar"
    await j.demorar('git.puxar', 400);
    await j.clicar('.gc-contas > button:nth-child(2)');
    await j.ate(CANCELAR(2), 'na rede');
    await j.ate(`document.querySelector('.gc-contas > button:nth-child(2)').textContent === '2'`, 'gravando');
    assert.deepEqual(await contas(), [[...BUSCAR, true], [...PUXAR, true], [...ENVIAR, true]]);
    await j.clicar('.gc-contas > button:nth-child(2)');
    assert.equal(await quantos('cancelar'), 2, 'nada a cancelar');
    await j.ate(`document.querySelector('.gc-situacao').textContent === 'Ramo em dia com o servidor.'`, 'puxou');
    assert.equal(await quantos('puxar'), 3);
    // o menu do ramo aberto com "Cancelar", e clicado depois que a operação já acabou: nada a cancelar, e nada fica "Cancelando…"
    await j.demorar('git.puxar', 1500);
    await j.clicar('.gc-contas > button:nth-child(2)');
    await j.ate(CANCELAR(2), 'na rede');
    await j.clicar('.gc-ramo');
    await j.ate(`document.querySelector('.menu:popover-open')?.textContent.includes('Cancelar: parar de puxar')`, 'menu com Cancelar');
    await j.ate(`document.querySelector('.gc-situacao').textContent === 'Ramo em dia com o servidor.'`, 'puxou');
    await noMenu(j, 'Cancelar');
    assert.deepEqual([await texto(j, '.gc-situacao'), await quantos('cancelar')], ['Ramo em dia com o servidor.', 2]);
    // enviar, e publicar, que é o mesmo botão
    for (const [nome, rotulo, sim] of [['enviar', 'Enviar 1 commit', 'Enviar'], ['publicar', 'Publicar o ramo', 'Publicar']]) {
      if (nome === 'publicar') await j.js(`window.falso.git.mudar(1, { servidor: null })`);
      await j.demorar(`git.${nome}`, 60_000);
      await j.ate(`!!document.querySelector('.gc-contas [aria-label="${rotulo}"]')`, rotulo);
      await j.clicar('.gc-contas > button:nth-child(3)');
      await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
      await noModal(j, sim);
      await j.ate(CANCELAR(3), 'na rede');
      assert.deepEqual((await contas())[2], [...PARAR_ENVIAR, false]);
      await j.clicar('.gc-contas > button:nth-child(3)');
      await j.ate(`document.querySelector('.gc-situacao').textContent === 'Envio cancelado.'`, 'cancelado');
      assert.deepEqual([(await contas())[2], await semErro()], [[rotulo, '1', false], true]);
    }
    // com o painel fechado, pelo menu do ramo no rodapé: o item da operação vira "Cancelar", e o fim aparece num aviso
    await j.js(`window.falso.git.mudar(1, { servidor: 'origin/main', puxar: 2 })`);
    await j.demorar('git.puxar', 60_000);
    await j.ate(`document.querySelector('.tt-ramo').title.includes('2 commits para puxar')`, 'estado novo no rodapé');
    await j.clicar(BOTAO);
    const itens = () => j.js(`[...document.querySelectorAll('.menu:popover-open [role="menuitem"]:not([hidden])')].slice(0, 2).map((i) => [i.querySelector('.gm-texto').textContent, i.querySelector('.gm-conta').textContent, i.getAttribute('aria-disabled')])`);
    const abrirMenu = async () => { await j.clicar('.tt-ramo'); await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu do ramo'); };
    await abrirMenu();
    await noMenu(j, 'Puxar 2 commits');
    await abrirMenu();
    assert.deepEqual(await itens(), [['Cancelar: parar de puxar', '', 'false'], ['Enviar 1 commit', '↑1', 'false']]);
    await noMenu(j, 'Cancelar');
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent.includes('Puxar cancelado.'))`, 'aviso');
    assert.equal(await j.modal(), null);
    await abrirMenu();
    assert.deepEqual((await itens())[0], ['Puxar 2 commits', '↓2', 'false']);
  },

  async 'git: sem origin e com dois servidores, publicar pergunta em qual; com um só, a pergunta diz o nome dele'(abre) {
    const j = await abre([term(1, 'claude')], base({}, { ramo: 'feature/desconto', servidor: null, puxar: 0, enviar: 0, remotos: ['backup', 'servidor'] }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    await j.clicar('[aria-label="Publicar o ramo"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'escolher o servidor');
    assert.deepEqual([await j.modal(), (await corpoModal(j))[0], await j.js(`[...document.querySelectorAll('#modal-corpo .gm-opcao')].map((l) => l.textContent)`)],
      ['Publicar o ramo', 'O projeto tem 2 servidores e nenhum se chama origin. Em qual publicar o ramo feature/desconto?', ['backup', 'servidor']]);
    await noModal(j, 'Cancelar');
    assert.deepEqual(await pedidosGit(j, 'publicar'), []);
    await j.clicar('[aria-label="Publicar o ramo"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'escolher o servidor');
    await j.clicar('#modal-corpo .gm-opcao:nth-of-type(2)');
    await noModal(j, 'Publicar');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'publicar')`, 'publicou');
    assert.deepEqual(await pedidosGit(j, 'publicar'), [['publicar', 1, 'servidor']]);
    await j.ate(`document.querySelector('.gc-situacao').textContent === 'Ramo feature/desconto publicado em servidor.'`, 'aviso');
    // um servidor só, sem nome origin: a confirmação diz o nome
    await j.js(`window.falso.git.mudar(1, { servidor: null, remotos: ['backup'] })`);
    await j.ate(`!!document.querySelector('[aria-label="Publicar o ramo"]')`, 'publicar de novo');
    await j.clicar('[aria-label="Publicar o ramo"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    assert.equal((await corpoModal(j))[0], 'Publicar o ramo feature/desconto em backup?');
    await noModal(j, 'Publicar');
    await j.ate(`window.falso.pedidos().git.filter(([n]) => n === 'publicar').length === 2`, 'publicou em backup');
    assert.deepEqual((await pedidosGit(j, 'publicar'))[1], ['publicar', 1, 'backup']);
  },

  async 'git: fora de um ramo, trocar que deixa um commit para trás avisa numa janela, com o hash'(abre) {
    const ramos = { atual: null, locais: ['main'], remotos: [], soNoServidor: [] };
    const j = await abre([term(1, 'claude')], base({}, { ramo: null, servidor: null, puxar: 0, enviar: 0, mudancas: [], ramos, paraTras: 'a1b2c3d' }));
    await j.ate(`!document.querySelector('.tt-ramo-lugar').hidden`, 'ramo no rodapé');
    assert.equal(await j.js(`document.querySelector('.tt-ramo').textContent`), 'fora de um ramo');
    await j.clicar('.tt-ramo');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu');
    await noMenu(j, 'Trocar de ramo');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'lista');
    await noModal(j, 'Trocar');
    await j.ate(`document.getElementById('modal-titulo')?.textContent === 'Trocar de ramo: atenção'`, 'janela de atenção');
    assert.deepEqual(await corpoModal(j), ['Agora no ramo main. Atenção: 1 commit feito fora de um ramo ficou para trás (a1b2c3d). Para não perdê-lo, crie um ramo nele pelo terminal: git branch nome-do-ramo a1b2c3d.']);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('#modal-acoes button')].map((b) => b.textContent)`), ['Entendi']);
    await noModal(j, 'Entendi');
    await j.ate(`document.getElementById('modal-fundo').hidden`, 'fechou');
  },

  async 'git: conflito binário, apagado de um lado e submódulo: o tipo na linha, "Escolher…" com o nome de cada ramo, e Concluir só depois'(abre) {
    const juncao = { chega: 'feature/desconto', conflitos: [BINARIO, APAGADO, SUBMODULO] };
    const j = await abre([term(1, 'claude')], base({}, { juncao, mudancas: [] }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await j.clicar(BOTAO);
    await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção parada');
    const linhas = () => j.js(`[...document.querySelectorAll('.gc-conflito-linha')].map((li) => { const b = li.querySelector('.gc-conflito');
      return [b.dataset.caminho, b.querySelector('.gc-conflito-tipo')?.textContent ?? null, b.querySelector('.gc-pronto, .gc-marca-C').textContent,
        b.getAttribute('aria-disabled'), li.querySelector('.gc-escolher')?.getAttribute('aria-label') ?? null]; })`);
    assert.deepEqual(await linhas(), [
      ['img/logo.png', 'binário — escolha um lado', 'C', null, 'Escolher o que fica em img/logo.png'],
      ['src/Banco/uConexao.pas', 'apagado de um lado', 'C', null, 'Escolher o que fica em src/Banco/uConexao.pas'],
      ['libs/comum', 'submódulo — resolva pelo terminal', 'C', 'true', null],
    ]);
    assert.equal(await texto(j, '.gc-concluir'), 'Concluir a junção (faltam 3 arquivos)');
    // o submódulo não abre (não há texto para ler)
    const lidos = (await j.pedidos()).ler.length;
    await j.clicar('.gc-conflito[data-caminho="libs/comum"]');
    await esperar(150);
    assert.equal((await j.pedidos()).ler.length, lidos);
    // binário: os dois lados com o nome de cada ramo, e Cancelar não faz nada
    await j.clicar('.gc-escolher[data-caminho="img/logo.png"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'escolha do binário');
    assert.deepEqual([await j.modal(), await corpoModal(j), await j.js(`[...document.querySelectorAll('#modal-acoes button')].map((b) => b.textContent)`)], [
      'Conflito em img/logo.png',
      ['O git não junta este arquivo: ele é binário, e cada ramo tem uma versão.', 'A versão escolhida fica na pasta e vai no commit da junção.'],
      ['Cancelar', 'Ficar com a versão de main', 'Ficar com a de feature/desconto', 'Usar o arquivo como está na pasta'],
    ]);
    await noModal(j, 'Cancelar');
    assert.deepEqual(await pedidosGit(j, 'escolher'), []);
    await j.clicar('.gc-escolher[data-caminho="img/logo.png"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'escolha do binário');
    await noModal(j, 'Ficar com a de feature/desconto');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'escolher')`, 'escolheu');
    assert.deepEqual(await pedidosGit(j, 'escolher'), [['escolher', 1, 'img/logo.png', 'chega']]);
    await j.ate(`document.querySelector('.gc-conflito[data-caminho="img/logo.png"] .gc-pronto') !== null`, 'binário pronto');
    assert.equal(await j.js(`document.querySelector('.gc-escolher[data-caminho="img/logo.png"]')`), null, 'pronto não tem mais "Escolher…"');
    // apagado de um lado: quem apagou e quem mudou; Manter e Apagar
    await j.clicar('.gc-escolher[data-caminho="src/Banco/uConexao.pas"]');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'escolha do apagado');
    assert.deepEqual([await corpoModal(j), await j.js(`[...document.querySelectorAll('#modal-acoes button')].map((b) => b.textContent)`)], [
      ['feature/desconto apagou este arquivo e main o mudou.', 'Manter: fica o arquivo como está na pasta. Apagar: ele sai do projeto.'],
      ['Cancelar', 'Manter o arquivo', 'Apagar o arquivo'],
    ]);
    await noModal(j, 'Apagar o arquivo');
    await j.ate(`window.falso.pedidos().git.filter(([n]) => n === 'escolher').length === 2`, 'apagou');
    assert.deepEqual((await pedidosGit(j, 'escolher'))[1], ['escolher', 1, 'src/Banco/uConexao.pas', 'apagar']);
    // o submódulo ainda segura o Concluir, que diz como resolver
    await j.ate(`document.querySelector('.gc-concluir').textContent === 'Concluir a junção (falta 1 arquivo)'`, 'falta o submódulo');
    await j.clicar('.gc-concluir');
    assert.deepEqual(await pedidosGit(j, 'concluirJuncao'), []);
    assert.equal(await texto(j, '.gc-situacao'), 'Ainda há 1 arquivo com conflito (C). Resolva cada um (tire as marcas, ou use Escolher…) antes de concluir.');
    // resolvido pelo terminal: concluir funciona
    await j.js(`window.falso.git.mudar(1, { juncao: ${JSON.stringify({ ...juncao, conflitos: juncao.conflitos.map((c) => ({ ...c, pronto: true })) })} })`);
    await j.ate(`document.querySelector('.gc-concluir').getAttribute('aria-disabled') === 'false'`, 'concluir livre');
    await j.clicar('.gc-concluir');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'concluirJuncao')`, 'concluiu');
  },

  async 'git: menu do ramo pelo "main ▾" e pelo rodapé; trocar com mudanças avisa e não troca; criar ramo; juntar outro ramo; erro com o texto do git'(abre) {
    const ramos = { atual: 'main', locais: ['main', 'feature/desconto'], remotos: ['origin/main', 'origin/feature/desconto'], soNoServidor: ['origin/relatorios'] };
    const j = await abre([term(1, 'claude')], base({}, { ramos }));
    await j.ate(`!document.querySelector('.tt-ramo-lugar').hidden`, 'ramo no rodapé');
    // pelo rodapé
    await j.clicar('.tt-ramo');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu do ramo');
    assert.deepEqual(await j.js(`(() => { const m = document.querySelector('.menu:popover-open');
      return [m.querySelector('.gm-titulo').textContent, m.querySelector('.gm-contas').textContent,
        ...[...m.querySelectorAll('[role="menuitem"]:not([hidden])')].map((i) => i.querySelector('.gm-texto').textContent + (i.querySelector('.gm-conta').textContent ? ' ' + i.querySelector('.gm-conta').textContent : ''))]; })()`),
    ['Ramo main', '2 commits para puxar · 1 para enviar', 'Puxar 2 commits ↓2', 'Enviar 1 commit ↑1', 'Trocar de ramo…', 'Criar ramo…', 'Juntar outro ramo em main…']);
    const caixaMenu = await j.caixa('.menu:popover-open');
    const caixaRodape = await j.caixa('.tt-rodape');
    assert.ok(caixaMenu.baixo <= caixaRodape.y + 1, `o menu do rodapé abre para cima: ${JSON.stringify([caixaMenu, caixaRodape])}`);
    // trocar com mudanças: avisa (com o painel fechado, num modal) e não troca
    await noMenu(j, 'Trocar de ramo');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'aviso de mudanças');
    assert.deepEqual([await j.modal(), (await corpoModal(j))[0]], ['Trocar de ramo', 'Há mudanças sem commit. Faça o commit delas antes de trocar de ramo.']);
    await noModal(j, 'Fechar');
    assert.deepEqual([await pedidosGit(j, 'trocar'), await pedidosGit(j, 'ramos')], [[], []]);
    // sem mudanças: a lista dos ramos (os daqui e os só do servidor); trocar
    await j.js(`window.falso.git.mudar(1, { mudancas: [] })`);
    await j.ate(`document.querySelector('${BOTAO}').getAttribute('aria-label') === 'Commit'`, 'sem mudanças');
    await j.clicar(BOTAO);
    await j.ate(`document.querySelector('${PAINEL}').checkVisibility()`, 'painel aberto');
    assert.equal(await texto(j, '.gc-mudancas .gc-nota'), 'Nada mudou desde o último commit.');
    await j.clicar('.gc-ramo');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu pelo main ▾');
    assert.equal(await j.js(`document.querySelector('.gc-ramo').getAttribute('aria-label')`), 'Ramo main: menu do ramo');
    await noMenu(j, 'Trocar de ramo');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'lista de ramos');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('#modal-corpo .gm-opcao')].map((l) => l.textContent)`), ['feature/desconto', 'origin/relatorios (só no servidor)']);
    await j.clicar('#modal-corpo .gm-opcao:nth-of-type(2)');
    await noModal(j, 'Trocar');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'trocar')`, 'trocou');
    assert.deepEqual(await pedidosGit(j, 'trocar'), [['trocar', 1, 'origin/relatorios']]);
    await j.ate(`document.querySelector('.tt-ramo').textContent.startsWith('relatorios')`, 'rodapé com o ramo novo');
    // criar ramo: nome pelo teclado, Enter cria
    await j.clicar('.gc-ramo');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu');
    await noMenu(j, 'Criar ramo');
    await j.ate(`document.activeElement?.id === 'gm-nome'`, 'campo do nome');
    for (const c of 'desconto') await j.tecla(c);
    await j.tecla('Enter');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'criarRamo')`, 'criou');
    assert.deepEqual(await pedidosGit(j, 'criarRamo'), [['criarRamo', 1, 'desconto']]);
    await j.ate(`document.querySelector('.gc-ramo-nome').textContent === 'desconto'`, 'painel com o ramo novo');
    // erro do git ao criar: resumo e texto original (com o painel aberto, nele)
    await j.js(`window.falso.git.responder('criarRamo', { ok: false, erro: 'Já existe um ramo com esse nome.', detalhe: "fatal: a branch named 'main' already exists" })`);
    await j.clicar('.gc-ramo');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu');
    await noMenu(j, 'Criar ramo');
    await j.ate(`document.activeElement?.id === 'gm-nome'`, 'campo do nome');
    for (const c of 'main') await j.tecla(c);
    await j.tecla('Enter');
    await j.ate(`!document.querySelector('.gc-erro').hidden`, 'erro');
    assert.deepEqual([await texto(j, '.gc-erro-resumo'), await texto(j, '.gc-erro-texto')], ['Já existe um ramo com esse nome.', "fatal: a branch named 'main' already exists"]);
    // nome que nem chega ao git
    await j.clicar('.gc-ramo');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu');
    await noMenu(j, 'Criar ramo');
    await j.ate(`document.activeElement?.id === 'gm-nome'`, 'campo do nome');
    for (const c of 'meu') await j.tecla(c);
    await j.tecla('Space'); await j.tecla('x'); await j.tecla('Enter');
    await j.ate(`document.querySelector('.gc-erro-resumo').textContent.startsWith('Esse nome não serve')`, 'nome recusado');
    assert.equal((await pedidosGit(j, 'criarRamo')).length, 2);
    // juntar outro ramo: a lista sem o atual
    await j.clicar('.gc-ramo');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu');
    await noMenu(j, 'Juntar outro ramo em desconto');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'lista para juntar');
    assert.equal(await j.modal(), 'Juntar outro ramo em desconto');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('#modal-corpo .gm-opcao')].map((l) => l.textContent)`),
      ['main', 'feature/desconto', 'origin/main (do servidor)', 'origin/feature/desconto (do servidor)']);
    await noModal(j, 'Juntar');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'juntar')`, 'juntou');
    assert.deepEqual(await pedidosGit(j, 'juntar'), [['juntar', 1, 'main']]);
  },

  async 'git: junção parada: o aviso e "Nada foi perdido"; C e "✓ pronto"; Corrigir com agente do Chat abre o terminal dela; Desfazer pergunta; Concluir só sem C'(abre) {
    // um trecho desde o último commit, tantos quanto os conflitos: a aba mostra os conflitos, não o trecho
    const trechos = [{ linha: 4, novas: 5, antigas: ['  Result := Soma;'] }];
    const arquivos = { 1: { ...ARQS[1], arquivos: { ...ARQS[1].arquivos, 'src/Vendas/uPedido.pas': { texto: CONFLITO, marca: 'M', trechos } } } };
    const j = await abre([term(1, 'claude')], base({ arquivos, chat: { ia: 'codex' } }, { juncao: JUNCAO, mudancas: [] }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await j.clicar(BOTAO);
    await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção parada');
    await j.ate(`document.querySelector('.gc-agente-dica').textContent === 'Abre o Codex com o pedido padrão'`, 'IA do Chat');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.gc-parou > *')].map((e) => e.textContent)`),
      ['A junção parou: 2 arquivos com conflito', 'Nada foi perdido. Corrija com o agente, corrija você mesmo nos arquivos, ou desfaça a junção.',
        'Corrigir com agente', 'Abre o Codex com o pedido padrão', 'Desfazer a junção']);
    assert.equal(await j.js(`document.getElementById(document.querySelector('.gc-resolver').getAttribute('aria-describedby')).textContent`), 'Abre o Codex com o pedido padrão');
    assert.deepEqual(await j.js(`[document.querySelector('.gc-juntando').textContent, document.querySelector('.gc-commit').checkVisibility(), document.querySelector('.gc-contas').checkVisibility()]`), ['mainjuntando feature/desconto', false, false]);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.gc-conflito')].map((b) => [...b.children].map((c) => c.textContent).join('|'))`),
      ['src/Vendas/uPedido.pas|C|, com conflito', 'scripts/pedidos.sql|✓ pronto|, pronto']);
    assert.deepEqual([await texto(j, '.gc-concluir'), await j.js(`document.querySelector('.gc-concluir').getAttribute('aria-disabled')`)], ['Concluir a junção (falta 1 arquivo)', 'true']);
    assert.ok((await texto(j, '.gc-legenda-conflito')).startsWith('C conflito.'));
    await j.clicar('.gc-concluir');
    assert.deepEqual(await pedidosGit(j, 'concluirJuncao'), []);
    assert.ok((await texto(j, '.gc-situacao')).startsWith('Ainda há 1 arquivo com conflito (C).'));
    // o arquivo com conflito: cada lado marcado e com o nome
    await j.clicar('.gc-conflito[data-caminho="src/Vendas/uPedido.pas"]');
    await j.ate(`document.querySelectorAll('${VISTA} .aq-l.cj').length > 0`, 'conflito marcado');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .aq-l')].map((l) => ([...l.classList].find((c) => c.startsWith('cj-')) ?? '-') + (l.querySelector('.cj-rotulo') ? ' ' + l.querySelector('.cj-rotulo').textContent : ''))`),
      ['-', '-', '-', '-', 'cj-marca o seu: main', 'cj-seu', 'cj-marca o que chega: feature/desconto', 'cj-chega', 'cj-marca fim do conflito', '-']);
    assert.deepEqual([await texto(j, `${VISTA} .aq-conta`), await j.js(`[...document.querySelectorAll('${VISTA} .aq-regua-marcas span')].map((s) => s.className)`)],
      ['1 conflito neste arquivo', ['cj-seu', 'cj-chega']]);
    assert.equal(await j.js(`document.querySelector('${VISTA} .aq-l.cj-seu .so-leitor').textContent`), 'o seu: ');
    // a parte de um ramo não é um trecho desde o commit: o mouse sobre ela não oferece "Desfazer este trecho"
    // (o movimento vai também à mão, e a resposta na hora: a vista se redesenha quando o git avisa, e isso solta o mouse)
    await j.mouse(`${VISTA} .aq-l.cj-seu`);
    assert.equal(await j.js(`(() => { document.querySelector('${VISTA} .aq-l.cj-seu').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      return document.querySelector('${VISTA} > .aq-desfazer').hidden; })()`), true, 'sem desfazer no conflito');
    // editando também: o arquivo é M, com um trecho desde o commit, mas com marcas de conflito não há "Desfazer este trecho"
    await j.cliqueDuplo('.gc-conflito[data-caminho="src/Vendas/uPedido.pas"]'); // a aba fixa, que edita
    await j.ate(`document.activeElement?.matches('${VISTA} .ed-texto')`, 'editor');
    await j.assentar();
    for (const l of [3, 4, 5, 6, 8]) { await mouseNoEditor(j, l); assert.equal(await semDesfazerEditando(j), true, `editando, sem desfazer no conflito (linha ${l + 1})`); }
    await j.tecla('Down', ['control']);
    assert.ok((await falas(j)).includes('Conflito 1 de 1, linha 5.'), JSON.stringify(await falas(j)));
    assert.equal(await semDesfazerEditando(j), true, 'nem pelo teclado');
    // com o comando no parâmetro, a dica o mostra ao reabrir o painel
    await j.js(`window.api.config.salvar('conflito.comandoAgente', '/altis-git-merge')`);
    await j.clicar(BOTAO); await j.clicar(BOTAO);
    await j.ate(`document.querySelector('.gc-agente-dica').textContent === 'Abre o Codex com /altis-git-merge'`, 'dica com o comando');
    // Corrigir com agente: um terminal novo, à vista
    await j.clicar('.gc-resolver');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'resolverComIa')`, 'resolver pedido');
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 2`, 'terminal novo');
    assert.equal(await j.vista(), 'p1n2');
    // Desfazer: pergunta antes
    await j.clicar('.gc-desfazer');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    assert.equal(await j.modal(), 'Desfazer a junção');
    await noModal(j, 'Continuar a junção');
    assert.deepEqual(await pedidosGit(j, 'desfazerJuncao'), []);
    // sem C: concluir funciona
    await j.js(`window.falso.git.mudar(1, { juncao: ${JSON.stringify({ ...JUNCAO, conflitos: JUNCAO.conflitos.map((c) => ({ ...c, pronto: true })) })} })`);
    await j.ate(`document.querySelector('.gc-concluir').getAttribute('aria-disabled') === 'false'`, 'concluir livre');
    assert.equal(await texto(j, '.gc-concluir'), 'Concluir a junção');
    await j.clicar('.gc-concluir');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'concluirJuncao')`, 'concluiu');
    await j.ate(`document.querySelector('.gc-commit').checkVisibility()`, 'de volta ao commit');
    // e desfazer, numa junção nova, com o sim
    await j.js(`window.falso.git.mudar(1, { juncao: ${JSON.stringify(JUNCAO)} })`);
    await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção de novo');
    await j.clicar('.gc-desfazer');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    await noModal(j, 'Desfazer a junção');
    await j.ate(`window.falso.pedidos().git.some(([n]) => n === 'desfazerJuncao')`, 'desfez');
  },

  async 'git: clique duplo em "Corrigir com agente" abre um agente só, com o main devagar ou na hora; enquanto abre, os botões da junção esperam; se não abre, o botão volta a valer'(abre) {
    const j = await abre([term(1, 'claude')], base({ demoras: { 'git.resolverComIa': 1200 } }, { juncao: JUNCAO, mudancas: [] }));
    const pedidos = async () => (await pedidosGit(j, 'resolverComIa')).length;
    const parados = () => j.js(`['.gc-resolver', '.gc-desfazer'].map((s) => document.querySelector(s).getAttribute('aria-disabled'))`);
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await j.clicar(BOTAO);
    await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção parada');
    await j.cliqueDuplo('.gc-resolver');
    assert.deepEqual([await pedidos(), await parados()], [1, ['true', 'true']], 'abrindo');
    // dois cliques separados, e o teclado: nada, até o terminal abrir
    await j.clicar('.gc-resolver');
    await j.focar('.gc-resolver');
    await j.tecla('Enter');
    assert.equal(await pedidos(), 1);
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 2`, 'terminal novo');
    assert.deepEqual([await pedidos(), await parados()], [1, ['false', 'false']]);
    // o main responde antes do segundo clique do clique duplo: ele não abre outro
    await j.demorar('git.resolverComIa', 0);
    await j.cliqueDuplo('.gc-resolver');
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 3`, 'outro terminal, pedido de propósito');
    await j.assentar();
    assert.equal(await pedidos(), 2);
    // não abriu: o erro aparece e o botão volta
    await j.js(`window.falso.git.responder('resolverComIa', { ok: false, erro: 'O Codex não está instalado.' })`);
    await j.clicar('.gc-resolver');
    await j.ate(`!document.querySelector('.gc-erro').hidden`, 'erro');
    assert.deepEqual([await texto(j, '.gc-erro-resumo'), await parados()], ['O Codex não está instalado.', ['false', 'false']]);
    await j.clicar('.gc-resolver');
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 4`, 'de novo');
    assert.equal(await j.js(`document.querySelector('.gc-erro').hidden`), true, 'o erro de antes some');
  },

  async 'git: junção que para com o painel Commit aberto: o arquivo à vista fica marcado na lista de conflitos, e não na árvore escondida nem no de fora da pasta'(abre) {
    const conflitos = [{ caminho: 'README.md', pronto: false, fora: true }, { caminho: 'src/Vendas/uPedido.pas', pronto: false }, { caminho: 'README.md', pronto: false }];
    const j = await abre([term(1, 'claude')], base());
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j); // a árvore das mudanças, com os mesmos arquivos, é desenhada
    await j.js(`window.falso.git.mudar(1, { juncao: ${JSON.stringify({ chega: 'feature/desconto', conflitos })} })`);
    await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção parada');
    /** As linhas marcadas do painel Commit, com as escondidas, e o arquivo da vista. */
    const marcadas = () => j.js(`[document.querySelector('${VISTA} .aq-caminho strong')?.textContent, ...[...document.querySelectorAll('${PAINEL} [aria-current="true"]')]
      .map((e) => [e.dataset.caminho, e.matches('.gc-conflito'), e.matches('.gc-fora'), e.checkVisibility()].join())]`);
    for (const [caminho, nome] of [['src/Vendas/uPedido.pas', 'uPedido.pas'], ['README.md', 'README.md']]) {
      await j.clicar(`.gc-conflito:not(.gc-fora)[data-caminho="${caminho}"]`);
      await j.ate(`document.querySelector('${VISTA} .aq-caminho strong')?.textContent === '${nome}'`, nome);
      assert.deepEqual(await marcadas(), [nome, `${caminho},true,false,true`]);
    }
    // a junção acabou: a marca volta para a árvore
    await j.js(`window.falso.git.mudar(1, { juncao: null })`);
    await j.ate(`document.querySelector('${LINHA('README.md')}').checkVisibility()`, 'a árvore de volta');
    await j.clicar(`${LINHA('src/Vendas/uPedido.pas')} .aq-nome`);
    await j.ate(`document.querySelector('${VISTA} .aq-caminho strong')?.textContent === 'uPedido.pas'`, 'uPedido.pas pela árvore');
    assert.deepEqual(await marcadas(), ['uPedido.pas', 'src/Vendas/uPedido.pas,false,false,true']);
  },

  async 'git: a lista de conflitos não perde o foco do teclado a cada releitura: o mesmo item, o vizinho se ele saiu, e "Escolher…" também com a janela aberta'(abre) {
    const c = (caminho, o = {}) => ({ caminho, pronto: false, ...o });
    const [A, B, D] = [c('src/a.pas'), c('src/b.pas'), c('src/d.pas')];
    const com = (...conflitos) => ({ juncao: { chega: 'feature/desconto', conflitos }, mudancas: [] });
    const j = await abre([term(1, 'claude')], base({}, com(A, BINARIO, B, D)));
    /** O elemento com foco: "item <caminho>", "escolher <caminho>" ou o texto dele. */
    const foco = () => j.js(`(() => { const e = document.activeElement; const c = e.dataset.caminho;
      return e.matches('.gc-conflito') ? 'item ' + c : e.matches('.gc-escolher') ? 'escolher ' + c : e === document.body ? 'body' : e.textContent; })()`);
    /** Muda os conflitos e espera a lista ser refeita. */
    const reler = async (...conflitos) => {
      await j.js(`document.querySelector('.gc-conflitos').firstElementChild?.setAttribute('data-velho', '')`);
      await j.js(`window.falso.git.mudar(1, ${JSON.stringify(com(...conflitos))})`);
      await j.ate(`!document.querySelector('[data-velho]')`, 'lista refeita');
    };
    const ITEM = (x) => `.gc-conflito[data-caminho="${x}"]`;
    const ESCOLHER = `.gc-escolher[data-caminho="${BINARIO.caminho}"]`;
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await j.clicar(BOTAO);
    await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção parada');
    await j.focar(ITEM('src/b.pas'));
    await reler(A, BINARIO, B, D);
    assert.equal(await foco(), 'item src/b.pas', 'o mesmo item');
    await reler(B, BINARIO, D);
    assert.equal(await foco(), 'item src/b.pas', 'o mesmo item, noutro lugar');
    await reler({ ...B, pronto: true }, BINARIO, D);
    assert.equal(await foco(), 'item src/b.pas', 'o mesmo item, pronto');
    // saiu da lista: o que ficou no lugar dele; era o último: o de antes
    await reler(A, BINARIO, D);
    assert.equal(await foco(), 'item src/a.pas');
    await j.focar(ITEM('src/d.pas'));
    await reler(A, B);
    assert.equal(await foco(), 'item src/b.pas');
    // "Escolher…": fica nele; resolvido, o botão some e o foco vai para o item
    await reler(A, BINARIO, B);
    await j.focar(ESCOLHER);
    await reler(A, B, BINARIO);
    assert.equal(await foco(), `escolher ${BINARIO.caminho}`);
    // com a janela de escolher aberta, a lista é refeita por baixo: ao fechar, o foco volta ao botão
    await j.tecla('Enter');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'janela de escolher');
    await reler(B, A, BINARIO);
    assert.equal(await j.js(`document.getElementById('modal').contains(document.activeElement)`), true, 'o foco não sai da janela');
    await j.tecla('Escape');
    assert.equal(await foco(), `escolher ${BINARIO.caminho}`);
    await reler(B, A, { ...BINARIO, pronto: true });
    assert.equal(await foco(), `item ${BINARIO.caminho}`);
    // uma ação também refaz a lista (ocupado e depois): o foco fica; e quem está com o foco fora dela não o perde para ela
    await j.focar(ITEM('src/a.pas'));
    await j.js(`document.querySelector('.gc-conflitos').firstElementChild.setAttribute('data-velho', '')`);
    await j.js(`document.querySelector('.gc-resolver').click()`);
    await j.ate(`!document.querySelector('[data-velho]') && document.querySelectorAll('.xterm-screen').length === 2`, 'terminal novo');
    await j.focar('.gc-desfazer');
    await reler(A, B);
    assert.equal(await foco(), 'Desfazer a junção');
    // a lista ficou vazia: Concluir
    await j.focar(ITEM('src/b.pas'));
    await reler();
    assert.equal(await foco(), 'Concluir a junção');
  },

  async 'git: arquivo com conflito, lendo: Ctrl+↓/↑ e F7 vão de conflito em conflito ("Conflito i de n"); "Último conflito." uma vez com a tecla segurada'(abre) {
    const j = await abreConflitos(abre);
    assert.equal(await texto(j, `${VISTA} .aq-conta`), '2 conflitos neste arquivo');
    const atual = () => j.js(`(() => { const l = document.querySelector('${VISTA} .aq-l.atual'); return l ? [...document.querySelectorAll('${VISTA} .aq-l')].indexOf(l) : null; })()`);
    const ditas = async (t) => (await falas(j)).filter((f) => f === t).length;
    await j.focar(`${VISTA} .aq-texto`);
    await j.tecla('Down', ['control']); assert.equal(await atual(), 4);
    assert.ok((await falas(j)).includes('Conflito 1 de 2, linha 5.'), JSON.stringify(await falas(j)));
    await j.tecla('Down', ['control']); assert.equal(await atual(), 13);
    assert.ok((await falas(j)).includes('Conflito 2 de 2, linha 14.'));
    await j.tecla('Down', ['control']); assert.equal(await atual(), 13, 'não dá a volta');
    assert.equal(await ditas('Último conflito.'), 1);
    await j.segurar('Down', 3, ['control']);
    assert.equal(await ditas('Último conflito.'), 2, 'segurou Ctrl+↓: o primeiro aperto avisa, as repetições não');
    await j.tecla('Up', ['control']); assert.equal(await atual(), 4);
    await j.tecla('Up', ['control']); assert.equal(await atual(), 4);
    assert.equal(await ditas('Primeiro conflito.'), 1);
    await j.tecla('F7'); assert.equal(await atual(), 13);
    await j.tecla('F7', ['shift']); assert.equal(await atual(), 4);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .aq-regua-marcas span')].map((s) => s.className)`), ['cj-seu', 'cj-chega', 'cj-seu', 'cj-chega']);
  },

  async 'git: arquivo com conflito, editando: a régua, o topo e Ctrl+↓/↑ seguem os conflitos que faltam; sem marcas, voltam aos trechos'(abre) {
    const j = await abreConflitos(abre);
    const TEXTO = `${VISTA} .ed-texto`;
    await j.cliqueDuplo('.gc-conflito[data-caminho="src/Vendas/uPedido.pas"]'); // a aba fixa, que edita
    await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'editor');
    const marcas = () => j.js(`[...document.querySelectorAll('${VISTA} .aq-editor .aq-regua-marcas span')].map((s) => s.className)`);
    const linhaDoCursor = () => j.js(`(() => { const t = document.querySelector('${TEXTO}'); return t.value.slice(0, t.selectionStart).split('\\n').length - 1; })()`);
    assert.deepEqual([await texto(j, `${VISTA} .aq-conta`), await marcas()], ['2 conflitos neste arquivo', ['cj-seu', 'cj-chega', 'cj-seu', 'cj-chega']]);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .ed-l')].slice(3, 10).map((l) => [...l.classList].find((c) => c.startsWith('cj-')) ?? '-')`),
      ['-', 'cj-marca', 'cj-seu', 'cj-marca', 'cj-chega', 'cj-marca', '-']);
    await j.tecla('Down', ['control']); assert.equal(await linhaDoCursor(), 4);
    assert.ok((await falas(j)).includes('Conflito 1 de 2, linha 5.'), JSON.stringify(await falas(j)));
    // nas partes de um conflito não há "Desfazer este trecho": nem visitado pelo teclado, nem com o mouse em cima
    for (const l of [4, 5, 7]) { await mouseNoEditor(j, l); assert.equal(await semDesfazerEditando(j), true, `sem desfazer no conflito (linha ${l + 1})`); }
    await j.tecla('Down', ['control']); assert.equal(await linhaDoCursor(), 13);
    await j.tecla('Down', ['control']); assert.equal(await linhaDoCursor(), 13);
    assert.ok((await falas(j)).includes('Último conflito.'));
    // resolve o primeiro à mão (as 5 linhas viram uma): sobra um, e a régua e o topo acompanham
    const resolver = async (de) => {
      await j.js(`(() => { const t = document.querySelector('${TEXTO}'); const l = t.value.split('\\n'); const a = l.slice(0, ${de}).join('\\n').length + 1;
        t.setSelectionRange(a, a + l.slice(${de}, ${de} + 5).join('\\n').length); })()`);
      await j.tecla('R');
    };
    await resolver(4);
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '1 conflito neste arquivo'`, 'um conflito');
    assert.deepEqual(await marcas(), ['cj-seu', 'cj-chega']);
    // enquanto sobra conflito, a margem não mostra os trechos, e não há o que desfazer nem na linha já resolvida
    await mouseNoEditor(j, 3); await mouseNoEditor(j, 4);
    await j.assentar();
    assert.equal(await semDesfazerEditando(j), true, 'sem desfazer na linha resolvida enquanto sobra conflito');
    await j.tecla('Down', ['control']); assert.equal(await linhaDoCursor(), 9, 'o que sobrou subiu 4 linhas');
    assert.ok((await falas(j)).includes('Conflito 1 de 1, linha 10.'));
    // sem marcas: os trechos desde o último commit, como em qualquer arquivo
    await resolver(9);
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '2 trechos desde o último commit'`, 'trechos');
    assert.deepEqual(await marcas(), ['alterada', 'apagada', 'alterada', 'apagada']);
    await j.tecla('Up', ['control']);
    assert.ok((await falas(j)).includes('Mudança 1 de 2, linha 5.'), 'sem "F6 e Tab": o arquivo é C, sem desfazer o trecho');
    // para o git o arquivo ainda é C (a margem já mostra os trechos): sem "Desfazer este trecho", como lendo
    await mouseNoEditor(j, 4);
    await j.assentar();
    assert.equal(await semDesfazerEditando(j), true, 'arquivo C, sem marcas no texto: sem desfazer');
  },

  async 'edição: Ctrl+Z na mensagem do commit, na busca do editor e no Chat desfaz o que se digitou ali, com o editor à vista ou escondido'(abre) {
    // um uPedido.pas comprido, para o editor rolar
    const meio = Array.from({ length: 200 }, (_v, i) => `  FNumero := FNumero + ${i};`).join('\r\n');
    const pedido = { texto: `unit uPedido;\r\n\r\ninterface\r\n\r\n${meio}\r\nend.\r\n`, marca: 'M', trechos: [{ linha: 2, novas: 1, antigas: ['implementation'] }] };
    const j = await abre([term(1, 'claude')], base({ arquivos: { 1: { ...ARQS[1], arquivos: { ...ARQS[1].arquivos, 'src/Vendas/uPedido.pas': pedido } } } }));
    await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
    await abrirPainel(j);
    await j.cliqueDuplo(`${LINHA('src/Vendas/uPedido.pas')} .aq-nome`); // a aba fixa, que edita
    const TEXTO = '.ed-texto';
    const MSG = '.gc-mensagem';
    await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'editor');
    const valor = (sel) => j.js(`document.querySelector('${sel}').value`);
    const digitar = async (t) => { for (const c of t) await j.tecla(c); };
    /** O cursor (seleção) e a rolagem do editor. */
    const vista = () => j.js(`(() => { const t = document.querySelector('${TEXTO}'); return [t.selectionStart, t.selectionEnd, t.scrollTop, t.scrollLeft]; })()`);
    // a mensagem, e o editor depois (no meio do arquivo): Ctrl+Z na mensagem desfaz a mensagem; o arquivo, o cursor e a
    // rolagem do editor não mudam (para soltar o Ctrl+Z dos outros campos, o editor tira o textarea da página e o põe de volta)
    await j.focar(MSG); await digitar('abc');
    await j.focar(TEXTO);
    await j.js(`(() => { const t = document.querySelector('${TEXTO}'); const p = t.value.split('\\n').slice(0, 120).join('\\n').length + 1;
      t.setSelectionRange(p, p); t.scrollTop = 10 + 110 * 21; })()`);
    await digitar('xy');
    const editado = await valor(TEXTO);
    assert.ok(editado.split('\n')[120].startsWith('xy'), editado.split('\n')[120]);
    const noMeio = await vista();
    assert.ok(noMeio[2] > 2000, `rolado: ${noMeio}`);
    await j.focar(MSG); await j.tecla('Z', ['control']);
    assert.deepEqual([await valor(MSG), await valor(TEXTO), await vista()], ['', editado, noMeio], 'mensagem, com o editor à vista');
    // a busca do editor (Ctrl+F), o mesmo
    await j.focar(TEXTO); await j.tecla('F', ['control']);
    await j.ate(`document.activeElement?.matches('.ed-busca-campo')`, 'busca');
    await digitar('ped');
    await j.js(`(() => { const t = document.querySelector('${TEXTO}'); t.focus(); t.setSelectionRange(0, 0); })()`);
    await digitar('w');
    const comBusca = await valor(TEXTO);
    assert.ok(comBusca.startsWith('wunit uPedido;'), 'com a busca aberta, a letra entra como foi digitada');
    // (a cada letra a busca marca o achado no editor, e o navegador junta as letras em passos conforme o tempo: sai o fim)
    await j.focar('.ed-busca-campo'); await j.tecla('Z', ['control']);
    const busca = await valor('.ed-busca-campo');
    assert.ok(busca.length < 3 && 'ped'.startsWith(busca), `busca do editor: ${busca}`);
    assert.equal(await valor(TEXTO), comBusca, 'busca do editor: o arquivo não muda');
    // com o editor escondido (o terminal à vista), o mesmo; ao voltar, o cursor e a rolagem são os de antes
    await j.focar(MSG); await digitar('def');
    await j.focar(TEXTO);
    await j.js(`(() => { const t = document.querySelector('${TEXTO}'); const p = t.value.indexOf('\\n'); t.setSelectionRange(p, p); })()`);
    await digitar('k');
    const escondido = await valor(TEXTO);
    await j.js(`document.querySelector('${TEXTO}').scrollTop = 2000`);
    await j.ate(`document.querySelector('${TEXTO}').scrollTop === 2000`, 'rolado');
    const antesDeEsconder = await vista();
    await j.clicar(aba('t1'));
    await j.ate(`!document.querySelector('${TEXTO}').checkVisibility()`, 'editor escondido');
    await j.focar(MSG); await j.tecla('Z', ['control']);
    assert.deepEqual([await valor(MSG), await valor(TEXTO)], ['', escondido], 'mensagem, com o editor escondido');
    await j.clicar('.ab-item-arquivo .ab-aba');
    await j.ate(`document.querySelector('${TEXTO}')?.checkVisibility()`, 'editor de volta');
    await j.ate(`document.querySelector('${TEXTO}').scrollTop === ${antesDeEsconder[2]}`, `a rolagem de antes: ${antesDeEsconder}`);
    assert.deepEqual(await vista(), antesDeEsconder);
    // o Chat: outra tela (o editor sai da página enquanto ela está à vista); Ctrl+Z no campo dele desfaz o que se digitou ali
    await j.focar(TEXTO); await digitar('m');
    const comChat = await valor(TEXTO);
    await j.clicar('[data-foco="nav-chat"]');
    await j.ate(`document.activeElement?.id === 'ch-campo'`, 'campo do Chat');
    await digitar('oi');
    await j.tecla('Z', ['control']);
    assert.equal(await valor('#ch-campo'), '', 'Chat');
    await j.clicar('[data-foco="projeto-1"]');
    await j.ate(`document.querySelector('${TEXTO}')?.checkVisibility()`, 'editor de volta');
    assert.equal(await valor(TEXTO), comChat, 'o Ctrl+Z do Chat não mexeu no arquivo');
    // e o Ctrl+Z do editor continua sendo dele: tira o que se digitou nele por último ("k" e "m", no fim da primeira linha),
    // e volta ao texto de depois do "w"
    await j.focar(TEXTO); await j.tecla('Z', ['control']);
    assert.equal(await valor(TEXTO), comBusca);
  },

  async 'git: juntar que para em conflito abre o painel Commit'(abre) {
    const ramos = { atual: 'main', locais: ['main', 'feature/desconto'], remotos: [], soNoServidor: [] };
    const j = await abre([term(1, 'claude')], base({}, { ramos, mudancas: [], conflitos: JUNCAO.conflitos }));
    await j.ate(`!document.querySelector('.tt-ramo-lugar').hidden`, 'ramo no rodapé');
    await j.clicar('.tt-ramo');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu');
    await noMenu(j, 'Juntar outro ramo em main');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'lista');
    await noModal(j, 'Juntar');
    await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'painel com a junção parada');
    assert.equal(await j.js(`document.querySelector('${BOTAO}').getAttribute('aria-pressed')`), 'true');
    // com a junção parada, o menu do ramo não faz nada além de dizer onde resolver
    await j.clicar('.tt-ramo');
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu');
    assert.equal(await j.js(`document.querySelector('.menu:popover-open .gm-contas').textContent`), 'Junção parada: conclua ou desfaça a junção no painel Commit.');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.menu:popover-open [role="menuitem"]:not([hidden])')].map((i) => i.getAttribute('aria-disabled'))`), ['true', 'true', 'true', 'true', 'true']);
  },

  async 'git: só os painéis rolam: com muitas mudanças, a janela nunca rola e o painel Commit rola por dentro'(abre) {
    const muitas = Array.from({ length: 120 }, (_v, i) => ({ caminho: `src/modulo-${String(i % 6).padStart(2, '0')}/unidade-com-nome-comprido-${String(i).padStart(3, '0')}.pas`, marca: 'M' }));
    for (const [largura, altura] of [[1280, 800], [900, 600]]) {
      const j = await abre([term(1, 'claude')], base({ largura, altura }, { mudancas: muitas }));
      await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
      await abrirPainel(j);
      await j.clicar(`${LINHA('src/modulo-00/unidade-com-nome-comprido-000.pas')} .aq-nome`);
      await j.ate(`!!document.querySelector('${VISTA}')`, 'aba de leitura');
      await j.assentar();
      const conferir = async (quando) => {
        const r = await j.js(MEDIR_ROLAGEM);
        const rolam = r.filter((x) => x.sh > x.ch || x.sw > x.cw || x.st !== 0 || x.sl !== 0);
        assert.deepEqual(rolam, [], `${largura}x${altura}, ${quando}: a janela e os ancestrais da rolagem do painel não rolam`);
        const p = await j.js(`(() => { const a = document.querySelector('.gc-rolagem'); return [a.scrollHeight > a.clientHeight, a.scrollWidth <= a.clientWidth, a.scrollLeft]; })()`);
        assert.deepEqual(p, [true, true, 0], `${largura}x${altura}, ${quando}: o painel rola só na vertical`);
      };
      await conferir('aberto');
      const m = await j.meio('.gc-rolagem');
      for (const d of [4000, 4000, -4000, 4000]) { j.pagina.sendInputEvent({ type: 'mouseWheel', ...m, deltaX: 0, deltaY: -d, canScroll: true }); await esperar(60); }
      await j.assentar();
      assert.ok(await j.js(`document.querySelector('.gc-rolagem').scrollTop > 0`), 'a roda rolou o painel');
      await conferir('depois da roda');
      // o alto do painel (título, ramo e contas) e a legenda ficam no lugar
      const [cab, leg, painel] = [await j.caixa(`${PAINEL} .aq-painel-cab`), await j.caixa(`${PAINEL} .gc-legenda`), await j.caixa(PAINEL)];
      assert.ok(cab.y >= painel.y && leg.baixo <= painel.baixo + 1, JSON.stringify([cab, leg, painel]));
      // nomes compridos: reticências, sem rolar de lado
      assert.equal(await j.js(`[...document.querySelectorAll('.gc-item')].filter((i) => i.scrollWidth > i.clientWidth).length`), 0);
      await j.foto(`commit-muitas-${largura}x${altura}`);
      j.fechar();
    }
  },

  async 'git: textos de 12px ou mais, alvos de 32px e contraste AA nos 13 temas (painel, junção, menu e rodapé)'(abre) {
    for (const tema of TEMAS) {
      const j = await abre([term(1, 'claude')], base({ tema }, { mudancas: COM_FIXOS, recusados: 2 }));
      await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
      await abrirPainel(j);
      await marcar(j, ('src/Vendas/uPedido.pas'));
      // as linhas sem marcação e as notas
      assert.deepEqual(await j.js(`['.gc-item-fixo .gc-fixo', '.gc-recusados', '.gc-parcial'].map((s) => document.querySelector(s)?.checkVisibility() ?? false)`), [true, true, true]);
      // o botão da sugestão (só ícone): o desenho com 3:1 sobre o fundo e a dica, ao foco do teclado, com 4,5:1 e 12px ou mais
      await j.tecla('Shift');
      await j.js(`document.querySelector('.gc-sugerir').focus()`);
      const dicaAA = await j.js(`(() => {
        const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
        const cor = (c, sobre) => { g.clearRect(0, 0, 1, 1); if (sobre) { g.fillStyle = 'rgb(' + sobre.join() + ')'; g.fillRect(0, 0, 1, 1); } g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; };
        const fundo = (e) => { const pilha = []; for (let p = e; p; p = p.parentElement) pilha.unshift(getComputedStyle(p).backgroundColor); return pilha.reduce((s, c) => cor(c, s).slice(0, 3), [255, 255, 255]); };
        const lum = (c) => { const [r, v, b] = c.map((x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * v + .0722 * b; };
        const razao = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
        const b = document.querySelector('.gc-sugerir'), pe = getComputedStyle(b, '::after'), fb = fundo(b);
        return { dica: pe.content, icone: razao(cor(getComputedStyle(b).color, fb).slice(0, 3), fb), texto: razao(cor(pe.color, cor(pe.backgroundColor, fb).slice(0, 3)).slice(0, 3), cor(pe.backgroundColor, fb).slice(0, 3)), fonte: parseFloat(pe.fontSize) };
      })()`);
      assert.equal(dicaAA.dica, '"Sugerir a mensagem com a IA"', `${tema}: a dica aparece ao foco`);
      assert.ok(dicaAA.icone >= 3, `${tema}: o ícone da sugestão ${dicaAA.icone.toFixed(2)}:1`);
      assert.ok(dicaAA.texto >= 4.5 && dicaAA.fonte >= 12, `${tema}: a dica da sugestão ${dicaAA.texto.toFixed(2)}:1, ${dicaAA.fonte}px`);
      const tudo = `${PAINEL} *, ${BOTAO} *, .tt-ramo *, .tt-ramo`;
      assert.deepEqual(await ruins(j, tudo), [], `${tema}: painel Commit`);
      assert.deepEqual(await pequenos(j, `${PAINEL} button, ${PAINEL} [role="treeitem"], ${BOTAO}`), [], `${tema}: alvos`);
      // sem nada marcado (botão parado) e com um erro
      await j.js(`window.falso.git.responder('buscar', { ok: false, erro: 'O servidor pediu login. Faça o login uma vez pelo git.', detalhe: 'fatal: Authentication failed' })`);
      await j.clicar('[aria-label="Buscar novidades no servidor"]');
      await j.ate(`!document.querySelector('.gc-erro').hidden`, 'erro');
      for (const c of ['scripts', 'src', 'src', 'README.md']) await marcar(j, c); // src em parte: põe tudo, depois tira
      await j.ate(`document.querySelector('.gc-fazer').getAttribute('aria-disabled') === 'true'`, 'nada marcado');
      assert.deepEqual(await ruins(j, `${PAINEL} *`), [], `${tema}: nada marcado e erro`);
      // menu do ramo
      await j.clicar('.gc-ramo');
      await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu');
      assert.deepEqual(await ruins(j, '.menu:popover-open *'), [], `${tema}: menu do ramo`);
      assert.deepEqual(await pequenos(j, '.menu:popover-open [role="menuitem"]'), [], `${tema}: itens do menu`);
      await j.tecla('Escape');
      // junção parada e o arquivo com conflito
      await j.js(`window.falso.criarArquivos(1, { 'src/Vendas/uPedido.pas': { texto: ${JSON.stringify(CONFLITO)}, marca: 'C', trechos: [] } })`);
      await j.js(`window.falso.git.mudar(1, { juncao: ${JSON.stringify({ ...JUNCAO, conflitos: [...JUNCAO.conflitos, BINARIO, APAGADO, SUBMODULO] })} })`);
      await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção');
      await j.clicar('.gc-conflito[data-caminho="src/Vendas/uPedido.pas"]');
      await j.ate(`document.querySelectorAll('${VISTA} .aq-l.cj').length > 0`, 'conflito');
      assert.deepEqual(await ruins(j, `${PAINEL} *, ${VISTA} .aq-l *`), [], `${tema}: junção`);
      assert.deepEqual(await pequenos(j, `${PAINEL} button`), [], `${tema}: alvos da junção`);
      // editando o arquivo com conflito (clique duplo: a aba fixa): as partes na camada do texto e na margem
      await j.cliqueDuplo('.gc-conflito[data-caminho="src/Vendas/uPedido.pas"]');
      await j.ate(`document.querySelectorAll('${VISTA} .ed-l.cj').length > 0 && document.querySelectorAll('${VISTA} .ed-n.cj').length > 0`, 'editando o conflito');
      assert.deepEqual(await ruins(j, `${VISTA} .ed-l, ${VISTA} .ed-l *, ${VISTA} .ed-n`), [], `${tema}: editando o conflito`);
      // a janela de escolher o lado e a de atenção
      await j.clicar('.gc-escolher[data-caminho="img/logo.png"]');
      await j.ate(`!document.getElementById('modal-fundo').hidden`, 'escolher');
      assert.deepEqual(await ruins(j, '#modal *'), [], `${tema}: escolher o lado`);
      assert.deepEqual(await pequenos(j, '#modal-acoes button'), [], `${tema}: botões de escolher`);
      await noModal(j, 'Cancelar');
      j.fechar();
    }
  },
};

// Fotos para conferir a olho (TELA_FOTOS=<pasta>, TELA_SO="git, fotos").
if (process.env.TELA_FOTOS) {
  const CLAUDE = '\x1b[2mClaude Code · erp-vendas\x1b[0m\r\n\r\n> Aplique 5% de desconto à vista no total do pedido\r\n\r\n'
    + '\x1b[38;5;147m●\x1b[0m Lendo src/Vendas/uPedido.pas\r\n'
    + '\x1b[33m✎\x1b[0m Editando src/Vendas/uPedido.pas \x1b[32m+12\x1b[0m \x1b[31m−3\x1b[0m\r\n'
    + '\x1b[32m✎\x1b[0m Criando scripts/pedidos.sql\r\n\r\n'
    + '\x1b[32m✓\x1b[0m Pronto. O total já sai com o desconto, e o script cria a coluna nova.\r\n';
  Object.assign(cenarios, {
    async 'git, fotos: o painel Commit com a árvore, o menu do ramo e a junção parada, em Grafite e em Claro, 1280x800'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const arquivos = { 1: { ...ARQS[1], arquivos: { ...ARQS[1].arquivos, 'src/Vendas/uPedido.pas': { texto: CONFLITO, marca: 'M', trechos: [] } } } };
        const j = await abre([term(1, 'codex'), term(2, 'claude', { nome: 'Desconto à vista' })], base({ tema, arquivos }));
        await j.js(`window.falso.dados('t2', ${JSON.stringify(CLAUDE)})`);
        await j.clicar(aba('t2'));
        await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
        await abrirPainel(j);
        await marcar(j, ('src/Banco'));
        await j.clicar('.gc-sugerir');
        await j.ate(`document.querySelector('.gc-mensagem').value !== ''`, 'mensagem');
        await j.js(`document.activeElement.blur()`);
        await j.foto(`commit-${tema}`);
        await j.clicar('.tt-ramo');
        await j.ate(`!!document.querySelector('.menu:popover-open')`, 'menu');
        await j.foto(`menu-do-ramo-${tema}`);
        await j.tecla('Escape');
        await j.js(`window.falso.git.mudar(1, { juncao: ${JSON.stringify(JUNCAO)}, mudancas: [] })`);
        await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção');
        await j.clicar(aba('t2'));
        await j.foto(`conflito-${tema}`);
        await j.clicar('.gc-conflito[data-caminho="src/Vendas/uPedido.pas"]');
        await j.ate(`document.querySelectorAll('${VISTA} .aq-l.cj').length > 0`, 'conflito');
        await j.foto(`conflito-arquivo-${tema}`);
        j.fechar();
      }
    },
    async 'git, fotos: linhas sem marcação, notas, tipos de conflito e a escolha do lado, em Grafite e em Claro'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const j = await abre([term(1, 'claude')], base({ tema }, { mudancas: COM_FIXOS, recusados: 2 }));
        // o aviso dos nomes que o Windows não aceita, antes do botão parado
        await j.ate(`!document.querySelector('${BOTAO}').hidden`, 'botão Commit');
        await abrirPainel(j);
        await j.foto(`commit-bloqueado-${tema}`);
        await j.js(`window.falso.git.mudar(1, { recusados: 0 })`);
        await j.ate(`document.querySelector('.gc-recusados').hidden`, 'sem o aviso');
        await j.js(`(() => { const m = document.querySelector('.gc-mensagem'); m.value = 'ajusta o pedido'; m.dispatchEvent(new Event('input')); })()`);
        await j.js(`document.activeElement.blur()`);
        await j.foto(`commit-fixos-${tema}`);
        await j.js(`document.querySelector('.gc-rolagem').scrollTop = 1e6`);
        await j.foto(`commit-fixos-fim-${tema}`);
        await j.js(`window.falso.git.mudar(1, { juncao: ${JSON.stringify({ ...JUNCAO, conflitos: [...JUNCAO.conflitos, BINARIO, APAGADO, SUBMODULO] })}, mudancas: [] })`);
        await j.ate(`!!document.querySelector('.gc-parou')?.checkVisibility()`, 'junção');
        await j.foto(`conflito-tipos-${tema}`);
        await j.clicar('.gc-escolher[data-caminho="img/logo.png"]');
        await j.ate(`!document.getElementById('modal-fundo').hidden`, 'escolher');
        await j.foto(`conflito-escolher-${tema}`);
        j.fechar();
      }
    },
  });
}

module.exports = cenarios;
