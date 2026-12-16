// Testes da tela "CLIs e modelos". Quem roda é janela.cjs. Nenhuma IA é aberta: as respostas são do preload-falso.cjs.
// Com TELA_FOTOS=<pasta>, um teste a mais grava as fotos.
const assert = require('node:assert/strict');
const { esperar, projeto, ruins, term, TODOS } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
const TRABALHO = 'aaaaaaaa-0000-4000-8000-000000000001';
const FAMILIA = 'aaaaaaaa-0000-4000-8000-000000000002';
const TESTE = 'aaaaaaaa-0000-4000-8000-000000000003';
const NO_CODEX = 'bbbbbbbb-0000-4000-8000-000000000001';
const conta = (id, nome, ia = 'claude', modelo = null) => ({ id, ia, nome, modelo });
const conectada = (email = null, plano = null, mesmaQue = null) => ({ conexao: 'conectada', email, plano, mesmaQue });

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

const CARTAO = (ia) => `.cl-cartao[data-ia="${ia}"]`;
const LINHA = (id) => `.cl-conta[data-conta="${id}"]`;
const LOGIN = (id) => `#cl-login-${id}`;
const RENOMEAR = (id) => `#cl-renomear-${id}`;
const MODELO = (id) => `#cl-modelo-${id}`;
const NAV = '[data-foco="nav-clis"]';

async function abrirTela(j) {
  await j.js(`document.querySelector('${NAV}').scrollIntoView({ block: 'nearest' })`);
  await j.clicar(NAV);
}
/** A leitura de todas as IAs acabou: nenhum "Atualizar" parado. */
const lido = (j) => j.ate(`document.querySelectorAll('.cl-cartao').length === 4 && !document.querySelector('.cl-alto .btn[aria-disabled="true"]')`, 'leitura das IAs');
const pronta = async (abre, opcoes = {}, terminais = [term(1, 'claude')]) => {
  const j = await abre(terminais, { projetos, ...opcoes });
  await abrirTela(j);
  await lido(j);
  return j;
};
const chamadas = async (j, nome) => (await j.pedidos()).contas.filter(([n]) => n === nome).map(([, ...a]) => a);
const texto = (j, seletor) => j.js(`document.querySelector(${JSON.stringify(seletor)})?.textContent ?? null`);
/** Uma linha de conta como se lê: nome, situação, quem, aviso e botões. */
const linha = (j, id) => j.js(`(() => { const l = document.querySelector('${LINHA(id)}'); const t = (s) => l.querySelector(s)?.textContent ?? null;
  return [t('.cl-nome'), t('.cl-situacao'), t('.cl-quem'), t('.cl-mesma'), [...l.querySelectorAll('.btn')].map((b) => b.textContent)]; })()`);
/** Nome com que o leitor de tela apresenta o elemento com o foco. */
const comFoco = (j) => j.js(`(() => { const e = document.activeElement; const por = e.getAttribute('aria-labelledby');
  return por ? por.split(' ').map((i) => document.getElementById(i).textContent).join(' ') : e.labels?.[0]?.textContent ?? e.getAttribute('aria-label') ?? e.textContent.trim(); })()`);
