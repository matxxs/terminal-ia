// Testes do menu lateral sem "Uso e custos", "Aparência e temas" e "Atalhos", e de Configurações com o menu interno
// (Conta | Tema, Atalhos | Parâmetros | Sobre). Quem roda é janela.cjs. Com TELA_FOTOS=<pasta>, um teste a mais grava as fotos.
// O conteúdo de Sobre (atualização) está em atualizacao.cjs.
const assert = require('node:assert/strict');
const { aba, esperar, projeto, ruins, term } = require('./apoio.cjs');

const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro')];
const C = ['control'];
const titulo = (j) => j.js(`document.querySelector('#principal h1').textContent`);
/** A seção marcada no menu interno; null fora de Configurações. */
const atual = (j) => j.js(`document.querySelector('.cf-menu [aria-current="page"]')?.dataset.secao ?? null`);
/** O menu interno como se vê: cada item ("*" no da seção à vista) e "|" no lugar de cada linha. */
const menuInterno = (j) => j.js(`[...document.querySelector('.cf-menu').children].map((e) => e.tagName === 'HR' ? '|' : e.textContent + (e.getAttribute('aria-current') === 'page' ? '*' : ''))`);
/** Títulos da seção aberta, com o nível. */
const titulos = (j) => j.js(`[...document.querySelectorAll('.cf-conteudo :is(h2, h3)')].filter((h) => !h.closest('.ap-grade, .at-grupo')).map((h) => h.tagName + ' ' + h.textContent)`);
/** Menu interno ao lado da seção: [largura do menu, espaço até a seção, os dois começam na mesma altura]. */
const aoLado = async (j) => {
  const [menu, conteudo] = [await j.caixa('.cf-menu'), await j.caixa('.cf-conteudo')];
  return [Math.round(menu.largura), Math.round(conteudo.x - menu.direita), menu.y === conteudo.y];
};
const temasGravados = async (j) => (await j.pedidos()).salvar.filter(([chave]) => chave === 'temas.importados');

