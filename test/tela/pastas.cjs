// Testes do grupo "PASTAS" do menu lateral, da tela "Organizar pastas" e de remover uma pasta do app. Quem roda é janela.cjs.
// Nenhuma tecla de copiar, recortar ou colar: aqui não há o que copiar.
const assert = require('node:assert/strict');
const { esperar, projeto, term, TODOS, UM } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro'), projeto(3, 'terceiro')];
const de = (projetoId) => (n, tipo, o = {}) => term(n, tipo, { projetoId, ...o });
const [p1, p2, p3] = [de(1), de(2), de(3)];
const tres = () => [p1(1, 'claude'), p1(2, 'codex'), p2(3, 'codex'), p3(4, 'comum')];
const ligada = (ids, emUso = 0) => ({ 'projetos.ladoALado': true, 'projetos.lados': { ids, proporcao: 0.5, emUso } });

const GRUPO = '[data-foco="pastas-grupo"]';
const MAIS = '[data-foco="pastas-abrir"]';
const ORGANIZAR = '[data-foco="pastas-organizar"]';
const ABRIR_EXPLORADOR = 'Abrir no Explorador de Arquivos';
const ITENS_PASTA = [ABRIR_EXPLORADOR, 'Remover do app…', 'Organizar pastas…'];
const PASTA = (id) => `#lateral [data-foco="projeto-${id}"]`;
const LINHA = (id) => `.og-linha[data-id="${id}"]`;
// As telas de projeto guardadas (fora da vista: montadas, invisíveis e inertes) não contam.
const LADO = (i) => `#principal > :nth-child(${i + 1} of section.tt:not(.tt-guardada))`;
const TELA = (id) => `#ct-${id}-corpo .xterm-screen`;
const SIM = '#modal-acoes .btn-primario';
const NAO = '#modal-acoes .btn:not(.btn-primario)';
/** As duas caixas de consumo marcadas (quem tinha a caixa de antes começa com as duas). */
const MEDIDOR = { 'cpu.mostrar': true };
/** Cada pasta do menu, com o número da faixa de consumo (null sem faixa). */
const faixas = (j) => j.js(`[...document.querySelectorAll('#lateral .nav-projeto')].map((b) =>
  [b.querySelector('.nav-rotulo').textContent, b.querySelector(':scope > .faixa > .faixa-num')?.textContent ?? null])`);
/** A CPU do projeto na dica da barra de baixo à vista (a do lado em uso). */
const barraDeBaixo = (j) => j.js(`(() => {
  const b = [...document.querySelectorAll('.tt-cpu')].find((e) => e.checkVisibility({ visibilityProperty: true }));
  return /CPU neste projeto: (\\S+)/.exec(b?.title ?? '')?.[1] ?? null;
})()`);

