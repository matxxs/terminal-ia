// Testes do que a tela faz quando não dá para ler os projetos ou os terminais (nunca dizer que não há nada) e da pasta que não
// responde com terminais guardados (disco ou rede fora: pergunta antes de apagar). Quem roda é janela.cjs. Nenhuma tecla de
// copiar, recortar ou colar.
const assert = require('node:assert/strict');
const { esperar, projeto, term, TODOS, UM } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro'), projeto(3, 'terceiro')];
const de = (projetoId) => (n, tipo, o = {}) => term(n, tipo, { projetoId, ...o });
const [p1, p2] = [de(1), de(2)];
/** exemplo com dois terminais; outro com três e duas conversas (uma pausada e uma rodando); terceiro sem nenhum. */
const todos = () => [p1(1, 'claude'), p1(2, 'codex'), p2(3, 'claude', { pausada: true }), p2(4, 'codex'), p2(5, 'claude', { temConversa: true })];

const PASTA = (id) => `#lateral [data-foco="projeto-${id}"]`;
const ABRIR = '[data-foco="pastas-abrir"]';
const SIM = '#modal-acoes .btn-primario';
const NAO = '#modal-acoes .btn:not(.btn-primario)';
const CARTAO = '.tt-vazio:not([hidden])';
const TENTAR = `${CARTAO} > .btn`;
const FALHA_LISTA = 'Não foi possível listar os terminais deste projeto.';
const SAIU = 'A pasta C:\\projetos\\outro não existe mais e foi removida dos recentes.';
const PERGUNTA = ['Pasta não encontrada', 'A pasta C:\\projetos\\outro não foi encontrada. Ela pode estar num disco ou numa unidade de rede que está desconectada.',
  'Se você a remover do app, 3 terminais e 2 conversas serão perdidos.'];
const SEM_CONFERIR = 'Não foi possível conferir os terminais desta pasta.';

function ls(j) {
  const l = {
    menu: () => j.js(`[...document.querySelectorAll('#lateral .nav-projeto .nav-rotulo')].map((s) => s.textContent)`),
    /** O número de terminais de cada pasta no menu. */
    contadores: () => j.js(`[...document.querySelectorAll('#lateral .nav-projeto .contador > [aria-hidden]')].map((s) => Number(s.textContent))`),
    /** O título do cartão na área sem terminais; null se ele não aparece. */
    cartao: () => j.js(`(() => { const c = ${UM(CARTAO)}; return c && c.checkVisibility() ? c.querySelector('h2').textContent : null; })()`),
    esperarCartao: (texto) => j.ate(`(() => { const c = ${UM(CARTAO)}; return !!c && c.checkVisibility() && c.querySelector('h2').textContent === ${JSON.stringify(texto)}; })()`, texto),
    /** O título e os parágrafos da pergunta aberta; null sem pergunta. */
    pergunta: () => j.js(`document.getElementById('modal-fundo').hidden ? null
      : [document.getElementById('modal-titulo').textContent, ...[...document.querySelectorAll('#modal-corpo p')].map((p) => p.textContent)]`),
    esperarPergunta: () => j.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta'),
    botoes: () => j.js(`[...document.querySelectorAll('#modal-acoes button')].map((b) => b.textContent)`),
    focoEm: () => j.js(`document.activeElement.dataset.foco ?? document.activeElement.textContent`),
    notaRecentes: () => j.js(`[...document.querySelectorAll('.bv-recentes ~ .bv-desc:not([hidden])')].map((p) => p.textContent)`),
    recentes: () => j.js(`[...document.querySelectorAll('.bv-recente-nome')].map((s) => s.textContent)`),
    /** O que foi pedido ao main que apaga alguma coisa. */
    apagou: async () => { const p = await j.pedidos(); return [p.remover, p.fechar]; },
    /** Recarrega a página com estas chamadas falhando desde a abertura. */
    async recarregarFalhando(...quais) {
      await j.js(`sessionStorage.setItem('falso.falhas', ${JSON.stringify(JSON.stringify(quais))})`);
      const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
      j.pagina.reload();
      await pronta;
    },
  };
  return l;
}