const testes = {
  async 'menu: "Uso e custos", "Aparência e temas" e "Atalhos" saíram; em MINHA CONTA ficam CLIs e modelos e Configurações'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    for (const recolhida of [false, true]) {
      const itens = await j.js(`[...document.querySelectorAll('#lateral nav .nav-item')].map((b) => b.getAttribute('aria-label') ?? b.querySelector('.nav-rotulo').textContent)`);
      for (const nome of ['Uso e custos', 'Aparência e temas', 'Atalhos']) assert.ok(!itens.some((i) => i.startsWith(nome)), `${nome}, ${recolhida ? 'recolhida' : 'aberta'}`);
      const conta = await j.js(`(() => { const s = [...document.querySelectorAll('#lateral .nav-secao')].at(-1); const depois = [];
        for (let e = s.nextElementSibling; e; e = e.nextElementSibling) depois.push(e.dataset.foco);
        return [s.textContent, depois]; })()`);
      assert.deepEqual(conta, ['MINHA CONTA', ['nav-clis', 'nav-configuracoes']], recolhida ? 'recolhida' : 'aberta');
      await j.clicar('.lateral-alternar'); await j.assentar();
    }
    assert.equal(await j.js(`document.querySelectorAll('[data-foco="nav-uso"], [data-foco="nav-aparencia"], [data-foco="nav-atalhos"]').length`), 0);
  },

  async 'Configurações: menu interno Conta | linha | Tema, Atalhos | linha | Parâmetros | linha | Sobre; cada item abre a sua seção e só ela fica marcada'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    await j.clicar('[data-foco="nav-configuracoes"]');
    assert.deepEqual(await menuInterno(j), ['Conta*', '|', 'Tema', 'Atalhos', '|', 'Parâmetros', '|', 'Sobre']);
    assert.deepEqual(await j.js(`(() => { const m = document.querySelector('.cf-menu'); return [m.tagName, m.getAttribute('aria-label'), m.querySelectorAll('button[type="button"]').length]; })()`),
      ['NAV', 'Seções de Configurações', 5]);
    // As linhas aparecem: uma borda de 1px na largura do menu (em cima da seção, numa janela estreita, ficam em pé).
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.cf-menu hr')].map((h) => { const s = getComputedStyle(h); return [s.borderTopWidth, s.borderTopStyle, h.getBoundingClientRect().width >= h.parentElement.clientWidth / 2]; })`),
      Array(3).fill(['1px', 'solid', true]));
    // Ao lado da seção, com a barra lateral aberta e recolhida: as medidas do menu não vêm do nav da barra lateral.
    assert.deepEqual(await aoLado(j), [140, 28, true], 'barra aberta');
    await j.clicar('.lateral-alternar'); await j.assentar();
    assert.deepEqual(await aoLado(j), [140, 28, true], 'barra recolhida');
    await j.clicar('.lateral-alternar'); await j.assentar();
    // Alvos de 32px ou mais e texto de 12px ou mais.
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.cf-menu button')].map((b) => { const r = b.getBoundingClientRect(); return [r.width >= 32 && r.height >= 32, parseFloat(getComputedStyle(b).fontSize) >= 12]; })`),
      Array(5).fill([true, true]));
    for (const [secao, nome] of [['tema', 'Tema'], ['atalhos', 'Atalhos'], ['parametros', 'Parâmetros'], ['sobre', 'Sobre'], ['conta', 'Conta']]) {
      await j.clicar(`.cf-menu [data-secao="${secao}"]`);
      assert.deepEqual([await titulo(j), (await titulos(j))[0], await atual(j), await j.js(`document.querySelectorAll('.cf-menu [aria-current]').length`)],
        ['Configurações', `H2 ${nome}`, secao, 1], secao);
    }
    // A seção à vista não se distingue só pela cor: tem a barra de acento e o negrito.
    assert.deepEqual(await j.js(`[document.querySelector('[data-secao="conta"]'), document.querySelector('[data-secao="tema"]')].map((b) => { const s = getComputedStyle(b); return [s.fontWeight, s.boxShadow !== 'none']; })`),
      [['600', true], ['500', false]]);
    // Tema e Atalhos são as telas de antes, inteiras.
    await j.clicar('.cf-menu [data-secao="tema"]');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.ap-aba')].map((a) => a.textContent.replace(/\\(\\d+\\)/, '(n)'))`), ['Explorar biblioteca', 'Instalados (n)', 'Criar o meu']);
    assert.equal(await j.js(`document.querySelector('.ap-importar').textContent`), 'Importar arquivo de tema…');
    await j.clicar('.cf-menu [data-secao="atalhos"]');
    assert.deepEqual(await j.js(`[document.querySelectorAll('.at-linha[data-acao]').length, document.querySelectorAll('.at-fixa').length, document.querySelector('.at-todos').textContent, document.getElementById('at-busca').placeholder]`),
      [17, 4, 'Restaurar todos', 'Buscar ação ou tecla…']); // 15 + as duas da aba de arquivo (Ctrl+↓ e Ctrl+↑); e as 4 fixas do editor
  },

  async 'Configurações: Conta tem só "Seu nome"; Parâmetros tem as caixas de hoje, na ordem e com os textos de hoje'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    await j.configuracoes('conta');
    assert.deepEqual(await titulos(j), ['H2 Conta', 'H3 Seu nome']);
    assert.deepEqual(await j.js(`[document.getElementById('cf-nome').labels[0].textContent, document.getElementById('cf-nome').value, document.querySelectorAll('.cf-conteudo input').length]`), ['Nome', 'Teste', 1]);
    await j.clicar('.cf-menu [data-secao="parametros"]');
    assert.deepEqual(await titulos(j), ['H2 Parâmetros', 'H3 Terminais', 'H3 Arquivos', 'H3 IA do Chat', 'H3 Conflito de git']);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.cf-conteudo :is(input, select)')].map((c) => [c.id, c.type])`), [
      ['cf-cpu-pastas', 'checkbox'], ['cf-cpu', 'checkbox'], ['cf-paineis', 'checkbox'], ['cf-lados', 'checkbox'], ['cf-historico', 'select-one'], ['cf-codex-tela-cheia', 'checkbox'], ['cf-salvar-sozinho', 'checkbox'],
      ['cf-ia-claude', 'radio'], ['cf-ia-codex', 'radio'], ['cf-comando-agente', 'text'],
    ]);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.cf-conteudo input[type="checkbox"]')].map((c) => [c.labels[0].textContent, document.getElementById(c.getAttribute('aria-describedby')).textContent])`), [
      ['Mostrar consumo nas pastas do menu', 'Uma faixa com a CPU no lugar do ícone da pasta; a RAM e cada terminal aparecem passando o mouse.'],
      ['Mostrar consumo na barra de baixo', 'CPU e RAM do computador, à direita; passando o mouse, a CPU de cada IA do projeto aberto.'],
      ['Abrir painéis dos subagentes do Claude', 'Vale para os próximos terminais do Claude que você abrir.'],
      ['Mostrar dois projetos lado a lado', 'Na tela de terminais, clique em outro projeto no menu para abrir ao lado.'],
      ['Codex sem histórico no terminal', 'Deixe desligado para rolar a conversa com a roda do mouse. Ligue só se o Codex não abrir. Vale para os terminais abertos depois da mudança.'],
      ['Salvar sozinho os arquivos editados', 'Grava o arquivo um segundo depois que você para de digitar e ao trocar de aba. Desmarcado, você salva com Ctrl+S e o app pergunta antes de fechar um arquivo não salvo.'],
    ]);
    assert.equal(await j.js(`document.getElementById('cf-salvar-sozinho').closest('.cf-bloco').getAttribute('aria-labelledby')`), 'cf-arquivos-t');
    // Cada caixa ainda grava a sua opção, também depois de sair de Parâmetros e voltar.
    const CAIXAS = ['cf-cpu-pastas', 'cf-cpu', 'cf-paineis', 'cf-lados', 'cf-salvar-sozinho'];
    for (const id of CAIXAS) await j.clicar(`label:has(#${id})`);
    await j.clicar('.cf-menu [data-secao="conta"]'); await j.clicar('.cf-menu [data-secao="parametros"]');
    assert.deepEqual(await j.js(`${JSON.stringify(CAIXAS)}.map((id) => document.getElementById(id).checked)`), [true, true, false, true, true]);
    const gravadas = new Set((await j.pedidos()).salvar.map(([k]) => k));
    assert.deepEqual(['cpu.pastas', 'cpu.mostrar', 'subagentes.paineis', 'projetos.ladoALado', 'arquivos.salvarSozinho'].filter((k) => !gravadas.has(k)), []);
  },

  async 'Parâmetros: "Comando do agente de conflito" grava o comando conferido, avisa o que não serve e cabe na janela mínima'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, largura: 884, altura: 561 });
    await j.configuracoes('parametros');
    assert.deepEqual(await j.js(`(() => { const e = document.getElementById('cf-comando-agente');
      return [e.labels[0].textContent, e.value, e.maxLength, e.placeholder, document.getElementById(e.getAttribute('aria-describedby')).textContent]; })()`),
      ['Comando do agente de conflito', '', 80, '/altis-git-merge',
        'Vazio: o pedido padrão vai para a IA do Chat. Preenchido (ex.: /altis-git-merge): o comando vai na frente do pedido.']);
    const escrever = (t) => j.js(`(() => { const e = document.getElementById('cf-comando-agente'); e.value = ${JSON.stringify(t)}; e.dispatchEvent(new Event('input')); })()`);
    // a ajuda fica abaixo da linha do campo, sem sobrepor
    assert.equal(await j.js(`(() => { const e = document.getElementById('cf-comando-agente'); const d = document.getElementById('cf-comando-agente-d');
      return d.getBoundingClientRect().top >= e.closest('.bv-linha').getBoundingClientRect().bottom; })()`), true);
    // o que não serve: avisa ao digitar, com o motivo, e Salvar não grava
    await j.js(`document.getElementById('cf-comando-agente').scrollIntoView({ block: 'center' })`); // abaixo da dobra na janela mínima
    await escrever('/altis-git-merge "x"');
    assert.deepEqual(await j.js(`[document.getElementById('cf-comando-agente-erro').textContent, document.getElementById('cf-comando-agente').getAttribute('aria-invalid')]`),
      ['Sem aspas, % nem !.', 'true']);
    await j.clicar('.cf-comando-agente-salvar');
    assert.deepEqual((await j.pedidos()).salvar.filter(([k]) => k === 'conflito.comandoAgente'), []);
    // o que serve: grava sem os espaços das pontas
    await escrever('  /altis-git-merge  ');
    assert.equal(await j.js(`document.getElementById('cf-comando-agente-erro').textContent`), '');
    await j.clicar('.cf-comando-agente-salvar');
    await j.ate(`window.falso.pedidos().salvar.some(([k]) => k === 'conflito.comandoAgente')`, 'gravou o comando');
    assert.deepEqual((await j.pedidos()).salvar.filter(([k]) => k === 'conflito.comandoAgente'), [['conflito.comandoAgente', '/altis-git-merge']]);
    assert.equal(await j.js(`document.getElementById('cf-comando-agente').value`), '/altis-git-merge');
    // volta a Parâmetros: o valor gravado aparece
    await j.clicar('.cf-menu [data-secao="conta"]'); await j.clicar('.cf-menu [data-secao="parametros"]');
    await j.ate(`document.getElementById('cf-comando-agente').value === '/altis-git-merge'`, 'valor gravado');
    // 80 caracteres na janela mínima: nada passa da largura
    await escrever('/' + 'x'.repeat(79));
    assert.equal(await j.js(`(() => { const p = document.getElementById('principal'); const e = document.getElementById('cf-comando-agente');
      const b = e.closest('.cf-bloco').getBoundingClientRect(); const c = e.getBoundingClientRect();
      return p.scrollWidth <= p.clientWidth && c.right <= b.right; })()`), true);
  },

  async 'Parâmetros: "Linhas guardadas por terminal" tem as 4 opções com 10.000 por padrão, grava, continua ao reabrir e cabe na janela mínima'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, largura: 884, altura: 561 });
    await j.configuracoes('parametros');
    assert.deepEqual(await titulos(j), ['H2 Parâmetros', 'H3 Terminais', 'H3 Arquivos', 'H3 IA do Chat', 'H3 Conflito de git']);
    const campo = () => j.js(`(() => { const e = document.getElementById('cf-historico');
      return [e.tagName, e.labels[0].textContent, [...e.options].map((o) => [o.value, o.textContent]), e.value, e.closest('.cf-bloco').getAttribute('aria-labelledby'),
        document.getElementById(e.getAttribute('aria-describedby')).textContent]; })()`);
    const [tag, rotulo, opcoes, valor, bloco, ajuda] = await campo();
    assert.deepEqual([tag, rotulo, opcoes, valor, bloco], ['SELECT', 'Linhas guardadas por terminal',
      [['5000', '5.000'], ['10000', '10.000'], ['20000', '20.000'], ['50000', '50.000']], '10000', 'cf-terminais-t']);
    assert.ok(ajuda.includes('Mais linhas usam mais memória') && ajuda.includes('120 MB') && ajuda.includes('25 MB') && ajuda.includes('Contam as abas de todas as pastas já abertas'), ajuda);
    // alvo de 32px, texto de 12px, a ajuda abaixo do campo sem sobrepor, e nada passa da largura
    await j.js(`document.getElementById('cf-historico').scrollIntoView({ block: 'center' })`);
    assert.equal(await j.js(`(() => { const e = document.getElementById('cf-historico'); const d = document.getElementById('cf-historico-d'); const r = e.getBoundingClientRect();
      const p = document.getElementById('principal'); const b = e.closest('.cf-bloco').getBoundingClientRect();
      return r.height >= 32 && parseFloat(getComputedStyle(e).fontSize) >= 12 && parseFloat(getComputedStyle(d).fontSize) >= 12
        && d.getBoundingClientRect().top >= e.closest('.cf-campo, .bv-linha, div').getBoundingClientRect().bottom - 1 && r.right <= b.right && p.scrollWidth <= p.clientWidth; })()`), true);
    await j.js(`(() => { const e = document.getElementById('cf-historico'); e.value = '20000'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await j.ate(`window.falso.pedidos().salvar.some(([k]) => k === 'terminais.historico')`, 'gravou as linhas');
    assert.deepEqual((await j.pedidos()).salvar.filter(([k]) => k === 'terminais.historico'), [['terminais.historico', 20000]]);
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent === 'Linhas guardadas por terminal: 20.000.')`, 'aviso de salvo');
    await j.clicar('.cf-menu [data-secao="conta"]'); await j.clicar('.cf-menu [data-secao="parametros"]');
    assert.equal((await campo())[3], '20000');
  },

  async 'Parâmetros: "Codex sem histórico no terminal" vem desligado, grava true ao ligar, continua ao reabrir e cabe na janela mínima'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, largura: 884, altura: 561 });
    await j.configuracoes('parametros');
    const campo = () => j.js(`(() => { const e = document.getElementById('cf-codex-tela-cheia');
      return [e.type, e.labels[0].textContent, e.checked, e.closest('.cf-bloco').getAttribute('aria-labelledby'), document.getElementById(e.getAttribute('aria-describedby')).textContent]; })()`);
    assert.deepEqual(await campo(), ['checkbox', 'Codex sem histórico no terminal', false, 'cf-terminais-t',
      'Deixe desligado para rolar a conversa com a roda do mouse. Ligue só se o Codex não abrir. Vale para os terminais abertos depois da mudança.']);
    await j.js(`document.getElementById('cf-codex-tela-cheia').scrollIntoView({ block: 'center' })`);
    assert.equal(await j.js(`(() => { const e = document.getElementById('cf-codex-tela-cheia'); const l = e.labels[0]; const d = document.getElementById('cf-codex-tela-cheia-d');
      const p = document.getElementById('principal'); const b = e.closest('.cf-bloco').getBoundingClientRect();
      return l.getBoundingClientRect().height >= 32 && parseFloat(getComputedStyle(d).fontSize) >= 12 && d.getBoundingClientRect().top >= l.getBoundingClientRect().bottom - 1
        && l.getBoundingClientRect().right <= b.right && d.getBoundingClientRect().right <= b.right && p.scrollWidth <= p.clientWidth; })()`), true);
    await j.clicar('label:has(#cf-codex-tela-cheia)');
    await j.ate(`window.falso.pedidos().salvar.some(([k]) => k === 'codex.telaCheia')`, 'gravou a opção');
    assert.deepEqual((await j.pedidos()).salvar.filter(([k]) => k === 'codex.telaCheia'), [['codex.telaCheia', true]]);
    await j.clicar('.cf-menu [data-secao="conta"]'); await j.clicar('.cf-menu [data-secao="parametros"]');
    assert.equal((await campo())[2], true);
    // não gravou: a caixa volta, e o aviso diz o nome da opção
    await j.falhar('salvar');
    await j.js(`document.getElementById('cf-codex-tela-cheia').scrollIntoView({ block: 'center' })`);
    await j.clicar('label:has(#cf-codex-tela-cheia)');
    assert.deepEqual([(await campo())[2], await j.avisos()], [true, ['Não foi possível salvar a opção “Codex sem histórico no terminal”.']]);
  },

  async 'terminal: guarda 10.000 linhas por padrão (a primeira de 9.000 continua no histórico) e muda na hora ao salvar em Parâmetros'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    const enviar = (de, ate) => j.js(`(() => { for (let i = ${de}; i <= ${ate}; i++) window.falso.dados('t1', 'linha ' + i + '\\r\\n'); })()`);
    // sobe ao começo do histórico e devolve a primeira linha que se vê
    const primeira = () => j.js(`[...document.querySelectorAll('#ct-t1-corpo .xterm-rows > div')].map((d) => d.textContent.replace(/\\u00a0/g, ' ').trim()).find(Boolean)`);
    const topo = async () => {
      await j.clicar(aba('t1')); // o foco no terminal: Shift+PageUp sobe uma página do histórico
      let antes = null;
      for (let i = 0; i < 60; i++) { // o quadro só se desenha ao capturar (assentar); para quando a primeira linha para de mudar
        for (let n = 0; n < 60; n++) j.descer('PageUp', ['shift']);
        await j.assentar();
        const agora = await primeira();
        if (agora === antes) break;
        antes = agora;
      }
      return antes;
    };
    await enviar(1, 9000);
    await j.ate(`document.querySelector('#ct-t1-corpo .xterm-rows').textContent.includes('linha 9000')`, 'as 9.000 linhas chegaram');
    assert.equal(await topo(), 'linha 1', 'com o padrão, a linha 1 continua no histórico');
    // com 20.000 salvo, o histórico em uso do terminal já aberto cresce: mais 9.000 linhas, e a primeira continua lá
    await j.configuracoes('parametros');
    await j.js(`(() => { const e = document.getElementById('cf-historico'); e.value = '20000'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await j.ate(`window.falso.pedidos().salvar.some(([k]) => k === 'terminais.historico')`, 'gravou as linhas');
    await j.clicar('[data-foco="projeto-1"]');
    await j.clicar(aba('t1')); await j.tecla('a'); // digitar leva a vista de volta ao fim, onde as linhas novas aparecem
    await enviar(9001, 18000);
    await j.ate(`document.querySelector('#ct-t1-corpo .xterm-rows').textContent.includes('linha 18000')`, 'as 18.000 linhas chegaram');
    assert.equal(await topo(), 'linha 1', 'com 20.000, a linha 1 continua entre 18.000');
  },

  async 'Configurações pelo teclado: Tab chega ao menu, setas, Home e End andam, Enter e Espaço abrem, e o foco fica no item'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    await j.clicar('[data-foco="nav-configuracoes"]');
    await j.tecla('Tab');
    assert.deepEqual([await j.foco(), await j.js(`document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none'`)], ['Conta', true], 'foco à vista');
    for (const [tecla, nome] of [['Down', 'Tema'], ['Down', 'Atalhos'], ['Down', 'Parâmetros'], ['Down', 'Sobre'], ['Down', 'Conta'], ['Up', 'Sobre'],
      ['Home', 'Conta'], ['End', 'Sobre'], ['Left', 'Parâmetros'], ['Right', 'Sobre'], ['Left', 'Parâmetros']]) {
      await j.tecla(tecla);
      assert.equal(await j.foco(), nome, tecla);
    }
    assert.equal(await atual(j), 'conta', 'as setas só levam o foco');
    await j.tecla('Enter');
    assert.deepEqual([await atual(j), await j.foco(), (await titulos(j))[0]], ['parametros', 'Parâmetros', 'H2 Parâmetros']);
    await j.tecla('Up'); await j.tecla('Up'); await j.tecla('Space');
    assert.deepEqual([await atual(j), await j.foco(), (await titulos(j))[0]], ['tema', 'Tema', 'H2 Tema']);
    // Tab passa pelos itens que vêm depois e entra na seção.
    for (const nome of ['Atalhos', 'Parâmetros', 'Sobre', 'Importar arquivo de tema…']) { await j.tecla('Tab'); assert.equal(await j.foco(), nome); }
    await j.tecla('Tab', ['shift']); await j.tecla('Tab', ['shift']);
    assert.equal(await j.foco(), 'Parâmetros');
  },

  async 'Configurações abre na última seção usada (Conta na primeira vez), pelo atalho e pelo menu; o nome no rodapé abre Conta'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    await j.clicar(aba('t1'));
    await j.tecla(',', C);
    assert.deepEqual([await titulo(j), await atual(j)], ['Configurações', 'conta'], 'na primeira vez');
    await j.clicar('.cf-menu [data-secao="atalhos"]');
    await j.clicar('[data-foco="nav-terminais"]');
    await j.ate(`document.querySelectorAll('.xterm-screen').length === 1`, 'terminais');
    await j.clicar(aba('t1')); await j.tecla(',', C);
    assert.deepEqual([await titulo(j), await atual(j)], ['Configurações', 'atalhos'], 'atalho');
    await j.clicar('[data-foco="nav-inicio"]'); await j.clicar('[data-foco="nav-configuracoes"]');
    assert.equal(await atual(j), 'atalhos', 'item do menu lateral');
    // O nome no rodapé: Conta, de dentro de Configurações e de outra tela; e Conta passa a ser a última.
    await j.clicar('.cf-menu [data-secao="parametros"]');
    await j.clicar('[data-foco="perfil"]');
    assert.deepEqual([await atual(j), await j.js(`!!document.getElementById('cf-nome')`)], ['conta', true], 'rodapé, em Configurações');
    await j.clicar('.cf-menu [data-secao="tema"]'); await j.clicar('[data-foco="nav-chat"]');
    await j.clicar('[data-foco="perfil"]');
    assert.equal(await atual(j), 'conta', 'rodapé, de outra tela');
    await j.clicar('[data-foco="nav-inicio"]'); await j.tecla(',', C);
    assert.equal(await atual(j), 'conta');
    assert.equal(await j.js(`document.querySelector('[data-foco="nav-configuracoes"]').getAttribute('aria-current')`), 'page');
  },

  async 'editor de tema com mudanças: "Sair sem salvar?" ao trocar de seção, pelo mouse e pelo teclado, e ao sair de Configurações pelo rodapé'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    const nome = () => j.js(`document.getElementById('ed-nome')?.value ?? null`);
    const editar = async (letra) => { await j.clicar('#ap-aba-criar'); await j.clicar('#ed-nome'); await j.tecla(letra); };
    await j.configuracoes('tema'); await editar('a');
    await j.clicar('.cf-menu [data-secao="atalhos"]');
    assert.equal(await j.modal(), 'Sair sem salvar?');
    await j.tecla('Escape');
    assert.deepEqual([await j.modal(), await atual(j), await nome()], [null, 'tema', 'a'], 'ficar');
    await j.focar('.cf-menu [data-secao="parametros"]'); await j.tecla('Enter');
    assert.equal(await j.modal(), 'Sair sem salvar?', 'pelo teclado');
    await j.clicar('#modal-acoes .btn-primario'); await esperar(200);
    assert.deepEqual([await j.modal(), await atual(j), await nome(), await j.js(`!!document.getElementById('cf-cpu')`)], [null, 'parametros', null, true], 'sair');
    // Sem mudanças no editor, troca direto.
    await j.clicar('.cf-menu [data-secao="tema"]'); await j.clicar('#ap-aba-criar'); await j.clicar('.cf-menu [data-secao="conta"]');
    assert.deepEqual([await j.modal(), await atual(j)], [null, 'conta']);
    // O nome no rodapé (Conta) também pergunta.
    await j.clicar('.cf-menu [data-secao="tema"]'); await editar('b');
    await j.clicar('[data-foco="perfil"]');
    assert.equal(await j.modal(), 'Sair sem salvar?', 'rodapé');
    await j.tecla('Escape');
    assert.deepEqual([await atual(j), await nome()], ['tema', 'b'], 'rodapé: ficar');
    await j.clicar('[data-foco="perfil"]'); await j.clicar('#modal-acoes .btn-primario'); await esperar(200);
    assert.deepEqual([await j.modal(), await atual(j), await j.js(`!!document.getElementById('cf-nome')`)], [null, 'conta', true], 'rodapé: sair');
    assert.deepEqual(await temasGravados(j), []);
  },

  async 'Configurações: menu interno e títulos das seções com texto de 12px ou mais e contraste AA nos 13 temas'(abre) {
    const j = await abre([term(1, 'claude')], { projetos });
    await j.configuracoes('tema');
    const RAIZ = '.cf > .tela-cabeca *, .cf-menu *, .cf-conteudo > section > .tela-cabeca :is(h2, .tela-sub)';
    const quantos = await j.js(`document.querySelectorAll('.ap-tema').length`);
    const fundos = new Set();
    for (let i = 0; i < quantos; i++) {
      const cartao = `document.querySelectorAll('.ap-tema')[${i}]`;
      for (let k = 0; k < 2 && !(await j.js(`${cartao}.matches('.ap-ativo')`)); k++) { await j.js(`${cartao}.querySelector('.ap-acao').click()`); await esperar(80); } // baixa e depois aplica
      fundos.add(await j.js(`document.documentElement.style.cssText`));
      assert.deepEqual(await ruins(j, RAIZ), [], `tema ${i + 1}, Tema`);
      await j.clicar('.cf-menu [data-secao="parametros"]');
      assert.deepEqual(await ruins(j, RAIZ), [], `tema ${i + 1}, Parâmetros`);
      await j.clicar('.cf-menu [data-secao="tema"]');
    }
    assert.deepEqual([quantos, fundos.size], [13, 13]);
  },

  async 'Configurações na janela mínima: o menu interno vai para cima da seção, em linha, e nada passa da largura'(abre) {
    const j = await abre([term(1, 'claude')], { projetos, largura: 884, altura: 561 });
    for (const secao of ['conta', 'tema', 'atalhos', 'parametros', 'sobre']) {
      await j.configuracoes(secao);
      // Em cima, só o título "Configurações" (sem frase) e o menu; a frase que explica é a da seção.
      assert.deepEqual(await j.js(`[...document.querySelector('.cf > .tela-cabeca').querySelectorAll('h1, p')].map((e) => e.tagName + ' ' + e.textContent)`),
        ['H1 Configurações'], secao);
      const [menu, conteudo] = [await j.caixa('.cf-menu'), await j.caixa('.cf-conteudo')];
      assert.ok(menu.baixo <= conteudo.y && menu.altura <= 60, `${secao}: ${JSON.stringify([menu, conteudo])}`);
      assert.deepEqual(await j.js(`(() => { const p = document.getElementById('principal'); return [p.scrollWidth <= p.clientWidth,
        [...document.querySelectorAll('.cf-menu hr')].map((h) => { const s = getComputedStyle(h); return [s.borderLeftWidth, s.borderLeftStyle, h.getBoundingClientRect().height >= 16]; })]; })()`),
      [true, Array(3).fill(['1px', 'solid', true])], secao);
    }
    // Com a barra lateral recolhida há largura: o menu volta para o lado, com a mesma largura e o mesmo espaço.
    await j.clicar('.lateral-alternar'); await j.assentar();
    assert.deepEqual(await aoLado(j), [140, 28, true]);
  },
};

if (process.env.TELA_FOTOS) {
  Object.assign(testes, {
    async 'fotos: menu e Configurações nas cinco seções, em Grafite e Claro, a 1280x800 e na janela mínima'(abre) {
      for (const [tema, largura, altura] of [['grafite', 1280, 800], ['claro', 1280, 800], ['grafite', 884, 561], ['claro', 884, 561]]) {
        const j = await abre([term(1, 'claude'), term(2, 'codex')], { projetos, tema, largura, altura });
        await j.foto(`menu-${tema}-${largura}x${altura}`);
        for (const secao of ['conta', 'tema', 'atalhos', 'parametros', 'sobre']) {
          await j.configuracoes(secao);
          await j.js(`document.activeElement.blur()`); // a foto sem o anel de foco do clique
          await j.foto(`configuracoes-${secao}-${tema}-${largura}x${altura}`);
        }
        j.fechar();
      }
    },
  });
}

module.exports = testes;