const modal = (j) => j.js(`document.getElementById('modal-fundo').hidden ? null : [document.getElementById('modal-titulo').textContent, ...[...document.querySelectorAll('#modal-corpo p')].map((p) => p.textContent)]`);
const escolher = (j, id, valor) => j.js(`(() => { const s = document.querySelector('${MODELO(id)}'); s.focus(); s.value = ${JSON.stringify(valor)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const opcoes = (j, id) => j.js(`[...document.querySelector('${MODELO(id)}').options].map((o) => o.textContent)`);
const digitar = async (j, t) => { for (const letra of t) await j.tecla(letra); };
/** Caixas de tudo o que está nos cartões, para ver se algo mudou de lugar ou de tamanho. */
const medidas = (j) => j.js(`[...document.querySelectorAll('.cl-cartao, .cl-conta, .cl-linha, .cl-acoes > *, .cl-rodape')].map((e) => { const b = e.getBoundingClientRect(); return [e.id || e.className, b.x, b.y, b.width, b.height]; })`);
const pequenos = (j) => j.js(`[...document.querySelectorAll('.cf :is(button, input, select)')].filter((e) => e.checkVisibility())
  .map((e) => { const b = e.getBoundingClientRect(); return [e.id || e.className, Math.round(b.width), Math.round(b.height)]; }).filter(([, l, a]) => l < 32 || a < 32)`);
/** O que passa da largura: a área, ou uma peça fora do cartão dela ou por cima da vizinha na mesma linha. */
const transborda = (j) => j.js(`(() => { const r = []; const p = document.getElementById('principal');
  if (p.scrollWidth > p.clientWidth) r.push('principal ' + p.scrollWidth + ' > ' + p.clientWidth);
  for (const c of document.querySelectorAll('.cl-cartao')) { const k = c.getBoundingClientRect();
    for (const e of c.querySelectorAll('*')) { const b = e.getBoundingClientRect(); if (b.width && (b.right > k.right + 0.5 || b.x < k.x - 0.5)) r.push(e.className + ' fora do cartão'); } }
  for (const l of document.querySelectorAll('.cl-linha')) { const f = [...l.children].map((e) => e.getBoundingClientRect()).filter((b) => b.width);
    f.forEach((a, i) => f.slice(i + 1).forEach((b) => { if (a.x < b.right - 0.5 && b.x < a.right - 0.5 && a.y < b.bottom - 0.5 && b.y < a.bottom - 0.5) r.push(l.className + ' sobrepõe'); })); }
  return r; })()`);

const testes = {
  async 'CLIs: abre pelo menu, sem "em breve"; um cartão por IA, com a versão, a situação, quem está conectado e o modelo'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, instaladas: ['claude', 'codex', 'gemini'], contas: { situacoes: { claude: conectada('ana@exemplo.com', 'max') }, versoes: { claude: '2.1.348', codex: '0.177.4' } } });
    assert.ok(!(await texto(j, NAV)).includes('breve'));
    await abrirTela(j);
    await lido(j);
    assert.equal(await texto(j, '#principal h1'), 'CLIs e modelos');
    assert.equal(await j.js(`document.querySelector('${NAV}').getAttribute('aria-current')`), 'page');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.cl-cartao')].map((c) => [c.querySelector('h2').textContent, c.querySelector('.cl-versao').textContent, c.querySelectorAll('.cl-conta').length, !!c.querySelector('[id^="cl-adicionar"]')])`), [
      ['Claude Code', 'Instalada · versão 2.1.348', 1, true], ['Codex', 'Instalada · versão 0.177.4', 1, true], ['Gemini', 'Instalada · versão 1.2.3', 0, false], ['OpenCode', 'Não instalada', 0, false],
    ]);
    assert.deepEqual(await linha(j, 'claude'), ['Principal', 'Conectada', 'ana@exemplo.com · Max', '', ['Sair', 'Renomear']]);
    assert.deepEqual(await linha(j, 'codex'), ['Principal', 'Falta entrar', null, null, ['Entrar', 'Renomear']]);
    assert.deepEqual([await opcoes(j, 'claude'), await opcoes(j, 'codex'), await opcoes(j, 'gemini')], [
      ['Padrão da IA', 'Opus', 'Sonnet', 'Haiku', 'Fable', 'Outro…'], ['Padrão da IA', 'gpt-5.1-codex', 'gpt-5.1', 'Outro…'], ['Padrão da IA', 'Outro…'],
    ]);
    // A IA que não está instalada não é aberta para nada; nenhum terminal nasce só por abrir a tela.
    assert.deepEqual([(await chamadas(j, 'versao')).flat(), (await chamadas(j, 'situacao')).flat(), (await chamadas(j, 'modelos')).flat()], [['claude', 'codex', 'gemini'], ['claude', 'codex'], ['claude', 'codex']]);
    assert.deepEqual((await j.pedidos()).criar, []);
    // Nenhum botão desligado nem promessa do que ainda não existe.
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.cf button')].filter((b) => b.disabled || b.getAttribute('aria-disabled') === 'true' || /copiar|remover/i.test(b.textContent)).length`), 0);
  },

  async 'CLIs: com 4 contas e nomes longos, a 1280 e na janela mínima: nada passa da largura, se sobrepõe ou some, e o botão de adicionar dá lugar ao limite'(abre) {
    for (const [largura, altura] of [[1280, 800], [884, 561]]) {
      const j = await pronta(abre, { contas: CHEIO, largura, altura });
      await j.assentar();
      assert.deepEqual(await transborda(j), [], `${largura}`);
      assert.deepEqual(await pequenos(j), [], `${largura}`);
      assert.deepEqual(await j.js(`['claude', 'codex'].map((ia) => document.querySelector('.cl-cartao[data-ia="' + ia + '"] .cl-rodape').textContent)`), ['Cada IA pode ter até 4 contas.', 'Adicionar conta'], `${largura}`);
      // O nome e o e-mail cortados estão inteiros na dica; o aviso de conta repetida nunca é cortado.
      assert.deepEqual(await j.js(`(() => { const n = document.querySelector('${LINHA(TESTE)} .cl-nome'), q = document.querySelector('${LINHA(TRABALHO)} .cl-quem'); return [n.title === n.textContent, q.title === q.textContent, q.title.endsWith('· Team premium')]; })()`), [true, true, true]);
      assert.deepEqual(await linha(j, FAMILIA), ['Empresa de nome bem comprido W', 'Conectada', 'ana@exemplo.com.br · Max', 'Esta é a mesma conta da Principal.', ['Sair', 'Renomear']]);
      assert.deepEqual(await linha(j, TESTE), ['W'.repeat(30), 'Não deu para conferir', 'Use o botão Atualizar para tentar de novo.', '', ['Entrar', 'Renomear']]);
      assert.equal(await j.js(`(() => { const m = document.querySelector('${LINHA(FAMILIA)} .cl-mesma'); return m.scrollWidth <= m.clientWidth + 1 && m.checkVisibility(); })()`), true, `${largura}`);
      j.fechar();
    }
  },

  async 'CLIs: o cartão aparece na hora; a versão, a situação e os modelos chegam depois sem mudar nada de lugar'(abre) {
    const demoras = { versao: 900, situacao: 700, modelos: 800 };
    for (const largura of [1280, 884]) {
      const j = await abre([term(1, 'claude')], { projetos, contas: CHEIO, demoras, largura });
      await abrirTela(j);
      await j.ate(`document.querySelectorAll('.cl-conta').length === 6`, 'cartões');
      assert.deepEqual((await linha(j, 'claude')).slice(0, 3), ['Principal', 'Conferindo…', '']);
      assert.equal(await texto(j, `${CARTAO('claude')} .cl-versao`), 'Instalada');
      assert.equal(await j.js(`document.querySelector('${LOGIN('claude')}').checkVisibility({ visibilityProperty: true })`), false, 'Entrar ou Sair, só quando se sabe qual');
      const antes = await medidas(j);
      await lido(j);
      assert.equal((await linha(j, 'claude'))[1], 'Conectada');
      assert.deepEqual(await medidas(j), antes, `${largura}`);
      j.fechar();
    }
  },

  async 'CLIs: a resposta que chega com a tela fechada é descartada; "Atualizar" lê só a IA dele e fica parado enquanto lê'(abre) {
    const j = await pronta(abre, { contas: { situacoes: { claude: conectada('ana@exemplo.com') } } });
    const situacoes = async () => (await chamadas(j, 'situacao')).length;
    await j.demorar('situacao:claude', 900);
    await j.clicar('#cl-atualizar-claude');
    await j.ate(`document.querySelector('${LINHA('claude')} .cl-situacao').textContent === 'Conferindo…'`, 'lendo');
    assert.equal(await j.js(`document.querySelector('#cl-atualizar-claude').getAttribute('aria-disabled')`), 'true');
    const antes = await situacoes();
    await j.clicar('#cl-atualizar-claude'); // parado enquanto lê
    assert.equal(await situacoes(), antes);
    assert.equal(await texto(j, LOGIN('claude')), 'Sair', 'o botão fica como estava');
    // Sai e volta com a leitura a caminho, que traz a situação de antes: vale a da tela nova.
    await j.clicar('[data-foco="nav-inicio"]');
    await j.js(`window.falso.conta('claude', { conexao: 'falta-entrar' })`);
    await j.demorar('situacao:claude', 0);
    await abrirTela(j); await lido(j);
    assert.equal((await linha(j, 'claude'))[1], 'Falta entrar');
    await esperar(1000);
    assert.equal((await linha(j, 'claude'))[1], 'Falta entrar', 'a resposta antiga não vale');
    assert.deepEqual(await j.avisos(), []);
    // Só a IA do botão é perguntada de novo.
    const contas = (await j.pedidos()).contas.length;
    await j.clicar('#cl-atualizar-codex'); await lido(j);
    assert.deepEqual((await j.pedidos()).contas.slice(contas), [['listar'], ['versao', 'codex'], ['situacao', 'codex'], ['modelos', 'codex']]);
  },

  async 'CLIs: do começo ao fim só com o teclado: adicionar, renomear, escolher o modelo e entrar; o foco nunca se perde'(abre) {
    const j = await pronta(abre, { instaladas: ['claude'], contas: { situacoes: { claude: conectada('ana@exemplo.com') } } });
    await j.focar('#cl-atualizar-claude');
    const passos = [await comFoco(j)];
    for (let i = 0; i < 5; i++) { await j.tecla('Tab'); passos.push(await comFoco(j)); }
    assert.deepEqual(passos, ['Atualizar Claude Code', 'Modelo padrão Principal', 'Sair Principal', 'Renomear Principal', 'Adicionar conta Claude Code', 'Atualizar Codex']);
    await j.tecla('Tab', ['shift']);
    await j.tecla('Enter');
    assert.equal(await comFoco(j), 'Nome da nova conta');
    await j.tecla('Escape');
    assert.equal(await comFoco(j), 'Adicionar conta Claude Code', 'Esc desiste e devolve o foco');
    await j.tecla('Enter');
    await digitar(j, 'Casa');
    await j.tecla('Enter');
    await j.ate(`document.querySelectorAll('${CARTAO('claude')} .cl-conta').length === 2`, 'conta nova');
    assert.equal(await comFoco(j), 'Entrar Casa');
    const id = await j.js(`document.querySelectorAll('.cl-conta')[1].dataset.conta`);
    assert.deepEqual([await linha(j, id), await chamadas(j, 'criar')], [['Casa', 'Falta entrar', 'Use o botão Entrar para conectar esta conta.', '', ['Entrar', 'Renomear']], [[{ ia: 'claude', nome: 'Casa' }]]]);
    assert.equal((await chamadas(j, 'situacao')).flat().includes(id), false, 'a conta que acabou de nascer não precisa ser lida');
    await j.tecla('Tab'); await j.tecla('Enter');
    assert.deepEqual([await comFoco(j), await j.js('document.activeElement.value')], ['Nome da conta', 'Casa']);
    await digitar(j, 'Pessoal'); // o nome antigo vem selecionado
    await j.tecla('Enter');
    await j.ate(`document.querySelector('${LINHA(id)} .cl-nome')?.textContent === 'Pessoal'`, 'nome novo');
    assert.equal(await comFoco(j), 'Renomear Pessoal');
    for (let i = 0; i < 2; i++) await j.tecla('Tab', ['shift']);
    assert.equal(await comFoco(j), 'Modelo padrão Pessoal');
    await j.tecla('Down'); // "Opus"
    await j.ate(`window.falso.pedidos().contas.some(([n]) => n === 'modelo')`, 'modelo gravado');
    assert.deepEqual([await chamadas(j, 'modelo'), await comFoco(j)], [[[id, 'opus']], 'Modelo padrão Pessoal']);
    await j.tecla('Tab'); await j.tecla('Enter');
    assert.equal((await modal(j))[0], 'Entrar na conta "Pessoal"');
    await j.tecla('Escape');
    assert.deepEqual([await j.modal(), await comFoco(j), (await j.pedidos()).criar], [null, 'Entrar Pessoal', []]);
    await j.tecla('Enter'); await j.tecla('Tab');
    await j.focar('#modal-acoes .btn-primario'); await j.tecla('Enter');
    await j.ate(`${TODOS('.ab-aba')}.length === 2`, 'aba do login');
    await j.ate(`document.activeElement.closest('.ct-corpo') !== null`, 'foco no terminal do login');
    assert.deepEqual((await j.pedidos()).criar, [[1, 'claude', { entrar: id }]]);
  },

  async 'CLIs: adicionar e renomear com erro: a mensagem embaixo do campo, o que foi digitado fica, e Enter repetido não grava duas vezes'(abre) {
    const j = await pronta(abre, { contas: { extras: [conta(TRABALHO, 'Trabalho')], situacoes: { claude: conectada('ana@exemplo.com'), [TRABALHO]: conectada('ana@exemplo.com', null, 'Principal') } } });
    const campo = (id) => j.js(`(() => { const e = document.getElementById('${id}'); return e && [e.value, e.getAttribute('aria-invalid'), document.getElementById(id_erro(e))?.textContent ?? '', document.activeElement === e];
      function id_erro(x) { return x.getAttribute('aria-describedby') ?? ''; } })()`);
    await j.clicar('#cl-adicionar-claude');
    await j.tecla('Enter');
    assert.deepEqual(await campo('cl-nova-claude'), ['', 'true', 'Use um nome de 1 a 30 caracteres.', true]);
    assert.deepEqual(await chamadas(j, 'criar'), [], 'nem chega ao main');
    await digitar(j, 'trabalho');
    assert.deepEqual(await campo('cl-nova-claude'), ['trabalho', null, '', true], 'o erro some ao digitar');
    await j.tecla('Enter');
    await j.ate(`document.getElementById('cl-nova-claude').getAttribute('aria-invalid') === 'true'`, 'erro do main');
    assert.deepEqual(await campo('cl-nova-claude'), ['trabalho', 'true', 'Já existe uma conta com esse nome.', true]);
    await j.falhar('contas.criar');
    await j.tecla('2'); await j.tecla('Enter');
    await j.ate(`document.getElementById('cl-nova-claude').getAttribute('aria-invalid') === 'true'`, 'falha');
    assert.deepEqual((await campo('cl-nova-claude')).slice(0, 3), ['trabalho2', 'true', 'Falhou.']);
    await j.falhar('contas.criar', false);
    await j.clicar(`${CARTAO('claude')} .cl-rodape .btn:not(.btn-primario)`); // Cancelar
    assert.deepEqual([await texto(j, `${CARTAO('claude')} .cl-rodape`), await comFoco(j)], ['Adicionar conta', 'Adicionar conta Claude Code']);
    // Renomear: o campo toma o lugar do nome; longo demais, o motivo aparece; certo, muda aqui e no aviso das outras contas.
    await j.clicar(RENOMEAR('claude'));
    await j.js(`document.getElementById('cl-novo-nome-claude').value = 'a'.repeat(31)`);
    await j.tecla('Enter');
    assert.deepEqual(await campo('cl-novo-nome-claude'), ['a'.repeat(31), 'true', 'Use um nome de 1 a 30 caracteres.', true]);
    await j.assentar();
    assert.deepEqual(await transborda(j), []);
    await j.js(`(() => { const e = document.getElementById('cl-novo-nome-claude'); e.value = 'Minha conta'; })()`);
    await j.demorar('renomear', 400);
    await j.tecla('Enter'); await j.tecla('Enter');
    await j.ate(`document.querySelector('${LINHA('claude')} .cl-nome')?.textContent === 'Minha conta'`, 'nome novo');
    assert.deepEqual([await chamadas(j, 'renomear'), await comFoco(j)], [[['claude', 'Minha conta']], 'Renomear Minha conta']);
    assert.equal((await linha(j, TRABALHO))[3], 'Esta é a mesma conta da Minha conta.');
    assert.equal((await linha(j, 'claude'))[1], 'Conectada', 'a situação continua lá');
  },

  async 'CLIs: entrar: avisa do navegador, abre a aba do login no projeto aberto e, quando ela acaba, lê as contas de novo e descarta a leitura que estava a caminho'(abre) {
    const j = await pronta(abre, { contas: { extras: [conta(TRABALHO, 'Trabalho'), conta(FAMILIA, 'Família')] } }, [term(1, 'claude'), term(2, 'codex'), term(3, 'comum', { projetoId: 2 })]);
    await j.clicar(LOGIN(TRABALHO));
    assert.deepEqual(await modal(j), ['Entrar na conta "Trabalho"', 'O login abre numa aba de terminal do projeto aberto. Siga o que aparecer nela.',
      'O navegador pode entrar direto na conta que já está aberta nele. Para usar outra, saia dela no site ou copie o endereço para uma janela anônima.']);
    await j.falhar('criar');
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`document.querySelector('.aviso-erro') !== null`, 'aviso');
    assert.deepEqual([await j.avisos(), await texto(j, '#principal h1')], [['Pasta não encontrada.'], 'CLIs e modelos'], 'sem a aba, fica na tela');
    await j.falhar('criar', false);
    await j.clicar(LOGIN(TRABALHO)); await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`${TODOS('.ab-aba')}.length === 3`, 'aba do login');
    assert.deepEqual([await j.abas(), await j.vista()], [['Claude Code', 'Codex', 'Claude - Entrar · Trabalho'], 'p1n3'], 'no fim e à vista');
    assert.deepEqual((await j.pedidos()).criar, [[1, 'claude', { entrar: TRABALHO }], [1, 'claude', { entrar: TRABALHO }]]);
    // De volta à tela antes de o login acabar: quando a aba encerra, todas as contas do Claude são lidas, e só elas.
    await abrirTela(j); await lido(j);
    assert.equal((await linha(j, TRABALHO))[1], 'Falta entrar');
    await j.estado('t1', 'encerrado'); // outro terminal: nada
    await esperar(150);
    assert.equal((await chamadas(j, 'situacao')).length, 8, 'só as duas aberturas da tela');
    // O login acaba com uma leitura a caminho, que ainda traz "Falta entrar": ela chega depois da nova e é descartada.
    await j.demorar(`situacao:${TRABALHO}`, 900);
    await j.clicar('#cl-atualizar-claude');
    await j.ate(`document.querySelector('${LINHA(TRABALHO)} .cl-situacao').textContent === 'Conferindo…'`, 'lendo');
    await j.demorar(`situacao:${TRABALHO}`, 0);
    await j.js(`window.falso.conta('${TRABALHO}', { conexao: 'conectada', email: 'ana@empresa.com' })`);
    const antes = (await chamadas(j, 'situacao')).length;
    await j.estado('p1n3', 'encerrado');
    await j.ate(`document.querySelector('${LINHA(TRABALHO)} .cl-situacao').textContent === 'Conectada'`, 'situação nova');
    assert.deepEqual((await chamadas(j, 'situacao')).slice(antes).flat(), ['claude', TRABALHO, FAMILIA]);
    await esperar(1000);
    assert.deepEqual((await linha(j, TRABALHO)).slice(1, 3), ['Conectada', 'ana@empresa.com'], 'a leitura antiga não vale');
  },

  async 'CLIs: entrar com a tela de terminais nunca aberta põe a aba do login depois das que já existiam; trocar de projeto no meio não perde a aba'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 2 })], { projetos, lembrar: true });
    await j.js(`window.api.config.salvar('terminais.ativo', 't1')`);
    await j.js(`window.api.config.salvar('usuario.nome', '')`); // sem o nome, o app abre no Início, e a tela de terminais não chega a ser montada
    await j.pagina.reload(); await esperar(300);
    await j.ate(`document.querySelector('${NAV}') !== null`, 'recarregou');
    await abrirTela(j); await lido(j);
    assert.equal(await j.js(`document.querySelectorAll('.tt-barra').length`), 0, 'nenhuma tela de terminais');
    await j.demorar('listar', 400);
    await j.clicar(LOGIN('codex')); await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`${TODOS('.ab-aba')}.length === 2`, 'abas');
    assert.deepEqual([await j.abas(), await j.vista()], [['Claude Code', 'Entrar · Principal'], 'p1n2']);
    // A aba demora a abrir, e a pessoa vai para outra tela ou outro projeto: ela fica onde foi, e a aba espera no projeto dela.
    await j.demorar('listar', 0);
    for (const [destino, abas] of [['nav-inicio', 3], ['projeto-2', 4]]) {
      await j.demorar('criar', 0);
      await abrirTela(j); await lido(j);
      await j.demorar('criar', 1200);
      await j.clicar(LOGIN('claude')); await j.clicar('#modal-acoes .btn-primario');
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

  async 'CLIs: entrar sem projeto aberto avisa que é preciso abrir uma pasta antes, e não pergunta nem cria nada'(abre) {
    const j = await pronta(abre);
    await j.clicar('[data-foco="nav-terminais"]');
    await j.clicar('.tt-projeto');
    await j.js(`[...document.querySelectorAll('.menu:popover-open [role="menuitem"]')].find((i) => i.textContent.startsWith('Fechar projeto')).click()`);
    await j.ate(`document.querySelector('${NAV}') !== null && document.querySelectorAll('.tt-barra').length === 0`, 'sem projeto');
    await abrirTela(j); await lido(j);
    await j.clicar(LOGIN('claude'));
    assert.deepEqual([await j.modal(), await j.avisos(), (await j.pedidos()).criar], [null, ['Para entrar numa conta, primeiro abra uma pasta ou escolha um projeto na barra lateral.'], []]);
  },

  async 'CLIs: sair: a pergunta diz quantos terminais estão abertos na conta e, na Principal, que vale fora do app; a falha avisa e nada muda'(abre) {
    const j = await pronta(abre, { contas: { extras: [conta(TRABALHO, 'Trabalho')], situacoes: { claude: conectada('a@a.com'), [TRABALHO]: conectada('b@b.com'), codex: conectada() } } },
      [term(1, 'claude', { conta: TRABALHO }), term(2, 'claude', { conta: TRABALHO, projetoId: 2 }), term(3, 'claude', { conta: TRABALHO, estado: 'encerrado' }), term(4, 'claude'), term(5, 'comum')]);
    await j.clicar(LOGIN('claude'));
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    assert.deepEqual(await modal(j), ['Sair da conta "Principal"?', 'Isso vale também fora do app: o Claude Code deste computador sai desta conta.', 'Para usar esta conta de novo, será preciso entrar outra vez.', 'Há 1 terminal aberto nesta conta, que pode parar de responder.']);
    await j.tecla('Escape');
    assert.deepEqual([await chamadas(j, 'sair'), (await linha(j, 'claude'))[1]], [[], 'Conectada']);
    await j.falhar('contas.sair');
    await j.demorar('sair', 400);
    await j.clicar(LOGIN(TRABALHO));
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    assert.deepEqual((await modal(j)).slice(1), ['Para usar esta conta de novo, será preciso entrar outra vez.', 'Há 2 terminais abertos nesta conta, que podem parar de responder.'], 'nos dois projetos, sem o encerrado');
    await j.clicar('#modal-acoes .btn-primario');
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${LOGIN(TRABALHO)}'); return [b.textContent, b.getAttribute('aria-disabled'), document.activeElement === b]; })()`), ['Saindo…', 'true', true]);
    await j.clicar(LOGIN(TRABALHO)); // parado: não pergunta de novo
    assert.equal(await j.modal(), null);
    await j.ate(`document.querySelector('.aviso-erro') !== null`, 'falha');
    assert.deepEqual([await j.avisos(), (await linha(j, TRABALHO))[1], await texto(j, LOGIN(TRABALHO))], [['Falhou.'], 'Conectada', 'Sair']);
    await j.falhar('contas.sair', false);
    await j.demorar('situacao', 600);
    await j.clicar(LOGIN(TRABALHO));
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`document.querySelector('${LINHA(TRABALHO)} .cl-situacao').textContent === 'Conferindo…'`, 'lendo de novo');
    assert.equal(await texto(j, LOGIN(TRABALHO)), 'Saindo…', 'até a situação nova chegar, o botão não volta a "Sair"');
    await j.ate(`document.querySelector('${LINHA(TRABALHO)} .cl-situacao').textContent === 'Falta entrar'`, 'saiu');
    await lido(j);
    assert.deepEqual([await chamadas(j, 'sair'), await texto(j, LOGIN(TRABALHO)), (await linha(j, 'claude'))[1]], [[[TRABALHO], [TRABALHO]], 'Entrar', 'Conectada']);
    // Sem conseguir ler os terminais, a pergunta diz isso em vez de "nenhum".
    await j.falhar('listarTerminais');
    await j.clicar(LOGIN('codex'));
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    assert.equal((await modal(j)).at(-1), 'Não foi possível conferir se há terminais abertos nesta conta.');
  },

  async 'CLIs: modelo: grava na hora, o digitado é conferido e entra na lista; a falha volta ao que valia; sem a lista do Codex, sobram o padrão e Outro'(abre) {
    const j = await pronta(abre, { contas: { modelos: [], situacoes: { claude: conectada('a@a.com') } } });
    const valor = (id) => j.js(`(() => { const s = document.querySelector('${MODELO(id)}'); return s.options[s.selectedIndex].textContent; })()`);
    assert.deepEqual(await opcoes(j, 'codex'), ['Padrão da IA', 'Outro…']);
    await escolher(j, 'claude', 'sonnet');
    await j.ate(`document.querySelector('.aviso') !== null`, 'aviso');
    assert.deepEqual([await chamadas(j, 'modelo'), await valor('claude'), await j.avisos()], [[['claude', 'sonnet']], 'Sonnet', ['Modelo padrão: Sonnet. Vale para os próximos terminais.']]);
    await j.falhar('contas.modelo');
    await escolher(j, 'claude', '');
    await j.ate(`document.querySelector('.aviso-erro') !== null`, 'falha');
    assert.equal(await valor('claude'), 'Sonnet', 'a falha volta ao que valia');
    await j.falhar('contas.modelo', false);
    // Outro: confere, mostra o erro embaixo e guarda o que foi digitado.
    const OUTRO = '#cl-modelo-gemini-outro';
    await escolher(j, 'gemini', 'outro modelo');
    assert.equal(await comFoco(j), 'Nome do modelo');
    await digitar(j, 'gemini 3'); await j.tecla('Enter');
    assert.deepEqual(await j.js(`(() => { const e = document.querySelector('${OUTRO}'); return [e.value, document.getElementById(e.getAttribute('aria-describedby')).textContent]; })()`),
      ['gemini 3', 'Escreva o nome como a IA usa, sem espaço nem acento (ex.: gpt-5.1-codex).']);
    await j.tecla('Escape');
    assert.deepEqual([await valor('gemini'), await comFoco(j)], ['Padrão da IA', 'Modelo padrão Gemini'], 'Esc volta ao que valia');
    await escolher(j, 'gemini', 'outro modelo');
    await digitar(j, 'gemini-3-pro'); await j.tecla('Enter');
    await j.ate(`document.querySelector('${OUTRO}') === null`, 'gravou');
    assert.deepEqual([await valor('gemini'), await opcoes(j, 'gemini'), await comFoco(j), (await chamadas(j, 'modelo')).at(-1)], ['gemini-3-pro', ['Padrão da IA', 'gemini-3-pro', 'Outro…'], 'Modelo padrão Gemini', ['gemini', 'gemini-3-pro']]);
    // O campo aberto continua aberto, com o que foi digitado, quando a lista da IA chega.
    await j.demorar('modelos', 500);
    await j.clicar('#cl-atualizar-codex');
    await escolher(j, 'codex', 'outro modelo'); await digitar(j, 'gpt');
    await lido(j);
    assert.deepEqual([await valor('codex'), await j.js(`document.querySelector('#cl-modelo-codex-outro').value`)], ['Outro…', 'gpt']);
  },

  async 'CLIs: IA não instalada: as contas aparecem sem botões e nada é perguntado a ela; instalada depois, "Atualizar" traz os botões'(abre) {
    const j = await pronta(abre, { instaladas: ['codex'], contas: { extras: [conta(TRABALHO, 'Trabalho', 'claude', 'opus')] } });
    assert.equal(await texto(j, `${CARTAO('claude')} .cl-versao`), 'Não instalada');
    assert.deepEqual([await linha(j, 'claude'), await linha(j, TRABALHO)], [['Principal', '', 'Modelo padrão: Padrão da IA', null, []], ['Trabalho', '', 'Modelo padrão: Opus', null, []]]);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${CARTAO('claude')} :is(button, select, input)')].map((b) => b.textContent)`), ['Atualizar']);
    assert.deepEqual((await chamadas(j, 'situacao')).flat(), ['codex']);
    await j.js(`window.falso.instalar('claude', true)`);
    await j.clicar('#cl-atualizar-claude'); await lido(j);
    assert.deepEqual([await texto(j, `${CARTAO('claude')} .cl-versao`), (await linha(j, TRABALHO)).slice(0, 2), await comFoco(j)], ['Instalada · versão 1.2.3', ['Trabalho', 'Falta entrar'], 'Atualizar Claude Code']);
    await j.js(`window.falso.instalar('claude', false)`);
    await j.clicar('#cl-atualizar-claude'); await lido(j);
    assert.deepEqual([await texto(j, `${CARTAO('claude')} .cl-versao`), await j.js(`document.querySelectorAll('${CARTAO('claude')} .btn').length`)], ['Não instalada', 1]);
  },

  async 'CLIs: sem conseguir ler as contas, a tela diz e oferece tentar de novo; sem conseguir ler a situação, "Não deu para conferir"'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    await j.falhar('contas.listar');
    await abrirTela(j);
    await j.ate(`document.querySelector('.cl-falha') !== null`, 'falha');
    assert.deepEqual([await texto(j, '.cl-falha'), await j.js(`document.querySelector('.cl-falha').getAttribute('role')`)], ['Falhou.', 'alert']);
    await j.falhar('contas.listar', false); await j.falhar('contas.situacao'); await j.falhar('contas.versao'); await j.falhar('contas.modelos');
    await j.clicar('.cf .btn'); await lido(j);
    assert.deepEqual((await linha(j, 'claude')).slice(1, 3), ['Não deu para conferir', 'Use o botão Atualizar para tentar de novo.']);
    assert.equal(await texto(j, `${CARTAO('claude')} .cl-versao`), 'Instalada');
  },

  async 'CLIs: texto de 12px ou mais e contraste AA nos 13 temas, também com os campos abertos e com erro'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, instaladas: ['claude', 'codex', 'gemini'], contas: CHEIO });
    await j.configuracoes('tema');
    const quantos = await j.js(`document.querySelectorAll('.ap-tema').length`);
    const fundos = new Set();
    for (let i = 0; i < quantos; i++) {
      const cartao = `document.querySelectorAll('.ap-tema')[${i}]`;
      for (let k = 0; k < 2 && !(await j.js(`${cartao}.matches('.ap-ativo')`)); k++) { await j.js(`${cartao}.querySelector('.ap-acao').click()`); await esperar(80); } // baixa e depois aplica
      fundos.add(await j.js(`document.documentElement.style.cssText`));
      await abrirTela(j); await lido(j);
      await j.js(`(() => { document.querySelector('#cl-adicionar-codex').click(); document.querySelector('#cl-nova-codex').form.requestSubmit(); document.querySelector('${RENOMEAR('claude')}').click(); })()`);
      await j.ate(`document.querySelector('#cl-nova-codex-erro').textContent !== ''`, 'erro à vista');
      assert.deepEqual(await ruins(j, '.cf *'), [], `tema ${i + 1}`);
      await j.configuracoes('tema');
    }
    assert.deepEqual([quantos, fundos.size], [13, 13]);
  },
};

