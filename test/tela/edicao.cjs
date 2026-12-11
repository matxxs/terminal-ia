// Etapa 2 do painel Arquivos: desfazer um trecho (ou as linhas marcadas) e editar o arquivo na aba dele, com Ctrl+S, a
// pergunta antes de fechar e "Salvar sozinho". Os arquivos estão em memória (preload-falso.cjs), que grava como o main:
// conferindo a versão (o hash do texto) e mantendo as quebras de linha. Gravar de verdade está em test/arquivos-gravar.test.ts.
// Nenhuma tecla de copiar, recortar ou colar é mandada (apoio.cjs recusa).
const assert = require('node:assert/strict');
const { aba, esperar, projeto, term } = require('./apoio.cjs');

const PAINEL = '.aq-painel';
const LINHA = (c) => `.aq-item[data-caminho="${c}"]`;
const VISTA = '.aq-vista:not([hidden])';
const ABA_ARQ = '.ab-item-arquivo .ab-aba';
const BTN = `${VISTA} > .aq-desfazer`;
const SELECAO = `${VISTA} > .aq-selecao`;
const DESFEITO = `${VISTA} > .aq-desfeito`;
const EDITAR = `${VISTA} .aq-editar`;
const TEXTO = `${VISTA} .ed-texto`;
/** A linha `i` da vista de leitura (blocos de 200). */
const NA_VISTA = (i) => `${VISTA} .aq-bloco:nth-child(${Math.floor(i / 200) + 1}) > .aq-l:nth-child(${(i % 200) + 1})`;
const PEDIDO_CAMINHO = 'src/Vendas/uPedido.pas';

// uPedido.pas como no desenho: a linha 14 é nova, a 27 mudou e as 28 e 29 são novas. O `head` (o último commit) faz o
// preload falso refazer a marca e os trechos depois de cada gravação.
const INICIO = [
  'unit uPedido;', '', 'interface', '', 'uses', '  System.SysUtils, System.Classes, uConexao;', '', 'type', '  TPedido = class',
  '  private', '    FNumero: Integer;', '    FItens: TList;', '  public', '    // soma os itens, já com o desconto à vista',
  '    function Total: Currency;', '    procedure Gravar;', '  end;', '', 'implementation', '', 'function TPedido.Total: Currency;',
  'var', '  I: Integer;', 'begin', '  Result := 0;', '  for I := 0 to FItens.Count - 1 do',
  '    Result := Result + TItem(FItens[I]).Valor * 0.95;', '  if Result = 0 then', "    raise Exception.Create('Pedido sem itens válidos');",
  'end;', '',
];
const ANTIGA = '    Result := Result + TItem(FItens[I]).Valor;';
const HEAD = [...INICIO.slice(0, 13), ...INICIO.slice(14, 26), ANTIGA, ...INICIO.slice(29)];
const GERAR = {
  modelo: 'procedure TPedido.Passo{i};\r\nbegin\r\n  { passo {i} da gravação }\r\n  FNumero := FNumero + {i};\r\nend;\r\n\r\n',
  vezes: 30, fim: 'initialization\r\nfinalization\r\nend.\r\n',
};
const crlf = (linhas) => linhas.join('\r\n') + '\r\n';
const pas = (o = {}) => ({ texto: crlf(INICIO), gerar: GERAR, head: { texto: crlf(HEAD), gerar: GERAR }, codificacao: 'Windows-1252', ...o });
const T1 = { linha: 13, novas: 1, antigas: [] };
const T2 = { linha: 26, novas: 3, antigas: [ANTIGA] };

const ARQUIVOS = {
  1: {
    git: true,
    escondidas: {},
    arquivos: {
      [PEDIDO_CAMINHO]: pas(),
      'src/Vendas/uCliente.pas': { texto: 'unit uCliente;\r\n\r\ninterface\r\n\r\nimplementation\r\n\r\nend.\r\n', codificacao: 'Windows-1252' },
      'src/Vendas/uTravado.pas': { ...pas(), bloqueio: 'so-leitura' },
      'dados/grande.sql': { texto: '', gerar: { modelo: "insert into pedidos values ({i}, 'Pedido {i}');\n", vezes: 2000 }, cortado: { bytesLidos: 1047552, bytesTotal: 3617587 } },
      'README.md': { texto: '# erp-vendas\n\nSistema de vendas.\n' },
    },
  },
};
const projetos = [projeto(1, 'erp-vendas')];
const base = (o = {}) => ({ projetos, arquivos: ARQUIVOS, ...o });