module.exports = {
  async 'listar falhou, terminais: a tela diz que não deu e oferece "Tentar de novo", que lê outra vez; o contador do menu fica'(abre) {
    const j = await abre(todos(), { projetos });
    const l = ls(j);
    assert.deepEqual(await l.contadores(), [2, 3, 0]);
    await j.falhar('listarTerminais');
    await j.clicar(PASTA(2));
    await l.esperarCartao('Não foi possível listar os terminais.');
    assert.deepEqual([await l.contadores(), await j.rodape(), await j.foco(), await j.avisos()],
      [[2, 3, 0], 'outro · ramo main', 'Tentar de novo', [FALHA_LISTA]]);
    assert.equal(await j.js(`${TODOS('.tt-vazio:not([hidden])')}.length`), 1, 'sem "Nenhum terminal neste projeto"');
    await j.foto('listar-falhou');
    // Ainda falhando: continua na mesma tela, e o aviso diz que não deu de novo.
    await j.tecla('Enter');
    await j.ate(`document.querySelectorAll('.aviso').length === 2`, 'o aviso da segunda vez');
    assert.deepEqual([await l.cartao(), await l.contadores(), await j.foco()], ['Não foi possível listar os terminais.', [2, 3, 0], 'Tentar de novo']);
    await j.falhar('listarTerminais', false);
    await j.clicar(TENTAR);
    await j.ate(`${TODOS('.xterm-screen')}.length === 3`, 'os terminais');
    await j.assentar();
    assert.deepEqual([await l.cartao(), await l.contadores(), (await j.abas()).length], [null, [2, 3, 0], 3]);
    assert.equal(await j.js(`!!document.activeElement.closest('.ct-corpo')`), true, 'o teclado vai para o terminal à vista');
    // Um projeto sem terminais continua com a tela de antes.
    await j.clicar(PASTA(3));
    await l.esperarCartao('Nenhum terminal neste projeto');
    assert.equal(await j.rodape(), 'terceiro · ramo main · Nenhum terminal');
  },

  async 'listar falhou, terminais: criar um terminal nessa tela lê a lista de novo e traz os outros'(abre) {
    const j = await abre(todos(), { projetos });
    const l = ls(j);
    await j.falhar('listarTerminais');
    await j.clicar(PASTA(2));
    await l.esperarCartao('Não foi possível listar os terminais.');
    await j.falhar('listarTerminais', false);
    await j.js(`${UM('[aria-label="Novo terminal"].btn-icone')}.click()`);
    await j.ate(`!!document.querySelector('.menu:popover-open')`, 'o menu');
    await j.js(`[...document.querySelectorAll('.menu:popover-open [role="menuitem"]')].find((e) => e.textContent.startsWith('Codex')).click()`);
    await j.ate(`${TODOS('.ab-aba')}.length === 4`, 'o novo e os três de antes');
    await j.assentar();
    assert.deepEqual([(await j.pedidos()).criar.length, await l.contadores(), await l.cartao()], [1, [2, 4, 0], null]);
    assert.equal(await j.js(`document.activeElement.closest('.ct-corpo')?.id ?? null`), 'ct-p2n6-corpo', 'o teclado fica no novo');
  },

  async 'listar falhou, abertura: sem os projetos o app abre e avisa; o Início não diz que não há recentes; abrir uma pasta traz as outras, sem mexer na ordem gravada'(abre) {
    const j = await abre(todos(), { projetos, lembrar: true, config: { 'pastas.ordem': [3, 1, 2] } });
    const l = ls(j);
    assert.deepEqual(await l.menu(), ['terceiro', 'exemplo', 'outro']);
    await l.recarregarFalhando('listarProjetos');
    await j.ate(`!!document.querySelector('.tt-sem-projeto')`, 'o app aberto, sem projeto');
    assert.deepEqual([await l.menu(), await j.avisos(), await j.js(`document.querySelectorAll('.falha-inicio').length`)], [[], ['Não foi possível ler os projetos.'], 0]);
    await j.clicar('[data-foco="nav-inicio"]');
    await j.ate(`document.querySelectorAll('.bv-desc').length > 0`, 'Início');
    await esperar(100);
    assert.deepEqual([await l.notaRecentes(), await l.recentes()], [['Não foi possível ler os projetos.'], []]);
    await j.foto('recentes-falhou');
    await j.falhar('listarProjetos', false);
    await j.js(`window.falso.escolherDepois(${JSON.stringify(projetos[1])})`);
    await j.clicar(ABRIR);
    await j.ate(`document.querySelectorAll('#lateral .nav-projeto').length === 3`, 'as três pastas no menu');
    const ordens = (await j.pedidos()).salvar.filter(([k]) => k === 'pastas.ordem');
    assert.deepEqual([await l.menu(), await l.contadores(), ordens], [['terceiro', 'exemplo', 'outro'], [0, 2, 3], []]);
    await j.clicar('[data-foco="nav-inicio"]');
    await j.ate(`document.querySelectorAll('.bv-recente').length === 3`, 'os recentes');
    assert.deepEqual(await l.notaRecentes(), []);
  },

  async 'listar falhou, abertura: sem os terminais o app abre no projeto, com "Tentar de novo"'(abre) {
    const j = await abre(todos(), { projetos });
    const l = ls(j);
    await l.recarregarFalhando('listarTerminais');
    await l.esperarCartao('Não foi possível listar os terminais.');
    assert.deepEqual([await l.menu(), await j.js(`document.querySelectorAll('.falha-inicio').length`)], [['exemplo', 'outro', 'terceiro'], 0]);
    await j.falhar('listarTerminais', false);
    await j.clicar(TENTAR);
    await j.ate(`${TODOS('.xterm-screen')}.length === 2`, 'os terminais');
    assert.equal((await l.contadores())[0], 2);
  },

  async 'listar falhou, remover do app: a pergunta diz que não deu para conferir e continua exigindo a confirmação; o contador fica'(abre) {
    const j = await abre(todos(), { projetos });
    const l = ls(j);
    const pedir = async () => { await j.clicar(PASTA(2), 'right'); await j.tecla('Down'); await j.tecla('Enter'); await l.esperarPergunta(); };
    await j.falhar('listarTerminais');
    // Abrir uma pasta reconta todas: sem resposta, cada número fica como estava.
    await j.js(`window.falso.escolherDepois(${JSON.stringify(projetos[0])})`);
    await j.clicar(ABRIR);
    await esperar(200);
    assert.deepEqual(await l.contadores(), [2, 3, 0]);
    await pedir();
    assert.deepEqual([await l.pergunta(), await j.foco()],
      [['Remover "outro" do Terminal IA?', 'A pasta e os arquivos dela continuam no seu computador.', SEM_CONFERIR], 'Cancelar']);
    await j.tecla('Enter');
    assert.deepEqual([await l.pergunta(), await l.apagou(), await l.menu()], [null, [[], []], ['exemplo', 'outro', 'terceiro']]);
    await pedir();
    await j.clicar(SIM);
    await j.ate(`!document.querySelector('${PASTA(2)}')`, 'outro saiu');
    assert.deepEqual([await l.apagou(), await l.contadores()], [[[2], []], [2, 0]]);
  },

  async 'pasta que não responde, menu: com terminais guardados pergunta antes; "Manter", com o foco, e Esc não mudam nada; "Remover do app" tira'(abre) {
    const j = await abre(todos(), { projetos });
    const l = ls(j);
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\outro')`);
    for (const tecla of ['Enter', 'Escape']) {
      await j.clicar(PASTA(2));
      await l.esperarPergunta();
      assert.deepEqual([await l.pergunta(), await l.botoes(), await j.foco()], [PERGUNTA, ['Manter', 'Remover do app'], 'Manter']);
      await j.foto('pasta-nao-encontrada');
      await j.tecla(tecla);
      assert.deepEqual([await l.pergunta(), await l.apagou(), await l.menu(), await l.contadores(), await l.focoEm(), await j.avisos()],
        [null, [[], []], ['exemplo', 'outro', 'terceiro'], [2, 3, 0], 'projeto-2', []], tecla);
      assert.equal(await j.js(`${UM('.tt-rodape p')}.textContent`), 'exemplo', 'a tela aberta fica');
    }
    // Sem poder conferir, também pergunta.
    await j.falhar('listarTerminais');
    await j.clicar(PASTA(2));
    await l.esperarPergunta();
    assert.deepEqual(await l.pergunta(), [...PERGUNTA.slice(0, 2), `${SEM_CONFERIR} Se você a remover do app, os terminais e as conversas dela serão perdidos.`]);
    await j.clicar(NAO);
    assert.deepEqual([await l.apagou(), await l.menu()], [[[], []], ['exemplo', 'outro', 'terceiro']]);
    await j.falhar('listarTerminais', false);
    await j.clicar(PASTA(2));
    await l.esperarPergunta();
    await j.clicarRemoverDoApp();
    await j.ate(`!document.querySelector('${PASTA(2)}')`, 'outro saiu');
    assert.deepEqual([await l.apagou(), await l.menu(), await j.avisos()], [[[2], []], ['exemplo', 'terceiro'], [SAIU]]);
    // Sem nenhum terminal, sai na hora, com o aviso.
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\terceiro')`);
    await j.clicar(PASTA(3));
    await j.ate(`!document.querySelector('${PASTA(3)}')`, 'terceiro saiu');
    assert.deepEqual([await l.pergunta(), (await j.pedidos()).remover, await j.avisos()], [null, [2, 3], [SAIU, SAIU.replace('outro', 'terceiro')]]);
  },

  async 'pasta que não responde, recentes do Início: a mesma pergunta; "Manter" deixa o recente na lista, com o foco nele'(abre) {
    const j = await abre(todos(), { projetos });
    const l = ls(j);
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\outro')`);
    await j.clicar('[data-foco="nav-inicio"]');
    await j.ate(`document.querySelectorAll('.bv-recente').length === 3`, 'os recentes');
    const OUTRO = '.bv-recentes > li:nth-child(2) > .bv-recente';
    await j.js(`document.querySelector('${OUTRO}').scrollIntoView({ block: 'center' })`);
    await j.clicar(OUTRO);
    await l.esperarPergunta();
    assert.deepEqual([await l.pergunta(), await j.foco()], [PERGUNTA, 'Manter']);
    await j.tecla('Enter');
    await esperar(100);
    assert.deepEqual([await l.apagou(), await l.recentes(), await l.menu(), await j.foco()],
      [[[], []], ['exemplo', 'outro', 'terceiro'], ['exemplo', 'outro', 'terceiro'], 'outro, C:\\projetos\\outro']);
    await j.tecla('Enter');
    await l.esperarPergunta();
    await j.clicarRemoverDoApp();
    await j.ate(`document.querySelectorAll('.bv-recente').length === 2`, 'outro saiu dos recentes');
    assert.deepEqual([await l.apagou(), await l.menu(), await j.foco(), await j.avisos()], [[[2], []], ['exemplo', 'terceiro'], 'Escolher pasta…', [SAIU]]);
  },

  // Com a lista rolada até o fim, o "Remover do app" da pergunta abre bem embaixo do mouse que acabou de clicar no recente.
  async 'pasta que não responde, clique duplo num recente: o segundo clique cai em "Remover do app", não remove nem leva o foco; um clique simples e o Enter nele removem'(abre) {
    const cinco = ['exemplo', 'outro', 'terceiro', 'quarto', 'quinto'].map((nome, i) => projeto(i + 1, nome));
    const nomes = cinco.map((p) => p.nome);
    const remover = { 'clique simples': (j) => j.clicarRemoverDoApp(), Enter: async (j) => { await j.focar(SIM); await j.tecla('Enter'); } };
    for (const [largura, altura, como] of [[1264, 761, 'clique simples'], [900, 600, 'Enter']]) {
      const caso = `${largura}x${altura}, ${como}`;
      const j = await abre(cinco.map((p) => term(p.id, 'claude', { projetoId: p.id, temConversa: true })), { projetos: cinco, largura, altura });
      const l = ls(j);
      for (const p of cinco) await j.js(`window.falso.sumir(${JSON.stringify(p.caminho)})`);
      await j.clicar('[data-foco="nav-inicio"]');
      await j.ate(`document.querySelectorAll('.bv-recente').length === 5`, 'os recentes');
      const rolar = () => j.js(`document.getElementById('principal').scrollTo(0, 1e6)`);
      // onde o "Remover do app" aparece, e o recente que fica nesse lugar com a lista no fim
      await rolar();
      await j.clicar('.bv-recentes > li:last-child > .bv-recente');
      await l.esperarPergunta();
      const p = await j.meio(SIM);
      await j.tecla('Escape');
      await rolar(); await j.assentar();
      const nome = await j.js(`document.elementFromPoint(${p.x}, ${p.y})?.closest('.bv-recente')?.querySelector('.bv-recente-nome').textContent ?? null`);
      assert.ok(nomes.includes(nome), `${caso}: o mouse está num recente: ${nome}`);
      j.apertar(p, 1); await esperar(120);
      assert.equal(await j.js(`document.elementFromPoint(${p.x}, ${p.y})?.closest('${SIM}')?.textContent ?? null`), 'Remover do app', `${caso}: o segundo clique cai no botão`);
      j.apertar(p, 2); await esperar(200);
      const pergunta = async () => (await l.pergunta())?.slice(0, 2);
      assert.deepEqual([await l.apagou(), await pergunta(), await l.menu(), await l.contadores()],
        [[[], []], ['Pasta não encontrada', PERGUNTA[1].replace('outro', nome)], nomes, [1, 1, 1, 1, 1]], caso);
      // o foco continua em quem o tinha: o Enter de quem não leu mantém a pasta
      assert.equal(await j.foco(), 'Manter', `${caso}: o foco depois do clique duplo`);
      await j.tecla('Enter');
      assert.deepEqual([await l.apagou(), await l.pergunta(), await l.recentes(), await l.menu()], [[[], []], null, nomes, nomes], `${caso}: Enter mantém`);
      j.apertar(p, 1);
      await l.esperarPergunta();
      await remover[como](j);
      await j.ate(`document.querySelectorAll('.bv-recente').length === 4`, `${caso}: saiu dos recentes`);
      assert.deepEqual([await l.apagou(), await l.pergunta(), await l.menu()], [[[nomes.indexOf(nome) + 1], []], null, nomes.filter((n) => n !== nome)], caso);
      j.fechar();
    }
  },

  // A unidade demora a responder, e o segundo clique vem separado (para o Chromium, um clique simples) quando a pergunta aparece.
  async 'pasta que não responde, clique lento: o clique que cai em "Remover do app" quando a pergunta aparece não remove; meio segundo depois, remove; teclado e "Manter" valem na hora'(abre) {
    const j = await abre(todos(), { projetos, demoras: { adicionar: 600 } });
    const l = ls(j);
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\outro')`);
    // quando a pergunta apareceu, e quando o botão do mouse desceu (o relógio dos eventos é o mesmo)
    await j.js(`(() => {
      const fundo = document.getElementById('modal-fundo');
      new MutationObserver(() => { if (!fundo.hidden) window.__abriu = performance.now(); }).observe(fundo, { attributes: true, attributeFilter: ['hidden'] });
      window.addEventListener('mousedown', (e) => { window.__desceu = e.timeStamp; }, true);
    })()`);
    /** Aperta `seletor` assim que a pergunta aparece; numa máquina ocupada, o aperto pode chegar tarde: aí pergunta de novo. */
    const cedo = async (seletor, apertar) => {
      for (let vez = 0; vez < 6; vez++) {
        j.apertar(await j.meio(PASTA(2)));
        await l.esperarPergunta();
        await apertar(await j.meio(seletor));
        await esperar(60);
        if (await j.js('window.__desceu - window.__abriu < 450')) return;
        if (await l.pergunta()) await j.tecla('Escape');
        assert.deepEqual(await l.apagou(), [[], []], 'o aperto chegou tarde, e já removeu');
      }
      assert.fail('máquina ocupada demais: nenhum aperto chegou nos primeiros 450 ms');
    };
    const intacta = async (oQue) => {
      await esperar(150);
      assert.deepEqual([await l.apagou(), await l.pergunta(), await j.foco(), await l.menu()], [[[], []], PERGUNTA, 'Manter', ['exemplo', 'outro', 'terceiro']], oQue);
    };
    await cedo(SIM, (p) => { j.apertar(p); });
    await intacta('o clique lento');
    await j.tecla('Escape');
    // desceu cedo e subiu tarde: ainda é o clique de quem não leu
    await cedo(SIM, async (p) => {
      j.pagina.sendInputEvent({ type: 'mouseMove', ...p });
      j.pagina.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 });
      await esperar(600);
      j.pagina.sendInputEvent({ type: 'mouseUp', ...p, button: 'left', clickCount: 1 });
    });
    await intacta('o aperto longo');
    await j.tecla('Escape');
    // "Manter" com o mouse vale na hora
    await cedo(NAO, (p) => { j.apertar(p); });
    await j.ate(`document.getElementById('modal-fundo').hidden`, 'manteve');
    assert.deepEqual([await l.apagou(), await l.menu()], [[[], []], ['exemplo', 'outro', 'terceiro']]);
    // mesmo apertado antes de a pergunta aparecer, com a página ocupada: a espera é só do "Remover do app"
    const manter = await (async () => {
      await j.clicar(PASTA(2)); await l.esperarPergunta();
      const p = await j.meio(NAO);
      await j.tecla('Escape');
      return p;
    })();
    await j.demorar('travarAoListar', 600);
    let antes = false;
    for (let vez = 0; vez < 6 && !antes; vez++) {
      j.apertar(await j.meio(PASTA(2)));
      await esperar(900); // 600 da unidade, e a página já travada
      j.apertar(manter);
      await esperar(600);
      antes = await j.js('window.__abriu - window.__desceu > 50');
      if (!antes && await l.pergunta()) await j.tecla('Escape');
    }
    assert.ok(antes, 'máquina ocupada demais: nenhum aperto chegou com a página travada');
    assert.deepEqual([await l.pergunta(), await l.apagou()], [null, [[], []]], '"Manter" apertado antes de a pergunta aparecer');
    await j.demorar('travarAoListar', 0);
    // passado o meio segundo, o mesmo botão remove
    await j.clicar(PASTA(2));
    await l.esperarPergunta();
    await j.clicarRemoverDoApp();
    await j.ate(`!document.querySelector('${PASTA(2)}')`, 'outro saiu');
    // e o teclado, na hora
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\exemplo')`);
    await j.clicar(PASTA(1));
    await l.esperarPergunta();
    await j.focar(SIM); await j.tecla('Enter');
    await j.ate(`!document.querySelector('${PASTA(1)}')`, 'exemplo saiu');
    assert.deepEqual(await l.apagou(), [[2, 1], []]);
  },

  async '"Abrir pasta…" do menu com clique duplo abre um seletor só; fechado, abre de novo'(abre) {
    const j = await abre(todos(), { projetos });
    await j.demorar('escolher', 500);
    j.apertar(await j.meio(ABRIR), 1); j.apertar(await j.meio(ABRIR), 2);
    await esperar(150);
    assert.equal((await j.pedidos()).escolher, 1);
    await esperar(600); // cancelado
    await j.clicar(ABRIR);
    assert.equal((await j.pedidos()).escolher, 2);
  },

  async 'terminal que não carrega: o texto manda fechar o projeto no "⋯" e abrir de novo, e isso resolve'(abre) {
    const j = await abre(todos(), { projetos });
    // A montagem do xterm começa lendo a fonte do tema: sem ela, falha.
    await j.js(`(() => { const ler = CSSStyleDeclaration.prototype.getPropertyValue; window.quebrar = true;
      CSSStyleDeclaration.prototype.getPropertyValue = function (n) { if (window.quebrar && n === '--fonte-mono') throw new Error('x'); return ler.call(this, n); }; })()`);
    await j.clicar(PASTA(2));
    await j.ate(`${TODOS('.ct-falha')}.length === 3`, 'a falha');
    assert.equal(await j.js(`${UM('.ct-falha')}.textContent`), 'Não foi possível carregar o terminal. Feche o projeto (no "⋯") e abra de novo.');
    await j.js('window.quebrar = false');
    await j.js(`${UM('.tt-projeto')}.click()`);
    await j.js(`[...document.querySelectorAll('.menu:popover-open [role="menuitem"]')].find((e) => e.textContent === 'Fechar projeto').click()`);
    await j.ate(`document.querySelector('[data-foco="nav-inicio"]').getAttribute('aria-current') === 'page'`, 'Início');
    await j.clicar(PASTA(2));
    await j.ate(`${TODOS('.xterm-screen')}.length === 3 && ${TODOS('.ct-falha')}.length === 0`, 'os terminais de volta');
  },
};
