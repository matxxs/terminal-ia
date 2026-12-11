// Testes da tela do Chat, com um Claude falso que só escreve quando o teste manda (preload-falso.cjs). Quem roda é janela.cjs.
const assert = require('node:assert/strict');
const { escrever, esperar, projeto, term } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
const HORA = 3_600_000;
const conversa = (id, titulo, trocas = 1, quando = Date.now() - HORA) => ({
  id, titulo, criadaEm: quando, atualizadaEm: quando,
  mensagens: Array.from({ length: trocas }, (_v, i) => [
    { id: `${id}p${i}`, conversaId: id, papel: 'pessoa', texto: `pergunta ${i + 1} de ${titulo}`, estado: 'completa', erro: null, criadaEm: quando },
    { id: `${id}r${i}`, conversaId: id, papel: 'claude', texto: `resposta ${i + 1} de ${titulo}`, estado: 'completa', erro: null, criadaEm: quando },
  ]).flat(),
});
const tres = () => [conversa('a', 'Alfa', 1), conversa('b', 'Beta', 12, Date.now() - 2 * HORA), conversa('c', 'Gama', 1, Date.now() - 60 * 24 * HORA)];

const CAMPO = '#ch-campo';
const CHAT = '[data-foco="nav-chat"]';
const CS = ['control', 'shift'];
const item = (id) => `.ch-item[data-id="${id}"] .ch-abrir`;
const opcoes = (id) => `.ch-item[data-id="${id}"] .ch-mais`;

/** Abre o Chat e junta a `j` o que estes testes usam. */
async function abrirChat(abre, opcoesDaJanela = {}) {
  const conversas = tres();
  const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 2 })], { projetos, chat: { conversas }, ...opcoesDaJanela });
  const c = {
    texto: (id, t, inicio) => j.js(`falso.chat.texto(${JSON.stringify(id)}, ${JSON.stringify(t)}${inicio === undefined ? '' : `, ${inicio}`})`),
    fim: (id, fim = {}, salva = true) => j.js(`falso.chat.fim(${JSON.stringify(id)}, ${JSON.stringify(fim)}, ${salva})`),
    recusar: (nome, erro) => j.js(`falso.chat.recusar('${nome}', ${JSON.stringify(erro)})`),
    pedidos: async (nome) => (await j.pedidos()).chat.filter(([n]) => n === nome).map(([, ...args]) => args),
    /** "autor: texto" de cada mensagem à vista. */
    mensagens: () => j.js(`[...document.querySelectorAll('.ch-msg')].map((m) => m.querySelector('.ch-autor').textContent + ': ' + m.querySelector('.ch-balao, .md').textContent)`),
    pe: () => j.js(`[...document.querySelectorAll('.ch-ultima .ch-pe > *')].filter((e) => !e.hidden).map((e) => e.textContent)`),
    lista: () => j.js(`[...document.querySelectorAll('.ch-titulo')].map((t) => t.textContent)`),
    aberta: () => j.js(`document.querySelector('.ch-abrir[aria-current]')?.closest('.ch-item').dataset.id ?? null`),
    respondendo: () => j.js(`[...document.querySelectorAll('.ch-respondendo')].map((e) => e.closest('.ch-item').dataset.id)`),
    campo: () => j.js(`document.querySelector('${CAMPO}').value`),
    aviso: () => j.js(`document.querySelector('.ch-aviso').textContent`),
    fala: () => j.js(`document.querySelector('.ch > [role="status"]').textContent`),
    noCampo: () => j.js(`document.activeElement.id === 'ch-campo'`),
    rolagem: () => j.js(`(() => { const r = document.querySelector('.ch-rolagem'); return { y: Math.round(r.scrollTop), falta: Math.round(r.scrollHeight - r.clientHeight - r.scrollTop), botao: !document.querySelector('.ch-fim').hidden }; })()`),
    async escrever(t) { await j.focar(CAMPO); await j.pagina.insertText(t); await esperar(40); },
    async perguntar(t) { await c.escrever(t); await j.tecla('Enter'); },
    async abrir(id) { await j.clicar(item(id)); },
  };
  await j.clicar(CHAT);
  await j.ate(`document.querySelectorAll('.ch-item').length === ${conversas.length}`, 'histórico carregado');
  return Object.assign(j, { c });
}
const paragrafos = (n, de = 1) => Array.from({ length: n }, (_v, i) => `Parágrafo ${de + i}.\n\n`).join('');

