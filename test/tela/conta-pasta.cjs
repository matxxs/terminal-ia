// Testes da conta de cada pasta: o "+" e a tela sem terminais com uma opção por conta (a da pasta primeiro), o nome da conta na aba e a
// janela "Contas desta pasta", pelo "⋯" e pelo botão direito na pasta. Quem roda é janela.cjs; nenhuma IA é aberta. Com TELA_FOTOS=<pasta>,
// um teste a mais grava as fotos.
const assert = require('node:assert/strict');
const { aba, MAIS, PROJETO, projeto, term, TODOS } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
const TRABALHO = 'aaaaaaaa-0000-4000-8000-000000000001';
const PESSOAL = 'aaaaaaaa-0000-4000-8000-000000000002';
const conta = (id, nome, ia = 'claude') => ({ id, ia, nome });
/** O Claude com três contas, e a pasta "exemplo" na Trabalho. */
const TRES = { extras: [conta(TRABALHO, 'Trabalho'), conta(PESSOAL, 'Pessoal')], pastas: [{ projetoId: 1, ia: 'claude', conta: TRABALHO }] };
const ABAS = [term(1, 'claude', { conta: TRABALHO }), term(2, 'claude'), term(3, 'codex')];
const PASTA = (id) => `[data-foco="projeto-${id}"]`;
const CS = ['control', 'shift'];

/** A conta que cada aba mostra ao lado do nome; null: nenhuma. */
const contasDasAbas = (j) => j.js(`${TODOS('.ab-aba')}.map((a) => a.querySelector('.ab-conta:not([hidden])')?.textContent ?? null)`);
/** As opções da tela sem terminais, como o "+" as lê: o nome e a nota. */
const vazio = (j) => j.js(`[...document.querySelectorAll('.tt-vazio .op')].map((o) => [...o.querySelectorAll('.op-nome, .op-nota')].map((s) => s.textContent).filter(Boolean).join(', '))`);
/** Clica no item do menu aberto que tem este texto. */
const escolherNoMenu = (j, texto) => j.js(`[...document.querySelectorAll('.menu:popover-open .menu-item')].find((b) => b.textContent.startsWith(${JSON.stringify(texto)})).click()`);
/** A janela "Contas desta pasta" como se lê: título, uma linha por IA (rótulo, escolhida, opções) e o status. */
const janela = (j) => j.js(`(() => { if (document.getElementById('modal-fundo').hidden) return null;
  return { titulo: document.getElementById('modal-titulo').textContent,
    campos: [...document.querySelectorAll('#modal .cp-campo')].map((c) => { const s = c.querySelector('select');
      return [c.querySelector('label').textContent, s.options[s.selectedIndex].textContent, [...s.options].map((o) => o.textContent)]; }),
    status: document.querySelector('#modal .cl-status').textContent }; })()`);
const mudar = (j, ia, id) => j.js(`(() => { const s = document.querySelector('#cp-${ia}'); s.value = ${JSON.stringify(id)}; s.dispatchEvent(new Event('change')); })()`);
const chamadas = async (j, nome) => (await j.pedidos()).contas.filter(([n]) => n === nome).map(([, ...a]) => a);
const abasSao = (j, n) => j.ate(`${TODOS('.ab-aba')}.length === ${n}`, `${n} abas`);