/** O que os testes perguntam à tela sobre as pastas. */
function pt(j) {
  return {
    /** As pastas no menu, de cima para baixo. */
    menu: () => j.js(`[...document.querySelectorAll('#lateral .nav-projeto .nav-rotulo')].map((s) => s.textContent)`),
    aberto: () => j.js(`document.querySelector('${GRUPO}').getAttribute('aria-expanded')`),
    /** Os títulos das seções do menu, com o do grupo. */
    secoes: () => j.js(`[...document.querySelectorAll('#lateral :is(.nav-secao, .nav-grupo-titulo)')].map((s) => s.textContent)`),
    /** As pastas na tela "Organizar pastas". */
    linhas: () => j.js(`[...document.querySelectorAll('.og-linha .og-nome')].map((s) => s.textContent)`),
    titulo: () => j.js(`document.querySelector('#principal h1')?.textContent ?? null`),
    projetoAberto: () => j.js(`${UM('.tt-rodape p')}?.textContent ?? null`),
    ordens: async () => (await j.pedidos()).salvar.filter(([k]) => k === 'pastas.ordem').map(([, v]) => v),
    grupos: async () => (await j.pedidos()).salvar.filter(([k]) => k === 'pastas.grupoAberto').map(([, v]) => v),
    /** O que só o leitor de tela ouve. */
    falas: () => j.js(`[...document.querySelectorAll('#avisos .so-leitor')].map((a) => a.textContent)`),
    /** O título e os parágrafos da pergunta aberta; null sem pergunta. */
    pergunta: () => j.js(`document.getElementById('modal-fundo').hidden ? null
      : [document.getElementById('modal-titulo').textContent, ...[...document.querySelectorAll('#modal-corpo p')].map((p) => p.textContent)]`),
    focoEm: () => j.js(`document.activeElement.dataset.foco ?? document.activeElement.id`),
    async esperarPergunta() { await j.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta'); },
    async pronto(xterms) {
      await j.ate(`${TODOS('.xterm-screen')}.length === ${xterms} && !${TODOS('.tt-rodape')}.some((r) => r.textContent.includes('Carregando'))`, 'terminais prontos');
      await j.assentar();
    },
    /** Guarda os elementos dos terminais: `mesmos` diz quais foram recriados (ou saíram). */
    marcar: () => j.js(`window.marcados = [...document.querySelectorAll('.ct-corpo')].map((c) => [c.id, c]); 0`),
    mesmos: () => j.js(`window.marcados.filter(([id, c]) => document.getElementById(id) !== c).map(([id]) => id)`),
    lados: () => j.js(`[...document.querySelectorAll('#principal > section.tt:not(.tt-guardada)')].map((s) => s.querySelector('h1').textContent.slice('Terminais de '.length) + (s.classList.contains('ld-em-uso') ? ' em uso' : ''))`),
    async recarregar(xterms) {
      const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
      j.pagina.reload();
      await pronta;
      await this.pronto(xterms);
    },
  };
}

/** Clica, com o mouse, no item do menu aberto que começa com o texto. */
async function noMenu(j, texto) {
  const p = await j.js(`(() => { const b = [...document.querySelectorAll('.menu:popover-open [role="menuitem"]')].find((e) => e.textContent.startsWith(${JSON.stringify(texto)})).getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
  j.apertar(p); await esperar(150);
}

/** Leva a linha pela alça até a altura `y` da janela, em passos, e solta; com `esc`, aperta Esc antes de soltar. `durante` roda antes de soltar. */
async function arrastar(j, id, y, { esc = false, durante = async () => {} } = {}) {
  const a = await j.meio(`${LINHA(id)} .og-alca`);
  const enviar = (type, yy, extra = {}) => j.pagina.sendInputEvent({ type, x: a.x, y: Math.round(yy), ...extra });
  enviar('mouseMove', a.y);
  enviar('mouseDown', a.y, { button: 'left', clickCount: 1 });
  for (let i = 1; i <= 8; i++) { enviar('mouseMove', a.y + ((y - a.y) * i) / 8, { modifiers: ['leftButtonDown'] }); await esperar(40); }
  await durante();
  if (esc) await j.tecla('Escape');
  enviar('mouseUp', y, { button: 'left', clickCount: 1 });
  await esperar(150);
}

const cenarios = {
  async 'pastas: o título abre e fecha o grupo (clique, Enter, Espaço); fechado, "EM <projeto>" continua; recarregar lembra'(abre) {
    const j = await abre(tres(), { projetos, lembrar: true });
    const p = pt(j);
    assert.deepEqual([await p.aberto(), await p.menu(), await p.secoes()], ['true', ['exemplo', 'outro', 'terceiro'], ['PASTAS', 'EM exemplo', 'MINHA CONTA']]);
    assert.equal(await j.js(`document.querySelector('#lateral .nav-abrir')`), null, 'o "+" do título toma o lugar de "Abrir pasta…"');
    for (const s of [GRUPO, MAIS, ORGANIZAR]) { const c = await j.caixa(s); assert.ok(c.largura >= 32 && c.altura >= 32, s); }
    // A dica do "+" (com a tecla) aparece com o foco do teclado na borda da barra, sem cobrir o "⋯"; a do "⋯", também ali.
    await j.focar(GRUPO); await j.tecla('Tab');
    const dica = async () => [await j.js(`(() => { const d = document.querySelector('.lateral-dica'); return d.hidden ? null : d.textContent; })()`),
      Math.round((await j.caixa('.lateral-dica')).x - (await j.caixa('#lateral')).direita), (await j.caixa('.lateral-dica')).x >= (await j.caixa(ORGANIZAR)).direita];
    assert.deepEqual(await dica(), ['Abrir pasta… (Ctrl+Shift+O)', 8, true]);
    await j.tecla('Tab');
    assert.deepEqual(await dica(), ['Organizar pastas', 8, true]);
    await j.clicar(GRUPO);
    assert.deepEqual([await p.aberto(), await p.menu(), await p.secoes(), await j.foco()], ['false', [], ['PASTAS', 'EM exemplo', 'MINHA CONTA'], 'PASTAS']);
    await j.tecla('Enter');
    assert.deepEqual([await p.aberto(), await p.menu(), await j.foco()], ['true', ['exemplo', 'outro', 'terceiro'], 'PASTAS']);
    await j.tecla('Space');
    assert.deepEqual([await p.aberto(), await p.grupos()], ['false', [false, true, false]]);
    await p.recarregar(2);
    assert.deepEqual([await p.aberto(), await p.menu(), await p.projetoAberto()], ['false', [], 'exemplo']);
    // Recolhida, o grupo não tem como abrir: as pastas aparecem sempre, com o "+" depois delas, como antes.
    await j.clicar('.lateral-alternar'); await j.assentar();
    const recolhida = await j.js(`[[...document.querySelectorAll('#lateral .nav-projeto')].length, !!document.querySelector('#lateral .nav-abrir'),
      !!document.querySelector('${GRUPO}'), !!document.querySelector('${ORGANIZAR}')]`);
    assert.deepEqual(recolhida, [3, true, false, false]);
  },

  async 'pastas: o "+" abre uma pasta; a nova entra no fim do menu e abre, e a que já está no app fica no lugar'(abre) {
    const j = await abre(tres(), { projetos });
    const p = pt(j);
    assert.equal(await j.dica(MAIS), 'Abrir pasta… (Ctrl+Shift+O)');
    await j.js(`window.falso.escolherDepois(${JSON.stringify(projeto(7, 'nova'))})`);
    await j.clicar(MAIS);
    await j.ate(`${UM('.tt-rodape p')}?.textContent === 'nova'`, 'nova aberta');
    assert.deepEqual([await p.menu(), (await j.pedidos()).escolher, await p.ordens()], [['exemplo', 'outro', 'terceiro', 'nova'], 1, [[1, 2, 3, 7]]]);
    await j.js(`window.falso.escolherDepois(${JSON.stringify(projeto(2, 'outro'))})`);
    await j.clicar(MAIS);
    await j.ate(`${UM('.tt-rodape p')}?.textContent === 'outro'`, 'outro aberta');
    assert.deepEqual([await p.menu(), await p.ordens()], [['exemplo', 'outro', 'terceiro', 'nova'], [[1, 2, 3, 7]]]);
  },

  async 'pastas, Organizar pastas: o "⋯" abre a tela; ↑ ↓, Alt+setas e arrastar mudam a ordem na hora, o menu segue e o leitor ouve onde ficou'(abre) {
    const j = await abre(tres(), { projetos });
    const p = pt(j);
    await j.clicar(ORGANIZAR);
    assert.deepEqual([await p.titulo(), await p.linhas(), await j.js(`document.querySelector('${ORGANIZAR}').getAttribute('aria-current')`)],
      ['Organizar pastas', ['exemplo', 'outro', 'terceiro'], 'page']);
    const alvos = await j.js(`[...document.querySelectorAll('.og-linha :is(.btn-icone, .og-remover), .og-por-nome')].map((b) => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); })`);
    assert.ok(alvos.length === 10 && alvos.every((m) => m >= 32), `alvos de pelo menos 32px: ${alvos}`);
    await j.clicar(`${LINHA(1)} [aria-label="Descer exemplo"]`);
    assert.deepEqual([await p.linhas(), await p.menu(), await j.foco(), await p.falas()],
      [['outro', 'exemplo', 'terceiro'], ['outro', 'exemplo', 'terceiro'], 'Descer exemplo', ['exemplo, 2 de 3']]);
    await j.tecla('Down', ['alt']);
    assert.deepEqual([await p.linhas(), await p.menu(), await j.foco()], [['outro', 'terceiro', 'exemplo'], ['outro', 'terceiro', 'exemplo'], 'Descer exemplo']);
    // Na ponta: o botão fica com o foco e não faz nada.
    assert.equal(await j.js(`document.activeElement.getAttribute('aria-disabled')`), 'true');
    await j.tecla('Down', ['alt']); await j.tecla('Enter');
    assert.deepEqual(await p.linhas(), ['outro', 'terceiro', 'exemplo']);
    // Alt+setas valem com o foco em qualquer parte da linha.
    await j.focar(`${LINHA(3)} [aria-label="Descer terceiro"]`); await j.tecla('Tab'); await j.tecla('Up', ['alt']);
    assert.deepEqual([await p.linhas(), await p.focoEm(), (await p.falas()).at(-1)], [['terceiro', 'outro', 'exemplo'], 'og-remover-3', 'terceiro, 1 de 3']);
    assert.equal(await j.js(`document.activeElement.matches(':focus-visible')`), true, 'o anel de foco continua no botão depois de a linha mudar de lugar');
    assert.deepEqual(await p.ordens(), [[2, 1, 3], [2, 3, 1], [3, 2, 1]]);
    // Arrastar pela alça: a linha anda junto com o ponteiro, e a ordem vale ao soltar. Ainda arrastando, ↑ e ↓ já dizem
    // qual pasta está em cada ponta.
    const pontas = () => j.js(`[...document.querySelectorAll('.og-linha')].map((l) => [l.querySelector('.og-nome').textContent,
      ...[...l.querySelectorAll('.btn-icone')].map((b) => b.getAttribute('aria-disabled') === 'true')])`);
    const topo = (await j.caixa(LINHA(3))).y;
    let arrastando = null;
    // assentar: a janela oculta só entrega os movimentos do ponteiro quando desenha.
    await arrastar(j, 1, topo + 4, { durante: async () => { await j.assentar(); arrastando = [await pontas(), (await p.ordens()).length]; } });
    assert.deepEqual(arrastando, [[['exemplo', true, false], ['terceiro', false, false], ['outro', false, true]], 3]);
    assert.deepEqual([await p.linhas(), await p.menu(), (await p.ordens()).at(-1), (await p.falas()).at(-1)],
      [['exemplo', 'terceiro', 'outro'], ['exemplo', 'terceiro', 'outro'], [1, 3, 2], 'exemplo, 1 de 3']);
    // Esc no meio do arraste: volta para onde estava, e nada é gravado.
    const gravadas = (await p.ordens()).length;
    await arrastar(j, 2, (await j.caixa(LINHA(1))).y + 4, { esc: true });
    assert.deepEqual([await p.linhas(), await p.menu(), (await p.ordens()).length], [['exemplo', 'terceiro', 'outro'], ['exemplo', 'terceiro', 'outro'], gravadas]);
    assert.equal(await j.js(`document.querySelectorAll('.og-arrastando').length`), 0);
  },

  async 'pastas, Organizar pastas: "Ordenar por nome" sem olhar maiúsculas e acentos; com uma pasta só, não faz nada'(abre) {
    const nomes = [projeto(1, 'Zeta'), projeto(2, 'ábaco'), projeto(3, 'Beta'), projeto(4, 'abelha')];
    const j = await abre([], { projetos: nomes });
    const p = pt(j);
    await j.clicar(ORGANIZAR);
    await j.clicar('.og-por-nome');
    const ordem = ['ábaco', 'abelha', 'Beta', 'Zeta'];
    assert.deepEqual([await p.linhas(), await p.menu(), await p.ordens(), (await p.falas()).at(-1)], [ordem, ordem, [[2, 4, 3, 1]], 'Pastas em ordem de nome.']);
    await j.clicar('.og-por-nome');
    assert.deepEqual([await p.ordens(), (await p.falas()).at(-1)], [[[2, 4, 3, 1]], 'As pastas já estão em ordem de nome.']);
    j.fechar();
    const k = await abre([], { projetos: [projeto(1, 'só')] });
    await k.clicar(ORGANIZAR);
    assert.equal(await k.js(`document.querySelector('.og-por-nome').getAttribute('aria-disabled')`), 'true');
    assert.deepEqual(await k.js(`[...document.querySelectorAll('.og-linha .btn-icone')].map((b) => b.getAttribute('aria-disabled'))`), ['true', 'true']);
    // Sem pasta nenhuma, o texto diz onde abrir uma, e vale também com a barra recolhida (o "+" fica depois das pastas).
    await k.clicar('.lateral-alternar'); await k.assentar();
    await k.clicar(`${LINHA(1)} .og-remover`); await k.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta'); await k.clicar(SIM);
    await k.ate(`!document.querySelector('.og-vazio').hidden`, 'a tela sem pastas');
    assert.deepEqual(await k.js(`[document.querySelector('.og-vazio').textContent, document.activeElement.dataset.foco,
      document.querySelector('#lateral .nav-abrir')?.getAttribute('aria-label')]`),
    ['Nenhuma pasta no app. Para abrir uma, use o "+" do menu (Abrir pasta…).', 'og-por-nome', 'Abrir pasta…']);
    k.fechar();
  },

  async 'pastas, Organizar pastas: a ordem continua depois de recarregar; ids que sumiram são ignorados e pasta fora dela vai para o fim'(abre) {
    const j = await abre(tres(), { projetos, lembrar: true, config: { 'pastas.ordem': [9, 3, 1] } });
    const p = pt(j);
    assert.deepEqual(await p.menu(), ['terceiro', 'exemplo', 'outro']);
    await j.clicar(ORGANIZAR);
    await j.clicar(`${LINHA(2)} [aria-label="Subir outro"]`);
    assert.deepEqual(await p.menu(), ['terceiro', 'outro', 'exemplo']);
    await p.recarregar(2);
    // A ordem é a da pessoa; o projeto aberto ao começar continua o usado por último.
    assert.deepEqual([await p.menu(), await p.projetoAberto()], [['terceiro', 'outro', 'exemplo'], 'exemplo']);
    await j.clicar(ORGANIZAR);
    assert.deepEqual(await p.linhas(), ['terceiro', 'outro', 'exemplo']);
  },

  async 'pastas, menu: botão direito e Shift+F10 numa pasta abrem "Abrir no Explorador de Arquivos", "Remover do app…" e "Organizar pastas…"; Esc devolve o foco à pasta'(abre) {
    const j = await abre(tres(), { projetos });
    const p = pt(j);
    await j.clicar(PASTA(2), 'right');
    assert.deepEqual([await j.menu(), await j.foco(), await j.js(`document.querySelector('#menu-pasta .menu-texto').textContent`), await p.projetoAberto()],
      [ITENS_PASTA, ABRIR_EXPLORADOR, 'C:\\projetos\\outro', 'exemplo']);
    const [pasta, menu] = [await j.caixa(PASTA(2)), await j.caixa('#menu-pasta')];
    assert.ok(menu.y >= pasta.baixo - 1 && menu.y <= pasta.baixo + 8 && Math.abs(menu.x - pasta.x) < 2, JSON.stringify([pasta, menu]));
    await j.tecla('Escape');
    assert.deepEqual([await j.menu(), await p.focoEm()], [null, 'projeto-2']);
    await j.focar(PASTA(3)); await j.tecla('F10', ['shift']);
    assert.deepEqual([await j.menu(), await j.foco()], [ITENS_PASTA, ABRIR_EXPLORADOR]);
    await j.tecla('Down');
    assert.equal(await j.foco(), 'Remover do app…');
    await j.tecla('Down');
    assert.equal(await j.foco(), 'Organizar pastas…');
    await j.tecla('Tab'); // como nos menus "+" e "⋯": fecha, e o Tab segue da pasta
    assert.deepEqual([await j.menu(), await p.focoEm()], [null, 'nav-terminais']);
    await j.focar(PASTA(3)); await j.tecla('F10', ['shift']); await j.tecla('Up'); await j.tecla('Enter');
    assert.equal(await p.titulo(), 'Organizar pastas');
    // Na barra recolhida também, pelas iniciais.
    await j.clicar('.lateral-alternar'); await j.assentar();
    await j.clicar(PASTA(1), 'right');
    assert.deepEqual([await j.menu(), await j.js(`document.querySelector('#menu-pasta .menu-texto').textContent`)], [ITENS_PASTA, 'C:\\projetos\\exemplo']);
    const m = await j.caixa('#menu-pasta');
    assert.ok(m.x >= 0 && m.direita <= 1280 && m.baixo <= 800, JSON.stringify(m));
  },

  async 'pastas, menu: "Abrir no Explorador de Arquivos" pede a raiz do projeto, pelo mouse e por Shift+F10, e fecha o menu'(abre) {
    const j = await abre(tres(), { projetos });
    await j.clicar(PASTA(2), 'right');
    await j.clicar('#menu-pasta .menu-item');
    assert.deepEqual([(await j.pedidos()).abrirNoExplorador, await j.menu()], [[[2, '']], null]);
    await j.focar(PASTA(3)); await j.tecla('F10', ['shift']); await j.tecla('Enter');
    assert.deepEqual([(await j.pedidos()).abrirNoExplorador, await j.menu()], [[[2, ''], [3, '']], null]);
    // o main não abriu: o aviso de erro traz o texto devolvido
    await j.falhar('abrirNoExplorador');
    await j.clicar(PASTA(2), 'right');
    await j.clicar('#menu-pasta .menu-item');
    await j.ate(`document.querySelectorAll('.aviso').length > 0`, 'o aviso');
    assert.deepEqual([await j.avisos(), (await j.pedidos()).abrirNoExplorador.length], [['Falhou.'], 3]);
  },

  async 'pastas, remover pelo menu e pela tela: sempre pergunta (foco em Cancelar); Cancelar não muda nada; Remover tira a pasta e o foco vai à de baixo'(abre) {
    const j = await abre(tres(), { projetos, config: { 'pastas.ordem': [1, 2, 3] } });
    const p = pt(j);
    // O main não removeu: avisa, e nada muda: nem o menu, nem a ordem gravada, nem o projeto aberto.
    await j.falhar('remover');
    await j.clicar(PASTA(1), 'right'); await j.tecla('Down'); await j.tecla('Enter'); await p.esperarPergunta(); await j.clicar(SIM);
    await j.ate(`document.querySelectorAll('.aviso').length > 0`, 'o aviso');
    assert.deepEqual([await j.avisos(), (await j.pedidos()).remover, await p.menu(), await p.ordens(), await p.projetoAberto(), await p.secoes()],
      [['Falhou.'], [1], ['exemplo', 'outro', 'terceiro'], [], 'exemplo', ['PASTAS', 'EM exemplo', 'MINHA CONTA']]);
    await j.falhar('remover', false);
    // Pelo menu lateral.
    await j.clicar(PASTA(2), 'right'); await j.tecla('Down'); await j.tecla('Enter'); await p.esperarPergunta();
    assert.deepEqual([await p.pergunta(), await j.foco()], [['Remover "outro" do Terminal IA?', 'A pasta e os arquivos dela continuam no seu computador.',
      'O terminal aberto nela será fechado, e a aba salva dessa pasta some.'], 'Cancelar']);
    await j.tecla('Enter');
    assert.deepEqual([await j.modal(), (await j.pedidos()).remover, await p.menu(), await p.focoEm()], [null, [1], ['exemplo', 'outro', 'terceiro'], 'projeto-2']);
    await j.clicar(PASTA(2), 'right'); await j.tecla('Down'); await j.tecla('Enter'); await p.esperarPergunta();
    await j.clicar(SIM);
    await j.ate(`!document.querySelector('${PASTA(2)}')`, 'outro saiu do menu');
    assert.deepEqual([(await j.pedidos()).remover, await p.menu(), await p.ordens(), await p.focoEm(), (await j.pedidos()).fechar, await p.projetoAberto()],
      [[1, 2], ['exemplo', 'terceiro'], [[1, 3]], 'projeto-3', [], 'exemplo']);
    // Pela tela "Organizar pastas", com a pasta aberta: a tela continua, e o menu fica sem projeto.
    await j.clicar(ORGANIZAR);
    await j.clicar(`${LINHA(1)} .og-remover`); await p.esperarPergunta();
    assert.deepEqual((await p.pergunta()).slice(0, 1), ['Remover "exemplo" do Terminal IA?']);
    await j.clicar(NAO);
    assert.deepEqual([await j.modal(), await p.linhas(), await p.focoEm()], [null, ['exemplo', 'terceiro'], 'og-remover-1']);
    await j.tecla('Enter'); await p.esperarPergunta();
    assert.match((await p.pergunta())[2], /^Os 2 terminais abertos nela serão fechados, e as abas/);
    await j.clicar(SIM);
    await j.ate(`!document.querySelector('${LINHA(1)}')`, 'exemplo saiu da tela');
    assert.deepEqual([await p.linhas(), await p.menu(), await p.titulo(), await p.focoEm(), await p.secoes()],
      [['terceiro'], ['terceiro'], 'Organizar pastas', 'og-remover-3', ['PASTAS', 'NO PROJETO', 'MINHA CONTA']]);
  },

  async 'pastas, remover sem ordem gravada: as outras pastas ficam onde estavam no menu, e nada é gravado'(abre) {
    const j = await abre(tres(), { projetos });
    const p = pt(j);
    await j.clicar(PASTA(3)); // abrir marca o uso: o banco passa a listar "terceiro" primeiro
    await j.ate(`${UM('.tt-rodape p')}?.textContent === 'terceiro'`, 'terceiro aberta');
    await j.clicar(PASTA(2), 'right'); await j.tecla('Down'); await j.tecla('Enter'); await p.esperarPergunta(); await j.clicar(SIM);
    await j.ate(`!document.querySelector('${PASTA(2)}')`, 'outro saiu');
    assert.deepEqual([await p.menu(), await p.ordens(), await p.projetoAberto()], [['exemplo', 'terceiro'], [], 'terceiro']);
  },

  async 'pastas, remover pela tela Organizar o projeto em uso, com dois lado a lado: a vista perde só ele, e os terminais mostram o outro'(abre) {
    const j = await abre(tres(), { projetos, config: ligada([1, 2], 1), xterms: 3 });
    const p = pt(j);
    await p.pronto(3);
    assert.deepEqual(await p.lados(), ['exemplo', 'outro em uso']);
    await j.clicar(ORGANIZAR);
    await j.clicar(`${LINHA(2)} .og-remover`); await p.esperarPergunta(); await j.clicar(SIM);
    await j.ate(`!document.querySelector('${LINHA(2)}')`, 'outro saiu da tela');
    assert.deepEqual([await p.titulo(), await p.secoes(), await p.menu()], ['Organizar pastas', ['PASTAS', 'EM exemplo', 'MINHA CONTA'], ['exemplo', 'terceiro']]);
    await j.clicar('[data-foco="nav-terminais"]');
    await p.pronto(2);
    const vistas = (await j.pedidos()).salvar.filter(([k]) => k === 'projetos.lados').map(([, v]) => v.ids);
    assert.deepEqual([await p.lados(), await p.projetoAberto(), vistas.at(-1)], [['exemplo em uso'], 'exemplo', [1]]);
  },

  async 'pastas, remover pelo "⋯" do projeto: Cancelar volta ao "⋯"; Remover fecha os terminais e, sozinho na tela, vai para o Início'(abre) {
    const j = await abre(tres(), { projetos });
    const p = pt(j);
    await j.clicar('.tt-projeto');
    assert.deepEqual(await j.menu(), ['Renomear terminal', 'Fechar projeto', 'Remover do app…']);
    await noMenu(j, 'Remover do app…'); await p.esperarPergunta();
    assert.equal((await p.pergunta())[0], 'Remover "exemplo" do Terminal IA?');
    await j.tecla('Escape');
    assert.deepEqual([await j.modal(), await j.foco(), (await j.pedidos()).remover], [null, 'Opções do projeto', []]);
    await j.clicar('.tt-projeto'); await noMenu(j, 'Remover do app…'); await p.esperarPergunta();
    await j.clicar(SIM);
    await j.ate(`document.querySelector('[data-foco="nav-inicio"]').getAttribute('aria-current') === 'page'`, 'Início');
    assert.deepEqual([await p.menu(), (await j.pedidos()).remover, (await j.pedidos()).fechar, await p.secoes()],
      [['outro', 'terceiro'], [1], [], ['PASTAS', 'NO PROJETO', 'MINHA CONTA']]);
    // No Início, os recentes também perdem a pasta removida pelo menu; o foco fica no menu.
    const recentes = () => j.js(`[...document.querySelectorAll('.bv-recente-nome')].map((s) => s.textContent)`);
    await j.ate(`document.querySelectorAll('.bv-recente').length === 2`, 'os recentes');
    assert.deepEqual(await recentes(), ['outro', 'terceiro']);
    await j.clicar(PASTA(2), 'right'); await j.tecla('Down'); await j.tecla('Enter'); await p.esperarPergunta(); await j.clicar(SIM);
    await j.ate(`document.querySelectorAll('.bv-recente').length === 1`, 'outro saiu dos recentes');
    assert.deepEqual([await recentes(), await p.menu(), await p.focoEm()], [['terceiro'], ['terceiro'], 'projeto-3']);
  },

  async 'pastas, remover o projeto aberto com outro ao lado: o outro fica com a largura toda, sem ser recriado, e com o teclado'(abre) {
    const j = await abre(tres(), { projetos, config: ligada([1, 2]), xterms: 3 });
    const p = pt(j);
    await p.pronto(3); await p.marcar();
    await j.clicar(TELA('t3'));
    assert.deepEqual(await p.lados(), ['exemplo', 'outro em uso']);
    await j.clicar(`${LADO(1)} .tt-projeto`); await noMenu(j, 'Remover do app…'); await p.esperarPergunta();
    await j.clicar(SIM);
    await j.ate(`document.querySelectorAll('#principal > section.tt:not(.tt-guardada)').length === 1`, 'outro saiu da vista');
    await j.assentar();
    assert.deepEqual([await p.lados(), await p.mesmos(), await p.menu(), (await j.pedidos()).fechar],
      [['exemplo em uso'], ['ct-t3-corpo'], ['exemplo', 'terceiro'], []]);
    assert.ok(await j.js(`!!document.activeElement.closest('#ct-t1-corpo, #ct-t2-corpo')`), 'o teclado no terminal do lado que ficou');
  },

  async 'pastas, remover a pasta com terminais vivos e trabalhando: a pergunta diz quantos; nenhum terminal das outras é recriado ou redimensionado'(abre) {
    const ts = [p1(1, 'claude'), p2(2, 'claude', { estado: 'ocupado' }), p2(3, 'codex', { estado: 'ocupado' }), p2(4, 'comum'), p3(5, 'codex')];
    const j = await abre(ts, { projetos, config: ligada([1, 3]), xterms: 2 });
    const p = pt(j);
    await p.pronto(2); await p.marcar();
    const antes = (await j.pedidos()).redimensionar.length;
    await j.clicar(PASTA(2), 'right'); await noMenu(j, 'Remover do app…'); await p.esperarPergunta();
    assert.deepEqual(await p.pergunta(), ['Remover "outro" do Terminal IA?', 'A pasta e os arquivos dela continuam no seu computador.',
      'Os 3 terminais abertos nela serão fechados (2 estão trabalhando agora), e as abas salvas dessa pasta somem.']);
    await j.clicar(SIM);
    await j.ate(`!document.querySelector('${PASTA(2)}')`, 'outro saiu');
    // Abrir e fechar o grupo, com os terminais à vista, também não mexe neles.
    await j.clicar(GRUPO); await j.clicar(GRUPO);
    await j.assentar(); await esperar(250); await j.assentar();
    assert.deepEqual([await p.lados(), await p.mesmos(), (await j.pedidos()).redimensionar.slice(antes), await p.menu()],
      [['exemplo em uso', 'terceiro'], [], [], ['exemplo', 'terceiro']]);
    // A pasta sem terminais: a pergunta fala só dos arquivos.
    j.fechar();
    const k = await abre([], { projetos: [projeto(1, 'vazia'), projeto(2, 'outra')] });
    await k.clicar(PASTA(2), 'right'); await k.tecla('Down'); await k.tecla('Enter');
    await k.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta');
    assert.deepEqual(await pt(k).pergunta(), ['Remover "outra" do Terminal IA?', 'A pasta e os arquivos dela continuam no seu computador.']);
    k.fechar();
  },

  async 'pastas, com o medidor: botão direito nas linhas com faixa; remover a pasta em uso, com terminais vivos, leva a faixa dela, e a barra de baixo passa ao lado que ficou'(abre) {
    const ts = [p1(1, 'claude'), p2(2, 'codex'), p2(3, 'claude'), p3(4, 'codex')];
    const j = await abre(ts, { projetos, config: { ...ligada([1, 2], 1), ...MEDIDOR }, xterms: 3 });
    const p = pt(j);
    await p.pronto(3);
    const medida = { porTerminal: { t1: 20, t2: 30, t3: 5, t4: 3 }, projetoPorTerminal: { t1: 1, t2: 2, t3: 2, t4: 3 }, computador: { cpu: 40 } };
    await j.consumo(medida); await j.assentar();
    assert.deepEqual([await faixas(j), await p.lados(), await barraDeBaixo(j)],
      [[['exemplo', '20%'], ['outro', '35%'], ['terceiro', '3%']], ['exemplo', 'outro em uso'], '35%']);
    await j.clicar(PASTA(2), 'right');
    assert.deepEqual([await j.menu(), await j.foco()], [ITENS_PASTA, ABRIR_EXPLORADOR]);
    await j.tecla('Down'); await j.tecla('Enter'); await p.esperarPergunta();
    assert.match((await p.pergunta())[2], /^Os 2 terminais abertos nela serão fechados, e as abas/);
    await j.clicar(SIM);
    await j.ate(`!document.querySelector('${PASTA(2)}')`, 'outro saiu');
    await j.assentar();
    assert.deepEqual([await faixas(j), await p.lados(), await barraDeBaixo(j)], [[['exemplo', '20%'], ['terceiro', '3%']], ['exemplo em uso'], '20%']);
    // Uma medida que já vinha a caminho, ainda com os terminais da pasta removida, não traz nada dela de volta; fechar e abrir o
    // grupo também não mexe nas faixas.
    await j.consumo(medida);
    await j.clicar(GRUPO); await j.clicar(GRUPO); await j.assentar();
    assert.deepEqual([await faixas(j), await barraDeBaixo(j)], [[['exemplo', '20%'], ['terceiro', '3%']], '20%']);
  },
};

// Fotos para conferir a olho: só com TELA_FOTOS=<pasta>, e sem nada a afirmar além de a tela abrir.
const FOTOS = process.env.TELA_FOTOS;
if (FOTOS) {
  const { mkdirSync, writeFileSync } = require('node:fs');
  const path = require('node:path');
  const nomes = [projeto(1, 'api-pedidos'), projeto(2, 'painel-web'), projeto(3, 'docs-internas'), projeto(4, 'site-novo')];
  const todos = () => [p1(1, 'codex'), p1(2, 'claude', { nome: 'Corrigir login' }), p2(3, 'comum'), p2(4, 'codex', { estado: 'ocupado' }),
    p2(5, 'claude', { estado: 'ocupado' }), p3(6, 'codex')];
  const foto = async (j, nome) => {
    await j.assentar(); await esperar(300); await j.assentar();
    mkdirSync(FOTOS, { recursive: true });
    writeFileSync(path.join(FOTOS, `${nome}.png`), (await j.pagina.capturePage()).toPNG());
  };
  const CODEX = '\x1b[1m› Rode os testes do módulo de pedidos\x1b[0m\r\n\r\n• Ran npm test -- pedidos\r\n  └ 48 passed, 0 failed (3,2 s)\r\n';
  Object.assign(cenarios, {
    async 'fotos de pastas: pastas no menu, com o grupo aberto e fechado, em Grafite e em Claro'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const j = await abre(todos(), { projetos: nomes, tema });
        await j.js(`window.falso.dados('t1', ${JSON.stringify(CODEX)})`);
        await j.focar(MAIS); await j.tecla('Tab', ['shift']); await j.tecla('Tab'); // o anel de foco no "+", com a dica
        await foto(j, `pastas-aberto-${tema}`);
        await j.clicar(GRUPO); await j.focar(GRUPO); await j.tecla('Tab', ['shift']); await j.tecla('Tab');
        await foto(j, `pastas-fechado-${tema}`);
        j.fechar();
      }
    },
    async 'fotos de pastas: menu do botão direito numa pasta'(abre) {
      const j = await abre(todos(), { projetos: nomes });
      await j.clicar(PASTA(2), 'right');
      await foto(j, 'pastas-botao-direito');
    },
    async 'fotos de pastas: Organizar pastas, em Grafite e em Claro, e arrastando'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const j = await abre(todos(), { projetos: nomes, tema });
        await j.clicar(ORGANIZAR);
        await j.focar(`${LINHA(2)} [aria-label="Subir painel-web"]`); await j.tecla('Tab'); await j.tecla('Down', ['alt']);
        await foto(j, `organizar-${tema}`);
        if (tema === 'grafite') {
          const a = await j.meio(`${LINHA(1)} .og-alca`);
          j.pagina.sendInputEvent({ type: 'mouseMove', ...a });
          j.pagina.sendInputEvent({ type: 'mouseDown', ...a, button: 'left', clickCount: 1 });
          for (let i = 1; i <= 6; i++) { j.pagina.sendInputEvent({ type: 'mouseMove', x: a.x, y: a.y + i * 14, modifiers: ['leftButtonDown'] }); await esperar(40); }
          await foto(j, 'organizar-arrastando');
          await j.tecla('Escape');
          j.pagina.sendInputEvent({ type: 'mouseUp', x: a.x, y: a.y + 84, button: 'left', clickCount: 1 });
        }
        j.fechar();
      }
    },
    async 'fotos de pastas: a pergunta de remover, com terminais trabalhando'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const j = await abre(todos(), { projetos: nomes, tema });
        await j.clicar(PASTA(2), 'right'); await j.tecla('Down'); await j.tecla('Enter');
        await j.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta');
        await foto(j, `pergunta-trabalhando-${tema}`);
        j.fechar();
      }
    },
    async 'fotos de pastas: com o medidor, o grupo aberto e fechado, e recolhido'(abre) {
      const j = await abre(todos(), { projetos: nomes, config: MEDIDOR });
      const medida = { porTerminal: { t1: 48.2, t2: 14, t3: 0.8, t4: 31.2, t5: 6.1, t6: 7.6 }, projetoPorTerminal: { t1: 1, t2: 1, t3: 2, t4: 2, t5: 2, t6: 3 },
        computador: { cpu: 71.3, ramUsada: 13.4 * 1024 ** 3, ramTotal: 16 * 1024 ** 3 } };
      await j.consumo(medida);
      await foto(j, 'medidor-pastas-aberto');
      await j.clicar(GRUPO); await j.consumo(medida);
      await foto(j, 'medidor-pastas-fechado');
      await j.clicar(GRUPO); await j.clicar('.lateral-alternar'); await j.consumo(medida);
      await foto(j, 'medidor-pastas-recolhido');
    },
    async 'fotos de pastas: menu recolhido, com o botão direito numa pasta'(abre) {
      const j = await abre(todos(), { projetos: nomes, config: { 'sidebar.recolhida': '1' } });
      await foto(j, 'pastas-recolhido');
      await j.clicar(PASTA(3), 'right');
      await foto(j, 'pastas-recolhido-botao-direito');
    },
  });
}

module.exports = cenarios;
