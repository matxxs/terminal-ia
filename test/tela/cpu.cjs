// Testes do consumo de CPU: a caixa em Configurações e o rodapé da tela de terminais. Quem roda é janela.cjs.
const assert = require('node:assert/strict');
const { esperar, projeto, term } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
const LIGADA = { config: { 'cpu.mostrar': true } };
const CAIXA = '#cf-cpu';
/** A caixa da barra de baixo (a de antes; a das pastas do menu vem antes dela). */
const OPCAO = '.cf-opcao:has(#cf-cpu)';
/** A caixa das pastas do menu: com ela marcada, mexer só na de cima não recomeça a medição (que segue para o menu). */
const PASTAS = '.cf-opcao:has(#cf-cpu-pastas)';
const COMPLETA = '.tt-cpu-completa';
// As caixas estão em Configurações > Parâmetros.
const ir = (j, tela) => (tela === 'configuracoes' ? j.configuracoes('parametros') : j.clicar(`[data-foco="nav-${tela}"]`));
/** O texto à vista no rodapé, sem o 0 oculto que guarda o lugar de um algarismo; null se não há. */
const visto = (j) => j.js(`(() => {
  const raiz = document.querySelector('.tt-cpu');
  if (raiz.hidden) return null;
  const [soma, completa] = raiz.children;
  const v = completa.getBoundingClientRect().top < raiz.getBoundingClientRect().bottom ? completa : soma;
  const b = v.getBoundingClientRect();
  const inteiro = [b.left + 1, b.right - 1].every((x) => document.elementFromPoint(x, b.top + b.height / 2) === v);
  const texto = v.cloneNode(true);
  for (const s of texto.querySelectorAll('.tt-cpu-lugar')) s.remove();
  return (inteiro ? '' : 'CORTADO ') + texto.textContent;
})()`);
/** Mesmos lugares, a menos do arredondamento do Chromium (1/64 de pixel por pedaço de texto). */
const parados = (a, b, quando) => a.forEach(([s, ...v], i) => v.forEach((n, k) => assert.ok(Math.abs(n - b[i][k + 1]) < 0.25, `${quando}: ${s} andou de ${b[i][k + 1]} para ${n}`)));
const gravadas = async (j) => (await j.pedidos()).salvar.filter(([chave]) => chave === 'cpu.mostrar').map(([, v]) => v);