module.exports = {
  async 'Chat: abre numa conversa nova com o cursor no campo, sem projeto aberto e pelo menu recolhido'(abre) {
    const { c, ...j } = await abrirChat(abre);
    assert.deepEqual([await c.noCampo(), await c.mensagens(), await c.aberta(), await c.lista()], [true, [], null, ['Alfa', 'Beta', 'Gama']]);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.ch-grupo-nome')].map((g) => g.textContent).at(-1)`), 'Mais antigas');
    const itens = await j.js(`[...document.querySelectorAll('#lateral .nav-item')].map((i) => i.dataset.foco).slice(0, 2)`);
    assert.deepEqual(itens, ['nav-inicio', 'nav-chat']);
    await j.clicar('.lateral-alternar');
    await j.clicar('[data-foco="nav-inicio"]');
    assert.equal(await j.js(`document.querySelector('${CHAT}').getAttribute('aria-label')`), 'Chat');
    await j.clicar(CHAT);
    assert.deepEqual([await c.noCampo(), await j.js(`document.querySelector('${CHAT}').getAttribute('aria-current')`)], [true, 'page']);
  },

  async 'Chat: Enter envia, Shift+Enter pula linha, e a tecla segurada envia uma vez só'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.escrever('um');
    await j.tecla('Enter', ['shift']);
    await j.pagina.insertText('dois');
    assert.deepEqual([await c.campo(), await c.pedidos('enviar')], ['um\ndois', []]);
    await j.segurar('Enter', 4);
    assert.deepEqual([await c.pedidos('enviar'), await c.campo(), await c.mensagens(), await c.noCampo()], [[[null, 'um\ndois']], '', ['Você: um\ndois', 'Claude: '], true]);
    await c.texto(await c.aberta(), 'Olá'); await c.fim(await c.aberta(), { texto: 'Olá!' });
    await j.tecla('Enter'); // vazio
    assert.deepEqual([(await c.pedidos('enviar')).length, await c.campo(), await c.mensagens()], [1, '', ['Você: um\ndois', 'Claude: Olá!']]);
    assert.equal(await c.fala(), 'Claude respondeu: Olá!');
  },

  async 'Chat: o Enter que confirma uma composição (IME) ou um acento solto não envia'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await j.focar(CAMPO);
    const d = j.pagina.debugger;
    d.attach('1.3');
    const tecla = (type, key, code, vk, extra = {}) => d.sendCommand('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, ...extra });
    await d.sendCommand('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
    await tecla('rawKeyDown', 'Process', 'Enter', 229);
    await tecla('keyUp', 'Enter', 'Enter', 13);
    await d.sendCommand('Input.insertText', { text: '日本' });
    await esperar(80);
    assert.deepEqual([await c.pedidos('enviar'), await c.campo()], [[], '日本']);
    // Acento solto: "~" e depois Enter, sem letra. O Enter só confirma o acento.
    await tecla('rawKeyDown', 'Dead', 'Quote', 222);
    await tecla('keyUp', 'Dead', 'Quote', 222);
    await tecla('keyDown', 'Enter', 'Enter', 13, { text: '\r' });
    await tecla('keyUp', 'Enter', 'Enter', 13);
    await esperar(80);
    assert.deepEqual([await c.pedidos('enviar'), await c.campo()], [[], '日本'], 'nem envia nem pula linha');
    await tecla('keyDown', 'Enter', 'Enter', 13, { text: '\r' });
    await tecla('keyUp', 'Enter', 'Enter', 13);
    await esperar(80);
    assert.deepEqual(await c.pedidos('enviar'), [[null, '日本']]);
    d.detach();
  },

  async 'Chat: com resposta em andamento dá para escrever, mas não para enviar; clique duplo não envia nem para'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.escrever('primeira');
    await j.cliqueDuplo('.ch-enviar');
    assert.deepEqual([(await c.pedidos('enviar')).length, (await c.pedidos('parar')).length], [1, 0]);
    await c.escrever('segunda');
    await j.tecla('Enter');
    assert.deepEqual([(await c.pedidos('enviar')).length, await c.campo(), await c.noCampo()], [1, 'segunda', true]);
    assert.match(await c.aviso(), /resposta/);
    // A resposta acaba no instante em que a pessoa ia clicar em Parar: o clique cai em Enviar e não pode mandar o rascunho.
    const ponto = await j.meio('.ch-parar');
    await c.fim(await c.aberta(), { texto: 'pronto' });
    j.apertar(ponto); await esperar(150);
    assert.deepEqual([(await c.pedidos('enviar')).length, await c.campo(), await c.aviso()], [1, 'segunda', '']);
    await esperar(500);
    await j.clicar('.ch-enviar');
    assert.deepEqual([(await c.pedidos('enviar')).length, await c.campo()], [2, '']);
  },

  async 'Chat: rascunho por conversa, e duas conversas respondendo ao mesmo tempo'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.escrever('rascunho da nova');
    await c.abrir('a'); await c.escrever('na alfa');
    await c.abrir('b');
    assert.equal(await c.campo(), '');
    await c.abrir('a');
    assert.equal(await c.campo(), 'na alfa');
    await j.tecla('Enter');
    await c.texto('a', 'Texto da alfa');
    await c.abrir('b'); await c.perguntar('na beta');
    await c.texto('a', ', que continua'); await c.texto('b', 'Texto da beta');
    await esperar(150);
    assert.deepEqual([(await c.mensagens()).at(-1), (await c.respondendo()).sort()], ['Claude: Texto da beta', ['a', 'b']]);
    await c.fim('a', { texto: 'Texto da alfa, que continua e acaba.' });
    assert.deepEqual([await c.respondendo(), (await c.mensagens()).at(-1), await c.fala()], [['b'], 'Claude: Texto da beta', 'Claude respondeu em “Alfa”.']);
    await c.abrir('a');
    assert.deepEqual([(await c.mensagens()).at(-1), await c.noCampo()], ['Claude: Texto da alfa, que continua e acaba.', true]);
    await j.clicar('.ch-nova');
    assert.deepEqual([await c.campo(), await c.mensagens()], ['rascunho da nova', []]);
  },

  async 'Chat: sair da tela ou trocar de projeto no meio da resposta, e voltar, não perde texto, rascunho nem o fim'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.abrir('a'); await c.perguntar('pergunta');
    await c.texto('a', 'Um ');
    await c.escrever('rascunho');
    await j.clicar('[data-foco="nav-inicio"]');
    await c.texto('a', 'dois ');
    await j.clicar(CHAT);
    await c.texto('a', 'três');
    await esperar(150);
    assert.deepEqual([await c.aberta(), (await c.mensagens()).at(-1), await c.campo(), await c.noCampo()], ['a', 'Claude: Um dois três', 'rascunho', true]);
    await j.clicar('[data-foco="projeto-2"]');
    await c.fim('a', { texto: 'Um dois três quatro.' });
    await j.clicar(CHAT);
    assert.deepEqual([(await c.mensagens()).at(-1), await c.campo(), await c.respondendo()], ['Claude: Um dois três quatro.', 'rascunho', []]);
    assert.equal(await j.js('falso.chat.ouvintes()'), 1, 'uma assinatura só, por mais que a tela abra');
  },

  async 'Chat: eventos antes da resposta de enviar, e a resposta inteira antes dela'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await j.demorar('chat.enviar', 700);
    await c.perguntar('nova');
    const id = await j.js(`[...document.querySelectorAll('.ch-item')].map((i) => i.dataset.id).find((i) => i.startsWith('n'))`);
    await c.texto(id, 'Antes '); await c.texto(id, 'da resposta');
    assert.deepEqual(await c.mensagens(), ['Você: nova', 'Claude: ']);
    await j.ate(`document.querySelector('.ch-ultima .md').textContent === 'Antes da resposta'`, 'o texto aparece inteiro');
    await c.fim(id, { texto: 'Antes da resposta.' });
    await c.perguntar('outra');
    await c.texto(id, 'Curta'); await c.fim(id, { texto: 'Curta.' });
    await j.ate(`document.querySelector('.ch-ultima .md').textContent === 'Curta.'`, 'o fim que veio antes');
    assert.deepEqual([await c.mensagens(), await c.respondendo(), await j.js(`document.querySelector('.ch-parar').hidden`)],
      [['Você: nova', 'Claude: Antes da resposta.', 'Você: outra', 'Claude: Curta.'], [], true]);
  },

  async 'Chat: parar mantém o texto e devolve o foco ao campo; tentar de novo não repete a pergunta'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.perguntar('conte até dez');
    const id = await c.aberta();
    await c.texto(id, 'Um, dois');
    await j.demorar('chat.fimDaParada', 400);
    await j.clicar('.ch-parar'); await j.clicar('.ch-parar');
    assert.deepEqual([await c.pedidos('parar'), await j.js(`document.querySelector('.ch-parar').textContent`)], [[[id]], 'Parando…']);
    await j.ate(`document.querySelector('.ch-parar').hidden`, 'parou');
    assert.deepEqual([await c.mensagens(), await c.pe(), await c.noCampo(), await c.fala()],
      [['Você: conte até dez', 'Claude: Um, dois'], ['Resposta interrompida', 'Copiar resposta', 'Tentar de novo'], true, 'Resposta interrompida.']);
    await j.clicar('.ch-ultima .ch-refazer');
    assert.deepEqual([await c.mensagens(), await c.pe(), await c.noCampo()], [['Você: conte até dez', 'Claude: '], ['Pensando…'], true]);
    await c.fim(id, { estado: 'erro', erro: null });
    assert.deepEqual([await j.js(`document.querySelector('.ch-ultima .ch-erro').textContent`), await c.pe()], ['Não foi possível responder.', ['Tentar de novo']]);
    await j.focar('.ch-ultima .ch-refazer'); await j.tecla('Enter');
    await c.fim(id, { texto: 'Um a dez.' });
    assert.deepEqual([await c.mensagens(), await c.pe(), (await c.pedidos('enviar')).length, await c.noCampo()], [['Você: conte até dez', 'Claude: Um a dez.'], ['Copiar resposta'], 1, true]);
  },

  async 'Chat: envio recusado devolve a pergunta ao campo, com o motivo; fora da tela, avisa'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.recusar('enviar', 'Três conversas já estão respondendo.');
    await c.perguntar('pergunta');
    assert.deepEqual([await c.mensagens(), await c.campo(), await c.aviso(), await c.noCampo()], [[], 'pergunta', 'Três conversas já estão respondendo.', true]);
    await j.demorar('chat.enviar', 500);
    await j.tecla('Enter');
    await j.clicar('[data-foco="nav-inicio"]');
    await j.ate(`document.querySelector('.aviso')`, 'aviso fora da tela');
    assert.deepEqual(await j.avisos(), ['A pergunta “pergunta” não foi enviada. Três conversas já estão respondendo.']);
    await j.clicar(CHAT);
    assert.equal(await c.campo(), 'pergunta');
  },

  async 'Chat: resposta que não foi salva e Claude ausente'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.abrir('a'); await c.perguntar('x');
    await c.fim('a', { texto: 'feito' }, false);
    assert.equal(await j.js(`document.querySelector('.ch-ultima .ch-nota').checkVisibility()`), true);
    const ANTIGO = 'O Chat precisa do Claude Code 2.1.280 ou mais novo. Atualize com o comando claude update e tente de novo.';
    await j.js(`falso.chat.disponivel(false, ${JSON.stringify(ANTIGO)})`);
    await j.clicar('[data-foco="nav-inicio"]'); await j.clicar(CHAT);
    await esperar(150);
    assert.deepEqual([await j.js(`document.querySelector('${CAMPO}').disabled`), await c.aviso(), await j.foco()], [true, ANTIGO, 'Verificar de novo']);
    await c.abrir('b'); // ler continua possível
    assert.deepEqual([(await c.mensagens()).length, await j.foco()], [24, 'Verificar de novo']);
    // Verificar de novo: ainda não, com outro motivo; depois, sim. Nada de reabrir o app.
    await j.js(`falso.chat.disponivel(false, 'Outro motivo.')`);
    await j.demorar('chat.disponivel', 300);
    const antes = (await c.pedidos('disponivel')).length;
    await j.tecla('Enter'); await j.tecla('Enter');
    assert.equal(await j.foco(), 'Verificando…');
    await j.ate(`document.querySelector('.ch-aviso').textContent === 'Outro motivo.'`, 'o motivo novo, como veio');
    await esperar(50);
    assert.deepEqual([(await c.pedidos('disponivel')).length, await c.fala(), await j.foco()], [antes + 1, 'Outro motivo.', 'Verificar de novo']);
    await j.clicar('.ch-nova');
    assert.deepEqual([await j.js(`document.querySelector('.ch-convite p').textContent`), await c.aviso(), await j.foco()], ['Outro motivo.', '', 'Verificar de novo']);
    await j.js(`falso.chat.disponivel(true)`);
    await j.clicar('.ch-convite .ch-verificar');
    await j.ate(`!document.querySelector('${CAMPO}').disabled`, 'o Claude foi atualizado');
    assert.deepEqual([await c.noCampo(), await j.js(`document.querySelectorAll('.ch-verificar:not([hidden])').length`)], [true, 0]);
    // Voltar ao app também confere.
    await j.js(`falso.chat.disponivel(false, 'Sumiu.')`);
    await j.clicar('[data-foco="nav-inicio"]'); await j.clicar(CHAT); await esperar(400);
    assert.equal(await j.foco(), 'Verificar de novo');
    await j.js(`falso.chat.disponivel(true)`);
    await j.js(`window.dispatchEvent(new Event('focus'))`);
    await j.ate(`!document.querySelector('${CAMPO}').disabled`, 'volta quando o Claude aparece');
  },

  async 'Chat: a rolagem acompanha só quem estava no fim; "Ir para o fim" volta, e cada conversa guarda o lugar'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.abrir('b'); await j.assentar();
    assert.deepEqual([(await c.rolagem()).falta, (await c.rolagem()).botao], [0, false], 'abre no fim');
    await c.perguntar('conte');
    for (let i = 0; i < 10; i++) { await c.texto('b', paragrafos(3, 3 * i + 1)); await esperar(40); }
    await esperar(150);
    assert.deepEqual([(await c.rolagem()).falta, (await c.rolagem()).botao], [0, false]);
    // A roda do mouse para cima, no meio da resposta, solta a rolagem.
    const meio = await j.meio('.ch-rolagem');
    j.pagina.sendInputEvent({ type: 'mouseWheel', ...meio, deltaX: 0, deltaY: 240, canScroll: true });
    await j.assentar();
    const parado = await c.rolagem();
    assert.ok(parado.falta > 60 && parado.botao, JSON.stringify(parado));
    await c.texto('b', paragrafos(10, 31)); await esperar(200); await j.assentar();
    assert.equal((await c.rolagem()).y, parado.y, 'o que a pessoa lia não sai do lugar');
    await c.abrir('a'); await c.abrir('b'); await j.assentar();
    assert.equal((await c.rolagem()).y, parado.y, 'volta ao mesmo lugar');
    await j.clicar('[data-foco="nav-inicio"]'); await j.clicar(CHAT); await j.assentar();
    assert.equal((await c.rolagem()).y, parado.y, 'também ao voltar de outra tela');
    await j.clicar('.ch-fim');
    assert.deepEqual([(await c.rolagem()).falta, (await c.rolagem()).botao, await c.noCampo()], [0, false, true]);
    await c.texto('b', paragrafos(5, 41)); await esperar(200);
    assert.equal((await c.rolagem()).falta, 0, 'volta a acompanhar');
    await c.escrever(Array.from({ length: 12 }, (_v, i) => `linha ${i}`).join('\n')); await j.assentar();
    assert.equal((await c.rolagem()).falta, 0, 'o campo cresceu, e o fim continua à vista');
    const campo = await j.caixa(CAMPO);
    assert.ok(campo.altura >= 190 && campo.altura <= 206, `umas 8 linhas: ${campo.altura}`);
  },

  async 'Chat: "Pensando" de novo depois do texto (sobrecarga): o texto fica no lugar, e Parar funciona'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.perguntar('x');
    const id = await c.aberta();
    const medir = async () => { await j.assentar(); return [await j.caixa('.ch-ultima .md'), (await j.caixa('.ch-ultima .ch-pe')).altura]; };
    await c.texto(id, '## Passos\n\nAntes da sobre'); await esperar(120);
    const antes = await medir();
    assert.deepEqual(await c.pe(), []);
    await j.js(`falso.chat.atividade('${id}', { tipo: 'pensando' })`); await esperar(120);
    assert.deepEqual([await c.pe(), (await c.mensagens()).at(-1), await medir()], [['Pensando…'], 'Claude: PassosAntes da sobre', antes]);
    const [texto, atividade] = [await j.caixa('.ch-ultima .md'), await j.caixa('.ch-atividade')];
    assert.ok(atividade.y >= texto.baixo && atividade.altura > 0, 'logo abaixo do texto');
    await c.texto(id, 'Resposta inteira', 0); await esperar(120);
    assert.deepEqual([await c.pe(), (await c.mensagens()).at(-1)], [[], 'Claude: Resposta inteira']);
    await j.js(`falso.chat.atividade('${id}', { tipo: 'pensando' })`); await esperar(120);
    await j.clicar('.ch-parar'); await esperar(150);
    assert.deepEqual([(await c.pedidos('parar')).length, await c.pe(), (await c.mensagens()).at(-1)], [1, ['Resposta interrompida', 'Copiar resposta', 'Tentar de novo'], 'Claude: Resposta inteira']);
  },

  async 'Chat: com um trecho das mensagens selecionado, o texto que chega não puxa a tela'(abre) {
    const { c, ...j } = await abrirChat(abre);
    /** Como o mouse faria: o foco sai do campo. */
    const selecionar = (s) => j.js(`document.querySelector('.ch-rolagem').focus(); getSelection().selectAllChildren([...document.querySelectorAll('${s}')].at(-1))`);
    const selecionado = () => j.js('getSelection().toString()');
    const chegar = async (de) => { await c.texto('b', paragrafos(15, de)); await esperar(200); await j.assentar(); };
    await c.abrir('b'); await c.perguntar('conte'); await chegar(1);
    const antes = await c.rolagem();
    assert.deepEqual([antes.falta, antes.botao], [0, false]);
    // Com o mouse, de uma ponta à outra do último parágrafo.
    const p = await j.caixa('.ch-ultima .md p:last-child');
    const [de, ate] = [{ x: Math.round(p.x + 1), y: Math.round(p.y + p.altura / 2) }, { x: Math.round(p.x + 300), y: Math.round(p.y + p.altura / 2) }];
    j.pagina.sendInputEvent({ type: 'mouseMove', ...de });
    j.pagina.sendInputEvent({ type: 'mouseDown', ...de, button: 'left', clickCount: 1 });
    j.pagina.sendInputEvent({ type: 'mouseMove', ...ate, button: 'left', modifiers: ['leftButtonDown'] }); await esperar(60);
    await chegar(16);
    j.pagina.sendInputEvent({ type: 'mouseUp', ...ate, button: 'left', clickCount: 1 }); await esperar(60);
    await chegar(31);
    const parado = await c.rolagem();
    assert.deepEqual([parado.y, parado.botao, await selecionado()], [antes.y, true, 'Parágrafo 15.']);
    await c.abrir('a'); await c.abrir('b'); await j.assentar();
    assert.equal((await c.rolagem()).y, antes.y, 'a conversa guarda o lugar');
    // "Ir para o fim" volta a acompanhar, com o trecho ainda selecionado.
    await selecionar('.ch-ultima .md p:first-child');
    await j.clicar('.ch-fim');
    await j.pagina.insertText('ou'); await esperar(40);
    assert.deepEqual([(await c.rolagem()).falta, (await c.rolagem()).botao, await c.campo(), await selecionado()], [0, false, 'ou', '']);
    await chegar(46);
    assert.equal((await c.rolagem()).falta, 0);
    // Tirar a seleção não puxa a tela: quem decide voltar é a pessoa.
    await selecionar('.ch-ultima .md p');
    const { y } = await c.rolagem();
    await chegar(61);
    await j.js('getSelection().removeAllRanges()'); await chegar(76);
    assert.deepEqual([(await c.rolagem()).y, (await c.rolagem()).botao], [y, true]);
    // Enviar com o mouse e um trecho selecionado: a pergunta nova aparece.
    await c.fim('b'); await c.escrever('tra'); await selecionar('.ch-balao'); await esperar(500);
    await j.clicar('.ch-enviar'); await j.assentar();
    assert.deepEqual([(await c.rolagem()).falta, (await c.mensagens()).at(-2)], [0, 'Você: outra']);
    // Seleção fora das mensagens não muda nada.
    await selecionar('.ch-titulo'); await chegar(1);
    assert.deepEqual([(await c.rolagem()).falta, await selecionado()], [0, 'Gama']);
  },

  async 'Chat: o aviso no canto não cobre o campo, por maior que ele esteja'(abre) {
    for (const [largura, altura] of [[1280, 800], [884, 561]]) {
      const { c, ...j } = await abrirChat(abre, { largura, altura });
      await c.recusar('abrirLink', 'Não foi possível abrir o link.');
      await c.perguntar('x');
      const id = await c.aberta();
      await c.fim(id, { texto: 'https://exemplo.com' });
      await j.focar('.ch-ultima .md-link'); await j.tecla('Enter'); await j.tecla('Enter');
      const folga = async () => { await j.assentar(); return (await j.caixa('.ch-rodape')).y - (await j.caixa('.aviso:last-child')).baixo; };
      const vazio = await folga();
      await c.escrever(Array.from({ length: 12 }, (_v, i) => `linha ${i}`).join('\n'));
      assert.deepEqual([vazio, await folga(), (await j.avisos()).length], [8, 8, 2], `${largura}x${altura}`);
      j.fechar();
    }
  },

  async 'Chat: com "reduzir movimento", o ponto de quem responde fica parado e à vista'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.perguntar('x');
    const pontos = () => j.js(`[...document.querySelectorAll('.ch-ponto')].filter((p) => p.checkVisibility()).map((p) => [p.getAnimations().length, getComputedStyle(p).opacity === '1'])`);
    assert.deepEqual((await pontos()).map(([n]) => n), [1, 1], 'no histórico e na resposta');
    const d = j.pagina.debugger;
    d.attach('1.3');
    await d.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.deepEqual(await pontos(), [[0, true], [0, true]]);
    d.detach();
  },

  async 'Chat: leitor de tela: a resposta que chega fica marcada como ocupada, e a lista de mensagens nunca fala sozinha'(abre) {
    const { c, ...j } = await abrirChat(abre);
    const ocupadas = () => j.js(`[...document.querySelectorAll('.ch-msg')].map((m) => m.getAttribute('aria-busy'))`);
    /** Regiões vivas em volta das mensagens ou dentro delas: cada pedaço seria lido de novo. */
    const vivas = () => j.js(`(() => {
      const viva = (e) => e.matches('[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"], [role="marquee"], [role="timer"], output');
      const lista = document.querySelector('.ch-mensagens'), r = [...lista.querySelectorAll('*')].filter(viva);
      for (let e = lista; e; e = e.parentElement) if (viva(e)) r.push(e);
      return r.map((e) => e.className);
    })()`);
    await c.perguntar('x');
    const id = await c.aberta();
    assert.deepEqual([await ocupadas(), await vivas(), await c.fala()], [[null, 'true'], [], 'Claude está respondendo.']);
    await c.texto(id, '## Um\n\n- a\n\n```js\nx\n```\n'); await esperar(120);
    assert.deepEqual([await ocupadas(), await vivas(), await c.fala()], [[null, 'true'], [], 'Claude está respondendo.'], 'os pedaços não são lidos');
    await c.fim(id, { estado: 'erro', erro: 'Caiu.' }, false);
    assert.deepEqual([await ocupadas(), await vivas()], [[null, null], []]);
    await j.clicar('.ch-refazer');
    assert.deepEqual(await ocupadas(), [null, 'true']);
    await c.fim(id, { texto: 'Pronto.', erro: null });
    assert.deepEqual([await ocupadas(), await vivas(), await c.fala()], [[null, null], [], 'Claude respondeu: Pronto.']);
  },

  async 'Chat: trecho refeito pelo Claude troca o texto dali em diante, sem refazer o resto nem puxar quem lia mais acima'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.abrir('b'); await c.perguntar('x');
    const comeco = 'Começo que fica.\n\n';
    await c.texto('b', `${comeco}- um\n- dois\n\n\`\`\`js\nlet a = 1;\n\`\`\`\n\n${paragrafos(40)}`);
    await esperar(200); await j.assentar();
    await j.js(`window.primeiro = document.querySelector('.ch-ultima .md p')`);
    await c.texto('b', 'Outro **caminho', comeco.length); await esperar(150);
    assert.equal((await c.mensagens()).at(-1), 'Claude: Começo que fica.Outro caminho');
    assert.deepEqual([await j.js('window.primeiro.isConnected'), (await c.rolagem()).falta], [true, 0]);
    await c.texto('b', `**.\n\n${paragrafos(40)}`); await esperar(200);
    // Agora com a pessoa lendo mais acima: o texto encurta até o fim chegar a ela, e volta a crescer.
    const meio = await j.meio('.ch-rolagem');
    j.pagina.sendInputEvent({ type: 'mouseWheel', ...meio, deltaX: 0, deltaY: 300, canScroll: true });
    await j.assentar();
    assert.ok((await c.rolagem()).botao);
    await c.texto('b', 'Curto.', comeco.length); await esperar(150); await j.assentar();
    const encurtou = await c.rolagem();
    await c.texto('b', `\n\n${paragrafos(40)}`); await esperar(150); await j.assentar();
    const { y, botao } = await c.rolagem();
    assert.deepEqual([y, botao], [encurtou.y, true], 'não passou a acompanhar sozinha');
    // Sair e voltar no meio de outro trecho refeito.
    await c.abrir('a');
    await c.texto('b', 'Refeito fora da tela', comeco.length);
    await c.abrir('b'); await c.texto('b', '.'); await esperar(150);
    assert.equal((await c.mensagens()).at(-1), 'Claude: Começo que fica.Refeito fora da tela.');
  },

  async 'Chat: apagar e renomear a conversa aberta, pelo menu e pelo teclado'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.abrir('a');
    await j.mouse(item('a')); await j.clicar(opcoes('a'));
    assert.deepEqual(await j.menu(), ['Renomear', 'Apagar']);
    await j.tecla('Enter');
    assert.equal(await j.modal(), 'Renomear conversa');
    await j.pagina.insertText('Nome novo'); await j.tecla('Enter');
    await esperar(150);
    assert.deepEqual([await j.modal(), await c.pedidos('renomear'), (await c.lista()).includes('Nome novo'), await c.aberta()], [null, [['a', 'Nome novo']], true, 'a']);
    assert.notEqual(await j.foco(), 'body');

    await j.focar(item('a')); await j.tecla('F2');
    await c.recusar('renomear', 'Não deu.');
    await j.pagina.insertText('Outro'); await j.tecla('Enter'); await esperar(150);
    assert.deepEqual([await j.modal(), await j.avisos(), (await c.lista()).includes('Nome novo')], [null, ['Não deu.'], true]);

    await j.focar(item('a')); await j.tecla('Delete');
    assert.equal(await j.modal(), 'Apagar conversa?');
    await j.tecla('Escape');
    assert.deepEqual([await c.pedidos('apagar'), await j.js(`document.activeElement.closest('.ch-item')?.dataset.id`)], [[], 'a']);
    await j.tecla('Delete'); await j.clicar('#modal-acoes .btn-primario'); await esperar(150);
    assert.deepEqual([await c.pedidos('apagar'), await c.lista(), await c.mensagens(), await c.aberta()], [[['a']], ['Beta', 'Gama'], [], null]);
    assert.equal(await j.js(`document.activeElement.closest('.ch-item')?.dataset.id`), 'b', 'o foco vai para a vizinha');

    await c.recusar('apagar', 'Banco ocupado.');
    await j.tecla('Delete'); await j.clicar('#modal-acoes .btn-primario'); await esperar(150);
    assert.deepEqual([(await j.avisos()).at(-1), await c.lista()], ['Banco ocupado.', ['Beta', 'Gama']]);
  },

  async 'Chat: apagar a conversa que está respondendo, e a que tem o menu ou a pergunta aberta some por outro caminho'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.abrir('a'); await c.perguntar('x'); await c.texto('a', 'meio');
    await j.focar(item('a')); await j.tecla('Delete'); await j.clicar('#modal-acoes .btn-primario'); await esperar(150);
    assert.deepEqual([await c.mensagens(), await c.lista(), await j.js(`document.querySelector('.ch-parar').hidden`)], [[], ['Beta', 'Gama'], true]);
    await c.abrir('c'); await j.focar(opcoes('c')); await j.tecla('Enter');
    assert.deepEqual(await j.menu(), ['Renomear', 'Apagar']);
    await j.js(`falso.chat.evento({ tipo: 'apagada', conversaId: 'c' })`); await esperar(100);
    assert.deepEqual([await j.menu(), await c.lista(), await j.foco() === 'body'], [null, ['Beta'], false]);
  },

  async 'Chat: conversa que sobe ao topo não tira o foco, não fecha o menu nem perde o lugar'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await j.focar(opcoes('c')); await j.tecla('Enter');
    await j.js(`falso.chat.evento({ tipo: 'conversa', conversa: { id: 'c', titulo: 'Gama 2', criadaEm: 1, atualizadaEm: Date.now(), respondendo: true } })`);
    await esperar(100);
    assert.deepEqual([await c.lista(), await j.menu(), await j.foco()], [['Gama 2', 'Alfa', 'Beta'], ['Renomear', 'Apagar'], 'Renomear']);
    await j.tecla('Escape');
    assert.equal(await j.foco(), 'Opções de Gama 2');
    // Setas, Home e End andam na lista, que é uma parada só do Tab.
    await j.focar(item('c')); await j.tecla('Down'); await j.tecla('Down');
    assert.equal(await j.js(`document.activeElement.closest('.ch-item').dataset.id`), 'b');
    await j.tecla('Home'); await j.tecla('Enter');
    assert.deepEqual([await c.aberta(), await c.noCampo()], ['c', true]);
    assert.equal(await j.js(`document.querySelectorAll('.ch-abrir[tabindex="0"]').length`), 1);
  },

  async 'Chat: busca por nome e mensagem, resposta atrasada, nada encontrado, falha e Esc'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await j.clicar('.ch-busca');
    for (const letra of 'alfa') await j.tecla(letra);
    await j.ate(`document.querySelectorAll('.ch-item').length === 1`, 'filtrou');
    assert.deepEqual([await c.lista(), await j.js(`document.querySelector('.ch-historico [role="status"]').textContent`)], [['Alfa'], '1 conversa encontrada']);
    assert.ok((await c.pedidos('listar')).length <= 3, 'não pergunta a cada letra');
    await j.tecla('Down'); await j.tecla('Enter');
    assert.deepEqual([await c.aberta(), await c.noCampo()], ['a', true]);
    await j.focar('.ch-busca'); await j.tecla('Escape');
    assert.deepEqual([await c.lista(), await j.js(`document.querySelector('.ch-busca').value`), await j.foco() === 'body'], [['Alfa', 'Beta', 'Gama'], '', false]);
    await j.pagina.insertText('pergunta 12'); await esperar(350);
    assert.deepEqual(await c.lista(), ['Beta'], 'acha pelo texto da mensagem');
    await j.demorar('chat.listar', 600);
    await j.js(`document.querySelector('.ch-busca').select()`); await j.pagina.insertText('gama'); await esperar(260);
    await j.demorar('chat.listar', 0);
    await j.js(`document.querySelector('.ch-busca').select()`); await j.pagina.insertText('zzz'); await esperar(900);
    assert.deepEqual([await c.lista(), await j.js(`document.querySelector('.ch-recado').textContent`)], [[], 'Nenhuma conversa com “zzz”.']);
    await c.recusar('listar', true);
    await j.js(`document.querySelector('.ch-busca').select()`); await j.pagina.insertText('beta'); await esperar(350);
    assert.equal(await j.js(`document.querySelector('.ch-recado').textContent`), 'Não foi possível buscar nas conversas.');
    await c.recusar('listar', null);
    await j.clicar('.ch-recarregar'); await esperar(100);
    assert.deepEqual([await c.lista(), await j.foco() === 'body'], [['Beta'], false]);
  },

  async 'Chat: janela estreita (884x561), com o menu aberto e recolhido'(abre) {
    const { c, ...j } = await abrirChat(abre, { largura: 884, altura: 561 });
    for (const menu of ['aberto', 'recolhido']) {
      if (menu === 'recolhido') { await j.clicar('.lateral-alternar'); await j.assentar(); }
      const aVista = () => j.js(`document.querySelector('.ch-historico').checkVisibility()`);
      assert.equal(await aVista(), false, menu);
      await j.clicar('.ch-abrir-lista');
      assert.deepEqual([await aVista(), await j.js(`document.querySelector('.ch-painel').inert`), await j.js(`document.querySelector('.ch-historico').contains(document.activeElement)`)], [true, true, true], menu);
      await j.tecla('Escape');
      assert.deepEqual([await aVista(), await j.foco()], [false, 'Conversas'], menu);
      await j.tecla('Enter');
      await c.abrir('b');
      assert.deepEqual([await aVista(), await c.aberta(), await c.noCampo(), await j.js(`document.querySelector('.ch-barra-nome').textContent`)], [false, 'b', true, 'Beta'], menu);
      await j.clicar('.ch-abrir-lista');
      await j.focar(item('a')); await j.tecla('F2');
      assert.equal(await j.modal(), 'Renomear conversa');
      await j.tecla('Escape');
      assert.equal(await aVista(), true, 'Esc fechou só a pergunta');
      const veu = await j.caixa('.ch-veu');
      j.apertar({ x: Math.round(veu.direita - 30), y: Math.round(veu.y + 60) }); await esperar(150);
      assert.deepEqual([await aVista(), await c.noCampo()], [false, true], menu);
      await j.clicar('.ch-barra .btn-icone');
      assert.deepEqual([await c.mensagens(), await c.noCampo()], [[], true], menu);
      const largo = await j.js(`[document.documentElement, document.querySelector('#principal'), document.querySelector('.ch-rolagem')].map((e) => e.scrollWidth - e.clientWidth)`);
      assert.deepEqual(largo, [0, 0, 0], menu);
    }
    // Alargar a janela com a lista aberta não deixa a conversa presa atrás dela.
    await j.clicar('.ch-abrir-lista');
    j.janela.setContentSize(1280, 800); await j.assentar();
    assert.deepEqual([await j.js(`document.querySelector('.ch-painel').inert`), await j.js(`document.querySelector('.ch-barra').checkVisibility()`), await j.foco() === 'body'], [false, false, false]);
  },

  async 'Chat: a resposta vira elementos, nunca HTML; link mostra o destino e só abre com clique ou Enter'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await j.js(`window.invadiu = false`);
    await c.perguntar('x');
    const id = await c.aberta();
    const texto = '# Título\n\n<img src=x onerror="window.invadiu=true"><script>window.invadiu=true</script> **forte** e `codigo`\n\n![foto](https://espiao.example/a.png)\n\n'
      + '- um\n  - dois\n\n> citação\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n\n```js\nconst a = "<b>";\n```\n\n'
      + '[banco.com](https://outro.example/entrar) e [script](javascript:invadiu=true) e https://exemplo.com/a';
    for (let i = 0; i < texto.length; i += 7) await c.texto(id, texto.slice(i, i + 7));
    await c.fim(id, { texto });
    const tags = await j.js(`[...new Set([...document.querySelectorAll('.ch-ultima .md *')].map((e) => e.localName))].sort()`);
    assert.deepEqual(tags.filter((t) => ['img', 'script', 'iframe', 'b', 'style'].includes(t)), []);
    assert.deepEqual(['h3', 'strong', 'code', 'ul', 'blockquote', 'table', 'pre'].filter((t) => !tags.includes(t)), []);
    assert.equal(await j.js(`document.querySelectorAll('.ch-ultima .md [href], .ch-ultima .md [src]').length`), 0);
    const links = await j.js(`[...document.querySelectorAll('.ch-ultima .md-link')].map((a) => [a.textContent, a.parentElement.querySelector('.md-destino')?.textContent ?? null, a.title])`);
    assert.deepEqual(links, [['foto', 'espiao.example', 'https://espiao.example/a.png'], ['banco.com', 'outro.example', 'https://outro.example/entrar'], ['https://exemplo.com/a', null, 'https://exemplo.com/a']]);
    // O destino está à vista, e não só no HTML: com tamanho, sem nada por cima, e legível.
    const destinos = await j.js(`[...document.querySelectorAll('.ch-ultima .md-destino')].map((d) => {
      d.scrollIntoView({ block: 'center' });
      const b = d.getBoundingClientRect(), s = getComputedStyle(d), letra = parseFloat(s.fontSize);
      return [d.checkVisibility({ opacityProperty: true, visibilityProperty: true }), letra >= 12 && b.width > letra * d.textContent.length / 4 && b.height >= letra,
        document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === d, s.clipPath];
    })`);
    assert.deepEqual(destinos, Array(2).fill([true, true, true, 'none']));
    assert.deepEqual([await c.pedidos('abrirLink'), await j.js('window.invadiu')], [[], false]);
    const segundo = `.ch-ultima .md > p:last-child .md-link`;
    await j.js(`document.querySelector('${segundo}').scrollIntoView({ block: 'center' })`);
    await j.cliqueDuplo(segundo);
    assert.deepEqual(await c.pedidos('abrirLink'), [['https://outro.example/entrar']]);
    await j.js('getSelection().removeAllRanges()');
    await j.focar(segundo); await j.tecla('Enter');
    assert.equal((await c.pedidos('abrirLink')).length, 2);
    await c.recusar('abrirLink', 'Não foi possível abrir o link.');
    await j.tecla('Enter');
    assert.deepEqual(await j.avisos(), ['Não foi possível abrir o link.']);
    assert.ok((await j.js('location.href')).startsWith('file:'));
  },

  async 'Chat: copiar a resposta e o código (área de transferência falsa), e quando não dá'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.perguntar('x');
    const id = await c.aberta();
    await c.texto(id, 'Rode:\n\n```sh\nnpm te');
    await esperar(120);
    assert.equal(await j.js(`document.querySelector('.md-codigo-topo .copiar').checkVisibility({ visibilityProperty: true })`), false, 'metade de um comando não se copia');
    const texto = 'Rode:\n\n```sh\nnpm test\n```';
    await c.fim(id, { texto });
    await j.clicar('.md-codigo-topo .copiar');
    assert.equal(await j.js(`document.querySelector('.md-codigo-topo .copiar-rotulo').textContent`), 'Copiado');
    await j.clicar('.ch-ultima .ch-pe .copiar');
    assert.deepEqual([await j.copiados(), await c.fala()], [[['copy', 'npm test'], ['copy', texto]], 'Copiado.']);
    await j.js('window.copiarFalha = true');
    await j.clicar('.ch-ultima .ch-pe .copiar');
    assert.deepEqual([await j.avisos(), (await j.copiados()).length], [['Não foi possível copiar.'], 2]);
    await j.js('window.copiarFalha = false');
    await c.perguntar('y');
    await c.fim(id, { texto: 'Vazio:\n\n```\n   \n\n```' });
    await j.clicar('.ch-ultima .md-codigo-topo .copiar');
    assert.deepEqual([(await j.avisos()).at(-1), (await j.copiados()).length], ['Não há texto para copiar.', 2], 'o que o usuário tinha copiado fica');
  },

  async 'Chat: os atalhos valem como nas outras telas, e os de terminal não mexem no terminal que não está à vista'(abre) {
    const { c, ...j } = await abrirChat(abre);
    const recolhida = () => j.js(`document.getElementById('app').classList.contains('lateral-recolhida')`);
    const titulo = () => j.js(`document.querySelector('#principal h1').textContent`);
    const nosTerminais = async () => { const p = await j.pedidos(); return [p.criar, p.fechar, p.renomear, p.escrever, p.colar]; };
    await c.escrever('oi');
    const antes = (await j.pedidos()).redimensionar.length;
    for (const [k, m] of [['W', CS], ['T', CS], ['F2', []], ['F6', []], ['F6', ['shift']], ['Tab', ['control']], ['Tab', CS]]) {
      await j.tecla(k, m);
      assert.deepEqual([await j.modal(), await j.menu(), await titulo(), await c.noCampo(), await c.campo()], [null, null, 'Chat: Nova conversa', true, 'oi'], [...m, k].join('+'));
    }
    // Copiar e colar do navegador, por eventos criados na página: no campo, a tecla continua sendo dele.
    for (const letra of ['C', 'V']) assert.equal(await j.sintetica(letra, { shift: true }), false, letra);
    assert.deepEqual([await nosTerminais(), (await j.pedidos()).redimensionar.length], [[[], [], [], [], 0], antes]);
    // F2 num item do histórico renomeia a conversa, e não o terminal.
    await j.focar(item('a')); await j.tecla('F2');
    assert.equal(await j.modal(), 'Renomear conversa');
    for (const k of ['L', 'N', 'O']) await j.tecla(k, CS);
    assert.deepEqual([await j.modal(), (await j.pedidos()).escolher], ['Renomear conversa', 0], 'com a pergunta aberta, nenhum age');
    await j.tecla('Escape');

    await j.focar(CAMPO);
    await j.segurar('B', 3, CS); await j.assentar();
    assert.deepEqual([await recolhida(), await c.noCampo(), await c.campo()], [true, true, 'oi']);
    await j.tecla('B', CS);
    await j.segurar('O', 3, CS);
    assert.deepEqual([await recolhida(), (await j.pedidos()).escolher, await c.noCampo()], [false, 1, true]);
    await j.tecla(',', ['control']);
    assert.equal(await titulo(), 'Configurações');
    await j.clicar(CHAT);
    assert.deepEqual([await c.noCampo(), await c.campo()], [true, 'oi']);
    await j.tecla('N', CS);
    assert.deepEqual([await titulo(), (await j.menu())?.length], ['Terminais de exemplo', 7]);
    assert.deepEqual(await nosTerminais(), [[], [], [], [], 0]);
  },

  async 'Chat: nenhum atalho escolhido muda o que se escreve no campo, o Enter, o Shift+Enter nem os acentos'(abre) {
    const atalhos = {
      'terminal.novo': 'Enter', 'app.abrirPasta': 'A', 'app.lateral': 'Space', 'app.novaConversa': 'Shift+Enter', 'app.configuracoes': 'É',
      'terminal.fechar': 'Backspace', 'terminal.renomear': 'Shift+A', 'aba.proxima': '~', 'aba.anterior': 'ArrowLeft',
    };
    const { c, ...j } = await abrirChat(abre, { config: { atalhos } });
    const agiu = async () => [(await j.pedidos()).escolher, await j.js(`document.getElementById('app').classList.contains('lateral-recolhida')`), await j.js(`document.querySelector('#principal h1').textContent.startsWith('Chat')`)];
    await j.focar(CAMPO);
    await j.tecla('a'); await j.tecla('Space'); await j.tecla('A', ['shift']); await j.tecla('Enter', ['shift']); await j.tecla('b'); await j.tecla('c'); await j.tecla('Backspace');
    assert.deepEqual([await c.campo(), await c.pedidos('enviar'), await agiu()], ['a A\nb', [], [0, false, true]]);
    const d = j.pagina.debugger;
    d.attach('1.3');
    const tecla = async (type, key, code, vk, extra = {}) => { await d.sendCommand('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, ...extra }); };
    // ´ e depois e: o Windows entrega "é" já pronto. E o acento solto, que o Enter só confirma.
    await tecla('rawKeyDown', 'Dead', 'BracketLeft', 219); await tecla('keyUp', 'Dead', 'BracketLeft', 219);
    await tecla('keyDown', 'é', 'KeyE', 69, { text: 'é' }); await tecla('keyUp', 'é', 'KeyE', 69);
    await tecla('rawKeyDown', 'Dead', 'Quote', 222); await tecla('keyUp', 'Dead', 'Quote', 222);
    await tecla('keyDown', 'Enter', 'Enter', 13, { text: '\r' }); await tecla('keyUp', 'Enter', 'Enter', 13);
    await esperar(80);
    d.detach();
    assert.deepEqual([await c.campo(), await c.pedidos('enviar'), await agiu()], ['a A\nbé', [], [0, false, true]]);
    await j.tecla('Enter');
    assert.deepEqual([await c.pedidos('enviar'), await c.campo(), await agiu()], [[[null, 'a A\nbé']], '', [0, false, true]]);
    // Na busca também. Nos botões e no menu, Enter continua acionando o que tem o foco.
    await j.focar('#ch-busca'); await j.tecla('a'); await j.tecla('Space');
    assert.deepEqual([await j.js(`document.getElementById('ch-busca').value`), await agiu()], ['a ', [0, false, true]]);
    await j.tecla('Escape'); await j.ate(`document.querySelectorAll('.ch-item').length === 4`, 'busca limpa');
    await j.focar(item('a')); await j.tecla('Enter');
    assert.equal(await c.aberta(), 'a');
    await j.focar(opcoes('a')); await j.tecla('Enter'); await j.tecla('Enter');
    assert.equal(await j.modal(), 'Renomear conversa');
    await j.tecla('Escape');
    assert.deepEqual([await agiu(), (await j.pedidos()).criar, (await j.pedidos()).fechar], [[0, false, true], [], []]);
  },

  async 'atalho Nova conversa no Chat: de qualquer tela, com o cursor no campo e sem perder o rascunho da anterior'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')], { projetos, chat: { conversas: tres() } });
    const aberta = () => j.js(`document.querySelector('.ch-abrir[aria-current]')?.closest('.ch-item').dataset.id ?? null`);
    const campo = () => j.js(`[document.activeElement.id === 'ch-campo', document.querySelector('${CAMPO}')?.value]`);
    const carregado = () => j.ate(`document.querySelectorAll('.ch-item').length >= 3`, 'histórico');
    const secao = { aparencia: 'tema', atalhos: 'atalhos' }; // Aparência e temas e Atalhos viraram seções de Configurações
    const ir = async (tela) => {
      if (secao[tela]) { await j.configuracoes(secao[tela]); return; }
      const s = `[data-foco="nav-${tela}"]`; await j.js(`document.querySelector('${s}').scrollIntoView({ block: 'center' })`); await j.clicar(s);
    };
    await j.clicar('#ct-t1-aba');
    await j.segurar('L', 3, CS); await carregado();
    assert.deepEqual([await campo(), await aberta(), (await j.pedidos()).escrever], [[true, ''], null, []]);
    await j.pagina.insertText('rascunho da nova');
    await j.clicar(item('a')); await j.pagina.insertText('rascunho da Alfa');
    // Com o Chat aberto, a tela não recomeça: a busca e os elementos continuam.
    await j.js(`window.antes = document.querySelector('.ch')`);
    await j.tecla('L', CS);
    assert.deepEqual([await campo(), await aberta(), await j.js(`window.antes.isConnected`)], [[true, 'rascunho da nova'], null, true]);
    await j.clicar(item('a'));
    assert.deepEqual(await campo(), [true, 'rascunho da Alfa']);
    for (const tela of ['inicio', 'terminais', 'aparencia', 'atalhos', 'configuracoes']) {
      await ir('chat'); await carregado(); await j.clicar(item('a')); await ir(tela);
      await j.tecla('L', CS); await carregado();
      assert.deepEqual([await campo(), await aberta()], [[true, 'rascunho da nova'], null], tela);
    }
    // No meio de uma resposta, ela continua chegando na conversa dela.
    await j.clicar(item('b')); await j.pagina.insertText('outra'); await j.tecla('Enter');
    await j.tecla('L', CS);
    await j.js(`falso.chat.texto('b', 'chegou depois')`); await j.js(`falso.chat.fim('b')`); await esperar(100);
    assert.deepEqual([await campo(), await aberta()], [[true, 'rascunho da nova'], null]);
    await j.clicar(item('b'));
    assert.equal(await j.js(`document.querySelector('.ch-ultima .md').textContent`), 'chegou depois');

    // Editor de tema com mudanças: pergunta antes. Quem fica não perde o tema nem a conversa em que estava.
    await ir('aparencia'); await j.clicar('#ap-aba-criar'); await j.clicar('#ed-nome'); await j.tecla('a');
    await j.tecla('L', CS);
    assert.equal(await j.modal(), 'Sair sem salvar?');
    await j.tecla('Escape');
    assert.deepEqual([await j.modal(), await j.js(`document.getElementById('ed-nome').value`)], [null, 'a']);
    await ir('chat'); await j.clicar('#modal-acoes .btn-primario'); await carregado();
    assert.equal(await aberta(), 'b');
    await ir('aparencia'); await j.clicar('#ap-aba-criar'); await j.clicar('#ed-nome'); await j.tecla('a');
    await j.tecla('L', CS); await j.clicar('#modal-acoes .btn-primario'); await carregado();
    assert.deepEqual([await campo(), await aberta(), await j.modal()], [[true, 'rascunho da nova'], null, null]);
  },

  async 'atalho Nova conversa no Chat: fecha o menu e a lista da janela estreita, e a dica mostra a tecla escolhida'(abre) {
    const { c, ...j } = await abrirChat(abre, { largura: 884, altura: 561 });
    const listaAberta = () => j.js(`document.querySelector('.ch-abrir-lista').getAttribute('aria-expanded')`);
    const dicas = () => j.js(`[document.querySelector('.ch-nova').title, document.querySelector('.ch-barra .btn-icone').title]`);
    assert.deepEqual(await dicas(), Array(2).fill('Nova conversa (Ctrl+Shift+L)'));
    await j.clicar('.ch-abrir-lista'); await j.clicar(item('a')); await j.clicar('.ch-abrir-lista');
    await j.focar(opcoes('a')); await j.tecla('Enter');
    assert.deepEqual([await listaAberta(), await j.menu()], ['true', ['Renomear', 'Apagar']]);
    await j.tecla('L', CS);
    assert.deepEqual([await listaAberta(), await j.menu(), await c.noCampo(), await c.aberta()], ['false', null, true, null]);
    // Sem o Claude não há campo: o foco vai para o botão que verifica de novo.
    await j.js(`falso.chat.disponivel(false, 'Claude não encontrado.')`);
    await j.clicar('[data-foco="nav-inicio"]'); await j.tecla('L', CS);
    await j.ate(`document.activeElement.textContent === 'Verificar de novo'`, 'foco em Verificar de novo');
    // Tecla trocada em Configurações > Atalhos, e depois nenhuma.
    const trocar = async (s) => { await j.configuracoes('atalhos'); await j.js(`document.querySelector('${s}').scrollIntoView({ block: 'center' })`); await j.clicar(s); };
    await trocar('[data-acao="app.novaConversa"] .at-acoes .btn'); await j.tecla('F9');
    await j.ate(`!document.querySelector('.at-aberta')`, 'salvo');
    assert.deepEqual((await j.pedidos()).salvar.at(-1), ['atalhos', { 'app.novaConversa': 'F9' }]);
    await j.tecla('L', CS);
    // Atalhos é uma seção de Configurações: o título é o da seção (o h1 é "Configurações").
    assert.equal(await j.js(`document.querySelector('#principal #at-titulo')?.textContent`), 'Atalhos', 'a tecla antiga não vale mais');
    await j.tecla('F9');
    assert.deepEqual(await dicas(), Array(2).fill('Nova conversa (F9)'));
    await trocar('[aria-label="Remover o atalho de Nova conversa no Chat"]');
    await j.js(`document.querySelector('${CHAT}').scrollIntoView({ block: 'center' })`); await j.clicar(CHAT);
    assert.deepEqual(await dicas(), Array(2).fill('Nova conversa'));
  },

  async 'atalho Nova conversa no Chat: quem já usava Ctrl+Shift+L para outra ação continua com ela'(abre) {
    const { c, ...j } = await abrirChat(abre, { config: { atalhos: { 'app.lateral': 'Ctrl+Shift+L' } } });
    await c.abrir('a'); await j.tecla('L', CS); await j.assentar();
    assert.deepEqual([await j.js(`document.getElementById('app').classList.contains('lateral-recolhida')`), await c.aberta(), await j.dica('.ch-nova')], [true, 'a', 'Nova conversa']);
    assert.deepEqual((await j.pedidos()).salvar.filter(([k]) => k === 'atalhos'), [], 'nada é regravado sozinho');
  },

  async 'Chat: o que já está na tela não é refeito enquanto a resposta chega'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.perguntar('x');
    const id = await c.aberta();
    await c.texto(id, 'Primeiro parágrafo.\n\n- item um\n- item do');
    await esperar(120);
    await j.js(`(() => { window.antes = [...document.querySelectorAll('.ch-ultima .md p, .ch-ultima .md li')]; getSelection().selectAllChildren(window.antes[0]); })()`);
    for (const p of ['is\n', '- item três\n\n', 'Outro ', '**par', 'ágrafo**', '\n\n```js\nlet a', ' = 1;\n```\n']) { await c.texto(id, p); await esperar(50); }
    await c.fim(id); await esperar(80);
    assert.deepEqual(await j.js(`[window.antes.every((e) => e.isConnected), getSelection().toString(), window.antes.length]`), [true, 'Primeiro parágrafo.', 5]);
  },

  async 'Chat: resposta longa e texto hostil não travam a tela: o tempo cresce com o tamanho, e não com o quadrado dele'(abre) {
    const { c, ...j } = await abrirChat(abre, { desenhar: true });
    /**
     * Manda o texto em 40 partes e devolve a maior parada da página e o tempo total. Cada parte é desenhada antes da seguinte:
     * com o texto chegando sozinho, numa página lenta ele se acumularia, e a parada seria a do que se juntou.
     */
    const medir = async (texto) => {
      // Cada passo espera o anterior aparecer, e não um tempo fixo: num computador ocupado, ele não bastaria.
      await j.clicar('.ch-nova');
      await j.ate(`!document.querySelector('.ch-abrir[aria-current]') && document.querySelector('${CAMPO}').value === ''`, 'conversa nova');
      await c.escrever('x');
      await j.ate(`document.querySelector('${CAMPO}').value === 'x'`, 'pergunta escrita');
      await j.tecla('Enter');
      await j.ate(`!!document.querySelector('.ch-abrir.ch-respondendo[aria-current]')`, 'resposta começada');
      const id = await c.aberta();
      const r = await j.js(`(async () => {
        const texto = ${JSON.stringify(texto)}, passo = Math.ceil(texto.length / 40);
        let ultimo = performance.now(), maior = 0;
        const t = setInterval(() => { const a = performance.now(); maior = Math.max(maior, a - ultimo); ultimo = a; }, 4);
        const inicio = performance.now();
        const desenhou = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 8)));
        for (let i = 0; i < texto.length; i += passo) {
          falso.chat.texto('${id}', texto.slice(i, i + passo));
          dispatchEvent(new Event('focus')); // de volta ao app, a tela se desenha na hora
          await desenhou();
        }
        falso.chat.fim('${id}');
        await desenhou();
        clearInterval(t);
        return { maior: Math.round(maior), total: Math.round(performance.now() - inicio) };
      })()`);
      return r;
    };
    const secao = (i) => `## Parte ${i}\n\nTexto com **negrito**, \`codigo\` e [link](https://exemplo.com/${i}).\n\n- um\n- dois\n  - três\n\n\`\`\`js\nconst a${i} = ${i};\n\`\`\`\n\n| a | b |\n|---|---|\n| ${i} | x |\n\n`;
    const casos = {
      'resposta longa (60 mil letras)': (p) => Array.from({ length: 360 / p }, (_v, i) => secao(i)).join(''),
      'uma linha de 200 mil letras': (p) => 'a'.repeat(200_000 / p),
      'bloco de código de 5 mil linhas': (p) => '```\n' + 'const valor = calcular(1, 2, 3);\n'.repeat(5000 / p),
      'milhares de marcas aninhadas': (p) => '>'.repeat(5000 / p) + ' a\n\n' + '*_'.repeat(20_000 / p) + '\n\n' + '['.repeat(20_000 / p),
      'lista funda': (p) => Array.from({ length: 4000 / p }, (_v, i) => ' '.repeat((i % 50) * 2) + '- x').join('\n'),
    };
    const parada = async (nome, texto) => {
      const { maior, total } = await medir(texto);
      escrever(`       ${nome}: ${texto.length} letras, maior parada ${maior} ms, ${total} ms no total`);
      return maior;
    };
    for (const [nome, fazer] of Object.entries(casos)) {
      // A mesma regra de test/apoio-tempo.ts: rápido, acabou. Num computador ocupado tudo demora, e o texto inteiro é comparado
      // com um oitavo dele, cada um pela menor parada de três. Proporcional ao tamanho dá perto de 8 vezes; quadrático, 64.
      let [inteiro, oitavo] = [Infinity, Infinity];
      for (let i = 0; i < 3 && inteiro >= 700; i++) {
        inteiro = Math.min(inteiro, await parada(nome, fazer(1)));
        if (inteiro >= 700) oitavo = Math.min(oitavo, await parada(`${nome}, um oitavo`, fazer(8)));
      }
      assert.ok(inteiro < 700 || inteiro < 24 * oitavo, `${nome}: parou ${inteiro} ms, e ${oitavo} ms com um oitavo do texto`);
    }
  },

  async 'Chat: alvos de 32px, textos de 12px ou mais e contraste AA nos 13 temas'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.perguntar('x');
    const id = await c.aberta();
    await c.fim(id, { texto: '## T\n\np `c` [l](https://a.com) **f**\n\n> q\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nx\n```\n\n1. um', estado: 'erro', erro: 'Erro.' }, false);
    await c.recusar('enviar', 'Recusada.'); await c.perguntar('y');
    await j.assentar();
    const pequenos = await j.js(`[...document.querySelectorAll('.ch button, .ch input, .ch textarea')].filter((e) => e.checkVisibility()).map((e) => [e.className, e.getBoundingClientRect()]).filter(([, b]) => b.width < 32 || b.height < 32).map(([n, b]) => n + ' ' + b.width + 'x' + b.height)`);
    assert.deepEqual(pequenos, []);
    const medir = () => j.js(`(() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
      const cor = (c, sobre) => { g.clearRect(0, 0, 1, 1); if (sobre) { g.fillStyle = 'rgb(' + sobre.join() + ')'; g.fillRect(0, 0, 1, 1); } g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; };
      const fundo = (e) => { const pilha = []; for (let p = e; p; p = p.parentElement) pilha.unshift(getComputedStyle(p).backgroundColor); return pilha.reduce((s, c) => cor(c, s).slice(0, 3), [255, 255, 255]); };
      const lum = (c) => { const [r, v, b] = c.map((x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * v + .0722 * b; };
      const ruins = [];
      for (const e of document.querySelectorAll('.ch *')) {
        if (!e.checkVisibility() || e.closest('.so-leitor, option') || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
        const s = getComputedStyle(e), f = fundo(e), [a, b] = [lum(cor(s.color, f).slice(0, 3)), lum(f)].sort((x, y) => y - x), razao = (a + .05) / (b + .05);
        if (razao < 4.5 || parseFloat(s.fontSize) < 12) ruins.push(e.className + '|' + e.textContent.slice(0, 20) + ' ' + razao.toFixed(2) + ' ' + s.fontSize);
      }
      return ruins;
    })()`);
    assert.deepEqual(await medir(), [], 'grafite');
    await j.configuracoes('tema');
    const quantos = await j.js(`document.querySelectorAll('.ap-tema').length`);
    const fundos = new Set();
    for (let i = 0; i < quantos; i++) {
      const cartao = `document.querySelectorAll('.ap-tema')[${i}]`;
      for (let k = 0; k < 2 && !(await j.js(`${cartao}.matches('.ap-ativo')`)); k++) { await j.js(`${cartao}.querySelector('.ap-acao').click()`); await esperar(80); } // baixa e depois aplica
      fundos.add(await j.js(`document.documentElement.style.cssText`));
      await j.clicar(CHAT); await esperar(60);
      assert.deepEqual(await medir(), [], `tema ${i + 1}`);
      await j.configuracoes('tema');
    }
    assert.deepEqual([quantos, fundos.size], [13, 13]);
  },

  async 'Chat: abrir e sair muitas vezes não acumula ouvintes; a conversa longa continua lá'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await c.abrir('b');
    const d = j.pagina.debugger;
    d.attach('1.3');
    await d.sendCommand('Performance.enable');
    const volta = async () => { await j.clicar('[data-foco="nav-inicio"]'); await j.clicar(CHAT); };
    /** O menor de várias voltas: a coleta às vezes deixa para depois as telas que acabaram de sair. */
    const contar = async () => {
      const menor = { ouvintes: Infinity, nos: Infinity };
      for (let i = 0; i < 6; i++) {
        await volta();
        await d.sendCommand('HeapProfiler.collectGarbage');
        const m = (await d.sendCommand('Performance.getMetrics')).metrics;
        menor.ouvintes = Math.min(menor.ouvintes, m.find((x) => x.name === 'JSEventListeners').value);
        menor.nos = Math.min(menor.nos, m.find((x) => x.name === 'Nodes').value);
      }
      return menor;
    };
    const antes = await contar();
    for (let i = 0; i < 10; i++) await volta();
    const depois = await contar();
    d.detach();
    escrever(`       ouvintes e nós: ${JSON.stringify(antes)}; 10 voltas depois: ${JSON.stringify(depois)}`);
    assert.ok(depois.ouvintes <= antes.ouvintes + 10 && depois.nos <= antes.nos + 100, JSON.stringify([antes, depois]));
    assert.deepEqual([(await c.mensagens()).length, await j.js('falso.chat.ouvintes()')], [24, 1]);
  },

  async 'Chat: 40 respostas longas com blocos de código: só a conversa rola; a página, #principal e os ancestrais nunca, nem indo ao botão Copiar'(abre) {
    // Cada botão Copiar traz um texto só para o leitor de tela (position: absolute). Preso fora da rolagem da conversa, ele
    // daria rolagem a #principal, que não tem barra: a tela subia e não voltava.
    const resposta = (i) => `Resposta ${i + 1}, comprida.\n\n${paragrafos(8, i * 8 + 1)}\`\`\`pascal\n${Array.from({ length: 10 }, (_v, k) => `Total := Total + Valor[${k}]; // linha ${k + 1} do bloco ${i + 1}`).join('\n')}\n\`\`\`\n\nFim da resposta ${i + 1}.`;
    const longa = conversa('m', 'Muitas', 40);
    longa.mensagens = longa.mensagens.map((m, k) => (m.papel === 'claude' ? { ...m, texto: resposta((k - 1) / 2) } : m));
    const j = await abre([term(1, 'claude')], { projetos, chat: { conversas: [conversa('m', 'Muitas', 1)] } });
    await j.js(`falso.chat.conversa(${JSON.stringify(longa)})`); // grande demais para a linha de comando da janela
    await j.clicar(CHAT);
    await j.ate(`document.querySelectorAll('.ch-item').length === 1`, 'histórico carregado');
    await j.clicar(item('m'));
    await j.ate(`document.querySelectorAll('.ch-msg').length === 80 && document.querySelectorAll('.md-codigo .copiar').length === 40`, 'as 40 respostas');
    await j.assentar();
    const fora = () => j.js(`(() => {
      const r = [];
      for (let e = document.querySelector('.ch-rolagem').parentElement; e; e = e.parentElement) r.push(e);
      if (!r.includes(document.scrollingElement)) r.push(document.scrollingElement);
      return r.map((e) => ({ n: e.id ? '#' + e.id : e.localName + '.' + [...e.classList].join('.'), sh: e.scrollHeight, ch: e.clientHeight, sw: e.scrollWidth, cw: e.clientWidth, st: e.scrollTop, sl: e.scrollLeft }))
        .filter((x) => x.sh > x.ch || x.sw > x.cw || x.st !== 0 || x.sl !== 0);
    })()`);
    const conversaRola = () => j.js(`(() => { const r = document.querySelector('.ch-rolagem'); return r.scrollHeight > r.clientHeight * 5; })()`);
    assert.equal(await conversaRola(), true, 'a conversa é bem maior que a tela');
    assert.deepEqual(await fora(), [], 'aberta');
    for (const qual of ['at(-1)', 'at(0)', 'at(-1)']) {
      await j.js(`[...document.querySelectorAll('.copiar .so-leitor')].${qual}.scrollIntoView()`);
      await j.assentar();
      assert.deepEqual(await fora(), [], `indo ao texto do botão Copiar (${qual})`);
    }
  },
};