if (process.env.TELA_FOTOS) {
  testes['CLIs: fotos em Grafite e Claro, a 1280x800 e na janela mínima'] = async (abre) => {
    for (const [tema, largura, altura] of [['grafite', 1280, 1400], ['claro', 1280, 1400], ['grafite', 884, 561], ['claro', 884, 561]]) {
      const j = await pronta(abre, { tema, largura, altura, instaladas: ['claude', 'codex', 'gemini'], contas: CHEIO });
      await j.js(`document.activeElement.blur()`);
      await j.foto(`clis-${tema}-${largura}x${altura}`);
      await j.clicar(RENOMEAR(TRABALHO));
      await j.js(`(() => { const e = document.activeElement; e.value = ''; e.form.requestSubmit(); })()`);
      await j.js(`(() => { const s = document.querySelector('${MODELO('codex')}'); s.value = 'outro modelo'; s.dispatchEvent(new Event('change')); })()`);
      await j.js(`document.querySelector('#cl-adicionar-codex').click()`);
      await j.foto(`clis-campos-${tema}-${largura}x${altura}`);
      await j.js(`document.querySelector('${RENOMEAR(TRABALHO)}').scrollIntoView({ block: 'center' })`);
      await j.foto(`clis-renomear-${tema}-${largura}x${altura}`);
      await j.js(`document.querySelector('${LOGIN(TESTE)}').click()`);
      await j.foto(`clis-entrar-${tema}-${largura}x${altura}`);
      j.fechar();
    }
  };
}

module.exports = testes;