/** Ajudas da aba de arquivo. */
function ed(j) {
  const e = {
    conta: () => j.js(`(() => { const c = document.querySelector('${VISTA} .aq-conta'); return c.hidden ? null : c.textContent; })()`),
    disco: (c = PEDIDO_CAMINHO) => j.js(`window.falso.textoArquivo(1, ${JSON.stringify(c)})`),
    desfeito: () => j.js(`(() => { const d = document.querySelector('${DESFEITO}'); return !d || d.hidden ? null : d.querySelector('.aq-desfeito-t').textContent; })()`),
    abas: () => j.js(`[...document.querySelectorAll('${ABA_ARQ}')].map((a) => a.getAttribute('aria-label') + (a.ariaSelected === 'true' ? ' *' : ''))`),
    valor: () => j.js(`document.querySelector('${TEXTO}').value`),
    /** A linha (0…) do cursor no editor. */
    cursor: () => j.js(`(() => { const t = document.querySelector('${TEXTO}'); return t.value.slice(0, t.selectionStart).split('\\n').length - 1; })()`),
    notas: () => j.js(`[...document.querySelectorAll('${VISTA} .aq-nota')].map((p) => p.firstChild.textContent)`),
    botoes: () => j.js(`[...document.querySelectorAll('#modal-acoes button')].map((b) => b.textContent)`),
    async clicarNoModal(rotulo) { await e.clicarTexto('#modal-acoes button', rotulo); },
    /** Clica, com o mouse, no elemento de `seletor` que tem este texto. */
    async clicarTexto(seletor, texto) {
      await j.js(`(() => { document.querySelector('[data-teste]')?.removeAttribute('data-teste');
        [...document.querySelectorAll(${JSON.stringify(seletor)})].find((b) => b.textContent === ${JSON.stringify(texto)}).setAttribute('data-teste', 'x'); })()`);
      await j.clicar('[data-teste="x"]');
    },
    async abrir(caminho = PEDIDO_CAMINHO) {
      if (await j.js(`document.querySelector('${PAINEL}').hidden`)) {
        await j.clicar('.tt-arquivos');
        await j.ate(`document.querySelectorAll('.aq-item').length > 0`, 'árvore');
      }
      const partes = caminho.split('/');
      for (let i = 1; i < partes.length; i++) {
        const pasta = partes.slice(0, i).join('/');
        if (await j.js(`document.querySelector('${LINHA(pasta)}').ariaExpanded`) !== 'true') {
          await j.clicar(LINHA(pasta));
          await j.ate(`!!document.querySelector('${LINHA(partes.slice(0, i + 1).join('/'))}')`, `abrir ${pasta}`);
        }
      }
      await j.clicar(LINHA(caminho));
      await j.ate(`!!document.querySelector('${VISTA}') && !document.querySelector('${VISTA} .aq-mensagem p').textContent.startsWith('Carregando')`, `abrir ${caminho}`);
      await j.assentar();
    },
    async editar() {
      await j.clicar(EDITAR);
      await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'editor com o foco');
    },
    /** Digita, letra por letra, pelo teclado do Chromium. */
    async digitar(texto) { for (const c of texto) await j.tecla(c); },
  };
  return e;
}

/** Textos abaixo de 12 px ou sem contraste AA (4,5:1) sobre o fundo de verdade (as camadas de fundo somadas). */
const ruins = (j, raiz) => j.js(`(() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
  const cor = (c, sobre) => { g.clearRect(0, 0, 1, 1); if (sobre) { g.fillStyle = 'rgb(' + sobre.join() + ')'; g.fillRect(0, 0, 1, 1); } g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; };
  const fundo = (e) => { const pilha = []; for (let p = e; p; p = p.parentElement) pilha.unshift(getComputedStyle(p).backgroundColor); return pilha.reduce((s, c) => cor(c, s).slice(0, 3), [255, 255, 255]); };
  const lum = (c) => { const [r, v, b] = c.map((x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * v + .0722 * b; };
  const ruins = [];
  for (const e of document.querySelectorAll(${JSON.stringify(raiz)})) {
    if (!e.checkVisibility() || e.closest('.so-leitor') || ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) continue;
    const s = getComputedStyle(e), f = fundo(e), [a, b] = [lum(cor(s.color, f).slice(0, 3)), lum(f)].sort((x, y) => y - x), razao = (a + .05) / (b + .05);
    if (razao < 4.5 || parseFloat(s.fontSize) < 12) ruins.push(e.className + '|' + e.textContent.slice(0, 20) + ' ' + razao.toFixed(2) + ' ' + s.fontSize);
  }
  return ruins;
})()`);
const TEMAS = ['classico', 'grafite', 'claro', 'dracula', 'nord', 'tokyo-night', 'catppuccin-mocha', 'one-dark', 'gruvbox-dark', 'solarized-dark',
  'solarized-light', 'github-light', 'catppuccin-latte'];

