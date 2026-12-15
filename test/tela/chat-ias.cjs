// Testes da IA do Chat (Claude Code ou Codex): a escolha em Configurações, o nome em cada resposta, "Responde: …", o Codex
// escrevendo e parado, a troca no meio da conversa e a IA escolhida que sumiu. Quem roda é janela.cjs, com o main falso de
// preload-falso.cjs. Com TELA_FOTOS=<pasta>, um teste a mais grava as fotos de cada cena nos temas Grafite e Claro.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const path = require('node:path');
const { esperar, projeto, term } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo')];
const HORA = 3_600_000;
const CHAT = '[data-foco="nav-chat"]';
const CAMPO = '#ch-campo';
// A IA do Chat está em Configurações > Parâmetros, e os temas, em Configurações > Tema.
const SECAO = { configuracoes: 'parametros', aparencia: 'tema' };
const ir = (j, tela) => (SECAO[tela] ? j.configuracoes(SECAO[tela]) : j.clicar(`[data-foco="nav-${tela}"]`));
/** Respostas sem `ia`, como as gravadas antes da versão 4 do banco: são do Claude. */
const conversa = (id, titulo, quando = Date.now() - HORA) => ({
  id, titulo, criadaEm: quando, atualizadaEm: quando,
  mensagens: [
    { id: `${id}p0`, conversaId: id, papel: 'pessoa', texto: 'como desfaço o último commit?', estado: 'completa', erro: null, criadaEm: quando },
    { id: `${id}r0`, conversaId: id, papel: 'claude', texto: 'Use git reset --soft HEAD~1: o commit sai e as mudanças ficam.', estado: 'completa', erro: null, criadaEm: quando },
  ],
});

/** Abre o Chat com a IA escolhida (`ia`) e a situação de cada uma (`ias`); junta a `j` o que estes testes usam. */
async function abrirChat(abre, { ia = 'claude', ias = {}, tema = 'grafite', conversas = [conversa('a', 'Desfazer commit')] } = {}) {
  const j = await abre([term(1, 'claude')], { projetos, tema, chat: { conversas, ia, ias } });
  const c = {
    texto: (id, t) => j.js(`falso.chat.texto(${JSON.stringify(id)}, ${JSON.stringify(t)})`),
    fim: (id, fim = {}) => j.js(`falso.chat.fim(${JSON.stringify(id)}, ${JSON.stringify(fim)})`),
    atividade: (id, a) => j.js(`falso.chat.atividade(${JSON.stringify(id)}, ${JSON.stringify(a)})`),
    pedidos: async (nome) => (await j.pedidos()).chat.filter(([n]) => n === nome).map(([, ...args]) => args),
    escolhas: async () => (await j.pedidos()).chatIa.filter(([n]) => n === 'escolher').map(([, ia]) => ia),
    mensagens: () => j.js(`[...document.querySelectorAll('.ch-msg')].map((m) => m.querySelector('.ch-autor').textContent + ': ' + m.querySelector('.ch-balao, .md').textContent)`),
    pe: () => j.js(`[...document.querySelectorAll('.ch-ultima .ch-pe > *')].filter((e) => !e.hidden).map((e) => e.textContent)`),
    perdida: () => j.js(`(() => { const p = document.querySelector('.ch-ultima .ch-perdida'); return p && p.checkVisibility() ? p.textContent : null; })()`),
    responde: () => j.js(`(() => { const r = document.querySelector('.ch-responde'); return r.checkVisibility() ? r.textContent : null; })()`),
    rotulo: () => j.js(`document.querySelector('label[for="ch-campo"]').textContent`),
    aberta: () => j.js(`document.querySelector('.ch-abrir[aria-current]')?.closest('.ch-item').dataset.id ?? null`),
    fala: () => j.js(`document.querySelector('.ch > [role="status"]').textContent`),
    trocar: () => j.js(`[...document.querySelectorAll('.ch-trocar')].filter((b) => b.checkVisibility()).map((b) => b.closest('.ch-convite, .ch-linha-aviso').className + ': ' + b.textContent)`),
    noCampo: () => j.js(`document.activeElement.id === 'ch-campo'`),
    async perguntar(t) { await j.focar(CAMPO); await j.pagina.insertText(t); await esperar(40); await j.tecla('Enter'); },
    async abrir(id) { await j.clicar(`.ch-item[data-id="${id}"] .ch-abrir`); },
  };
  await j.clicar(CHAT);
  await j.ate(`document.querySelectorAll('.ch-item').length === ${conversas.length}`, 'histórico carregado');
  await j.ate(`document.querySelector('.ch-responde').textContent !== ''`, 'quem responde');
  return Object.assign(j, { c });
}