module.exports = {
  async 'CPU: desligada de início; a caixa em Configurações liga e desliga na hora, e grava'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')]);
    await j.cpu({ t1: 8, t2: 4 });
    assert.deepEqual([await visto(j), (await j.pedidos()).cpu], [null, []]);
    await ir(j, 'configuracoes');
    assert.deepEqual(await j.js(`(() => { const c = document.querySelector('${CAIXA}');
      return [c.checked, c.labels[0].textContent, document.getElementById(c.getAttribute('aria-describedby')).textContent]; })()`),
    [false, 'Mostrar consumo na barra de baixo', 'CPU e RAM do computador, à direita; passando o mouse, a CPU de cada IA do projeto aberto.']);
    assert.ok((await j.caixa(OPCAO)).altura >= 32);
    await j.clicar(OPCAO);
    assert.deepEqual([(await j.pedidos()).cpu, await gravadas(j)], [[[true, 1]], [true]]);
    await ir(j, 'terminais');
    assert.equal(await visto(j), 'Computador: CPU … · RAM …', 'antes da primeira medida, a forma do Computador');
    await j.cpu({ t1: 8, t2: 4 });
    assert.equal(await visto(j), 'CPU: Claude Code 8% · Codex 4%');
    await ir(j, 'configuracoes');
    assert.equal(await j.js(`document.querySelector('${CAIXA}').checked`), true);
    await j.focar(CAIXA); await j.tecla('Space');
    assert.deepEqual([(await j.pedidos()).cpu.at(-1), await gravadas(j)], [[false, 1], [true, false]]);
    // Sem gravar, vale até fechar o app, e a tela diz isso.
    await j.falhar('salvar'); await j.tecla('Space');
    assert.deepEqual(await j.avisos(), ['Não foi possível salvar a opção do consumo de CPU. Ela vale só até fechar o app.']);
    await ir(j, 'terminais');
    assert.equal(await visto(j), 'CPU: medindo…', 'os valores de antes não voltam');
  },

  async 'CPU: valores que faltam, que atrasam e de terminais que terminaram'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex'), term(3, 'comum'), term(4, 'claude')], LIGADA);
    assert.deepEqual((await j.pedidos()).cpu, [[true, 1]], 'ouve antes de ligar');
    assert.equal(await visto(j), 'Computador: CPU … · RAM …');
    await j.cpu({ t1: 5.5, t3: 2 });
    assert.equal(await visto(j), 'CPU: Claude Code 6% · Codex medindo… · Terminal 2%');
    assert.equal(await j.dica('.tt-cpu'), 'Claude Code #1: 5,5%\nCodex: medindo…\nTerminal: 2%\nClaude Code #4: medindo…');
    assert.equal(await j.js(`document.querySelector('.tt-cpu .so-leitor').textContent`), 'CPU: Claude Code #1: 5,5%; Codex: medindo…; Terminal: 2%; Claude Code #4: medindo…');
    assert.equal(await j.js(`document.querySelector('.tt-cpu').closest('[aria-live], [role="status"], [role="alert"]')`), null, 'não é lido a cada medida');
    await j.cpu({ t1: 70, t2: 4, t3: 2, t4: 60 });
    assert.equal(await visto(j), 'CPU: Claude Code 100% · Codex 4% · Terminal 2%');
    for (const id of ['t1', 't4']) await j.estado(id, 'encerrado');
    assert.equal(await visto(j), 'CPU: Codex 4% · Terminal 2%');
    // Janela escondida: ninguém avisa que as medidas pararam.
    await j.js(`Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden`);
    assert.equal(await visto(j), 'CPU: medindo…');
    // Sem medida nova por 10 s (aqui, 0,2 s), a última some.
    await j.js(`{ const original = window.setTimeout; window.setTimeout = (fn, ms) => original(fn, ms === 10000 ? 200 : ms); } 0`);
    await j.cpu({ t2: 4, t3: 2 });
    assert.equal(await visto(j), 'CPU: Codex 4% · Terminal 2%');
    await esperar(400);
    assert.equal(await visto(j), 'CPU: medindo…');
    for (const id of ['t2', 't3']) await j.estado(id, 'encerrado');
    assert.equal(await visto(j), null, 'nenhum terminal rodando');
  },

  async 'CPU indisponível: chega uma vez e vale em todo projeto, até desligar e ligar; recarregar a página liga de novo'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 2 })], { ...LIGADA, projetos });
    await j.cpu({ t1: 8 });
    await j.cpu(null);
    assert.equal(await visto(j), 'CPU indisponível');
    await j.clicar('[data-foco="projeto-2"]');
    assert.equal(await visto(j), 'CPU indisponível');
    assert.match(await j.dica('.tt-cpu'), /Configurações/);
    await ir(j, 'configuracoes'); await j.clicar(OPCAO); await j.clicar(OPCAO); await ir(j, 'terminais');
    assert.equal(await visto(j), 'CPU: medindo…');
    await j.cpu({ t1: 8, t2: 3 });
    assert.equal(await visto(j), 'CPU: Codex 3%', 'só os terminais do projeto aberto');
    // O main recusou: o mesmo aviso, e os terminais seguem.
    await j.falhar('cpu');
    await ir(j, 'configuracoes'); await j.clicar(PASTAS); await j.clicar(OPCAO); await j.clicar(OPCAO); await ir(j, 'terminais');
    assert.equal(await visto(j), 'CPU indisponível');
    await j.clicar('.ct-corpo .xterm-screen'); await j.tecla('a');
    assert.deepEqual((await j.pedidos()).escrever, [['t2', 'a']]);
    const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
    j.pagina.reload();
    await pronta;
    await j.ate(`!!document.querySelector('.xterm-screen')`, 'tela de volta');
    assert.deepEqual([(await j.pedidos()).cpu, await visto(j)], [[[true, 1]], 'Computador: CPU … · RAM …']);
  },

  async 'CPU no rodapé: o espaço dela não anda nem muda de tamanho, nenhum terminal é redimensionado, e o pedido de resposta tem a preferência'(abre) {
    const todos = [term(1, 'claude'), term(2, 'codex'), term(3, 'gemini'), term(4, 'opencode'), term(5, 'comum')];
    const j = await abre(todos, { ...LIGADA, largura: 884, altura: 561 });
    const medir = (v) => j.cpu(Object.fromEntries(todos.map((t) => [t.id, v])));
    const lugares = () => j.js(`['.tt-rodape', '.tt-area', '.tt-cpu', '${COMPLETA}', '.tt-cpu-soma'].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [s, b.x, b.y, b.width, b.height]; })`);
    await j.assentar();
    const inicio = (await j.pedidos()).redimensionar.length;
    await medir(3);
    assert.equal(await visto(j), 'CPU 15%', 'estreito: a soma');
    const base = await lugares();
    assert.equal(base[0][4], 28);
    for (const v of [12, 1, 19]) { await medir(v); parados(await lugares(), base, `${v}%`); }
    await j.assentar();
    assert.equal((await j.pedidos()).redimensionar.length, inicio);
    // Mais largo, o texto inteiro, também parado.
    j.janela.setContentSize(1280, 800); await j.assentar();
    await medir(3);
    assert.equal(await visto(j), 'CPU: Claude Code 3% · Codex 3% · Gemini 3% · OpenCode 3% · Terminal 3%');
    const largo = await lugares();
    const depoisDeAlargar = (await j.pedidos()).redimensionar.length;
    await medir(18);
    parados(await lugares(), largo, '18%, largo');
    await j.cpu(null); await j.assentar();
    assert.deepEqual([(await j.caixa('.tt-rodape')).altura, (await j.pedidos()).redimensionar.length], [28, depoisDeAlargar]);
    // Todos pedem resposta numa janela pequena: a contagem inteira, e a CPU no que sobra.
    await medir(9);
    for (const t of todos.slice(0, 4)) await j.estado(t.id, 'pergunta');
    j.janela.setContentSize(720, 480); await j.assentar();
    assert.deepEqual(await j.js(`(() => { const p = document.querySelector('.tt-pedindo'), b = p.getBoundingClientRect();
      return [p.textContent, document.elementFromPoint(b.right - 2, b.top + 13) === p, b.right <= document.querySelector('.tt-cpu').getBoundingClientRect().left]; })()`),
    ['4 precisam da sua resposta', true, true]);
    assert.equal(await visto(j), 'CPU 45%');
  },
};
