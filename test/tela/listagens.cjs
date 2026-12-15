// Testes do que a tela faz quando não dá para ler os projetos ou os terminais: nunca dizer que não há nada. Quem roda é
// janela.cjs. Nenhuma tecla de copiar, recortar ou colar.
const assert = require('node:assert/strict');
const { esperar, projeto, term, TODOS, UM } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro'), projeto(3, 'terceiro')];
const de = (projetoId) => (n, tipo, o = {}) => term(n, tipo, { projetoId, ...o });
const [p1, p2] = [de(1), de(2)];
/** exemplo com dois terminais; outro com três; terceiro sem nenhum. */
const todos = () => [p1(1, 'claude'), p1(2, 'codex'), p2(3, 'claude', { pausada: true }), p2(4, 'codex'), p2(5, 'claude')];

const PASTA = (id) => `#lateral [data-foco="projeto-${id}"]`;
const ABRIR = '[data-foco="pastas-abrir"]';
const SIM = '#modal-acoes .btn-primario';
const CARTAO = '.tt-vazio:not([hidden])';
const TENTAR = `${CARTAO} > .btn`;
const FALHA_LISTA = 'Não foi possível listar os terminais deste projeto.';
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
};