/** A opção de cada IA em Configurações: [marcada, desabilitada, texto da linha]. */
const opcoesIa = (j) => j.js(`['claude', 'codex'].map((ia) => { const r = document.getElementById('cf-ia-' + ia); return [r.checked, r.disabled, r.closest('label').textContent]; })`);
const conferida = (j) => j.ate(`document.querySelector('.cf-ia-estado')?.textContent === ''`, 'IAs conferidas');

/** Na página atual, o que não passa: texto com contraste abaixo de 4,5:1 ou menor que 12px. */
const ruins = (j, raiz) => j.js(`(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
  const cor = (c, sobre) => { g.clearRect(0, 0, 1, 1); if (sobre) { g.fillStyle = 'rgb(' + sobre.join() + ')'; g.fillRect(0, 0, 1, 1); } g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; };
  const fundo = (e) => { const pilha = []; for (let p = e; p; p = p.parentElement) pilha.unshift(getComputedStyle(p).backgroundColor); return pilha.reduce((s, c) => cor(c, s).slice(0, 3), [255, 255, 255]); };
  const lum = (c) => { const [r, v, b] = c.map((x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * v + .0722 * b; };
  const ruins = [];
  for (const e of document.querySelectorAll(${JSON.stringify(raiz)})) {
    if (!e.checkVisibility() || e.closest('.so-leitor, option') || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    const s = getComputedStyle(e), f = fundo(e), [a, b] = [lum(cor(s.color, f).slice(0, 3)), lum(f)].sort((x, y) => y - x), razao = (a + .05) / (b + .05);
    if (razao < 4.5 || parseFloat(s.fontSize) < 12) ruins.push(e.className + '|' + e.textContent.slice(0, 20) + ' ' + razao.toFixed(2) + ' ' + s.fontSize);
  }
  return ruins;
})()`);
const pequenos = (j, seletor) => j.js(`[...document.querySelectorAll(${JSON.stringify(seletor)})].filter((e) => e.checkVisibility()).map((e) => [e.className || e.tagName, e.getBoundingClientRect()]).filter(([, b]) => b.width < 32 || b.height < 32).map(([n, b]) => n + ' ' + b.width + 'x' + b.height)`);

/** Grava a foto da janela em TELA_FOTOS (só quando pedida). */
async function foto(j, nome) {
  await j.assentar();
  writeFileSync(path.join(process.env.TELA_FOTOS, `${nome}.png`), (await j.pagina.capturePage()).toPNG());
}