const testes = {
  async 'conta da pasta: o "+" tem uma opção por conta, a da pasta primeiro; abre na escolhida, e a aba diz em qual (a do login não)'(abre) {
    const j = await abre([...ABAS, term(4, 'claude', { nome: 'Entrar · Pessoal', conta: PESSOAL })], { projetos, contas: TRES });
    assert.deepEqual(await contasDasAbas(j), ['Trabalho', 'Principal', null, null]);
    assert.match(await j.rotulo('t1'), /^Claude Code #1, conta Trabalho, /);
    assert.doesNotMatch(await j.rotulo('t3'), /conta/);
    assert.doesNotMatch(await j.rotulo('t4'), /conta/);
    await j.clicar(MAIS);
    assert.deepEqual(await j.menu(), ['Claude Code · Trabalho, desta pasta', 'Claude Code · Principal', 'Claude Code · Pessoal', 'Codex', 'Gemini', 'OpenCode', 'Terminal',
      'PowerShell como administrador', 'Prompt de Comando como administrador']);
    await j.clicar('#tt-menu-novo .op:nth-child(3)');
    await abasSao(j, 5);
    assert.deepEqual([(await j.pedidos()).criar, (await contasDasAbas(j))[4]], [[[1, 'claude', { conta: PESSOAL }]], 'Pessoal']);
    // Pelo teclado: o foco começa na da pasta, e a seta leva às outras.
    await j.focar(MAIS); await j.tecla('Enter');
    assert.equal(await j.foco(), 'Claude Code · Trabalho, desta pasta');
    await j.tecla('Down'); assert.equal(await j.foco(), 'Claude Code · Principal');
    await j.tecla('Enter');
    await abasSao(j, 6);
    assert.deepEqual([(await j.pedidos()).criar.at(-1), (await contasDasAbas(j))[5]], [[1, 'claude', { conta: 'claude' }], 'Principal']);
    // Ctrl+Shift+T: na conta da aba à vista; no Codex, de conta só, como antes.
    for (const [id, pedido] of [['t1', [1, 'claude', { conta: TRABALHO }]], ['t2', [1, 'claude', { conta: 'claude' }]], ['t3', [1, 'codex']]]) {
      await j.clicar(aba(id));
      const antes = (await j.pedidos()).criar.length;
      await j.tecla('T', CS);
      await j.ate(`window.falso.pedidos().criar.length === ${antes + 1}`, `Ctrl+Shift+T em ${id}`);
      assert.deepEqual((await j.pedidos()).criar.at(-1), pedido);
    }
    // O "⋯" leva à janela.
    await j.clicar(PROJETO);
    assert.ok((await j.menu()).includes('Contas desta pasta…'));
    await escolherNoMenu(j, 'Contas desta pasta…');
    assert.deepEqual(await janela(j), { titulo: 'Contas de exemplo', campos: [['Claude Code', 'Trabalho', ['Principal', 'Trabalho', 'Pessoal']]], status: '' });
    assert.equal(await j.js('document.activeElement.id'), 'cp-claude', 'o foco na escolha');
  },

  async 'conta da pasta: a janela, pelo botão direito, grava na hora e o "+" segue a pasta; a falha diz o motivo e volta à que vale'(abre) {
    const j = await abre([], { projetos, contas: TRES });
    assert.deepEqual((await vazio(j)).slice(0, 4), ['Claude Code · Trabalho, desta pasta', 'Claude Code · Principal', 'Claude Code · Pessoal', 'Codex']);
    await j.clicar(PASTA(1), 'right');
    assert.ok((await j.menu()).includes('Contas desta pasta…'));
    await escolherNoMenu(j, 'Contas desta pasta…');
    await mudar(j, 'claude', PESSOAL);
    await j.ate(`document.querySelector('#modal .cl-status').textContent !== ''`, 'salvo');
    assert.deepEqual([await chamadas(j, 'definirDaPasta'), (await janela(j)).status],
      [[[1, 'claude', PESSOAL]], 'Salvo. Os próximos terminais do Claude Code nesta pasta abrem em Pessoal.']);
    // A tela atrás já mudou: a da pasta vem primeiro.
    assert.deepEqual((await vazio(j)).slice(0, 3), ['Claude Code · Pessoal, desta pasta', 'Claude Code · Principal', 'Claude Code · Trabalho']);
    await j.falhar('contas.definirDaPasta');
    await mudar(j, 'claude', 'claude');
    await j.ate(`document.querySelector('#modal .cl-status').hasAttribute('data-erro')`, 'erro');
    assert.deepEqual([(await janela(j)).status, (await janela(j)).campos[0][1]], ['Falhou.', 'Pessoal']);
    await j.falhar('contas.definirDaPasta', false);
    await j.tecla('Escape');
    assert.equal(await j.modal(), null);
    await j.clicar('.tt-vazio .op');
    await abasSao(j, 1);
    assert.deepEqual([(await j.pedidos()).criar, await contasDasAbas(j)], [[[1, 'claude', { conta: PESSOAL }]], ['Pessoal']]);
    // O "+", montado antes da troca, também.
    await j.clicar(MAIS);
    assert.deepEqual((await j.menu()).slice(0, 3), ['Claude Code · Pessoal, desta pasta', 'Claude Code · Principal', 'Claude Code · Trabalho']);
    await j.tecla('Escape');
    // A outra pasta não mudou.
    await j.clicar(PASTA(2));
    await j.ate(`document.querySelector('.tt-vazio')?.checkVisibility()`, 'a outra pasta');
    assert.deepEqual((await vazio(j)).slice(0, 3), ['Claude Code · Principal, desta pasta', 'Claude Code · Trabalho', 'Claude Code · Pessoal']);
  },

  async 'conta da pasta: com uma conta por IA, o "+", as abas e o Ctrl+Shift+T como antes, e nem o "⋯" nem o menu da pasta oferecem a janela'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    assert.deepEqual(await contasDasAbas(j), [null]);
    await j.clicar(MAIS);
    assert.deepEqual((await j.menu()).slice(0, 2), ['Claude Code', 'Codex']);
    await j.clicar('#tt-menu-novo .op:nth-child(1)');
    await abasSao(j, 2);
    await j.clicar(aba('t1'));
    await j.tecla('T', CS);
    await abasSao(j, 3);
    assert.deepEqual((await j.pedidos()).criar, [[1, 'claude'], [1, 'claude']]);
    await j.clicar(PROJETO);
    assert.equal((await j.menu()).includes('Contas desta pasta…'), false);
    await j.tecla('Escape');
    await j.clicar(PASTA(1), 'right');
    assert.equal((await j.menu()).includes('Contas desta pasta…'), false);
  },

  async 'conta da pasta: conta renomeada ou criada em "CLIs e modelos" chega ao "+" e às abas abertas'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'claude', { conta: TRABALHO })], { projetos, contas: { extras: [conta(TRABALHO, 'Trabalho')] } });
    assert.deepEqual(await contasDasAbas(j), ['Principal', 'Trabalho']);
    await j.js(`document.querySelector('[data-foco="nav-clis"]').scrollIntoView({ block: 'nearest' })`);
    await j.clicar('[data-foco="nav-clis"]');
    await j.ate(`document.querySelectorAll('.cl-cartao').length >= 4 && !document.querySelector('#cl-atualizar[aria-disabled="true"]')`, 'leitura das contas');
    await j.clicar(`#cl-acao-${TRABALHO}`);
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'Gerenciar');
    await j.js(`document.querySelector('#cl-nome').value = 'Casa'`);
    await j.focar('#cl-nome'); await j.tecla('Enter');
    await j.ate(`document.querySelector('#modal .cl-status').textContent === 'Nome salvo.'`, 'nome salvo');
    await j.tecla('Escape');
    await j.js(`document.querySelector('#cl-adicionar').focus()`); await j.tecla('Enter');
    await j.ate(`!document.getElementById('modal-fundo').hidden && document.querySelector('#cl-nova-nome')`, 'janela de adicionar');
    await j.js(`document.querySelector('#cl-nova-nome').value = 'Pessoal'`);
    await j.focar('#cl-nova-nome'); await j.tecla('Enter');
    await j.ate(`document.getElementById('modal-fundo').hidden`, 'conta criada');
    assert.deepEqual(await chamadas(j, 'criar'), [[{ ia: 'claude', nome: 'Pessoal' }]]);
    await j.clicar('[data-foco="nav-terminais"]');
    await j.ate(`${TODOS('.ab-conta:not([hidden])')}.map((c) => c.textContent).join() === 'Principal,Casa'`, 'abas com o nome novo');
    await j.clicar(MAIS);
    assert.deepEqual((await j.menu()).slice(0, 3), ['Claude Code · Principal, desta pasta', 'Claude Code · Casa', 'Claude Code · Pessoal']);
  },
};