const cenarios = {
  async 'edição: "Desfazer este trecho" pelo mouse e pelo teclado; "Desfazer" e Ctrl+Z trazem de volta o que estava antes'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    assert.equal(await e.conta(), '2 trechos desde o último commit');
    const original = await e.disco();
    // o mouse sobre a linha nova mostra o botão ao lado do trecho, com 32 px ou mais
    assert.equal(await j.js(`document.querySelector('${BTN}').hidden`), true);
    await j.mouse(NA_VISTA(13));
    await j.ate(`!document.querySelector('${BTN}').hidden`, 'botão do trecho');
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${BTN}'); return [b.textContent, b.getAttribute('aria-label')]; })()`),
      ['Desfazer este trecho', 'Desfazer este trecho: volta as linhas ao último commit (trecho 1 de 2)']);
    const [b, l, t] = [await j.caixa(BTN), await j.caixa(NA_VISTA(13)), await j.caixa(`${VISTA} .aq-texto`)];
    assert.ok(b.altura >= 32 && b.y <= l.y && b.baixo >= l.baixo && b.direita <= t.direita && b.x > t.x + t.largura / 2, JSON.stringify([b, l, t]));
    await j.foto('desfazer-trecho-grafite');
    await j.clicar(BTN);
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '1 trecho desde o último commit'`, 'desfeito');
    assert.deepEqual((await j.pedidos()).desfazer.map(([p, c, , pedacos]) => [p, c, pedacos]), [[1, PEDIDO_CAMINHO, [{ trecho: T1, unidades: null }]]]);
    assert.equal(await e.disco(), original.replace('    // soma os itens, já com o desconto à vista\r\n', ''), 'só aquele trecho, com CRLF');
    assert.equal(await e.desfeito(), 'Trecho desfeito.');
    assert.equal(await j.js(`document.querySelector('${DESFEITO}').getAttribute('role')`), 'status');
    // "Desfazer" traz de volta exatamente o que estava antes
    assert.equal(await j.js(`document.querySelector('${DESFEITO} .btn').getAttribute('aria-label')`), 'Desfazer: traz de volta o que estava antes (Ctrl+Z)');
    await j.clicar(`${DESFEITO} .btn`);
    await j.ate(`window.falso.pedidos().trazerDeVolta.length === 1 && document.querySelector('${VISTA} .aq-conta').textContent === '2 trechos desde o último commit'`, 'de volta');
    assert.deepEqual([await e.disco(), await e.desfeito()], [original, null]);
    // pelo teclado: F7 vai ao trecho e o botão fica nele, Tab chega ao botão, Enter desfaz, Ctrl+Z traz de volta
    await j.focar(`${VISTA} .aq-texto`);
    await j.tecla('F7'); await j.tecla('F7');
    await j.ate(`!document.querySelector('${BTN}').hidden && document.querySelector('${BTN}').getAttribute('aria-label').endsWith('(trecho 2 de 2)')`, 'botão no trecho 2');
    await j.tecla('Tab');
    assert.equal(await j.foco(), 'Desfazer este trecho: volta as linhas ao último commit (trecho 2 de 2)');
    assert.equal(await j.js(`document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none'`), true, 'foco à vista');
    await j.tecla('Enter');
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '1 trecho desde o último commit'`, 'trecho 2 desfeito');
    assert.equal(await e.disco(), original.replace(crlf(INICIO.slice(26, 29)), ANTIGA + '\r\n'));
    assert.equal(await j.foco(), 'Texto de uPedido.pas, só leitura');
    await j.tecla('Z', ['control']);
    await j.ate(`window.falso.pedidos().trazerDeVolta.length === 2`, 'Ctrl+Z');
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '2 trechos desde o último commit'`, 'de volta pelo Ctrl+Z');
    assert.equal(await e.disco(), original);
  },

  async 'edição: "Desfazer as N linhas marcadas" volta só as linhas mudadas da seleção'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    const original = await e.disco();
    const selecionar = (de, ate) => j.js(`(() => { const a = document.querySelector('${NA_VISTA(de)} .aq-c'); const b = document.querySelector('${NA_VISTA(ate)} .aq-c');
      getSelection().setBaseAndExtent(a, 0, b, b.childNodes.length); })()`);
    // uma linha igual e a alterada (com a versão anterior): conta uma linha
    await selecionar(25, 27);
    await j.ate(`!document.querySelector('${SELECAO}').hidden`, 'barra da seleção');
    assert.equal(await j.js(`document.querySelector('${SELECAO} .aq-desfazer').textContent`), 'Desfazer a linha marcada');
    // só linhas iguais: nada a desfazer
    await selecionar(2, 5);
    await j.ate(`document.querySelector('${SELECAO}').hidden`, 'sem barra');
    // as duas linhas novas do segundo trecho
    await selecionar(28, 29);
    await j.ate(`!document.querySelector('${SELECAO}').hidden`, 'barra das duas');
    assert.equal(await j.js(`document.querySelector('${SELECAO} .aq-desfazer').textContent`), 'Desfazer as 2 linhas marcadas');
    const [s, l] = [await j.caixa(`${SELECAO} .aq-desfazer`), await j.caixa(NA_VISTA(29))];
    assert.ok(s.altura >= 32 && s.y >= l.baixo - 10, JSON.stringify([s, l]));
    await j.foto('desfazer-linhas-grafite');
    await j.clicar(`${SELECAO} .aq-desfazer`);
    await j.ate(`window.falso.pedidos().desfazer.length === 1`, 'pedido');
    assert.deepEqual((await j.pedidos()).desfazer[0][3], [{ trecho: T2, unidades: [1, 2] }]);
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '2 trechos desde o último commit' && document.querySelectorAll('${VISTA} .aq-l.nova').length === 1`, 'releu');
    assert.equal(await e.disco(), original.replace(crlf(INICIO.slice(27, 29)), ''));
    assert.equal(await e.desfeito(), '2 linhas desfeitas.');
    assert.equal(await j.js(`getSelection().isCollapsed`), true);
  },

  async 'edição: Editar vira editor; a margem e a aba mostram o que mudou; Ctrl+S salva no formato do arquivo; Ctrl+↑/↓, F7, Tab, Ctrl+F e Ctrl+Z'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    const original = await e.disco();
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${EDITAR}'); return [b.textContent, b.getAttribute('aria-pressed'), b.title]; })()`),
      ['Editar', 'false', 'Editar o arquivo (Ctrl+S salva)']);
    await e.editar();
    await j.assentar(); // a camada de cores e a margem se desenham no próximo quadro
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${EDITAR}'); return [b.textContent, b.getAttribute('aria-pressed')]; })()`), ['Editando', 'true']);
    assert.deepEqual([await j.foco(), await e.conta(), await e.abas()], ['Texto de uPedido.pas, editando', '2 trechos desde o último commit', ['uPedido.pas, editando *']]);
    assert.match(await j.rodape(), /Pascal · Windows-1252 · CRLF · salvo · Ctrl\+S salva$/);
    assert.equal(await e.valor(), original.replace(/\r\n/g, '\n'), 'o texto do disco, com o cursor no começo');
    assert.equal(await j.js(`document.querySelector('${VISTA} .aq-corpo').hidden && !document.querySelector('${VISTA} .aq-alternar:not(.aq-editar)')?.checkVisibility()`), true, 'nem a versão antiga das linhas, nem "Mostrar mudanças"');
    // a margem: "+" na linha nova, "~" na alterada; uma barra de rolagem só (a do texto) e a página não rola
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .ed-n')].slice(12, 29).map((n) => n.textContent + ([...n.classList].find((c) => ['nova', 'alterada', 'apagada'].includes(c)) ?? ''))`),
      ['13', '14nova', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27alterada', '28nova', '29nova']);
    assert.equal(await j.js(`[...document.querySelectorAll('${VISTA} *')].filter((x) => x.scrollHeight > x.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(x).overflowY)).length`), 1);
    assert.equal(await j.js(`document.scrollingElement.scrollHeight <= document.scrollingElement.clientHeight && document.getElementById('principal').scrollTop === 0`), true);
    // Ctrl+Z e Ctrl+Y do próprio campo
    await e.digitar('//x');
    assert.ok((await e.valor()).startsWith('//xunit uPedido;'));
    await j.tecla('Z', ['control']);
    assert.ok((await e.valor()).startsWith('//unit uPedido;'), `Ctrl+Z: ${JSON.stringify((await e.valor()).slice(0, 30))}`);
    await j.tecla('Y', ['control']);
    assert.ok((await e.valor()).startsWith('//xunit uPedido;'), `Ctrl+Y: ${JSON.stringify((await e.valor()).slice(0, 30))}`);
    await j.tecla('Enter');
    // a contagem e a margem acompanham a digitação; a aba ganha o ponto de "não salvo"
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '3 trechos desde o último commit'`, 'contagem ao digitar');
    await j.ate(`document.querySelector('${VISTA} .ed-n').className === 'ed-n nova'`, 'margem ao digitar');
    assert.deepEqual(await e.abas(), ['uPedido.pas, não salvo *']);
    assert.deepEqual(await j.js(`(() => { const x = document.querySelector('.ab-item-arquivo .ab-x'); return [x.getAttribute('aria-label'), x.title, getComputedStyle(x.querySelector('.ab-ponto')).display, getComputedStyle(x).visibility]; })()`),
      ['Fechar uPedido.pas, não salvo', 'Não salvo', 'block', 'visible']);
    assert.match(await j.rodape(), /Pascal · Windows-1252 · CRLF · não salvo · Ctrl\+S salva$/);
    await j.foto('editando-grafite');
    // Ctrl+S: grava o texto com as quebras do arquivo (CRLF); a aba e o rodapé voltam a "salvo"
    await j.tecla('S', ['control']);
    await j.ate(`window.falso.pedidos().gravar.length === 1 && document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uPedido.pas, editando'`, 'salvou');
    assert.equal(await e.disco(), '//x\r\n' + original);
    assert.equal((await j.pedidos()).gravar[0][2], '//x\n' + original.replace(/\r\n/g, '\n'));
    assert.match(await j.rodape(), / · salvo · Ctrl\+S salva$/);
    assert.deepEqual((await j.pedidos()).naoSalvos, [1, 0], 'o main sabe quantos não estão salvos');
    // Ctrl+↓ e Ctrl+↑ (e F7, Shift+F7) levam o cursor ao começo da mudança seguinte e da anterior
    assert.equal(await e.cursor(), 1);
    await j.tecla('Down', ['control']); assert.equal(await e.cursor(), 14);
    await j.tecla('Down', ['control']); assert.equal(await e.cursor(), 27);
    await j.tecla('Down', ['control']); assert.equal(await e.cursor(), 0, 'dá a volta');
    await j.tecla('Up', ['control']); assert.equal(await e.cursor(), 27);
    await j.tecla('F7'); assert.equal(await e.cursor(), 0);
    await j.tecla('F7', ['shift']); assert.equal(await e.cursor(), 27);
    await j.clicar(`${VISTA} [aria-label="Mudança anterior"]`); assert.equal(await e.cursor(), 14);
    assert.equal(await j.js(`(() => { const t = document.querySelector('${TEXTO}'); return t.selectionStart === t.selectionEnd && t.value[t.selectionStart - 1] === '\\n'; })()`), true, 'no começo da linha');
    assert.ok((await j.js(`[...document.querySelectorAll('#avisos .so-leitor')].map((a) => a.textContent)`)).includes('Mudança 2 de 3, linha 15.'));
    // Tab põe o recuo do arquivo (2 espaços) e Shift+Tab tira; o foco fica no texto
    await j.tecla('Tab');
    assert.equal((await e.valor()).split('\n')[14], '      // soma os itens, já com o desconto à vista');
    assert.equal(await j.foco(), 'Texto de uPedido.pas, editando');
    await j.tecla('Tab', ['shift']);
    assert.equal((await e.valor()).split('\n')[14], '    // soma os itens, já com o desconto à vista');
    // Ctrl+F procura sem diferenciar maiúsculas, a partir do cursor; Enter e Shift+Enter andam; Esc volta ao texto
    await j.tecla('F', ['control']);
    assert.equal(await j.foco(), 'Procurar no arquivo');
    await e.digitar('fitens');
    await j.ate(`document.querySelector('${VISTA} .ed-busca-conta').textContent === '2 de 3'`, 'busca');
    await j.ate(`document.querySelectorAll('${VISTA} .ed-achado').length >= 1 && document.querySelectorAll('${VISTA} .ed-achado-atual').length === 1`, 'os achados aparecem no texto');
    await j.tecla('Enter'); assert.equal(await j.js(`document.querySelector('${VISTA} .ed-busca-conta').textContent`), '3 de 3');
    await j.tecla('Enter'); assert.equal(await j.js(`document.querySelector('${VISTA} .ed-busca-conta').textContent`), '1 de 3');
    await j.tecla('Enter', ['shift']); assert.equal(await j.js(`document.querySelector('${VISTA} .ed-busca-conta').textContent`), '3 de 3');
    await j.tecla('Escape');
    assert.deepEqual([await j.foco(), await j.js(`document.querySelector('${VISTA} .ed-busca').hidden`), await e.cursor()], ['Texto de uPedido.pas, editando', true, 27]);
    // as ações do editor (e o "Editar") têm 32 px ou mais
    for (const sel of [EDITAR, `${VISTA} [aria-label="Mudança anterior"]`]) assert.ok((await j.caixa(sel)).altura >= 32, sel);
    // desligar "Editar" sem nada a salvar não pergunta
    await j.clicar(EDITAR);
    assert.deepEqual([await j.modal(), await e.abas(), await j.js(`document.querySelector('${EDITAR}').getAttribute('aria-pressed')`)], [null, ['uPedido.pas, só leitura *'], 'false']);
    assert.equal((await j.pedidos()).gravar.length, 1);
  },

  async 'edição: "Salvar as alterações em…?" ao desligar Editar, fechar a aba, fechar o projeto e sair do app'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    const original = await e.disco();
    await e.abrir();
    await e.editar();
    await e.digitar('a');
    // desligar "Editar": a pergunta, com o foco em "Salvar"; Esc é "Voltar" e nada muda
    await j.clicar(EDITAR);
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    assert.equal(await j.modal(), 'Salvar as alterações em uPedido.pas?');
    assert.deepEqual([await e.botoes(), await j.foco(), await j.js(`document.getElementById('modal-corpo').textContent`)],
      [['Voltar', 'Descartar alterações', 'Salvar'], 'Salvar', 'Você mudou o arquivo e ainda não salvou. Se descartar, ele volta a como está no disco.']);
    await j.foto('pergunta-ao-fechar-grafite');
    await j.tecla('Escape');
    assert.deepEqual([await j.modal(), await j.js(`document.querySelector('${EDITAR}').getAttribute('aria-pressed')`), await e.abas()], [null, 'true', ['uPedido.pas, não salvo *']]);
    // o X da aba: "Descartar alterações" fecha sem gravar
    await j.mouse(ABA_ARQ);
    await j.clicar('.ab-item-arquivo .ab-x');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta no X');
    await e.clicarNoModal('Descartar alterações');
    await j.ate(`document.querySelectorAll('${ABA_ARQ}').length === 0`, 'aba fechada');
    assert.deepEqual([(await j.pedidos()).gravar.length, await e.disco()], [0, original]);
    // de novo aberto, lê o disco (o texto descartado não volta)
    await e.abrir();
    assert.equal(await j.js(`document.querySelector('${EDITAR}').getAttribute('aria-pressed')`), 'false');
    // Ctrl+Shift+W: Enter (em "Salvar") grava e fecha
    await e.editar();
    await e.digitar('b');
    await j.tecla('W', ['control', 'shift']);
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta no Ctrl+Shift+W');
    await j.tecla('Enter');
    await j.ate(`document.querySelectorAll('${ABA_ARQ}').length === 0 && window.falso.pedidos().gravar.length === 1`, 'salvou e fechou');
    assert.equal(await e.disco(), 'b' + original);
    // fechar o projeto: "Voltar" deixa tudo como estava
    await e.abrir();
    await e.editar();
    await e.digitar('c');
    await j.clicar('.tt-projeto');
    await e.clicarTexto('.menu:popover-open .menu-item', 'Fechar projeto');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta ao fechar o projeto');
    assert.equal(await j.modal(), 'Salvar as alterações em uPedido.pas?');
    await e.clicarNoModal('Voltar');
    assert.deepEqual([await j.modal(), await e.abas(), await j.js(`!!document.querySelector('.tt')`)], [null, ['uPedido.pas, não salvo *'], true]);
    // sair do app (o main segurou o fechar da janela): "Salvar" grava e libera a saída
    await j.js('window.falso.pedirParaSair()');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta ao sair');
    await e.clicarNoModal('Salvar');
    await j.ate(`window.falso.pedidos().podeSair === 1`, 'liberou a saída');
    assert.equal(await e.disco(), 'cb' + original);
    assert.deepEqual((await j.pedidos()).naoSalvos, [1, 0, 1, 0, 1, 0]);
  },

  async 'edição: outro programa grava o arquivo no meio da edição: nada por cima; as duas versões; ficar com a do disco ou gravar a minha'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    await e.editar();
    await e.digitar('a');
    // a IA trocou uma linha lá embaixo
    const daIa = (linha) => { const l = [...INICIO]; l[3] = linha; return pas({ texto: crlf(l) }); };
    await j.js(`window.falso.mudarArquivo(1, '${PEDIDO_CAMINHO}', ${JSON.stringify(daIa('// mexido pela IA'))})`);
    await j.ate(`[...document.querySelectorAll('${VISTA} .aq-nota')].some((p) => p.textContent.startsWith('O arquivo mudou no disco'))`, 'aviso');
    assert.ok((await e.valor()).startsWith('aunit uPedido;\n\ninterface\n\n'), 'o texto da pessoa fica');
    // Ctrl+S não grava por cima: mostra as duas versões
    await j.tecla('S', ['control']);
    await j.ate(`document.getElementById('modal-titulo')?.textContent === 'O arquivo mudou no disco' && !document.getElementById('modal-fundo').hidden`, 'as duas versões');
    assert.equal((await e.disco()).split('\r\n')[3], '// mexido pela IA', 'nada gravado por cima');
    assert.deepEqual(await e.botoes(), ['Voltar', 'Ficar com a do disco', 'Gravar a minha por cima']);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('#modal .ed-versao-quem')].map((p) => p.textContent)`), ['No disco', 'A sua', 'No disco', 'A sua']);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('#modal .ed-versao-linhas')].map((p) => p.textContent)`), ['unit uPedido;', 'aunit uPedido;', '// mexido pela IA', '']);
    await j.foto('duas-versoes-grafite');
    // "Gravar a minha por cima" pede confirmação
    await e.clicarNoModal('Gravar a minha por cima');
    await j.ate(`document.getElementById('modal-titulo').textContent === 'Gravar a sua versão por cima?'`, 'confirmação');
    await e.clicarNoModal('Gravar por cima');
    await j.ate(`window.falso.pedidos().gravar.length === 2 && document.getElementById('modal-fundo').hidden`, 'gravou');
    assert.ok((await e.disco()).startsWith('aunit uPedido;\r\n\r\ninterface\r\n\r\n'), 'a da pessoa, com CRLF');
    await j.ate(`![...document.querySelectorAll('${VISTA} .aq-nota')].some((p) => p.textContent.startsWith('O arquivo mudou no disco'))`, 'sem aviso');
    assert.deepEqual(await e.abas(), ['uPedido.pas, editando *']);
    // de novo, e agora "Ficar com a do disco" pelo botão do aviso
    await e.digitar('b');
    await j.js(`window.falso.mudarArquivo(1, '${PEDIDO_CAMINHO}', ${JSON.stringify(daIa('// de novo'))})`);
    await j.ate(`!!document.querySelector('${VISTA} .aq-nota-btn')`, 'aviso com botão');
    await j.clicar(`${VISTA} .aq-nota-btn`);
    await j.ate(`document.getElementById('modal-titulo')?.textContent === 'O arquivo mudou no disco' && !document.getElementById('modal-fundo').hidden`, 'as duas versões de novo');
    await e.clicarNoModal('Ficar com a do disco');
    await j.ate(`document.getElementById('modal-fundo').hidden`, 'fechou');
    assert.equal(await e.valor(), (await e.disco()).replace(/\r\n/g, '\n'));
    assert.deepEqual(await e.abas(), ['uPedido.pas, editando *']);
    // sem nada por salvar, o que vem do disco entra no editor sem perguntar
    await j.js(`window.falso.mudarArquivo(1, '${PEDIDO_CAMINHO}', ${JSON.stringify(daIa('// terceira'))})`);
    await j.ate(`document.querySelector('${TEXTO}').value.split('\\n')[3] === '// terceira'`, 'entrou no editor');
    assert.equal(await j.modal(), null);
  },

  async 'edição: arquivo grande, somente leitura ou que não é texto não edita nem desfaz, e a aba diz por quê; caractere fora do Windows-1252 não grava'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir('src/Vendas/uTravado.pas');
    const SO_LEITURA = 'Não dá para editar nem desfazer mudanças: o arquivo está marcado como somente leitura no Windows.';
    assert.ok((await e.notas()).includes(SO_LEITURA));
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${EDITAR}'); return [b.getAttribute('aria-disabled'), b.title]; })()`), ['true', SO_LEITURA]);
    await j.clicar(EDITAR);
    assert.equal(await j.js(`document.querySelector('${EDITAR}').getAttribute('aria-pressed')`), 'false');
    assert.ok((await j.avisos()).some((a) => a.includes(SO_LEITURA)));
    await j.mouse(NA_VISTA(13));
    await esperar(200);
    assert.equal(await j.js(`document.querySelector('${BTN}').hidden`), true, 'sem desfazer');
    await e.abrir('dados/grande.sql');
    assert.equal(await j.js(`document.querySelector('${EDITAR}').getAttribute('aria-disabled')`), 'true');
    assert.ok((await e.notas()).includes('Não dá para editar nem desfazer mudanças: o app abriu só o começo deste arquivo, que é grande.'));
    // Windows-1252 não tem "中": salvar avisa e não grava
    await e.abrir();
    await e.editar();
    await j.js(`(() => { const t = document.querySelector('${TEXTO}'); t.setRangeText('中', 0, 0, 'end'); t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await j.tecla('S', ['control']);
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent.includes('não existe em Windows-1252'))`, 'aviso do caractere');
    assert.ok((await j.avisos()).includes('O caractere “中” (linha 1) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.'));
    assert.equal((await j.pedidos()).gravar.length, 0);
  },

  async 'edição: com "Salvar sozinho", grava um segundo depois da última tecla e ao trocar de aba, e fechar não pergunta'(abre) {
    const j = await abre([term(1, 'claude')], base({ config: { 'arquivos.salvarSozinho': true } }));
    const e = ed(j);
    const original = await e.disco();
    await e.abrir();
    await e.editar();
    await e.digitar('ab');
    await esperar(400);
    assert.equal((await j.pedidos()).gravar.length, 0, 'ainda digitando');
    await j.ate(`window.falso.pedidos().gravar.length === 1`, 'um segundo depois');
    assert.deepEqual([await e.disco(), (await j.pedidos()).gravar.length], ['ab' + original, 1]);
    await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uPedido.pas, editando'`, 'salvo');
    // trocar de aba antes do segundo: salva na hora
    await e.digitar('c');
    await j.clicar(aba('t1'));
    await j.ate(`window.falso.pedidos().gravar.length === 2`, 'ao trocar de aba');
    assert.equal(await e.disco(), 'abc' + original);
    // fechar a aba com algo por salvar: salva, sem perguntar
    await j.clicar(ABA_ARQ);
    await j.focar(TEXTO);
    await e.digitar('d');
    await j.tecla('W', ['control', 'shift']);
    await j.ate(`document.querySelectorAll('${ABA_ARQ}').length === 0`, 'fechou');
    assert.deepEqual([await j.modal(), await e.disco()], [null, 'abcd' + original]);
  },
};