const testes = {
  async 'IA do Chat: em Configurações, Claude Code de início; a que não está instalada fica desabilitada e diz por quê'(abre) {
    const { c, ...j } = await abrirChat(abre, { ias: { codex: 'ausente' } });
    assert.equal(await c.responde(), 'Responde: Claude');
    await ir(j, 'configuracoes');
    await conferida(j);
    assert.deepEqual(await opcoesIa(j), [[true, false, 'Claude Code'], [false, true, 'Codex(não instalado)']]);
    assert.equal(await j.js(`document.getElementById('cf-ia-codex').title`), 'O Chat usa o Codex, que não foi encontrado neste computador.');
    assert.match(await j.js(`document.getElementById('cf-ia-d').textContent`), /^O Codex responde de uma vez, no fim, e não pode ser parado no meio sem perder a resposta\. .*AGENTS\.md/);
    assert.deepEqual(await j.js(`[document.querySelector('.cf-ias').getAttribute('role'), document.querySelector('.cf-ias').getAttribute('aria-labelledby'), document.getElementById('cf-ia-t').textContent]`), ['radiogroup', 'cf-ia-t', 'IA do Chat']);
    await j.clicar('label:has(#cf-ia-codex)');
    assert.deepEqual([await c.escolhas(), (await opcoesIa(j))[1][0]], [[], false], 'desabilitada não se escolhe');
    assert.deepEqual(await pequenos(j, '.cf-ias label'), []);
  },

  async 'IA do Chat: escolher o Codex em Configurações, pelo mouse e pelo teclado, vale para a próxima pergunta do Chat'(abre) {
    const { c, ...j } = await abrirChat(abre);
    await ir(j, 'configuracoes');
    await conferida(j);
    await j.js(`document.getElementById('cf-ia-codex').scrollIntoView({ block: 'center' })`); // abaixo da dobra desde a opção do Codex
    await j.clicar('label:has(#cf-ia-codex)');
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent === 'O Chat agora responde com o Codex.')`, 'aviso da troca');
    assert.deepEqual([await c.escolhas(), await j.js(`document.getElementById('cf-ia-codex').checked`)], [['codex'], true]);
    // Setas trocam a escolha (o grupo de rádios do navegador), com o foco à vista.
    await j.tecla('Left');
    await j.ate(`document.getElementById('cf-ia-claude').checked`, 'Claude marcado pelo teclado');
    assert.deepEqual([await c.escolhas(), await j.js(`document.activeElement.id`), await j.js(`getComputedStyle(document.activeElement).outlineStyle !== 'none'`)], [['codex', 'claude'], 'cf-ia-claude', true]);
    await j.tecla('Right');
    await j.ate(`document.getElementById('cf-ia-codex').checked`, 'Codex de novo');
    await j.clicar(CHAT);
    await j.ate(`document.querySelector('.ch-responde').textContent === 'Responde: Codex'`, 'Chat com o Codex');
    assert.deepEqual([await c.rotulo(), await j.js(`document.querySelector('.ch-convite p').textContent`)],
      ['Pergunta para o Codex', 'O Codex responde e pesquisa na internet, mas não vê os seus arquivos.']);
    assert.ok((await j.js(`document.getElementById('ch-campo').getAttribute('aria-describedby')`)).split(' ').includes('ch-responde'));
  },

  async 'IA do Chat: o Codex escreve, pesquisa e responde com o nome dele; as respostas antigas continuam do Claude'(abre) {
    const { c, ...j } = await abrirChat(abre, { ia: 'codex' });
    await c.abrir('a');
    assert.deepEqual(await c.mensagens(), ['Você: como desfaço o último commit?', 'Claude: Use git reset --soft HEAD~1: o commit sai e as mudanças ficam.']);
    assert.equal(await c.responde(), 'Responde: Codex');
    await c.perguntar('e se eu já enviei?');
    assert.deepEqual([(await c.mensagens()).at(-1), await c.pe()], ['Codex: ', ['Codex está escrevendo…']]);
    await j.ate(`document.querySelector('.ch > [role="status"]').textContent === 'Codex está respondendo.'`, 'fala de quem responde');
    await c.atividade('a', { tipo: 'pesquisando', termo: 'git revert' });
    assert.deepEqual(await c.pe(), ['Pesquisando: git revert']);
    await c.fim('a', { texto: 'Use git revert HEAD e envie de novo.' });
    assert.deepEqual([(await c.mensagens()).at(-1), await c.pe()], ['Codex: Use git revert HEAD e envie de novo.', ['Copiar resposta']]);
    await j.ate(`document.querySelector('.ch > [role="status"]').textContent === 'Codex respondeu: Use git revert HEAD e envie de novo.'`, 'fala do fim');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.ch-claude')].map((m) => m.dataset.ia)`), ['claude', 'codex']);
  },

  async 'IA do Chat: trocar de IA no meio da conversa continua a mesma conversa, cada resposta com o seu nome'(abre) {
    const { c, ...j } = await abrirChat(abre, { ia: 'codex' });
    await c.abrir('a');
    await c.perguntar('e se eu já enviei?');
    await c.fim('a', { texto: 'Use git revert HEAD.' });
    await ir(j, 'configuracoes');
    await conferida(j);
    await j.js(`document.getElementById('cf-ia-claude').scrollIntoView({ block: 'center' })`); // abaixo da dobra desde a opção do Codex
    await j.clicar('label:has(#cf-ia-claude)');
    await j.ate(`document.getElementById('cf-ia-claude').checked`, 'Claude marcado');
    await j.clicar(CHAT);
    await j.ate(`document.querySelector('.ch-responde').textContent === 'Responde: Claude'`, 'Chat com o Claude');
    assert.equal(await c.aberta(), 'a', 'a mesma conversa continua aberta');
    await c.perguntar('e o revert apaga algo?');
    assert.deepEqual([(await c.mensagens()).at(-1), await c.pe()], ['Claude: ', ['Pensando…']]);
    await c.texto('a', 'Não: ');
    await c.fim('a', { texto: 'Não: ele cria um commit novo que desfaz o anterior.' });
    assert.deepEqual(await c.mensagens(), [
      'Você: como desfaço o último commit?', 'Claude: Use git reset --soft HEAD~1: o commit sai e as mudanças ficam.',
      'Você: e se eu já enviei?', 'Codex: Use git revert HEAD.',
      'Você: e o revert apaga algo?', 'Claude: Não: ele cria um commit novo que desfaz o anterior.',
    ]);
    assert.deepEqual(await c.pedidos('enviar'), [['a', 'e se eu já enviei?'], ['a', 'e o revert apaga algo?']]);
    await j.ate(`document.querySelector('.ch > [role="status"]').textContent.startsWith('Claude respondeu: ')`, 'fala do Claude');
  },

  async 'IA do Chat: parar o Codex perde a resposta, e a mensagem diz isso; "Tentar de novo" volta a esperar o Codex'(abre) {
    const { c, ...j } = await abrirChat(abre, { ia: 'codex', conversas: [] });
    await c.perguntar('resuma a história do git');
    await j.clicar('.ch-parar');
    await j.ate(`document.querySelector('.ch-ultima .ch-interrompida')?.checkVisibility()`, 'parada');
    assert.deepEqual([(await c.mensagens()).at(-1), await c.pe(), await c.perdida()],
      ['Codex: ', ['Resposta interrompida', 'Tentar de novo'], 'O Codex só entrega a resposta no fim, e ela se perdeu.']);
    await j.ate(`document.querySelector('.ch > [role="status"]').textContent === 'Resposta interrompida. O Codex só entrega a resposta no fim, e ela se perdeu.'`, 'fala da parada');
    assert.deepEqual(await ruins(j, '.ch-ultima *'), []);
    await j.clicar('.ch-ultima .ch-refazer');
    assert.deepEqual([(await c.mensagens()).at(-1), await c.pe(), await c.perdida()], ['Codex: ', ['Codex está escrevendo…'], null]);
    assert.deepEqual((await c.pedidos('tentarDeNovo')).length, 1);
  },

  async 'IA do Chat: o Claude parado não ganha o aviso do Codex'(abre) {
    const { c, ...j } = await abrirChat(abre, { conversas: [] });
    await c.perguntar('oi');
    await c.texto(await c.aberta(), 'Olá, tudo');
    await j.clicar('.ch-parar');
    await j.ate(`document.querySelector('.ch-ultima .ch-interrompida')?.checkVisibility()`, 'parada');
    assert.deepEqual([(await c.mensagens()).at(-1), await c.perdida(), await c.pe()], ['Claude: Olá, tudo', null, ['Resposta interrompida', 'Copiar resposta', 'Tentar de novo']]);
  },

  async 'IA do Chat: Codex escolhido e não instalado: o Chat diz o motivo e oferece o Claude Code, que libera o campo'(abre) {
    const { c, ...j } = await abrirChat(abre, { ia: 'codex', ias: { codex: 'ausente' } });
    assert.deepEqual([await j.js(`document.querySelector('.ch-convite p').textContent`), await c.trocar(), await j.js(`document.querySelector('${CAMPO}').disabled`)],
      ['O Chat usa o Codex, que não foi encontrado neste computador.', ['ch-convite: Usar o Claude Code'], true]);
    await c.abrir('a');
    assert.deepEqual(await c.trocar(), ['ch-linha-aviso: Usar o Claude Code']);
    assert.deepEqual(await pequenos(j, '.ch-trocar'), []);
    await j.clicar('.ch-linha-aviso .ch-trocar');
    await j.ate(`!document.querySelector('${CAMPO}').disabled`, 'campo liberado');
    assert.deepEqual([await c.escolhas(), await c.responde(), await c.trocar(), await c.noCampo()], [['claude'], 'Responde: Claude', [], true]);
    await j.ate(`document.querySelector('.ch > [role="status"]').textContent === 'Agora responde: Claude.'`, 'fala da troca');
    // Em Configurações, a escolhida agora é o Claude Code, e o Codex continua desabilitado.
    await ir(j, 'configuracoes');
    await conferida(j);
    assert.deepEqual(await opcoesIa(j), [[true, false, 'Claude Code'], [false, true, 'Codex(não instalado)']]);
  },

  async 'IA do Chat: sem nenhuma pronta, nada a oferecer; instalar e voltar ao app libera o Chat'(abre) {
    const { c, ...j } = await abrirChat(abre, { ia: 'codex', ias: { codex: 'ausente', claude: 'ausente' } });
    assert.deepEqual(await c.trocar(), []);
    await j.js(`falso.chat.ia('codex', 'pronta')`);
    await j.js(`window.dispatchEvent(new Event('focus'))`);
    await j.ate(`!document.querySelector('${CAMPO}').disabled`, 'campo liberado');
    assert.equal(await c.responde(), 'Responde: Codex');
  },

  async 'IA do Chat com dois projetos lado a lado: o Chat abre pelo menu e o Codex responde; voltar aos terminais traz os dois lados como estavam'(abre) {
    const dois = [projeto(1, 'exemplo'), projeto(2, 'outro')];
    const config = { 'projetos.ladoALado': true, 'projetos.lados': { ids: [1, 2], proporcao: 0.6, emUso: 1 } };
    const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 2 })], { projetos: dois, config, xterms: 2, chat: { conversas: [], ia: 'codex' } });
    const lados = () => j.js(`[...document.querySelectorAll('#principal > section.tt')].map((s) => s.querySelector('h1').textContent + (s.classList.contains('ld-em-uso') ? ' em uso' : ''))`);
    const larguras = () => j.js(`[...document.querySelectorAll('#principal > section.tt, .ld-divisoria')].map((e) => Math.round(e.getBoundingClientRect().width))`);
    const antes = [await lados(), await larguras()];
    assert.deepEqual(antes[0], ['Terminais de exemplo', 'Terminais de outro em uso']);
    await j.clicar(CHAT);
    await j.ate(`document.querySelector('.ch-responde')?.textContent === 'Responde: Codex'`, 'Chat aberto');
    // As telas dos dois projetos ficam montadas, guardadas: nenhuma à vista.
    assert.deepEqual([await j.js(`document.querySelectorAll('#principal > section.tt:not(.tt-guardada)').length`), await j.js(`document.activeElement.id`)], [0, 'ch-campo']);
    await j.pagina.insertText('oi'); await esperar(40); await j.tecla('Enter');
    const id = await j.js(`document.querySelector('.ch-abrir[aria-current]')?.closest('.ch-item').dataset.id ?? null`);
    await j.js(`falso.chat.fim(${JSON.stringify(id)}, { texto: 'Olá.' })`);
    const mensagens = () => j.js(`[...document.querySelectorAll('.ch-msg')].map((m) => m.querySelector('.ch-autor').textContent + ': ' + m.querySelector('.ch-balao, .md').textContent)`);
    assert.deepEqual(await mensagens(), ['Você: oi', 'Codex: Olá.']);
    await ir(j, 'terminais');
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 2`, 'os dois lados de volta');
    await j.assentar();
    assert.deepEqual([await lados(), await larguras()], antes);
    await j.clicar(CHAT);
    await j.ate(`document.querySelectorAll('.ch-msg').length === 2`, 'a conversa continua lá');
    assert.deepEqual(await mensagens(), ['Você: oi', 'Codex: Olá.']);
  },

  async 'IA do Chat: textos de 12px ou mais e contraste AA nos 13 temas, no Chat e em Configurações'(abre) {
    const { c, ...j } = await abrirChat(abre, { ia: 'codex' });
    await c.abrir('a');
    await c.perguntar('e se eu já enviei?');
    await j.clicar('.ch-parar');
    await j.ate(`document.querySelector('.ch-ultima .ch-perdida')?.checkVisibility()`, 'parada');
    await j.js(`falso.chat.ia('claude', 'antiga')`);
    await j.assentar();
    const medir = async (quando) => {
      assert.deepEqual(await ruins(j, '.ch *'), [], `Chat, ${quando}`);
      await ir(j, 'configuracoes');
      await conferida(j);
      assert.equal((await opcoesIa(j))[0][2], 'Claude Code(versão antiga)');
      assert.deepEqual(await ruins(j, '.cf-bloco:has(.cf-ias) *'), [], `Configurações, ${quando}`);
    };
    await medir('grafite');
    await ir(j, 'aparencia');
    const quantos = await j.js(`document.querySelectorAll('.ap-tema').length`);
    for (let i = 0; i < quantos; i++) {
      const cartao = `document.querySelectorAll('.ap-tema')[${i}]`;
      for (let k = 0; k < 2 && !(await j.js(`${cartao}.matches('.ap-ativo')`)); k++) { await j.js(`${cartao}.querySelector('.ap-acao').click()`); await esperar(80); } // baixa e depois aplica
      await j.clicar(CHAT); await esperar(60);
      await medir(`tema ${i + 1}`);
      await ir(j, 'aparencia');
    }
    assert.equal(quantos, 13);
  },
};

// As fotos pedidas para a revisão: cada cena em Grafite e Claro, 1280x800.
if (process.env.TELA_FOTOS) {
  testes['IA do Chat: fotos das cenas, em Grafite e Claro'] = async (abre) => {
    const temas = ['grafite', 'claro'];
    for (const [n, tema] of temas.entries()) {
      // Configurações com a escolha (Codex marcado).
      const a = await abrirChat(abre, { ia: 'codex', tema });
      await ir(a, 'configuracoes');
      await conferida(a);
      await a.js(`document.getElementById('cf-ia-t').scrollIntoView({ block: 'center' })`);
      await foto(a, `configuracoes-${tema}`);
      // Conversa com as duas IAs; depois o Codex escrevendo.
      await a.clicar(CHAT);
      await a.c.abrir('a');
      await a.c.perguntar('e se eu já enviei?');
      await a.c.fim('a', { texto: 'Se o commit já foi enviado, **não** use reset. Use:\n\n```\ngit revert HEAD\ngit push\n```\n\nO revert cria um commit novo que desfaz o anterior.' });
      await a.c.perguntar('e para desfazer dois commits?');
      await foto(a, `codex-escrevendo-${tema}`);
      await a.c.fim('a', { texto: 'Use `git revert HEAD~1..HEAD`: um commit de volta para cada um dos dois.' });
      await ir(a, 'configuracoes'); await conferida(a);
      await a.clicar('label:has(#cf-ia-claude)');
      await a.ate(`document.getElementById('cf-ia-claude').checked`, 'Claude marcado');
      await a.clicar(CHAT);
      await a.c.perguntar('e o histórico fica limpo?');
      await a.c.fim('a', { texto: 'Não: o revert deixa os dois commits e mais os de volta. Para um histórico limpo, só reescrevendo, o que não se faz em ramo compartilhado.' });
      await foto(a, `duas-ias-${tema}`);
      a.fechar();
      // Codex parado.
      const b = await abrirChat(abre, { ia: 'codex', tema });
      await b.c.abrir('a');
      await b.c.perguntar('resuma a história do git');
      await b.clicar('.ch-parar');
      await b.ate(`document.querySelector('.ch-ultima .ch-perdida')?.checkVisibility()`, 'parada');
      await b.focar(CAMPO);
      await foto(b, `codex-parado-${tema}`);
      b.fechar();
      // Codex escolhido e não instalado.
      const d = await abrirChat(abre, { ia: 'codex', ias: { codex: 'ausente' }, tema });
      await d.c.abrir('a');
      await foto(d, `codex-nao-instalado-${tema}`);
      // Depois de "Usar o Claude Code": em Configurações, o Codex desabilitado, com o porquê.
      await d.clicar('.ch-linha-aviso .ch-trocar');
      await d.ate(`!document.querySelector('${CAMPO}').disabled`, 'campo liberado');
      await ir(d, 'configuracoes');
      await conferida(d);
      await d.js(`document.getElementById('cf-ia-t').scrollIntoView({ block: 'center' })`);
      await foto(d, `configuracoes-codex-nao-instalado-${tema}`);
      if (n < temas.length - 1) d.fechar(); // a última, quem fecha é janela.cjs
    }
  };
}

module.exports = testes;
