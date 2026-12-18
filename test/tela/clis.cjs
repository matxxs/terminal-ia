// Testes da tela "CLIs e modelos", a do desenho da pessoa: um cartão por conta, "Gerenciar", "Como instalar" e "+ Adicionar conta". Quem
// roda é janela.cjs. Nenhuma IA é aberta: as respostas são do preload-falso.cjs. Com TELA_FOTOS=<pasta>, um teste a mais grava as fotos.
const assert = require('node:assert/strict');
const { esperar, projeto, ruins, term, TODOS } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
const TRABALHO = 'aaaaaaaa-0000-4000-8000-000000000001';
const FAMILIA = 'aaaaaaaa-0000-4000-8000-000000000002';
const TESTE = 'aaaaaaaa-0000-4000-8000-000000000003';
const NO_CODEX = 'bbbbbbbb-0000-4000-8000-000000000001';
const conta = (id, nome, ia = 'claude', modelo = null) => ({ id, ia, nome, modelo });
const conectada = (email = null, plano = null, mesmaQue = null) => ({ conexao: 'conectada', email, plano, mesmaQue });
const SEM_PROJETO = 'Para entrar numa conta, primeiro abra uma pasta ou escolha um projeto na barra lateral.';
const NAVEGADOR = 'O navegador pode entrar direto na conta que já está aberta nele. Para usar outra, saia dela no site ou copie o endereço para uma janela anônima.';