Object.assign(cenarios, {
  async 'edição: botões, avisos, busca e margem com textos de 12px ou mais e contraste AA nos 13 temas'(abre) {
    let j = null;
    for (const tema of TEMAS) {
      j?.fechar(); // a última, quem roda fecha
      j = await abre([term(1, 'claude')], base({ tema }));
      const e = ed(j);
      await e.abrir('src/Vendas/uTravado.pas');
      assert.deepEqual(await ruins(j, `${VISTA} .aq-cab *, ${VISTA} .aq-nota`), [], `${tema}: "Editar" sem poder editar`);
      await e.abrir();
      await j.mouse(NA_VISTA(13));
      await j.ate(`!document.querySelector('${BTN}').hidden`, 'botão do trecho');
      await j.clicar(BTN);
      await j.ate(`!!document.querySelector('${DESFEITO}:not([hidden])')`, 'aviso desfeito');
      await j.mouse(NA_VISTA(26));
      await j.ate(`!document.querySelector('${BTN}').hidden`, 'botão do trecho');
      assert.deepEqual(await ruins(j, `${BTN}, ${DESFEITO}, ${DESFEITO} *, ${VISTA} .aq-cab *`), [], `${tema}: desfazer`);
      await j.clicar(`${DESFEITO} .btn`);
      await j.ate(`window.falso.pedidos().trazerDeVolta.length === 1`, 'de volta');
      await e.editar();
      await j.tecla('F', ['control']);
      await e.digitar('xyz');
      await j.assentar();
      assert.deepEqual(await ruins(j, `${VISTA} .aq-cab *, ${VISTA} .ed-busca *, ${VISTA} .ed-margem *`), [], `${tema}: editando`);
      assert.deepEqual(await ruins(j, `.tt-rodape p`), [], `${tema}: rodapé`);
    }
  },
});