if (process.env.TELA_FOTOS) {
  testes['conta da pasta: fotos do "+", das abas, do "⋯", da janela e do menu da pasta'] = async (abre) => {
    for (const [nome, opcoes] of [['grafite', {}], ['claro', { tema: 'claro' }]]) {
      const j = await abre(ABAS, { projetos, contas: TRES, ...opcoes });
      await j.clicar(MAIS);
      await j.foto(`conta-pasta-${nome}-mais`);
      await j.tecla('Escape');
      if (nome === 'claro') { j.fechar(); continue; }
      await j.clicar(PROJETO);
      await j.foto(`conta-pasta-${nome}-opcoes-do-projeto`);
      await j.tecla('Escape');
      await j.clicar(PROJETO);
      await escolherNoMenu(j, 'Contas desta pasta…');
      await j.foto(`conta-pasta-${nome}-janela`);
      await j.tecla('Escape');
      await j.clicar(PASTA(1), 'right');
      await j.foto(`conta-pasta-${nome}-menu-da-pasta`);
      await j.tecla('Escape');
      await j.clicar(PASTA(2));
      await j.ate(`document.querySelector('.tt-vazio:not([hidden])')?.checkVisibility()`, 'a pasta sem terminais');
      await j.foto(`conta-pasta-${nome}-sem-terminais`);
      j.fechar();
    }
  };
}

module.exports = testes;