/** O Claude com quatro contas, de nomes curtos e longos, e o Codex com duas. */
const CHEIO = {
  extras: [conta(TRABALHO, 'Trabalho', 'claude', 'opus'), conta(FAMILIA, 'Empresa de nome bem comprido W'), conta(TESTE, 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWW'), conta(NO_CODEX, 'Pessoal', 'codex', 'gpt-5.1-codex')],
  situacoes: {
    claude: conectada('ana@exemplo.com.br', 'max'),
    [TRABALHO]: conectada('um.endereco.de.email.muito.comprido.mesmo@empresa-de-nome-longo.exemplo.com.br', 'team_premium'),
    [FAMILIA]: conectada('ana@exemplo.com.br', 'max', 'Principal'),
    [TESTE]: { conexao: 'desconhecida' },
    codex: conectada(),
  },
  versoes: { claude: '2.1.348', codex: '0.177.4' },
  escolhidos: { gemini: 'gemini-3-pro' },
};

const NAV = '[data-foco="nav-clis"]';
const CARTAO = (id) => `.cl-cartao[data-conta="${id}"]`;
const ACAO = (id) => `#cl-acao-${id}`;

async function abrirTela(j) {
  await j.js(`document.querySelector('${NAV}').scrollIntoView({ block: 'nearest' })`);
  await j.clicar(NAV);
}
/** A leitura acabou: "Atualizar" não está parado. */
const lida = (j) => j.ate(`document.querySelectorAll('.cl-cartao').length >= 4 && !document.querySelector('#cl-atualizar[aria-disabled="true"]')`, 'leitura das contas');
const pronta = async (abre, opcoes = {}, terminais = [term(1, 'claude')]) => {
  const j = await abre(terminais, { projetos, ...opcoes });
  await abrirTela(j);
  await lida(j);
  return j;
};
const chamadas = async (j, nome) => (await j.pedidos()).contas.filter(([n]) => n === nome).map(([, ...a]) => a);
const texto = (j, seletor) => j.js(`document.querySelector(${JSON.stringify(seletor)})?.textContent ?? null`);
const aberta = (j) => j.js(`!document.getElementById('modal-fundo').hidden`);
/** Um cartão como se lê: título, selo, caminho, quem está conectado, aviso de conta repetida e botão. */
const cartao = (j, id) => j.js(`(() => { const c = document.querySelector('${CARTAO(id)}'); const t = (s) => c.querySelector(s).textContent;
  return [t('.cl-titulo'), t('.cl-selo'), t('.cl-caminho'), t('.cl-quem'), t('.cl-mesma'), t('.cl-acao')]; })()`);
const titulos = (j) => j.js(`[...document.querySelectorAll('.cl-titulo')].map((t) => t.textContent)`);
/** A janela "Gerenciar" como se lê. `modelo` e `esforco`: [o escolhido, as opções]. */
const gerenciar = (j) => j.js(`(() => { if (document.getElementById('modal-fundo').hidden) return null; const q = (s) => document.querySelector('#modal ' + s);
  const sel = (s) => q(s) && [q(s).options[q(s).selectedIndex]?.textContent, [...q(s).options].map((o) => o.textContent)];
  const login = q('#cl-login');
  return { titulo: document.getElementById('modal-titulo').textContent, nome: q('#cl-nome')?.value ?? null, dados: [...document.querySelectorAll('#modal dd')].map((d) => d.textContent),
    login: login?.checkVisibility() ? [login.textContent, login.getAttribute('aria-disabled')] : null, aviso: !!q('.cl-aviso')?.checkVisibility(),
    modelo: sel('#cl-modelo'), esforco: sel('#cl-esforco'), status: q('.cl-status').textContent, erroNome: q('#cl-nome-erro')?.textContent ?? null }; })()`);
/** O título da janela aberta e os parágrafos dela. */
const janela = (j) => j.js(`document.getElementById('modal-fundo').hidden ? null : [document.getElementById('modal-titulo').textContent, ...[...document.querySelectorAll('#modal-corpo p')].map((p) => p.textContent)]`);
async function abrirGerenciar(j, id) {
  await j.js(`document.querySelector('${ACAO(id)}').scrollIntoView({ block: 'center' })`);
  await j.clicar(ACAO(id));
  await j.ate(`!document.getElementById('modal-fundo').hidden`, 'janela');
}
const escolher = (j, seletor, valor) => j.js(`(() => { const s = document.querySelector('${seletor}'); s.focus(); s.value = ${JSON.stringify(valor)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const status = (j, t) => j.ate(`document.querySelector('#modal .cl-status')?.textContent === ${JSON.stringify(t)}`, t);
const digitar = async (j, t) => { for (const letra of t) await j.tecla(letra); };
/** Nome com que o leitor de tela apresenta o elemento com o foco. */
const comFoco = (j) => j.js(`(() => { const e = document.activeElement; const por = e.getAttribute('aria-labelledby');
  return por ? por.split(' ').map((i) => document.getElementById(i).textContent).join(' ') : e.labels?.[0]?.textContent ?? e.getAttribute('aria-label') ?? e.textContent.trim(); })()`);
/** Caixas do que está nos cartões, para ver se algo mudou de lugar ou de tamanho. */
const medidas = (j) => j.js(`[...document.querySelectorAll('.cl-cartao, .cl-topo, .cl-caminho, .cl-quem, .cl-acao, #cl-adicionar')].map((e) => { const b = e.getBoundingClientRect(); return [e.className, b.x, b.y, b.width, b.height]; })`);
/** A caixa de marcar conta pelo rótulo, que também a marca. */
const pequenos = (j) => j.js(`[...document.querySelectorAll('.cf :is(button, input, select)')].filter((e) => e.checkVisibility())
  .map((e) => { const b = (e.type === 'checkbox' ? e.closest('label') : e).getBoundingClientRect(); return [e.id || e.className, Math.round(b.width), Math.round(b.height)]; }).filter(([, l, a]) => l < 32 || a < 32)`);
/** O que passa da largura: a área, ou uma peça fora do cartão dela ou por cima da vizinha no topo do cartão. */
const transborda = (j) => j.js(`(() => { const r = []; const p = document.getElementById('principal');
  if (p.scrollWidth > p.clientWidth) r.push('principal ' + p.scrollWidth + ' > ' + p.clientWidth);
  for (const c of document.querySelectorAll('.cl-cartao')) { const k = c.getBoundingClientRect();
    for (const e of c.querySelectorAll('*')) { if (e.parentElement.closest('.cl-titulo')) continue; /* cortado com reticências pelo título */ const b = e.getBoundingClientRect(); if (b.width && (b.right > k.right + 0.5 || b.x < k.x - 0.5)) r.push(e.className + ' fora do cartão'); }
    const [a, b] = [...c.querySelector('.cl-topo').children].map((e) => e.getBoundingClientRect()); if (a.right > b.x + 0.5) r.push('título por cima do selo'); }
  return r; })()`);
/** A caixa "Usar meus agentes…" da janela "Gerenciar", à vista. */
const CAIXA_CLAUDE_VISTA = `!!document.querySelector('#modal #cl-claude')?.checkVisibility()`;
/** A caixa da .claude como se lê: o texto, marcada, a ajuda e os avisos; null: não há caixa na janela. */
const caixaClaude = (j) => j.js(`(() => { const c = document.querySelector('#modal #cl-claude'); if (!c) return null;
  const avisos = [...document.querySelectorAll('#modal .cl-claude-aviso')].map((p) => (p.hasAttribute('data-erro') ? 'erro: ' : '') + p.textContent);
  return { texto: c.labels[0].textContent, marcada: c.checked, ajuda: document.getElementById(c.getAttribute('aria-describedby')).textContent, avisos }; })()`);
/** Quantos cartões cabem na primeira fileira. */
const porFileira = (j) => j.js(`(() => { const t = [...document.querySelectorAll('.cl-grade > *')].map((c) => Math.round(c.getBoundingClientRect().top)); return t.filter((x) => x === t[0]).length; })()`);

const testes = {
  async 'CLIs: abre pelo menu; um cartão por conta, como no desenho: a IA, o selo, o caminho, quem está conectado e o botão'(abre) {
    const j = await abre([term(1, 'claude')], {
      projetos, instaladas: ['claude', 'codex', 'gemini'],
      contas: { situacoes: { claude: conectada('ana@exemplo.com', 'max') }, caminhos: { claude: 'C:\\Users\\Ana\\.local\\bin\\claude.exe' } },
    });
    assert.ok(!(await texto(j, NAV)).includes('breve'));
    await abrirTela(j);
    await lida(j);
    assert.deepEqual([await texto(j, '#principal h1'), await texto(j, '#principal .tela-sub'), await texto(j, '.cl-secao-t')],
      ['CLIs e modelos', 'O app não inclui modelos: ele roda as CLIs instaladas no seu computador, com as suas contas.', 'CLIs e contas']);
    assert.equal(await j.js(`document.querySelector('${NAV}').getAttribute('aria-current')`), 'page');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.cl-grade > *')].map((c) => c.dataset.conta ?? c.textContent)`), ['claude', 'codex', 'gemini', 'opencode', '+ Adicionar conta']);
    assert.deepEqual(await cartao(j, 'claude'), ['Claude Code', 'Conectado', 'C:\\Users\\Ana\\.local\\bin\\claude.exe', 'ana@exemplo.com · plano Max', '', 'Gerenciar']);
    assert.deepEqual(await cartao(j, 'codex'), ['Codex', 'Falta entrar', 'C:\\codex.cmd', 'Use "Gerenciar" para entrar.', '', 'Gerenciar']);
    assert.deepEqual(await cartao(j, 'gemini'), ['Gemini CLI', 'Instalado', 'C:\\gemini.cmd', 'Usa a conta do próprio Gemini CLI', '', 'Gerenciar']);
    assert.deepEqual(await cartao(j, 'opencode'), ['OpenCode', 'Não instalado', 'Não encontrado no PATH', 'Instale para usar neste app', '', 'Como instalar']);
    // A IA que não está instalada não é aberta para nada; nenhum terminal nasce só por abrir a tela.
    assert.deepEqual([(await chamadas(j, 'versao')).flat(), (await chamadas(j, 'situacao')).flat(), (await chamadas(j, 'modelos')).flat()], [['claude', 'codex', 'gemini'], ['claude', 'codex'], ['claude', 'codex']]);
    assert.deepEqual((await j.pedidos()).criar, []);
    // Nenhum botão desligado nem promessa do que ainda não existe.
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.cf button')].filter((b) => b.disabled || b.getAttribute('aria-disabled') === 'true' || /copiar|remover/i.test(b.textContent)).length`), 0);
  },

  async 'CLIs: com 4 contas e nomes longos, a 1440, 1280 e na janela mínima: quatro por fileira como no desenho, e nada passa da largura, se sobrepõe ou some'(abre) {
    for (const [largura, altura, fileira] of [[1440, 900, 4], [1280, 800, 3], [884, 561, 2]]) {
      const j = await pronta(abre, { contas: CHEIO, largura, altura });
      await j.assentar();
      assert.equal(await porFileira(j), fileira, `${largura}`);
      assert.deepEqual(await transborda(j), [], `${largura}`);
      assert.deepEqual(await pequenos(j), [], `${largura}`);
      // O nome e o e-mail cortados estão inteiros na dica; o aviso de conta repetida nunca é cortado.
      assert.deepEqual(await j.js(`(() => { const t = document.querySelector('${CARTAO(TESTE)} .cl-titulo'), q = document.querySelector('${CARTAO(TRABALHO)} .cl-quem');
        return [t.title, q.title.endsWith(' · plano Team premium'), q.querySelector('.cl-fica').getBoundingClientRect().right <= q.getBoundingClientRect().right + 0.5]; })()`),
      [`Claude Code · ${'W'.repeat(30)}`, true, true], `${largura}`);
      assert.deepEqual(await cartao(j, FAMILIA), ['Claude Code · Empresa de nome bem comprido W', 'Conectado', 'C:\\claude.cmd', 'ana@exemplo.com.br · plano Max', 'Esta é a mesma conta da Principal.', 'Gerenciar']);
      assert.deepEqual((await cartao(j, TESTE)).slice(1, 4), ['Não deu para conferir', 'C:\\claude.cmd', 'Use "Atualizar" para tentar de novo.']);
      assert.equal(await j.js(`(() => { const m = document.querySelector('${CARTAO(FAMILIA)} .cl-mesma'); return m.scrollWidth <= m.clientWidth + 1 && m.checkVisibility(); })()`), true, `${largura}`);
      assert.deepEqual(await titulos(j), ['Claude Code · Principal', 'Claude Code · Trabalho', 'Claude Code · Empresa de nome bem comprido W', `Claude Code · ${'W'.repeat(30)}`, 'Codex · Principal', 'Codex · Pessoal', 'Gemini CLI', 'OpenCode']);
      j.fechar();
    }
  },

  async 'CLIs: "Usar no chat": uma conta por IA, só com duas ou mais; desmarcar volta à Principal, a Principal não fica sem marca e a falha volta ao que valia'(abre) {
    const caixas = (j) => j.js(`[...document.querySelectorAll('.cl-cartao')].map((c) => { const l = c.querySelector('.cl-chat'); return [c.dataset.conta, l.checkVisibility() ? l.querySelector('input').checked : null]; })`);
    const so = await pronta(abre);
    assert.deepEqual((await caixas(so)).map(([, v]) => v), [null, null, null, null], 'com uma conta só em cada IA, não há o que escolher');
    so.fechar();
    const j = await pronta(abre, { contas: { extras: [conta(TRABALHO, 'Trabalho'), conta(NO_CODEX, 'Pessoal', 'codex')], chat: { codex: NO_CODEX } } });
    assert.deepEqual(await caixas(j), [['claude', true], [TRABALHO, false], ['codex', false], [NO_CODEX, true], ['gemini', null], ['opencode', null]]);
    await j.js(`document.getElementById('cl-chat-${TRABALHO}').focus()`);
    assert.equal(await comFoco(j), 'Usar no chat Claude Code · Trabalho');
    await j.tecla(' ');
    await j.ate(`document.getElementById('cl-chat-${TRABALHO}').checked && !document.getElementById('cl-chat-claude').checked`, 'Trabalho marcada');
    assert.deepEqual(await chamadas(j, 'definirDoChat'), [['claude', TRABALHO]]);
    // A Principal marcada não desmarca: o Chat sempre usa uma conta.
    await j.clicar('#cl-chat-codex');
    await j.clicar('#cl-chat-codex');
    await j.ate(`document.querySelectorAll('.aviso').length > 0`, 'aviso');
    assert.deepEqual([(await caixas(j)).slice(2, 4), (await chamadas(j, 'definirDoChat')).slice(1), (await j.avisos()).at(-1)],
      [[['codex', true], [NO_CODEX, false]], [['codex', 'codex']], 'O Chat do Codex sempre usa uma conta. Para trocar, marque "Usar no chat" em outra.']);
    // Desmarcar a extra devolve o Chat à Principal.
    await j.clicar(`#cl-chat-${TRABALHO}`);
    await j.ate(`document.getElementById('cl-chat-claude').checked`, 'Principal de volta');
    assert.deepEqual((await chamadas(j, 'definirDoChat')).at(-1), ['claude', 'claude']);
    // Sem gravar, a caixa volta ao que vale e a falha é avisada.
    await j.falhar('contas.definirDoChat');
    await j.clicar(`#cl-chat-${NO_CODEX}`);
    await j.ate(`!document.getElementById('cl-chat-${NO_CODEX}').checked && document.getElementById('cl-chat-codex').checked`, 'volta');
    assert.equal((await j.avisos()).at(-1), 'Falhou.');
    // A escolha que gravou é a que a tela lê de novo.
    await j.falhar('contas.definirDoChat', false);
    await j.clicar(`#cl-chat-${NO_CODEX}`);
    await j.ate(`document.getElementById('cl-chat-${NO_CODEX}').checked`, 'Pessoal marcada');
    await j.clicar('#cl-atualizar'); await lida(j);
    assert.deepEqual(await caixas(j), [['claude', true], [TRABALHO, false], ['codex', false], [NO_CODEX, true], ['gemini', null], ['opencode', null]]);
  },

  async 'CLIs: "Usar meus agentes, skills e comandos da .claude": só no "Gerenciar" da conta extra do Claude; marcar grava e reabrir mostra marcada; a pasta própria e o atalho para outro lugar são avisados; a falha volta ao que valia'(abre) {
    const ORIGEM = 'C:\\Users\\Ana\\.claude';
    const j = await pronta(abre, { contas: { extras: [conta(TRABALHO, 'Trabalho'), conta(FAMILIA, 'Família'), conta(NO_CODEX, 'Pessoal', 'codex')], claude: { origem: ORIGEM, conflitos: { [TRABALHO]: ['agents'] }, outroLugar: { [TRABALHO]: ['skills'] } } } });
    // Na Principal (ela já usa a .claude) e no Codex, nem a caixa nem a leitura.
    for (const id of ['claude', 'codex', NO_CODEX, 'gemini']) {
      await abrirGerenciar(j, id);
      await esperar(150);
      assert.equal(await caixaClaude(j), null, id);
      await j.tecla('Escape');
    }
    assert.deepEqual(await chamadas(j, 'claudeDoUsuario'), []);
    // Na extra do Claude: desmarcada, com a pasta de verdade na ajuda.
    await abrirGerenciar(j, TRABALHO);
    await j.ate(CAIXA_CLAUDE_VISTA, 'caixa');
    const AJUDA = `Os terminais novos desta conta passam a ver as pastas agents, skills e commands de ${ORIGEM}. O login e as conversas continuam separados. `
      + 'O que esta conta mudar nessas pastas muda também na sua .claude.';
    assert.deepEqual(await caixaClaude(j), { texto: 'Usar meus agentes, skills e comandos da .claude', marcada: false, ajuda: AJUDA, avisos: [] });
    // Marcar grava na hora; a pasta agents que a conta já tinha é avisada, uma linha por pasta.
    await j.js(`document.querySelector('#cl-claude').focus()`);
    assert.equal(await comFoco(j), 'Usar meus agentes, skills e comandos da .claude');
    await j.tecla(' ');
    await status(j, 'Salvo. Vale para os próximos terminais.');
    assert.deepEqual([await chamadas(j, 'usarClaudeDoUsuario'), await caixaClaude(j)], [[[TRABALHO, true]], {
      texto: 'Usar meus agentes, skills e comandos da .claude', marcada: true, ajuda: AJUDA, avisos: ['A conta já tem a pasta agents própria; ela não foi trocada.'] }]);
    assert.deepEqual(await ruins(j, '#modal *'), []);
    // Reabrir mostra o que está gravado.
    await j.tecla('Escape');
    await abrirGerenciar(j, TRABALHO);
    await j.ate(CAIXA_CLAUDE_VISTA, 'caixa');
    assert.deepEqual([(await caixaClaude(j)).marcada, (await caixaClaude(j)).avisos], [true, []]);
    // Cada conta tem a sua: a outra extra continua desmarcada.
    await j.tecla('Escape');
    await abrirGerenciar(j, FAMILIA);
    await j.ate(CAIXA_CLAUDE_VISTA, 'caixa');
    assert.equal((await caixaClaude(j)).marcada, false);
    // Sem conseguir ligar, a caixa volta ao que está gravado e diz por quê, embaixo dela.
    await j.falhar('claude.ligar');
    await j.clicar('#cl-claude');
    await j.ate(`document.querySelector('#modal .cl-claude-aviso') !== null`, 'aviso da falha');
    assert.deepEqual([(await caixaClaude(j)).marcada, (await caixaClaude(j)).avisos], [false, ['erro: Não deu para ligar skills: o Windows não deixou criar o atalho.']]);
    assert.deepEqual(await ruins(j, '#modal *'), []);
    await j.falhar('claude.ligar', false);
    // Desmarcar grava; o aviso de antes some, e o atalho que aponta para outro lugar fica e é avisado.
    await j.tecla('Escape');
    await abrirGerenciar(j, TRABALHO);
    await j.ate(CAIXA_CLAUDE_VISTA, 'caixa');
    await j.clicar('#cl-claude');
    await status(j, 'Salvo. Vale para os próximos terminais.');
    assert.deepEqual([(await chamadas(j, 'usarClaudeDoUsuario')).at(-1), (await caixaClaude(j)).avisos], [[TRABALHO, false], ['A pasta skills aponta para outro lugar e não foi tirada.']]);
    assert.deepEqual(await ruins(j, '#modal *'), []);
    await j.tecla('Escape');
    await abrirGerenciar(j, TRABALHO);
    await j.ate(CAIXA_CLAUDE_VISTA, 'caixa');
    assert.equal((await caixaClaude(j)).marcada, false);
  },

  async 'CLIs: os cartões aparecem na hora, sem esperar a procura das IAs; o que chega depois não muda nada de lugar'(abre) {
    const demoras = { detectar: 800, versao: 900, situacao: 700, modelos: 800 };
    const contas = { ...CHEIO, situacoes: { ...CHEIO.situacoes, [FAMILIA]: conectada('outra@exemplo.com.br') } }; // o aviso de conta repetida ocupa uma linha a mais
    for (const largura of [1440, 884]) {
      const j = await abre([term(1, 'claude')], { projetos, contas, demoras, largura });
      await abrirTela(j);
      await j.ate(`document.querySelectorAll('.cl-cartao').length === 8`, 'cartões');
      assert.deepEqual(await cartao(j, 'claude'), ['Claude Code · Principal', 'Conferindo…', 'Procurando…', '', '', 'Gerenciar']);
      const antes = await medidas(j);
      await lida(j);
      assert.deepEqual((await cartao(j, 'claude')).slice(1, 4), ['Conectado', 'C:\\claude.cmd', 'ana@exemplo.com.br · plano Max']);
      assert.deepEqual(await medidas(j), antes, `${largura}`);
      j.fechar();
    }
  },

  async 'CLIs: com uma pasta do PATH sem responder, a IA achada aparece e das outras a tela diz que não deu para conferir, nunca "Não instalado"'(abre) {
    const j = await pronta(abre, { instaladas: ['claude'], emDuvida: ['codex', 'gemini', 'opencode'], contas: { extras: [conta(NO_CODEX, 'Pessoal', 'codex')] } });
    assert.equal((await cartao(j, 'claude'))[1], 'Falta entrar');
    for (const id of ['codex', NO_CODEX, 'gemini', 'opencode']) {
      assert.deepEqual((await cartao(j, id)).slice(1), ['Não deu para conferir', 'Uma pasta do PATH não respondeu', 'Use "Atualizar" para tentar de novo.', '', 'Gerenciar'], id);
    }
    assert.deepEqual((await chamadas(j, 'situacao')).flat(), ['claude']);
    await abrirGerenciar(j, NO_CODEX);
    const g = await gerenciar(j);
    assert.deepEqual([g.titulo, g.dados, g.login], ['Codex · Pessoal', ['Não deu para conferir', 'Não deu para conferir'], null]);
  },

  async 'CLIs: "Atualizar" lê tudo de novo e fica parado enquanto lê; a resposta que chega com a tela fechada, ou de uma leitura antiga, é descartada'(abre) {
    const j = await pronta(abre, { contas: { situacoes: { claude: conectada('ana@exemplo.com') } } });
    await j.demorar('situacao:claude', 900);
    await j.clicar('#cl-atualizar');
    await j.ate(`document.querySelector('${CARTAO('claude')} .cl-selo').textContent === 'Conferindo…'`, 'lendo');
    assert.equal(await j.js(`document.querySelector('#cl-atualizar').getAttribute('aria-disabled')`), 'true');
    const antes = (await j.pedidos()).contas.length;
    await j.clicar('#cl-atualizar'); // parado enquanto lê
    assert.equal((await j.pedidos()).contas.length, antes);
    // Sai e volta com a leitura a caminho, que traz a situação de antes: vale a da tela nova.
    await j.clicar('[data-foco="nav-inicio"]');
    await j.js(`window.falso.conta('claude', { conexao: 'falta-entrar' })`);
    await j.demorar('situacao:claude', 0);
    await abrirTela(j); await lida(j);
    assert.equal((await cartao(j, 'claude'))[1], 'Falta entrar');
    await esperar(1000);
    assert.equal((await cartao(j, 'claude'))[1], 'Falta entrar', 'a resposta antiga não vale');
    // Todas as contas, a do Chat e todas as IAs instaladas são lidas de novo, e o foco fica no botão.
    const n = (await j.pedidos()).contas.length;
    await j.clicar('#cl-atualizar'); await lida(j);
    assert.deepEqual((await j.pedidos()).contas.slice(n).map((c) => c.join(' ')).sort(),
      ['doChat', 'listar', 'modelos claude', 'modelos codex', 'situacao claude', 'situacao codex', 'versao claude', 'versao codex', 'versao gemini', 'versao opencode']);
    assert.deepEqual([await comFoco(j), await j.avisos()], ['Atualizar', []]);
  },

  async 'CLIs: "Gerenciar" só com o teclado: renomear com erro, modelo, esforço e "Outro…"; Esc fecha só o campo aberto, e o foco volta ao "Gerenciar"'(abre) {
    const j = await pronta(abre, { contas: { extras: [conta(TRABALHO, 'Trabalho')], situacoes: { claude: conectada('a@a.com') } } });
    await j.js(`document.querySelector('${ACAO(TRABALHO)}').focus()`);
    assert.equal(await comFoco(j), 'Gerenciar Claude Code · Trabalho');
    await j.tecla('Enter');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'janela');
    let g = await gerenciar(j);
    assert.deepEqual([g.titulo, g.nome, g.dados, g.login, g.aviso], ['Claude Code · Trabalho', 'Trabalho', ['1.2.3', 'Falta entrar'], ['Entrar', null], true]);
    assert.deepEqual([g.modelo, g.esforco], [['Padrão da IA', ['Padrão da IA', 'Opus', 'Sonnet', 'Haiku', 'Fable', 'Outro…']], ['Padrão da IA', ['Padrão da IA', 'Baixo', 'Médio', 'Alto', 'Muito alto', 'Máximo']]]);
    assert.equal(await comFoco(j), 'Nome');
    await j.ate(CAIXA_CLAUDE_VISTA, 'caixa da .claude');
    const passos = [];
    for (let i = 0; i < 6; i++) { await j.tecla('Tab'); passos.push(await comFoco(j)); }
    assert.deepEqual(passos, ['Salvar nome', 'Entrar', 'Modelo', 'Esforço', 'Usar meus agentes, skills e comandos da .claude', 'Fechar']);
    await j.tecla('Tab');
    assert.equal(await comFoco(j), 'Nome', 'o foco não sai da janela');
    // Nome vazio: o motivo embaixo; repetido, o do main; o que foi digitado fica.
    await j.js(`document.querySelector('#cl-nome').value = ''`);
    await j.tecla('Enter');
    assert.equal((await gerenciar(j)).erroNome, 'Use um nome de 1 a 30 caracteres.');
    await digitar(j, 'principal');
    assert.equal((await gerenciar(j)).erroNome, '', 'o erro some ao digitar');
    await j.tecla('Enter');
    await j.ate(`document.querySelector('#cl-nome-erro').textContent !== ''`, 'erro do main');
    assert.deepEqual([(await gerenciar(j)).erroNome, (await gerenciar(j)).nome, await j.js(`document.querySelector('#cl-nome').getAttribute('aria-invalid')`)], ['Já existe uma conta com esse nome.', 'principal', 'true']);
    await j.js(`document.querySelector('#cl-nome').value = 'Casa'`);
    await j.demorar('renomear', 300);
    await j.tecla('Enter'); await j.tecla('Enter');
    await status(j, 'Nome salvo.');
    assert.deepEqual([await chamadas(j, 'renomear'), (await gerenciar(j)).titulo, (await cartao(j, TRABALHO))[0]], [[[TRABALHO, 'principal'], [TRABALHO, 'Casa']], 'Claude Code · Casa', 'Claude Code · Casa']);
    // Modelo e esforço gravam na hora.
    await j.js(`document.querySelector('#cl-modelo').focus()`);
    await j.tecla('Down'); // "Opus"
    await status(j, 'Salvo. Vale para os próximos terminais.');
    await j.js(`document.querySelector('#modal .cl-status').textContent = ''`);
    await escolher(j, '#cl-esforco', 'max');
    await status(j, 'Salvo. Vale para os próximos terminais.');
    assert.deepEqual([await chamadas(j, 'modelo'), await chamadas(j, 'esforco')], [[[TRABALHO, 'opus']], [[TRABALHO, 'max']]]);
    // "Outro…": o digitado é conferido; Esc fecha só o campo; certo, entra na lista.
    await escolher(j, '#cl-modelo', 'outro modelo');
    assert.equal(await comFoco(j), 'Nome do modelo');
    await j.tecla('Escape');
    assert.deepEqual([await aberta(j), await comFoco(j), (await gerenciar(j)).modelo[0]], [true, 'Modelo', 'Opus']);
    await escolher(j, '#cl-modelo', 'outro modelo');
    await j.js(`document.querySelector('#cl-modelo-outro').value = 'meu modelo'`);
    await j.tecla('Enter');
    assert.equal(await texto(j, '#cl-modelo-outro-erro'), 'Escreva o nome como a IA usa, sem espaço nem acento (ex.: gpt-5.1-codex).');
    await j.js(`document.querySelector('#cl-modelo-outro').value = 'claude-opus-5-5'`);
    await j.tecla('Enter');
    await j.ate(`!document.querySelector('#cl-modelo-outro')`, 'campo fechado');
    g = await gerenciar(j);
    assert.deepEqual([g.modelo, g.esforco[0], await comFoco(j)], [['claude-opus-5-5', ['Padrão da IA', 'Opus', 'Sonnet', 'Haiku', 'Fable', 'claude-opus-5-5', 'Outro…']], 'Máximo', 'Modelo']);
    // Esc fecha a janela, e o foco volta ao "Gerenciar" da conta.
    await j.tecla('Escape');
    assert.deepEqual([await aberta(j), await comFoco(j)], [false, 'Gerenciar Claude Code · Casa']);
  },

  async 'CLIs: no Codex, o esforço segue o modelo; o nível que o modelo novo não aceita volta ao padrão e a janela diz isso; a falha volta ao que valia'(abre) {
    const modelos = [{ nome: 'gpt-5.1-codex', esforcos: ['low', 'medium', 'high', 'xhigh'] }, { nome: 'gpt-5.1-mini', esforcos: ['low', 'medium'] }];
    const j = await pronta(abre, { contas: { modelos } });
    await abrirGerenciar(j, 'codex');
    let g = await gerenciar(j);
    assert.deepEqual([g.modelo, g.esforco], [['Padrão da IA', ['Padrão da IA', 'gpt-5.1-codex', 'gpt-5.1-mini', 'Outro…']], ['Padrão da IA', ['Padrão da IA', 'Baixo', 'Médio', 'Alto']]]);
    await escolher(j, '#cl-modelo', 'gpt-5.1-codex');
    await status(j, 'Salvo. Vale para os próximos terminais.');
    assert.deepEqual((await gerenciar(j)).esforco[1], ['Padrão da IA', 'Baixo', 'Médio', 'Alto', 'Muito alto']);
    await j.js(`document.querySelector('#modal .cl-status').textContent = ''`);
    await escolher(j, '#cl-esforco', 'xhigh');
    await status(j, 'Salvo. Vale para os próximos terminais.');
    await escolher(j, '#cl-modelo', 'gpt-5.1-mini');
    await status(j, 'Salvo. O esforço "Muito alto" não vale para este modelo e voltou para "Padrão da IA".');
    assert.deepEqual((await gerenciar(j)).esforco, ['Padrão da IA', ['Padrão da IA', 'Baixo', 'Médio']]);
    await j.falhar('contas.modelo');
    await escolher(j, '#cl-modelo', 'gpt-5.1-codex');
    await status(j, 'Falhou.');
    assert.deepEqual([(await gerenciar(j)).modelo[0], await j.js(`document.querySelector('#modal .cl-status').hasAttribute('data-erro')`)], ['gpt-5.1-mini', true]);
    await j.tecla('Escape');
    // Sem a lista do Codex, sobram o padrão, o modelo que vale e "Outro…", e o esforço de quando não se sabe.
    await j.falhar('contas.modelos');
    await j.clicar('#cl-atualizar'); await lida(j);
    await abrirGerenciar(j, 'codex');
    g = await gerenciar(j);
    assert.deepEqual([g.modelo[1], g.esforco[1]], [['Padrão da IA', 'gpt-5.1-mini', 'Outro…'], ['Padrão da IA', 'Baixo', 'Médio', 'Alto']]);
    await j.tecla('Escape');
    // Gemini: só o modelo, digitado; sem nome, esforço nem Entrar.
    await abrirGerenciar(j, 'gemini');
    g = await gerenciar(j);
    assert.deepEqual([g.titulo, g.nome, g.dados, g.login, g.modelo, g.esforco], ['Gemini CLI', null, ['1.2.3', 'Instalado'], null, ['Padrão da IA', ['Padrão da IA', 'Outro…']], null]);
  },

  async 'CLIs: no Codex, descer com as setas pelo modelo grava só onde a escolha para: o esforço não se perde num modelo de passagem'(abre) {
    const modelos = [{ nome: 'gpt-5.1-codex', esforcos: ['low', 'medium', 'high', 'xhigh'] }, { nome: 'gpt-5.1-mini', esforcos: ['low', 'medium'] }, { nome: 'gpt-5.2', esforcos: ['low', 'medium', 'high', 'xhigh'] }];
    const j = await pronta(abre, { contas: { modelos } });
    await abrirGerenciar(j, 'codex');
    const limpar = () => j.js(`document.querySelector('#modal .cl-status').textContent = ''`);
    await escolher(j, '#cl-modelo', 'gpt-5.1-codex');
    await status(j, 'Salvo. Vale para os próximos terminais.');
    await limpar();
    await escolher(j, '#cl-esforco', 'xhigh');
    await status(j, 'Salvo. Vale para os próximos terminais.');
    await limpar();
    const antes = (await chamadas(j, 'modelo')).length;
    await j.js(`document.querySelector('#cl-modelo').focus()`);
    await j.tecla('Down'); await j.tecla('Down'); // passa pelo gpt-5.1-mini, que não aceita "Muito alto", e para no gpt-5.2
    await status(j, 'Salvo. Vale para os próximos terminais.');
    let g = await gerenciar(j);
    assert.deepEqual([(await chamadas(j, 'modelo')).slice(antes), g.modelo[0], g.esforco[0]], [[['codex', 'gpt-5.2']], 'gpt-5.2', 'Muito alto']);
    // Parada num modelo que não aceita, a escolha grava, e a janela diz que o esforço voltou ao padrão.
    await limpar();
    await j.tecla('Up');
    await status(j, 'Salvo. O esforço "Muito alto" não vale para este modelo e voltou para "Padrão da IA".');
    // Enter grava sem esperar: a seta logo depois começa outra escolha, e as duas gravam (esperando, a segunda tomaria o lugar da
    // primeira). Sair do campo também grava. Nenhum dos dois grava duas vezes.
    const gravados = (n) => j.ate(`window.falso.pedidos().contas.filter(([c]) => c === 'modelo').length === ${antes + n}`, `${n} gravados`);
    await j.tecla('Down'); await j.tecla('Enter'); await j.tecla('Up');
    await gravados(4);
    await j.tecla('Down'); await j.tecla('Tab');
    await gravados(5);
    g = await gerenciar(j);
    assert.deepEqual([(await chamadas(j, 'modelo')).slice(antes).map(([, m]) => m), g.modelo[0], g.esforco[0]],
      [['gpt-5.2', 'gpt-5.1-mini', 'gpt-5.2', 'gpt-5.1-mini', 'gpt-5.2'], 'gpt-5.2', 'Padrão da IA']);
    // "Outro…" com Enter logo depois das setas: o campo abre com o modelo de agora e espera a pessoa, sem enviar nada.
    await j.js(`document.querySelector('#cl-modelo').focus()`);
    await j.tecla('End'); await j.tecla('Enter');
    await j.ate(`document.querySelector('#cl-modelo-outro')`, 'campo aberto');
    await new Promise((r) => { setTimeout(r, 600); }); // mais que a espera das setas
    assert.deepEqual([await j.js(`[document.querySelector('#cl-modelo-outro')?.value, document.querySelector('#cl-modelo-outro-erro')?.textContent ?? '']`),
      await comFoco(j), (await chamadas(j, 'modelo')).length - antes], [['gpt-5.2', ''], 'Nome do modelo', 5]);
  },

  async 'CLIs: entrar: "Gerenciar" avisa do navegador; Entrar fecha a janela e abre a aba do login, sem aceitar outro pedido enquanto ela abre; quando ela acaba, as contas são lidas de novo'(abre) {
    const j = await pronta(abre, { contas: { extras: [conta(TRABALHO, 'Trabalho'), conta(FAMILIA, 'Família')] } }, [term(1, 'claude'), term(2, 'codex'), term(3, 'comum', { projetoId: 2 })]);
    await abrirGerenciar(j, TRABALHO);
    assert.deepEqual([(await gerenciar(j)).aviso, await texto(j, '#modal .cl-aviso')], [true, NAVEGADOR]);
    await j.falhar('criar');
    await j.clicar('#cl-login');
    await j.ate(`document.querySelector('.aviso-erro') !== null`, 'aviso');
    assert.deepEqual([await j.avisos(), await texto(j, '#principal h1'), await aberta(j), await comFoco(j)], [['Pasta não encontrada.'], 'CLIs e modelos', false, 'Gerenciar Claude Code · Trabalho'], 'sem a aba, fica na tela');
    await j.falhar('criar', false);
    await j.demorar('criar', 900);
    await abrirGerenciar(j, TRABALHO);
    await j.clicar('#cl-login');
    await abrirGerenciar(j, TRABALHO);
    assert.deepEqual((await gerenciar(j)).login, ['Abrindo…', 'true']);
    await j.clicar('#cl-login'); // parado
    await j.ate(`${TODOS('.ab-aba')}.length === 3`, 'aba do login');
    assert.deepEqual([await j.abas(), await j.vista(), await aberta(j)], [['Claude Code', 'Codex', 'Claude - Entrar · Trabalho'], 'p1n3', false], 'no fim, à vista, e a janela não fica por cima');
    assert.deepEqual((await j.pedidos()).criar, [[1, 'claude', { entrar: TRABALHO }], [1, 'claude', { entrar: TRABALHO }]]);
    // De volta à tela antes de o login acabar: quando a aba encerra, todas as contas do Claude são lidas, e só elas.
    await j.demorar('criar', 0);
    await abrirTela(j); await lida(j);
    const antes = (await chamadas(j, 'situacao')).length;
    await j.estado('t1', 'encerrado'); // outro terminal: nada
    await esperar(150);
    assert.equal((await chamadas(j, 'situacao')).length, antes);
    await j.js(`window.falso.conta('${TRABALHO}', { conexao: 'conectada', email: 'ana@empresa.com' })`);
    await j.estado('p1n3', 'encerrado');
    await j.ate(`document.querySelector('${CARTAO(TRABALHO)} .cl-selo').textContent === 'Conectado'`, 'situação nova');
    assert.deepEqual([(await chamadas(j, 'situacao')).slice(antes).flat(), (await cartao(j, TRABALHO))[3]], [['claude', TRABALHO, FAMILIA], 'ana@empresa.com']);
  },

  async 'CLIs: entrar com a tela de terminais nunca aberta põe a aba do login depois das que já existiam; trocar de projeto no meio não perde a aba'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 2 })], { projetos, lembrar: true });
    await j.js(`window.api.config.salvar('terminais.ativo', 't1')`);
    await j.js(`window.api.config.salvar('usuario.nome', '')`); // sem o nome, o app abre no Início, e a tela de terminais não chega a ser montada
    await j.pagina.reload(); await esperar(300);
    await j.ate(`document.querySelector('${NAV}') !== null`, 'recarregou');
    await abrirTela(j); await lida(j);
    assert.equal(await j.js(`document.querySelectorAll('.tt-barra').length`), 0, 'nenhuma tela de terminais');
    await j.demorar('listar', 400);
    await abrirGerenciar(j, 'codex'); await j.clicar('#cl-login');
    await j.ate(`${TODOS('.ab-aba')}.length === 2`, 'abas');
    assert.deepEqual([await j.abas(), await j.vista()], [['Claude Code', 'Entrar · Principal'], 'p1n2']);
    // A aba demora a abrir, e a pessoa vai para outra tela ou outro projeto: ela fica onde foi, e a aba espera no projeto dela.
    await j.demorar('listar', 0);
    for (const [destino, abas] of [['nav-inicio', 3], ['projeto-2', 4]]) {
      await j.demorar('criar', 0);
      await abrirTela(j); await lida(j);
      await j.demorar('criar', 1200);
      await abrirGerenciar(j, 'claude'); await j.clicar('#cl-login');
      await j.js(`document.querySelector('[data-foco="${destino}"]').click()`);
      const antes = await j.js(`document.querySelector('#lateral [aria-current="page"]')?.dataset.foco`);
      await esperar(1600);
      assert.equal((await j.pedidos()).criar.length, abas - 1, destino);
      assert.equal(await j.js(`document.querySelector('#lateral [aria-current="page"]')?.dataset.foco`), antes, `${destino}: ela fica onde foi`);
      if (destino === 'projeto-2') assert.deepEqual(await j.abas(), ['Codex']);
      await j.clicar('[data-foco="projeto-1"]');
      await j.ate(`${TODOS('.ab-aba')}.length === ${abas}`, `${destino}: a aba no projeto dela`);
    }
  },

  async 'CLIs: entrar sem projeto aberto: a janela diz que é preciso abrir uma pasta antes, fica aberta e não cria nada'(abre) {
    const j = await pronta(abre);
    await j.clicar('[data-foco="nav-terminais"]');
    await j.clicar('.tt-projeto');
    await j.js(`[...document.querySelectorAll('.menu:popover-open [role="menuitem"]')].find((i) => i.textContent.startsWith('Fechar projeto')).click()`);
    await j.ate(`document.querySelector('${NAV}') !== null && document.querySelectorAll('.tt-barra').length === 0`, 'sem projeto');
    await abrirTela(j); await lida(j);
    await abrirGerenciar(j, 'claude');
    await j.clicar('#cl-login');
    assert.deepEqual([(await gerenciar(j)).status, await aberta(j), (await j.pedidos()).criar], [SEM_PROJETO, true, []]);
  },

  async 'CLIs: sair: a pergunta diz quantos terminais estão abertos na conta e, na Principal, que vale fora do app; saindo ou não, a situação é lida de novo'(abre) {
    const j = await pronta(abre, { contas: { extras: [conta(TRABALHO, 'Trabalho')], situacoes: { claude: conectada('a@a.com'), [TRABALHO]: conectada('b@b.com'), codex: conectada() } } },
      [term(1, 'claude', { conta: TRABALHO }), term(2, 'claude', { conta: TRABALHO, projetoId: 2 }), term(3, 'claude', { conta: TRABALHO, estado: 'encerrado' }), term(4, 'claude'), term(5, 'comum')]);
    await abrirGerenciar(j, 'claude');
    assert.deepEqual([(await gerenciar(j)).login, (await gerenciar(j)).aviso], [['Sair', null], false]);
    await j.clicar('#cl-login');
    await j.ate(`document.getElementById('modal-titulo').textContent.startsWith('Sair')`, 'pergunta');
    assert.deepEqual(await janela(j), ['Sair da conta "Principal"?', 'Isso vale também fora do app: o Claude Code deste computador sai desta conta.', 'Para usar esta conta de novo, será preciso entrar outra vez.', 'Há 1 terminal aberto nesta conta, que pode parar de responder.']);
    await j.tecla('Escape');
    assert.deepEqual([await chamadas(j, 'sair'), (await cartao(j, 'claude'))[1], await comFoco(j)], [[], 'Conectado', 'Gerenciar Claude Code · Principal']);
    // A saída que falha avisa e lê a situação de novo: ela pode ter saído mesmo assim.
    await j.falhar('contas.sair');
    await j.demorar('sair', 500);
    await abrirGerenciar(j, TRABALHO);
    await j.clicar('#cl-login');
    await j.ate(`document.getElementById('modal-titulo').textContent.startsWith('Sair')`, 'pergunta');
    assert.equal((await janela(j)).at(-1), 'Há 2 terminais abertos nesta conta, que podem parar de responder.', 'nos dois projetos, sem o encerrado');
    const antes = (await chamadas(j, 'situacao')).length;
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`document.querySelector('${CARTAO(TRABALHO)} .cl-selo').textContent === 'Saindo…'`, 'saindo');
    assert.equal(await comFoco(j), 'Gerenciar Claude Code · Trabalho');
    await j.ate(`document.querySelector('.aviso-erro') !== null`, 'falha');
    await j.ate(`document.querySelector('${CARTAO(TRABALHO)} .cl-selo').textContent === 'Conectado'`, 'lida de novo');
    assert.deepEqual([await j.avisos(), (await chamadas(j, 'situacao')).slice(antes).flat()], [['Falhou.'], ['claude', TRABALHO]]);
    // Agora sai: o cartão mostra "Falta entrar", e a Principal continua conectada.
    await j.falhar('contas.sair', false);
    await abrirGerenciar(j, TRABALHO);
    await j.clicar('#cl-login');
    await j.ate(`document.getElementById('modal-titulo').textContent.startsWith('Sair')`, 'pergunta');
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`document.querySelector('${CARTAO(TRABALHO)} .cl-selo').textContent === 'Falta entrar'`, 'saiu');
    assert.deepEqual([await chamadas(j, 'sair'), (await cartao(j, 'claude'))[1]], [[[TRABALHO], [TRABALHO]], 'Conectado']);
    // Sem conseguir ler os terminais, a pergunta diz isso em vez de "nenhum".
    await j.falhar('listarTerminais');
    await abrirGerenciar(j, 'codex');
    await j.clicar('#cl-login');
    await j.ate(`document.getElementById('modal-titulo').textContent.startsWith('Sair')`, 'pergunta');
    assert.equal((await janela(j)).at(-1), 'Não foi possível conferir se há terminais abertos nesta conta.');
  },

  async 'CLIs: adicionar conta: pede a IA e o nome; o erro aparece embaixo e o digitado fica; Enter repetido não cria duas; a conta nova ganha cartão e foco'(abre) {
    const j = await pronta(abre, { contas: { extras: [conta(TRABALHO, 'Trabalho'), conta(FAMILIA, 'Família'), conta(TESTE, 'Teste')] } });
    await j.js(`document.querySelector('#cl-adicionar').focus()`);
    await j.tecla('Enter');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'janela');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('#modal .cl-ia-opcao')].map((l) => [l.textContent.trim(), l.querySelector('input').disabled, l.querySelector('input').checked])`),
      [['Claude Code (já tem 4 contas)', true, false], ['Codex', false, true]]);
    assert.equal(await comFoco(j), 'Nome');
    await j.tecla('Enter');
    assert.equal(await texto(j, '#cl-nova-erro'), 'Use um nome de 1 a 30 caracteres.');
    await digitar(j, 'principal');
    await j.tecla('Enter');
    await j.ate(`document.querySelector('#cl-nova-erro').textContent === 'Já existe uma conta com esse nome.'`, 'erro do main');
    assert.equal(await j.js(`document.querySelector('#cl-nova-nome').value`), 'principal');
    await j.js(`document.querySelector('#cl-nova-nome').value = 'Casa'`);
    await j.demorar('criar', 300);
    await j.tecla('Enter'); await j.tecla('Enter');
    await j.ate(`document.getElementById('modal-fundo').hidden`, 'janela fechada');
    assert.deepEqual(await chamadas(j, 'criar'), [[{ ia: 'codex', nome: 'principal' }], [{ ia: 'codex', nome: 'Casa' }]]);
    const id = await j.js(`document.querySelectorAll('.cl-cartao')[5].dataset.conta`);
    assert.deepEqual(await titulos(j), ['Claude Code · Principal', 'Claude Code · Trabalho', 'Claude Code · Família', 'Claude Code · Teste', 'Codex · Principal', 'Codex · Casa', 'Gemini CLI', 'OpenCode']);
    assert.deepEqual([await cartao(j, id), await comFoco(j), await j.avisos()],
      [['Codex · Casa', 'Falta entrar', 'C:\\codex.cmd', 'Use "Gerenciar" para entrar.', '', 'Gerenciar'], 'Gerenciar Codex · Casa', ['Conta "Casa" adicionada.']]);
    assert.equal((await chamadas(j, 'situacao')).flat().includes(id), false, 'a conta que acabou de nascer não precisa ser lida');
    // Com as duas IAs cheias, o cartão diz por quê e não abre nada.
    await j.js(`Promise.all(['A', 'B'].map((nome) => window.api.contas.criar({ ia: 'codex', nome })))`);
    await j.demorar('criar', 0);
    await j.clicar('#cl-atualizar'); await lida(j);
    assert.deepEqual([await j.js(`document.querySelector('#cl-adicionar').getAttribute('aria-disabled')`), await texto(j, '#cl-adicionar-motivo')],
      ['true', 'Claude Code: já tem 4 contas. Codex: já tem 4 contas.']);
    await j.clicar('#cl-adicionar');
    assert.equal(await aberta(j), false);
  },

  async 'CLIs: "Como instalar" mostra o comando oficial e a página; instalada depois, "Atualizar" troca o botão por "Gerenciar"'(abre) {
    const j = await pronta(abre, { instaladas: ['claude', 'codex', 'gemini'] });
    await abrirGerenciar(j, 'opencode');
    assert.deepEqual([await janela(j), await texto(j, '#cl-comando'), await j.js(`document.querySelector('#modal-corpo .btn').getAttribute('aria-label')`)], [[
      'Como instalar o OpenCode', 'Rode este comando no PowerShell, com o Node.js já instalado. Depois, volte aqui e use "Atualizar".', 'Página oficial: https://opencode.ai/docs/',
      'O app não instala nada: ele usa o programa que estiver no seu computador.',
    ], 'npm install -g opencode-ai', 'Copiar o comando']);
    await j.tecla('Escape');
    assert.equal(await comFoco(j), 'Como instalar OpenCode');
    await j.js(`window.falso.instalar('opencode', true)`);
    await j.clicar('#cl-atualizar'); await lida(j);
    assert.deepEqual(await cartao(j, 'opencode'), ['OpenCode', 'Instalado', 'C:\\opencode.cmd', 'Usa a conta do próprio OpenCode', '', 'Gerenciar']);
  },

  async 'CLIs: sem conseguir ler as contas, a tela diz e oferece tentar de novo; sem conseguir ler a situação e a versão, "Não deu para conferir"'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    await j.falhar('contas.listar');
    await abrirTela(j);
    await j.ate(`document.querySelector('.cl-falha [role="alert"]') !== null`, 'falha');
    assert.equal(await texto(j, '.cl-falha [role="alert"]'), 'Não deu para ler as contas.');
    await j.falhar('contas.listar', false); await j.falhar('contas.situacao'); await j.falhar('contas.versao'); await j.falhar('contas.modelos');
    await j.clicar('.cl-falha .btn'); await lida(j);
    assert.deepEqual([(await cartao(j, 'claude')).slice(1, 4), await texto(j, '.cl-falha')], [['Não deu para conferir', 'C:\\claude.cmd', 'Use "Atualizar" para tentar de novo.'], '']);
    await abrirGerenciar(j, 'claude');
    assert.deepEqual((await gerenciar(j)).dados, ['Não deu para conferir', 'Não deu para conferir']);
  },

  async 'CLIs: texto de 12px ou mais e contraste AA nos 13 temas, nos cartões e na janela "Gerenciar" com erro'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, instaladas: ['claude', 'codex', 'gemini'], contas: CHEIO });
    await j.configuracoes('tema');
    const quantos = await j.js(`document.querySelectorAll('.ap-tema').length`);
    const fundos = new Set();
    for (let i = 0; i < quantos; i++) {
      const tema = `document.querySelectorAll('.ap-tema')[${i}]`;
      for (let k = 0; k < 2 && !(await j.js(`${tema}.matches('.ap-ativo')`)); k++) { await j.js(`${tema}.querySelector('.ap-acao').click()`); await esperar(80); } // baixa e depois aplica
      fundos.add(await j.js(`document.documentElement.style.cssText`));
      await abrirTela(j); await lida(j);
      assert.deepEqual(await ruins(j, '.cf *'), [], `tema ${i + 1}`);
      await abrirGerenciar(j, TRABALHO);
      await j.js(`(() => { const e = document.querySelector('#cl-nome'); e.value = ''; e.form.requestSubmit(); })()`);
      await j.ate(`document.querySelector('#cl-nome-erro').textContent !== ''`, 'erro à vista');
      assert.deepEqual(await ruins(j, '#modal *'), [], `tema ${i + 1}, janela`);
      await j.tecla('Escape');
      await j.configuracoes('tema');
    }
    assert.deepEqual([quantos, fundos.size], [13, 13]);
  },
};

if (process.env.TELA_FOTOS) {
  // Como no desenho: três IAs conectadas ou instaladas e uma não instalada, com caminhos do Windows.
  const FOTO = {
    situacoes: { claude: conectada('ana@exemplo.com.br', 'max'), codex: conectada() },
    versoes: { claude: '2.1.348', codex: '0.177.4', gemini: '0.21.0' },
    caminhos: {
      claude: 'C:\\Users\\Ana\\.local\\bin\\claude.exe', codex: 'C:\\Users\\Ana\\AppData\\Local\\Programs\\codex\\codex.exe',
      gemini: 'C:\\Users\\Ana\\AppData\\Roaming\\npm\\gemini.cmd',
    },
  };
  const DUAS = { ...FOTO, extras: [conta(TRABALHO, 'Trabalho')], situacoes: { ...FOTO.situacoes, [TRABALHO]: conectada('ana@empresa.com.br', 'team') } };
  testes['CLIs: fotos da tela nova, como no desenho'] = async (abre) => {
    for (const [nome, opcoes, janelas] of [
      ['clis-grafite-1440', { largura: 1440, altura: 900, contas: FOTO }, true],
      ['clis-duas-contas-grafite-1440', { largura: 1440, altura: 900, contas: DUAS }, false],
      ['clis-claro-1280', { tema: 'claro', largura: 1280, altura: 900, contas: DUAS }, false],
      ['clis-grafite-minima', { largura: 884, altura: 561, contas: DUAS }, true],
    ]) {
      const j = await abre([term(1, 'claude')], { projetos, instaladas: ['claude', 'codex', 'gemini'], ...opcoes });
      await abrirTela(j);
      await lida(j);
      await j.js(`document.activeElement.blur()`);
      await j.foto(nome);
      if (janelas) {
        for (const [botao, foto] of [[ACAO('claude'), 'gerenciar'], [ACAO('opencode'), 'como-instalar'], ['#cl-adicionar', 'adicionar']]) {
          await j.js(`document.querySelector('${botao}').scrollIntoView({ block: 'center' })`);
          await j.clicar(botao);
          await j.foto(`${nome}-${foto}`);
          await j.tecla('Escape');
        }
      }
      j.fechar();
    }
  };
  // A caixa da .claude marcada, ao lado do que a janela já tinha: sem aviso e com o aviso da pasta própria. TELA_SO="CLIs: fotos do".
  testes['CLIs: fotos do "Gerenciar" da conta extra do Claude com a caixa da .claude marcada, em Grafite e em Claro'] = async (abre) => {
    for (const tema of ['grafite', 'claro']) {
      const contas = { ...DUAS, claude: { origem: 'C:\\Users\\Ana\\.claude', ligadas: [TRABALHO], conflitos: { [TRABALHO]: ['agents'] } } };
      const j = await abre([term(1, 'claude')], { projetos, instaladas: ['claude', 'codex', 'gemini'], tema, largura: 1280, altura: 900, contas });
      await abrirTela(j);
      await lida(j);
      await abrirGerenciar(j, TRABALHO);
      await j.ate(CAIXA_CLAUDE_VISTA, 'caixa');
      assert.equal((await caixaClaude(j)).marcada, true);
      await j.js(`document.activeElement.blur()`);
      await j.foto(`gerenciar-claude-marcada-${tema}`);
      // Desmarca e marca de novo, com a pasta agents própria da conta: o aviso aparece embaixo da caixa.
      await j.clicar('#cl-claude');
      await status(j, 'Salvo. Vale para os próximos terminais.');
      await j.js(`document.querySelector('#modal .cl-status').textContent = ''`);
      await j.clicar('#cl-claude');
      await status(j, 'Salvo. Vale para os próximos terminais.');
      assert.deepEqual((await caixaClaude(j)).avisos, ['A conta já tem a pasta agents própria; ela não foi trocada.']);
      assert.deepEqual(await ruins(j, '#modal *'), [], tema);
      await j.js(`document.activeElement.blur()`);
      await j.foto(`gerenciar-claude-marcada-com-aviso-${tema}`);
      j.fechar();
    }
  };
}

module.exports = testes;