// Fotos para conferir a olho (TELA_FOTOS=<pasta>, TELA_SO="edição, fotos"): em Grafite e em Claro.
if (process.env.TELA_FOTOS) {
  Object.assign(cenarios, {
    async 'edição, fotos: desfazer, editando, a pergunta e "Salvar sozinho", em Grafite e em Claro'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const j = await abre([term(1, 'codex'), term(2, 'claude', { nome: 'Desconto à vista' })], base({ tema }));
        const e = ed(j);
        await e.abrir();
        await j.mouse(NA_VISTA(13));
        await j.ate(`!document.querySelector('${BTN}').hidden`, 'botão do trecho');
        await j.foto(`desfazer-trecho-${tema}`);
        await j.js(`(() => { const a = document.querySelector('${NA_VISTA(28)} .aq-c'); const b = document.querySelector('${NA_VISTA(29)} .aq-c');
          getSelection().setBaseAndExtent(a, 0, b, b.childNodes.length); })()`);
        await j.ate(`!document.querySelector('${SELECAO}').hidden`, 'barra da seleção');
        await j.foto(`desfazer-linhas-${tema}`);
        await j.clicar(`${SELECAO} .aq-desfazer`);
        await j.ate(`!!document.querySelector('${DESFEITO}:not([hidden])')`, 'aviso desfeito');
        await j.foto(`trecho-desfeito-${tema}`);
        await j.clicar(`${DESFEITO} .btn`);
        await j.ate(`window.falso.pedidos().trazerDeVolta.length === 1`, 'de volta');
        await e.editar();
        await j.tecla('Down', ['control']); await j.tecla('Down', ['control']);
        await j.tecla('End');
        await e.digitar(';');
        await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uPedido.pas, não salvo'`, 'não salvo');
        await j.foto(`editando-${tema}`);
        await j.tecla('F', ['control']);
        await e.digitar('result');
        await j.foto(`editando-busca-${tema}`);
        await j.tecla('Escape');
        await j.clicar(EDITAR);
        await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
        await j.foto(`pergunta-ao-fechar-${tema}`);
        await j.tecla('Escape');
        await j.configuracoes('parametros');
        await j.js(`document.getElementById('cf-salvar-sozinho').scrollIntoView({ block: 'center' })`);
        await j.foto(`parametros-salvar-sozinho-${tema}`);
        j.fechar();
      }
    },
  });
}

module.exports = cenarios;
