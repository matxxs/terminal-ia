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
      'docs/notas.txt': { texto: 'notas do pedido\r\n', codificacao: 'ASCII' },
    },
  },
};
const CLIENTE = 'src/Vendas/uCliente.pas';
const NAO_SALVA = ' O texto não pode ser salvo agora; copie o que precisar.';
/** Põe `t` no lugar da seleção do editor, como se fosse digitado (o Chromium de teste não digita "ç" nem "中" pelas teclas). */
const inserir = (j, t, ini = 0) => j.js(`(() => { const x = document.querySelector('${TEXTO}'); x.setRangeText(${JSON.stringify(t)}, ${ini}, ${ini}, 'end'); x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const projetos = [projeto(1, 'erp-vendas')];
const base = (o = {}) => ({ projetos, arquivos: ARQUIVOS, ...o });

/** Ajudas da aba de arquivo. `abrir` é o clique (a pré-visualização); `editar`, o clique duplo na árvore (a aba fixa). */
function ed(j) {
  let ultimo = PEDIDO_CAMINHO;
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
      ultimo = caminho;
      await j.ate(`!!document.querySelector('${VISTA}') && !document.querySelector('${VISTA} .aq-mensagem p').textContent.startsWith('Carregando')`, `abrir ${caminho}`);
      await j.assentar();
    },
    /** Clique duplo no arquivo na árvore (o último aberto): a aba fixa, que edita, com o foco no texto. */
    async editar(caminho = ultimo) {
      await j.cliqueDuplo(LINHA(caminho));
      await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'editor com o foco');
    },
    /** Digita, letra por letra, pelo teclado do Chromium. */
    async digitar(texto) { for (const c of texto) await j.tecla(c); },
    /** A régua do editor: a barra vertical do sistema (px), a rolagem, o trilho, o polegar e as marcas (px do alto do trilho). */
    regua: () => j.js(`(() => {
      const t = document.querySelector('${TEXTO}'); const r = document.querySelector('${VISTA} .aq-editor .aq-regua'); const rr = r.getBoundingClientRect();
      const p = r.querySelector('.aq-polegar'); const pr = p.getBoundingClientRect();
      return { barra: t.offsetWidth - t.clientWidth, total: t.scrollHeight, visivel: t.clientHeight, trilho: r.clientHeight, x: rr.left + rr.width / 2, y: rr.top,
        polegar: p.hidden ? null : { inicio: pr.top - rr.top, tamanho: pr.height },
        marcas: [...r.querySelectorAll('.aq-regua-marcas span')].map((s) => ({ tipo: s.className, inicio: s.getBoundingClientRect().top - rr.top })) };
    })()`),
    /** Os avisos falados e à vista até agora. */
    falas: () => j.js(`[...document.querySelectorAll('#avisos .so-leitor, #avisos .aviso')].map((a) => a.textContent)`),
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
    assert.equal(await j.foco(), 'Texto de uPedido.pas, pré-visualização');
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

  async 'edição: clique duplo vira editor; a margem e a aba mostram o que mudou; Ctrl+S salva no formato do arquivo; Ctrl+↑/↓, F7, Tab, Ctrl+F e Ctrl+Z'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    const original = await e.disco();
    assert.deepEqual(await e.abas(), ['uPedido.pas, pré-visualização *']);
    assert.equal(await j.js(`document.querySelectorAll('${VISTA} .aq-editar, ${VISTA} [aria-pressed]').length`), 0, 'sem o botão "Editar"');
    await e.editar();
    await j.assentar(); // a camada de cores e a margem se desenham no próximo quadro
    assert.deepEqual([await j.foco(), await e.conta(), await e.abas()], ['Texto de uPedido.pas, editando', '2 trechos desde o último commit', ['uPedido.pas, editando *']]);
    assert.match(await j.rodape(), /Pascal · Windows-1252 · CRLF · salvo · Ctrl\+S salva$/);
    assert.equal(await e.valor(), original.replace(/\r\n/g, '\n'), 'o texto do disco, com o cursor no começo');
    assert.equal(await j.js(`document.querySelector('${VISTA} .aq-corpo').hidden && !document.querySelector('${VISTA} .aq-alternar')?.checkVisibility()`), true, 'nem a versão antiga das linhas, nem "Mostrar mudanças"');
    // a margem: "+" na linha nova, "~" na alterada; uma barra de rolagem só (a do texto) e a página não rola
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .ed-n')].slice(12, 29).map((n) => n.textContent + ([...n.classList].find((c) => ['nova', 'alterada', 'apagada'].includes(c)) ?? ''))`),
      ['13', '14nova', '15', '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27alterada', '28nova', '29nova']);
    assert.equal(await j.js(`[...document.querySelectorAll('${VISTA} *')].filter((x) => x.scrollHeight > x.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(x).overflowY)).length`), 1);
    assert.equal(await j.js(`document.scrollingElement.scrollHeight <= document.scrollingElement.clientHeight && document.getElementById('principal').scrollTop === 0`), true);
    // a régua, como lendo: a única barra vertical do texto (o textarea só mostra a horizontal), com o polegar e as marcas no
    // lugar das linhas mudadas; clicar no trilho e a roda sobre ela rolam o texto
    const r0 = await e.regua();
    const nTa = (await e.valor()).split('\n').length;
    assert.deepEqual([r0.barra, r0.polegar?.inicio, r0.marcas.map((m) => m.tipo)], [0, 0, ['nova', 'alterada', 'nova']]);
    assert.ok(Math.abs(r0.total - (20 + nTa * 21)) <= 1, `o texto rolado tem ${r0.total} px`);
    r0.marcas.forEach((m, k) => assert.ok(Math.abs(m.inicio - ((10 + [13, 26, 27][k] * 21) / r0.total) * r0.trilho) <= 1, `marca ${k}: ${m.inicio}`));
    assert.ok(Math.abs(r0.polegar.tamanho - Math.max(24, (r0.visivel / r0.total) * r0.trilho)) <= 1, 'polegar do tamanho da parte à vista');
    j.apertar({ x: Math.round(r0.x), y: Math.round(r0.y + r0.trilho - 4) });
    await j.ate(`document.querySelector('${TEXTO}').scrollTop >= ${r0.total - r0.visivel - 2}`, 'clique no fim do trilho');
    const r1 = await e.regua();
    assert.ok(Math.abs(r1.polegar.inicio + r1.polegar.tamanho - r1.trilho) <= 1, `o polegar foi ao fim: ${JSON.stringify(r1.polegar)}`);
    // a roda para cima (no sendInputEvent, deltaY positivo; na janela oculta, ela só anda quando a janela desenha: tenta de novo)
    const topo = () => j.js(`document.querySelector('${TEXTO}').scrollTop`);
    const noFim = await topo();
    const sobre = { x: Math.round(r0.x), y: Math.round(r0.y + r0.trilho / 2) };
    for (let k = 0; k < 6 && (await topo()) === noFim; k++) {
      j.pagina.sendInputEvent({ type: 'mouseMove', ...sobre });
      await esperar(60);
      j.pagina.sendInputEvent({ type: 'mouseWheel', ...sobre, deltaX: 0, deltaY: 240, canScroll: true });
      for (let n = 0; n < 3 && (await topo()) === noFim; n++) await j.assentar();
    }
    assert.ok((await topo()) < noFim, 'a roda sobre a régua sobe o texto');
    const r2 = await e.regua();
    assert.ok(r2.polegar.inicio < r1.polegar.inicio, 'o polegar subiu junto');
    await j.js(`document.querySelector('${TEXTO}').scrollTop = 0`);
    // a roda sobre a margem dos números também rola o texto (para baixo: deltaY negativo no sendInputEvent)
    const margem = await j.js(`(() => { const r = document.querySelector('${VISTA} .ed-margem').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    for (let k = 0; k < 6 && (await topo()) === 0; k++) {
      j.pagina.sendInputEvent({ type: 'mouseMove', ...margem });
      await esperar(60);
      j.pagina.sendInputEvent({ type: 'mouseWheel', ...margem, deltaX: 0, deltaY: -240, canScroll: true });
      for (let n = 0; n < 3 && (await topo()) === 0; n++) await j.assentar();
    }
    assert.ok((await topo()) > 0, 'a roda sobre a margem desce o texto');
    assert.equal(await j.js(`Math.round(document.querySelector('${VISTA} .ed-margem > .ed-camada').getBoundingClientRect().top - document.querySelector('${VISTA} .ed-margem').getBoundingClientRect().top) + document.querySelector('${TEXTO}').scrollTop`), 0, 'os números acompanham');
    await j.js(`document.querySelector('${TEXTO}').scrollTop = 0`);
    assert.equal(await j.js(`document.activeElement.matches('${TEXTO}')`), true, 'a régua não tira o foco do texto');
    // Ctrl+Z e Ctrl+Y do editor (historico.ts): como no VS Code, a palavra digitada é um passo
    await e.digitar('//x');
    assert.ok((await e.valor()).startsWith('//xunit uPedido;'));
    await j.tecla('Z', ['control']);
    assert.ok((await e.valor()).startsWith('unit uPedido;'), `Ctrl+Z: ${JSON.stringify((await e.valor()).slice(0, 30))}`);
    await j.tecla('Y', ['control']);
    assert.ok((await e.valor()).startsWith('//xunit uPedido;'), `Ctrl+Y: ${JSON.stringify((await e.valor()).slice(0, 30))}`);
    await j.tecla('Enter');
    // a contagem e a margem acompanham a digitação; a aba ganha o ponto de "não salvo"
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '3 trechos desde o último commit'`, 'contagem ao digitar');
    await j.ate(`document.querySelector('${VISTA} .ed-n').className === 'ed-n nova'`, 'margem ao digitar');
    assert.deepEqual((await e.regua()).marcas.map((m) => m.tipo), ['nova', 'nova', 'alterada', 'nova'], 'a régua acompanha a digitação');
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
    assert.deepEqual((await j.pedidos()).naoSalvos, [1, 0, 1, 0], 'o main sabe quantos não estão salvos (o Ctrl+Z que desfez tudo também)');
    // Ctrl+↓ e Ctrl+↑ (e F7, Shift+F7 e os botões) levam o cursor ao começo da mudança seguinte e da anterior; como lendo, não
    // dão a volta: na ponta, avisam "Última mudança." (a tecla segurada avisa uma vez; apertar de novo avisa de novo)
    const pontas = async (t) => (await e.falas()).filter((f) => f === t).length;
    assert.equal(await e.cursor(), 1);
    await j.tecla('Down', ['control']); assert.equal(await e.cursor(), 14);
    await j.tecla('Down', ['control']); assert.equal(await e.cursor(), 27);
    await j.tecla('Down', ['control']); assert.equal(await e.cursor(), 27, 'não dá a volta');
    assert.equal(await pontas('Última mudança.'), 1);
    await j.segurar('Down', 3, ['control']);
    assert.deepEqual([await e.cursor(), await pontas('Última mudança.')], [27, 2], 'segurou Ctrl+↓: o primeiro aperto avisa, as repetições não');
    await j.tecla('F7'); assert.equal(await pontas('Última mudança.'), 3, 'F7 na ponta também avisa');
    await j.tecla('Up', ['control']); assert.equal(await e.cursor(), 14);
    await j.tecla('Up', ['control']); assert.equal(await e.cursor(), 0);
    await j.tecla('Up', ['control']); assert.equal(await e.cursor(), 0);
    assert.equal(await pontas('Primeira mudança.'), 1);
    await j.tecla('F7'); assert.equal(await e.cursor(), 14);
    await j.tecla('F7'); assert.equal(await e.cursor(), 27);
    await j.tecla('F7', ['shift']); assert.equal(await e.cursor(), 14);
    await j.clicar(`${VISTA} .aq-anterior`); assert.equal(await e.cursor(), 0);
    await j.clicar(`${VISTA} .aq-proxima`); assert.equal(await e.cursor(), 14);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .aq-acoes .btn-icone')].map((b) => b.getAttribute('aria-label'))`),
      ['Mudança anterior (Ctrl+↑)', 'Próxima mudança (Ctrl+↓)']);
    assert.match(await j.js(`document.querySelector('${TEXTO}').getAttribute('aria-keyshortcuts')`), /Control\+ArrowUp Shift\+F7 Control\+ArrowDown F7$/);
    assert.equal(await j.js(`(() => { const t = document.querySelector('${TEXTO}'); return t.selectionStart === t.selectionEnd && t.value[t.selectionStart - 1] === '\\n'; })()`), true, 'no começo da linha');
    assert.ok((await j.js(`[...document.querySelectorAll('#avisos .so-leitor')].map((a) => a.textContent)`)).includes('Mudança 2 de 3, linha 15. F6 e Tab: Desfazer este trecho.'),
      'a fala diz o caminho até o botão de desfazer');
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
    // as ações do editor têm 32 px ou mais
    assert.ok((await j.caixa(`${VISTA} .aq-anterior`)).altura >= 32);
    // fechar a aba sem nada a salvar não pergunta
    await j.clicar('.ab-item-arquivo .ab-x');
    assert.deepEqual([await j.modal(), await e.abas()], [null, []]);
    assert.equal((await j.pedidos()).gravar.length, 1);
  },

  async 'edição: "Salvar as alterações em…?" ao fechar a aba, fechar o projeto e sair do app'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    const original = await e.disco();
    await e.abrir();
    await e.editar();
    await e.digitar('a');
    // o X da aba: a pergunta, com o foco em "Salvar"; Esc é "Voltar" e nada muda
    await j.mouse(ABA_ARQ);
    await j.clicar('.ab-item-arquivo .ab-x');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    assert.equal(await j.modal(), 'Salvar as alterações em uPedido.pas?');
    assert.deepEqual([await e.botoes(), await j.foco(), await j.js(`document.getElementById('modal-corpo').textContent`)],
      [['Voltar', 'Descartar alterações', 'Salvar'], 'Salvar', 'Você mudou o arquivo e ainda não salvou. Se descartar, ele volta a como está no disco.']);
    await j.foto('pergunta-ao-fechar-grafite');
    await j.tecla('Escape');
    assert.deepEqual([await j.modal(), await e.abas(), await e.valor()], [null, ['uPedido.pas, não salvo *'], 'a' + original.replace(/\r\n/g, '\n')]);
    // o X de novo: "Descartar alterações" fecha sem gravar
    await j.mouse(ABA_ARQ);
    await j.clicar('.ab-item-arquivo .ab-x');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta no X');
    await e.clicarNoModal('Descartar alterações');
    await j.ate(`document.querySelectorAll('${ABA_ARQ}').length === 0`, 'aba fechada');
    assert.deepEqual([(await j.pedidos()).gravar.length, await e.disco()], [0, original]);
    // de novo aberto, lê o disco (o texto descartado não volta)
    await e.abrir();
    assert.deepEqual(await e.abas(), ['uPedido.pas, pré-visualização *']);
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
    assert.deepEqual((await j.pedidos()).naoSalvos, [1, 0, 1, 0, 1, 0, 0], 'ao sair, a contagem vai de novo');
  },

  async 'edição: o aviso ao main de que há texto não salvo falha: a janela não fecha com ele; salvo, fecha'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    let segurou = 0;
    j.pagina.on('will-prevent-unload', () => { segurou++; });
    const original = await e.disco();
    await e.abrir();
    await e.editar();
    await j.falhar('naoSalvos');
    await e.digitar('a');
    j.janela.close();
    await j.ate(`window.falso.pedidos().naoSalvos.length > 0`, 'a página continua aqui');
    await esperar(300);
    assert.deepEqual([segurou, j.janela.isDestroyed(), await e.abas()], [1, false, ['uPedido.pas, não salvo *']]);
    // o main, avisado pela página que segurou, pede: ela pergunta, salva e libera, mesmo com o aviso ainda falhando
    await j.js('window.falso.pedirParaSair()');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta ao sair');
    await e.clicarNoModal('Salvar');
    await j.ate(`window.falso.pedidos().podeSair === 1`, 'liberou a saída');
    assert.equal(await e.disco(), 'a' + original);
    const fechou = new Promise((r) => { j.janela.once('closed', () => r(true)); });
    j.janela.close();
    assert.deepEqual([await Promise.race([fechou, esperar(3000)]), segurou], [true, 1]);
  },

  async 'edição: "Reiniciar agora" com o aviso ao main falhando: o pedido leva quantos faltam salvar, e a pergunta vem antes; sem nada por salvar, instala e avisa'(abre) {
    const pronta = { modo: 'instalado', versao: '0.2.0', situacao: { fase: 'pronta', versao: '0.2.1' } };
    const j = await abre([term(1, 'claude')], base({ atualizacao: pronta }));
    const e = ed(j);
    const original = await e.disco();
    await e.abrir();
    await e.editar();
    await j.falhar('naoSalvos');
    await e.digitar('a');
    await j.clicar('.av-pronta .btn-primario');
    assert.equal(await j.modal(), 'Reiniciar para atualizar?');
    await e.clicarNoModal('Reiniciar agora');
    await j.ate(`document.getElementById('modal-titulo').textContent.startsWith('Salvar as alterações')`, 'a pergunta');
    assert.deepEqual((await j.pedidos()).atualizacao, [['instalar', false, 1], ['instalar', true, 1]]);
    assert.ok(!(await j.avisos()).some((a) => a.startsWith('Instalando')), 'não diz que instala enquanto pergunta');
    await e.clicarNoModal('Salvar');
    await j.ate(`window.falso.pedidos().podeSair === 1`, 'liberou');
    assert.equal(await e.disco(), 'a' + original);
    // tudo salvo, com o aviso ainda falhando: o pedido diz 0, e o main instala na hora
    await j.clicar('.av-pronta .btn-primario');
    await e.clicarNoModal('Reiniciar agora');
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent.startsWith('Instalando a atualização.'))`, 'o aviso de instalando');
    assert.deepEqual([await j.modal(), (await j.pedidos()).atualizacao.slice(2)], [null, [['instalar', false, 0], ['instalar', true, 0]]]);
  },

  async 'edição: "Salvar" ao fechar com o disco devagar: o que se digita durante a gravação também vai ao disco, na aba, no projeto e na pasta removida'(abre) {
    const j = await abre([term(1, 'claude')], base({ demoras: { gravar: 900 } }));
    const e = ed(j);
    const original = await e.disco();
    const gravou = async (n) => j.ate(`window.falso.pedidos().gravar.length === ${n}`, `gravação ${n}`);
    /** "Salvar" na pergunta e, com a gravação número `n` em andamento, a pessoa volta ao texto e digita. */
    const salvarDigitando = async (n, texto) => {
      await j.ate(`document.getElementById('modal-titulo').textContent === 'Salvar as alterações em uPedido.pas?' && !document.getElementById('modal-fundo').hidden`, 'a pergunta');
      await e.clicarNoModal('Salvar');
      await gravou(n);
      await j.focar(TEXTO);
      await e.digitar(texto);
      assert.equal((await j.pedidos()).gravar.length, n, 'digitado durante a gravação');
    };
    // a aba: só fecha com o "b" no disco
    await e.abrir();
    await e.editar();
    await e.digitar('a');
    await j.mouse(ABA_ARQ);
    await j.clicar('.ab-item-arquivo .ab-x');
    await salvarDigitando(1, 'b');
    await j.ate(`document.querySelectorAll('${ABA_ARQ}').length === 0`, 'aba fechada');
    assert.deepEqual([await e.disco(), (await j.pedidos()).gravar.length, await j.modal()], ['ab' + original, 2, null]);
    // o projeto
    await e.abrir();
    await e.editar();
    await e.digitar('c');
    await j.clicar('.tt-projeto');
    await e.clicarTexto('.menu:popover-open .menu-item', 'Fechar projeto');
    await salvarDigitando(3, 'd');
    await j.ate(`!document.querySelector('.tt')`, 'projeto fechado');
    assert.deepEqual([await e.disco(), (await j.pedidos()).gravar.length], ['cdab' + original, 4]);
    // a pasta: enquanto o main a remove não há editor onde digitar o que se perderia; se ele não remove, o arquivo volta a editar
    await j.clicar('[data-foco="projeto-1"]');
    await j.ate(`!!document.querySelector('${TEXTO}') && document.querySelector('${TEXTO}').value.startsWith('cdab')`, 'a aba de volta');
    const remover = async (n, antes, durante) => {
      await j.focar(TEXTO);
      await j.tecla('Home', ['control']);
      await e.digitar(antes);
      await j.clicar('.tt-projeto');
      await e.clicarTexto('.menu:popover-open .menu-item', 'Remover do app…');
      await j.ate(`document.getElementById('modal-titulo').textContent === 'Remover "erp-vendas" do Terminal IA?' && !document.getElementById('modal-fundo').hidden`, 'a pergunta da pasta');
      await e.clicarNoModal('Remover');
      await salvarDigitando(n, durante);
      await gravou(n + 1);
      await j.ate(`window.falso.pedidos().remover.length === ${n === 5 ? 1 : 2}`, 'removendo');
      assert.equal(await j.js(`document.querySelector('${TEXTO}')`), null, 'sem editor enquanto remove');
    };
    await j.demorar('remover', 900);
    await j.falhar('remover');
    await remover(5, 'e', 'f');
    await j.ate(`window.falso.pedidos().remover.length === 1 && document.querySelectorAll('#avisos .aviso-erro').length === 1`, 'não removeu');
    await j.ate(`document.querySelector('${TEXTO}')?.value.startsWith('efcdab')`, 'volta a editar, com o que está no disco');
    assert.deepEqual([await e.disco(), await e.abas()], ['efcdab' + original, ['uPedido.pas, editando *']]);
    await j.falhar('remover', false);
    await remover(7, 'g', 'h');
    await j.ate(`!document.querySelector('[data-foco="projeto-1"]')`, 'saiu do app');
    assert.deepEqual([await e.disco(), (await j.pedidos()).naoSalvos.at(-1)], ['ghefcdab' + original, 0]);
  },

  async 'edição: "Salvar" ao fechar com o disco cheio ou com outro programa gravando no meio: a aba fica, com o texto, e o conflito aparece'(abre) {
    const j = await abre([term(1, 'claude')], base({ demoras: { gravar: 700 } }));
    const e = ed(j);
    const original = (await e.disco(CLIENTE)).replace(/\r\n/g, '\n');
    await e.abrir(CLIENTE);
    await e.editar();
    const fechar = async () => {
      await j.mouse(ABA_ARQ);
      await j.clicar('.ab-item-arquivo .ab-x');
      await j.ate(`document.getElementById('modal-titulo').textContent === 'Salvar as alterações em uCliente.pas?' && !document.getElementById('modal-fundo').hidden`, 'a pergunta');
      await e.clicarNoModal('Salvar');
    };
    // a gravação falha: um aviso, uma tentativa, e a aba continua editando
    await e.digitar('a');
    await j.falhar('gravar');
    await fechar();
    await j.ate(`document.querySelectorAll('#avisos .aviso-erro').length === 1`, 'o erro');
    await esperar(1000);
    assert.deepEqual([(await j.pedidos()).gravar.length, await j.modal(), await e.abas(), await e.valor()], [1, null, ['uCliente.pas, não salvo *'], 'a' + original]);
    await j.falhar('gravar', false);
    // outro programa grava o arquivo entre a primeira gravação e a do que se digitou durante ela: as duas versões, nada por cima
    await fechar();
    await j.ate(`window.falso.pedidos().gravar.length === 2`, 'gravando');
    await j.focar(TEXTO);
    await e.digitar('b');
    await j.ate(`window.falso.pedidos().gravar.length === 3`, 'gravando de novo');
    assert.equal(await e.disco(CLIENTE), ('a' + original).replace(/\n/g, '\r\n'));
    await j.js(`window.falso.mudarArquivo(1, '${CLIENTE}', { texto: 'da IA\\r\\n', codificacao: 'Windows-1252' })`);
    await j.ate(`document.getElementById('modal-titulo').textContent === 'O arquivo mudou no disco' && !document.getElementById('modal-fundo').hidden`, 'as duas versões');
    await e.clicarNoModal('Voltar');
    assert.deepEqual([await e.disco(CLIENTE), await e.valor(), await e.abas()], ['da IA\r\n', 'ab' + original, ['uCliente.pas, não salvo *']]);
  },

  async 'edição: o disco encheu ao salvar: o texto continua no editor, não salvo, e os avisos de que o arquivo pode ter ficado incompleto dão tempo de ler'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    const original = (await e.disco(CLIENTE)).replace(/\r\n/g, '\n');
    await e.abrir(CLIENTE);
    await e.editar();
    await e.digitar('a');
    const avisos = () => j.js(`[...document.querySelectorAll('#avisos .aviso-erro')].map((a) => a.textContent)`);
    const naoSalvo = async (oQue) => assert.deepEqual([await e.valor(), await e.abas(), (await e.disco(CLIENTE)).replace(/\r\n/g, '\n')], ['a' + original, ['uCliente.pas, não salvo *'], original], oQue);
    const VOLTOU = 'Não foi possível gravar: o disco está cheio. O arquivo continua como estava.';
    const COPIA = 'Não foi possível gravar: o disco está cheio. O arquivo pode ter ficado incompleto. O que ele tinha antes está guardado em '
      + 'C:\\Users\\Maria Aparecida\\AppData\\Roaming\\terminal-ia-v2\\copias-ao-salvar\\1766000000000-0a1b2c3d uCliente.pas';
    const SEM_COPIA = 'Não foi possível gravar: o disco está cheio. O arquivo pode ter ficado incompleto, e não deu para guardar o que ele tinha antes.';
    await j.falhar('gravar');
    for (const texto of [VOLTOU, SEM_COPIA, COPIA]) {
      await j.js(`window.falso.erroAoGravar(${JSON.stringify(texto)})`);
      await j.tecla('s', ['control']);
      await j.ate(`document.querySelector('#avisos .aviso-erro:last-child')?.textContent === ${JSON.stringify(texto)}`, 'o erro');
      await naoSalvo(texto);
    }
    const caixa = await j.caixa('#avisos .aviso-erro:last-child');
    assert.ok(caixa.x >= 0 && caixa.y >= 0 && caixa.direita <= 1280 && caixa.y + caixa.altura <= 800, JSON.stringify(caixa));
    await esperar(8500);
    assert.deepEqual(await avisos(), [SEM_COPIA, COPIA], 'o comum sai em 8 s; os outros dois, não');
    await naoSalvo('depois');
    await j.falhar('gravar', false);
    await j.tecla('s', ['control']);
    await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uCliente.pas, editando'`, 'com lugar no disco, salva');
    assert.equal(await e.disco(CLIENTE), ('a' + original).replace(/\n/g, '\r\n'));
  },

  async 'edição: o arquivo pode ter ficado incompleto, com "Salvar sozinho" ligado e desligado: onde está a cópia continua na tela depois que o disco é relido, e tentar de novo não soma avisos'(abre) {
    const copia = (n) => 'Não foi possível gravar: o disco está cheio. O arquivo pode ter ficado incompleto. O que ele tinha antes está guardado em '
      + `C:\\Users\\Maria Aparecida\\AppData\\Roaming\\terminal-ia-v2\\copias-ao-salvar\\${n}-0a1b2c3d uCliente.pas`;
    for (const sozinho of [true, false]) {
      const j = await abre([term(1, 'claude')], base({ config: { 'arquivos.salvarSozinho': sozinho } }));
      const e = ed(j);
      const avisos = () => j.js(`[...document.querySelectorAll('#avisos .aviso-erro')].map((a) => a.textContent)`);
      const aviso = (n) => (sozinho ? 'uCliente.pas não foi salvo. ' : '') + copia(n);
      await e.abrir(CLIENTE);
      await e.editar();
      await j.falhar('gravar');
      for (const n of [1766000000001, 1766000000002, 1766000000003]) {
        await j.js(`window.falso.erroAoGravar(${JSON.stringify(copia(n))})`);
        await e.digitar('a');
        if (!sozinho) await j.tecla('s', ['control']);
        await j.ate(`[...document.querySelectorAll('#avisos .aviso-erro')].some((a) => a.textContent === ${JSON.stringify(aviso(n))})`, `o aviso, sozinho: ${sozinho}`);
        assert.deepEqual([await avisos(), await e.notas()], [[aviso(n)], sozinho ? [`Não foi salvo: ${copia(n)}`] : []]);
      }
      const caixa = await j.caixa('#avisos .aviso-erro');
      assert.ok(caixa.x >= 0 && caixa.y >= 0 && caixa.direita <= 1280 && caixa.y + caixa.altura <= 800, JSON.stringify(caixa));
      // a vigia da pasta vê o arquivo que ficou pela metade: a nota passa a dizer que ele mudou no disco
      await j.js(`window.falso.mudarArquivo(1, '${CLIENTE}', { texto: 'unit uCli', codificacao: 'Windows-1252' })`);
      await j.ate(`[...document.querySelectorAll('${VISTA} .aq-nota')].some((p) => p.textContent.startsWith('O arquivo mudou no disco'))`, 'a nota');
      assert.ok(!(await e.notas()).some((t) => t.includes('copias-ao-salvar')));
      await esperar(8500);
      assert.deepEqual(await avisos(), [aviso(1766000000003)], `sozinho: ${sozinho}`);
    }
  },

  async 'edição: a gravação que não responde não prende nada: em 5 s pergunta, com o foco em "Voltar"; "Fechar assim mesmo" fecha a aba, o projeto, a pasta e o app, e o mouse só vale nele meio segundo depois; a resposta tardia não reabre a aba'(abre) {
    const TRAVADO = 'O arquivo ainda está sendo salvo';
    const SUMIU = `document.querySelectorAll('${ABA_ARQ}').length === 0`;
    let j = await abre([term(1, 'claude')], base({ demoras: { gravar: 600_000 } }));
    let e = ed(j);
    const original = await e.disco();
    const texto = original.replace(/\r\n/g, '\n');
    const pergunta = () => j.ate(`!document.getElementById('modal-fundo').hidden && document.getElementById('modal-titulo').textContent === '${TRAVADO}'`, 'a pergunta');
    const salvar = async (letra, n) => {
      await e.digitar(letra);
      await j.tecla('S', ['control']);
      await j.ate(`window.falso.pedidos().gravar.length === ${n}`, `gravação ${n}`);
    };
    const fecharAba = async () => { await j.mouse(ABA_ARQ); await j.clicar('.ab-item-arquivo .ab-x'); };
    const naoSalvos = async () => (await j.pedidos()).naoSalvos.at(-1);
    /** Com o mouse, já passado o meio segundo em que o botão não conta. */
    const fecharAssim = async () => { await esperar(550); await e.clicarNoModal('Fechar assim mesmo'); };
    await e.abrir();
    await e.editar();
    await salvar('a', 1);
    await fecharAba();
    await esperar(3500);
    assert.deepEqual([await j.modal(), await e.abas()], [null, ['uPedido.pas, não salvo *']], 'antes dos 5 s, espera');
    await pergunta();
    assert.deepEqual([await e.botoes(), await j.foco(), await j.js(`document.getElementById('modal-corpo').textContent`)], [['Voltar', 'Fechar assim mesmo'], 'Voltar',
      '“uPedido.pas” está demorando para ser gravado. Se você fechar agora, as últimas mudanças podem não ficar no disco.']);
    await j.foto('gravacao-sem-resposta');
    // "Voltar", pelo Enter e pelo Esc: a aba fica, e o texto continua a editar; fechar de novo pergunta na hora
    for (const [tecla, letra, valor] of [['Enter', 'b', 'ab'], ['Escape', 'c', 'abc']]) {
      await j.tecla(tecla);
      assert.deepEqual([await j.modal(), await e.abas(), await naoSalvos()], [null, ['uPedido.pas, não salvo *'], 1], tecla);
      await j.focar(TEXTO);
      await e.digitar(letra);
      assert.equal(await e.valor(), valor + texto, tecla);
      await fecharAba();
      await esperar(300);
      assert.equal(await j.modal(), TRAVADO, 'já passou dos 5 s');
    }
    // a pergunta aparece depois de uma espera: o clique que já vinha a caminho, e cai em "Fechar assim mesmo", não joga o texto fora
    const [assim, voltar] = [await j.meio('#modal-acoes .btn-primario'), await j.meio('#modal-acoes .btn:not(.btn-primario)')];
    await j.tecla('Escape');
    await j.js(`(() => {
      const fundo = document.getElementById('modal-fundo');
      new MutationObserver(() => { if (!fundo.hidden) window.__abriu = performance.now(); }).observe(fundo, { attributes: true, attributeFilter: ['hidden'] });
      window.addEventListener('mousedown', (ev) => { window.__desceu = ev.timeStamp; }, true);
    })()`);
    /** Fecha a aba e clica em `ponto` assim que a pergunta aparece; numa máquina ocupada o clique pode chegar tarde: aí, de novo. */
    const cedo = async (ponto) => {
      for (let vez = 0; vez < 6; vez++) {
        await j.mouse(ABA_ARQ);
        j.apertar(await j.meio('.ab-item-arquivo .ab-x'));
        await pergunta();
        j.apertar(ponto);
        await esperar(100);
        if (await j.js('window.__desceu > window.__abriu && window.__desceu - window.__abriu < 450')) return;
        if (await j.modal()) await j.tecla('Escape');
        assert.equal((await e.abas()).length, 1, 'o clique chegou tarde, e já fechou');
      }
      assert.fail('máquina ocupada demais: nenhum clique chegou nos primeiros 450 ms');
    };
    await cedo(voltar);
    assert.deepEqual([await j.modal(), await e.abas()], [null, ['uPedido.pas, não salvo *']], '"Voltar" vale na hora');
    await cedo(assim);
    assert.deepEqual([await j.modal(), await j.foco(), await e.abas(), await naoSalvos()], [TRAVADO, 'Voltar', ['uPedido.pas, não salvo *'], 1], 'a pergunta e a aba ficam');
    assert.equal(await e.valor(), 'abc' + texto, 'o texto fica');
    await fecharAssim();
    await j.ate(SUMIU, 'aba fechada');
    assert.deepEqual([await j.modal(), await naoSalvos(), await e.disco()], [null, 0, original]);
    // o projeto
    await e.abrir();
    await e.editar();
    await salvar('d', 2);
    await j.clicar('.tt-projeto');
    await e.clicarTexto('.menu:popover-open .menu-item', 'Fechar projeto');
    await esperar(3500);
    await pergunta();
    await j.focar('#modal-acoes .btn-primario');
    await j.tecla('Enter'); // pelo teclado, vale na hora
    await j.ate(`!document.querySelector('.tt')`, 'projeto fechado');
    assert.equal(await naoSalvos(), 0);
    // o app: o main só é avisado de que pode sair com nada mais segurando
    await j.clicar('[data-foco="projeto-1"]');
    await j.ate(`document.querySelector('${TEXTO}')?.value === ${JSON.stringify(texto)}`, 'a aba de volta, com o que está no disco');
    await j.focar(TEXTO);
    await j.tecla('Home', ['control']);
    await salvar('e', 3);
    await j.js('window.falso.pedirParaSair()');
    await esperar(1000);
    await j.js('window.falso.pedirParaSair()'); // o X de novo
    await esperar(2500);
    await pergunta();
    assert.deepEqual([(await j.pedidos()).podeSair, await naoSalvos()], [0, 1]);
    await fecharAssim();
    await j.ate(`window.falso.pedidos().podeSair === 1`, 'liberou a saída');
    assert.equal(await naoSalvos(), 0);
    // a pasta; o que se digita depois do "Fechar assim mesmo" pergunta de novo
    await j.focar(TEXTO);
    await e.digitar('f');
    await j.clicar('.tt-projeto');
    await e.clicarTexto('.menu:popover-open .menu-item', 'Remover do app…');
    await j.ate(`document.getElementById('modal-titulo').textContent === 'Remover "erp-vendas" do Terminal IA?' && !document.getElementById('modal-fundo').hidden`, 'a pergunta da pasta');
    await e.clicarNoModal('Remover');
    await pergunta();
    await fecharAssim();
    await j.ate(`!document.querySelector('[data-foco="projeto-1"]')`, 'saiu do app');
    assert.deepEqual([await naoSalvos(), (await j.pedidos()).gravar.length, await j.modal()], [0, 3, null]);
    j.fechar();
    // a resposta chega 2 s depois de fechar: o disco fica com o texto, e a aba fechada não volta
    j = await abre([term(1, 'claude')], base({ demoras: { gravar: 7000 } }));
    e = ed(j);
    await e.abrir();
    await e.editar();
    await salvar('a', 1);
    await fecharAba();
    await esperar(3500);
    await pergunta();
    await fecharAssim();
    await j.ate(SUMIU, 'aba fechada');
    await j.ate(`window.falso.textoArquivo(1, '${PEDIDO_CAMINHO}') === ${JSON.stringify('a' + original)}`, 'gravou depois');
    await esperar(500);
    assert.deepEqual([await e.abas(), await j.modal(), await naoSalvos(), (await j.avisos()).filter((a) => a !== 'uPedido.pas salvo.')], [[], null, 0, []]);
  },

  async 'edição: com "Salvar sozinho" e o disco sem responder, "Voltar" deixa valendo o salvar da pausa: o que foi digitado logo antes do X é gravado quando o disco volta'(abre) {
    const j = await abre([term(1, 'claude')], base({ config: { 'arquivos.salvarSozinho': true }, demoras: { gravar: 7000 } }));
    const e = ed(j);
    const original = await e.disco();
    await e.abrir();
    await e.editar();
    await e.digitar('a');
    await j.ate(`window.falso.pedidos().gravar.length === 1`, 'a primeira, um segundo depois');
    await j.demorar('gravar', 0); // só a primeira demora
    await j.mouse(ABA_ARQ);
    await j.focar(TEXTO);
    await e.digitar('b');
    await j.clicar('.ab-item-arquivo .ab-x');
    await esperar(3000);
    await j.ate(`document.getElementById('modal-titulo').textContent === 'O arquivo ainda está sendo salvo' && !document.getElementById('modal-fundo').hidden`, 'a pergunta');
    assert.equal((await j.pedidos()).gravar.length, 1);
    await j.tecla('Enter');
    await j.ate(`window.falso.pedidos().gravar.length === 2`, 'a segunda, sozinha');
    await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uPedido.pas, editando'`, 'salvo');
    assert.equal(await e.disco(), 'ab' + original);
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
    assert.match(await j.rodape(), / · pré-visualização · 214 linhas$/, 'a pré-visualização não promete editar');
    // clique duplo: a aba fixa, só para ler, com o motivo no alto e o foco no texto
    await j.cliqueDuplo(LINHA('src/Vendas/uTravado.pas'));
    await j.ate(`document.activeElement?.matches('${VISTA} .aq-texto')`, 'foco no texto');
    assert.deepEqual([await e.abas(), await j.foco(), await e.notas(), await j.js(`!!document.querySelector('${TEXTO}')`)],
      [['uTravado.pas, só leitura *'], 'Texto de uTravado.pas, só leitura', [SO_LEITURA], false]);
    assert.match(await j.rodape(), / · Windows-1252 · só leitura · 214 linhas$/);
    await j.mouse(NA_VISTA(13));
    await esperar(200);
    assert.equal(await j.js(`document.querySelector('${BTN}').hidden`), true, 'sem desfazer');
    // Enter no texto da pré-visualização também fixa; o grande continua só para ler
    await e.abrir('dados/grande.sql');
    const GRANDE = 'Não dá para editar nem desfazer mudanças: o app abriu só o começo deste arquivo, que é grande.';
    assert.ok((await e.notas()).includes(GRANDE));
    await j.focar(`${VISTA} .aq-texto`);
    await j.tecla('Enter');
    await j.ate(`[...document.querySelectorAll('${ABA_ARQ}')].some((a) => a.getAttribute('aria-label') === 'grande.sql, só leitura')`, 'fixa');
    assert.deepEqual([await j.foco(), (await e.notas()).includes(GRANDE), await j.js(`!!document.querySelector('${TEXTO}')`)], ['Texto de grande.sql, só leitura', true, false]);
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

// Rodada de correção 1: a leitura que chega depois do salvar, o arquivo que some no meio da edição, o só ASCII que ganha
// um acento, o "Salvar sozinho" que não consegue salvar e a pasta do projeto que sumiu com arquivo não salvo.
Object.assign(cenarios, {
  async 'edição: a leitura pedida antes de salvar e respondida depois não volta o texto de antes nem acusa "mudou no disco"'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    const original = (await e.disco(CLIENTE)).replace(/\r\n/g, '\n');
    await e.abrir(CLIENTE);
    await e.editar();
    await e.digitar('a');
    await j.js('window.falso.vigiaAoGravar(false)'); // só a leitura presa está a caminho
    const presa = async () => {
      await j.js('window.falso.segurarLer()');
      await j.js(`window.falso.avisoArquivos(1, { caminhos: ['${CLIENTE}'], git: false })`);
      await j.ate('window.falso.lerPresos() === 1', 'leitura presa');
    };
    const mudouNoDisco = () => j.js(`[...document.querySelectorAll('${VISTA} .aq-nota')].some((p) => p.textContent.startsWith('O arquivo mudou no disco'))`);
    // a leitura saiu antes do Ctrl+S, com o texto de antes; a resposta chega depois de salvo
    await presa();
    await j.tecla('S', ['control']);
    await j.ate(`window.falso.pedidos().gravar.length === 1 && document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uCliente.pas, editando'`, 'salvou');
    await j.js('window.falso.soltarLer()');
    await j.ate(`window.falso.pedidos().ler.length >= 3`, 'leu de novo');
    await j.assentar();
    assert.deepEqual([await e.valor(), await mudouNoDisco(), await e.abas()], ['a' + original, false, ['uCliente.pas, editando *']]);
    // de novo, com texto não salvo quando a resposta chega
    await e.digitar('b');
    await presa();
    await j.tecla('S', ['control']);
    await j.ate(`window.falso.pedidos().gravar.length === 2`, 'salvou de novo');
    await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uCliente.pas, editando'`, 'salvo');
    await e.digitar('c');
    await j.js('window.falso.soltarLer()');
    await esperar(300);
    assert.deepEqual([await e.valor(), await mudouNoDisco(), await e.abas()], ['abc' + original, false, ['uCliente.pas, não salvo *']]);
    await j.tecla('S', ['control']);
    await j.ate(`window.falso.pedidos().gravar.length === 3`, 'o terceiro salvar não acha conflito');
    assert.equal(await e.disco(CLIENTE), ('abc' + original).replace(/\n/g, '\r\n'));
  },

  async 'edição: o arquivo apagado, renomeado ou que ficou somente leitura no meio da edição: o texto fica à vista, só leitura, e fechar pergunta'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    const disco = await e.disco(CLIENTE);
    const original = disco.replace(/\r\n/g, '\n');
    await e.abrir(CLIENTE);
    await e.editar();
    await e.digitar('x');
    // apagado (ou renomeado: para a aba, é o mesmo): o editor fica, só leitura, com o texto da pessoa
    await j.js(`window.falso.mudarArquivo(1, '${CLIENTE}', null)`);
    await j.ate(`document.querySelector('${TEXTO}')?.readOnly === true`, 'só leitura');
    assert.deepEqual(await e.notas(), ['O arquivo foi apagado ou renomeado.' + NAO_SALVA]);
    assert.deepEqual([await e.valor(), await j.js(`document.querySelector('${VISTA} .aq-mensagem').hidden`), await e.abas()],
      ['x' + original, true, ['uCliente.pas, não salvo *']]);
    assert.equal(await j.js(`document.querySelector('${TEXTO}').getAttribute('aria-label')`), 'Texto de uCliente.pas, não dá para salvar');
    await j.foto('apagado-editando-grafite');
    await j.focar(TEXTO);
    await e.digitar('y');
    assert.equal(await e.valor(), 'x' + original, 'só leitura: digitar não muda');
    await j.tecla('S', ['control']);
    await j.ate(`[...document.querySelectorAll('.aviso')].some((a) => a.textContent === 'O arquivo foi apagado ou renomeado.')`, 'Ctrl+S diz por quê');
    assert.equal((await j.pedidos()).gravar.length, 0);
    // voltou (renomeado de volta): edita de novo, com o texto da pessoa
    await j.js(`window.falso.mudarArquivo(1, '${CLIENTE}', ${JSON.stringify({ texto: disco, codificacao: 'Windows-1252' })})`);
    await j.ate(`document.querySelector('${TEXTO}').readOnly === false`, 'edita de novo');
    assert.deepEqual([await e.valor(), await e.notas()], ['x' + original, []]);
    // somente leitura no Windows
    await j.js(`window.falso.mudarArquivo(1, '${CLIENTE}', ${JSON.stringify({ texto: disco, codificacao: 'Windows-1252', bloqueio: 'so-leitura' })})`);
    await j.ate(`document.querySelector('${TEXTO}').readOnly === true`, 'só leitura de novo');
    assert.deepEqual(await e.notas(), ['Não dá para editar nem desfazer mudanças: o arquivo está marcado como somente leitura no Windows.' + NAO_SALVA]);
    // fechar a aba: não há como salvar, só voltar ou descartar
    await j.mouse(ABA_ARQ);
    await j.clicar('.ab-item-arquivo .ab-x');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta');
    assert.deepEqual([await j.modal(), await e.botoes(), await j.foco()], ['As alterações em uCliente.pas não foram salvas', ['Voltar', 'Descartar alterações'], 'Voltar']);
    assert.match(await j.js(`document.getElementById('modal-corpo').textContent`), /volte e copie o texto se precisar\.$/);
    await e.clicarNoModal('Voltar');
    assert.deepEqual([await j.modal(), await e.abas()], [null, ['uCliente.pas, não salvo *']]);
    // a pasta renomeada: o arquivo sumiu com ela
    await j.js(`window.falso.apagarPasta(1, 'src/Vendas')`);
    await j.ate(`[...document.querySelectorAll('${VISTA} .aq-nota')].some((p) => p.textContent.startsWith('O arquivo foi apagado ou renomeado.'))`, 'pasta renomeada');
    assert.equal(await e.valor(), 'x' + original);
    await j.mouse(ABA_ARQ);
    await j.clicar('.ab-item-arquivo .ab-x');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta de novo');
    await e.clicarNoModal('Descartar alterações');
    await j.ate(`document.querySelectorAll('${ABA_ARQ}').length === 0`, 'fechou');
    assert.deepEqual((await j.pedidos()).esquecer, [[1, CLIENTE]], 'o main esquece o arquivo');
  },

  async 'edição: arquivo só ASCII: o rodapé diz ASCII; com um acento, salvar pergunta a codificação uma vez e lembra até a aba fechar'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir('docs/notas.txt');
    assert.match(await j.rodape(), / · ASCII · pré-visualização · 1 linha · clique duplo ou Enter edita$/);
    await e.editar();
    assert.match(await j.rodape(), / · ASCII · CRLF · salvo · Ctrl\+S salva$/);
    await inserir(j, 'ç', 5);
    await j.tecla('S', ['control']);
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta da codificação');
    assert.deepEqual([await j.modal(), await e.botoes()], ['Em que codificação salvar notas.txt?', ['Voltar', 'UTF-8', 'Windows-1252 (Delphi e ERP)']]);
    await j.foto('codificacao-grafite');
    // Voltar: nada gravado, a edição continua
    await e.clicarNoModal('Voltar');
    assert.deepEqual([await j.modal(), await e.disco('docs/notas.txt'), await e.abas()], [null, 'notas do pedido\r\n', ['notas.txt, não salvo *']]);
    await j.tecla('S', ['control']);
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta de novo');
    await e.clicarNoModal('Windows-1252 (Delphi e ERP)');
    await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'notas.txt, editando'`, 'salvou');
    assert.deepEqual((await j.pedidos()).gravar.map((g) => g[4]), [{ lida: 'ASCII', escolha: null }, { lida: 'ASCII', escolha: null },
      { lida: 'ASCII', escolha: 'Windows-1252' }]);
    assert.match(await j.rodape(), / · Windows-1252 · CRLF · salvo · /);
    // sem o acento volta a ser ASCII; com outro, a escolha já feita vale, sem perguntar
    await j.js(`(() => { const x = document.querySelector('${TEXTO}'); x.setRangeText('', 5, 6, 'end'); x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await j.tecla('S', ['control']);
    await j.ate(`window.falso.pedidos().gravar.length === 4 && / · ASCII · /.test([...document.querySelectorAll('.tt-rodape p:not([hidden])')].map((p) => p.textContent).join(' · '))`, 'ASCII de novo');
    await inserir(j, 'ã', 5);
    await j.tecla('S', ['control']);
    await j.ate(`window.falso.pedidos().gravar.length === 5 && document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'notas.txt, editando'`, 'salvou sem perguntar');
    assert.deepEqual([await j.modal(), (await j.pedidos()).gravar[4][4]], [null, { lida: 'ASCII', escolha: 'Windows-1252' }]);
  },

  async 'edição: salvo o arquivo que não tinha quebra de linha nenhuma, o rodapé passa a dizer a que ele ganhou'(abre) {
    const UMA = 'docs/uma.txt';
    const j = await abre([term(1, 'claude')], base({ arquivos: { 1: { ...ARQUIVOS[1], arquivos: { ...ARQUIVOS[1].arquivos, [UMA]: { texto: 'uma linha', codificacao: 'ASCII' } } } } }));
    const e = ed(j);
    await e.abrir(UMA);
    await e.editar();
    assert.match(await j.rodape(), / · ASCII · salvo · Ctrl\+S salva$/);
    await j.tecla('End');
    await j.tecla('Enter');
    await e.digitar('b');
    await j.tecla('S', ['control']);
    await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uma.txt, editando'`, 'salvo');
    assert.equal(await e.disco(UMA), 'uma linha\r\nb');
    assert.match(await j.rodape(), / · ASCII · CRLF · salvo · Ctrl\+S salva$/);
  },

  async 'edição: com "Salvar sozinho", o que impede de salvar vira uma nota que fica até o texto mudar, sem um aviso a cada pausa'(abre) {
    const j = await abre([term(1, 'claude')], base({ config: { 'arquivos.salvarSozinho': true } }));
    const e = ed(j);
    const INVALIDO = 'Não foi salvo: O caractere “中” (linha 1) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.';
    await e.abrir();
    await e.editar();
    await inserir(j, '中');
    await j.ate(`[...document.querySelectorAll('${VISTA} .aq-nota-forte')].some((p) => p.textContent === ${JSON.stringify(INVALIDO)})`, 'a nota');
    await esperar(1500);
    assert.deepEqual([await e.notas(), await j.avisos(), (await j.pedidos()).gravar.length], [[INVALIDO], [], 0], 'nenhum aviso, nada gravado');
    // o texto mudou: a nota sai; uma pausa depois, o mesmo problema volta (como nota, de novo sem aviso)
    await j.focar(TEXTO);
    await j.tecla('End');
    await e.digitar('x');
    assert.deepEqual(await e.notas(), []);
    await j.ate(`document.querySelectorAll('${VISTA} .aq-nota-forte').length === 1`, 'a nota de novo');
    assert.deepEqual(await j.avisos(), []);
    // tirou o caractere: salva sozinho e a nota some
    await j.js(`(() => { const x = document.querySelector('${TEXTO}'); x.setRangeText('', 0, 1, 'start'); x.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await j.ate(`window.falso.pedidos().gravar.length === 1`, 'salvou sozinho');
    await j.ate(`document.querySelectorAll('${VISTA} .aq-nota-forte').length === 0`, 'sem nota');
    // o só ASCII com um acento: a nota tem o botão que pergunta a codificação e salva
    await e.abrir('docs/notas.txt');
    await e.editar();
    await inserir(j, 'é', 5);
    await j.ate(`!!document.querySelector('${VISTA} .aq-nota-forte .aq-nota-btn')`, 'a nota com o botão');
    assert.deepEqual([await e.notas(), await j.avisos(), await j.modal()],
      [['Escolha a codificação para salvar notas.txt. O "Salvar sozinho" espera a escolha.'], [], null]);
    assert.equal(await j.js(`document.querySelector('${VISTA} .aq-nota-btn').textContent`), 'Escolher e salvar');
    await j.clicar(`${VISTA} .aq-nota-btn`);
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta');
    await e.clicarNoModal('UTF-8');
    await j.ate(`document.querySelector('${VISTA} .aq-nota-forte') === null && /notas\\.txt, editando/.test(document.querySelector('${ABA_ARQ}[aria-selected="true"]').getAttribute('aria-label'))`, 'salvou');
    assert.deepEqual((await j.pedidos()).gravar.at(-1)[4], { lida: 'ASCII', escolha: 'UTF-8' });
  },

  async 'edição: a pasta do projeto sumiu com arquivo não salvo: tirar dos recentes pergunta antes, com o nome do arquivo'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir(CLIENTE);
    await e.editar();
    await e.digitar('z');
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\erp-vendas')`);
    // O projeto tem um terminal guardado: primeiro a pergunta de tirar do app; depois, a do texto não salvo.
    const removerDoApp = async () => {
      await j.clicar('[data-foco="projeto-1"]');
      await j.ate(`document.getElementById('modal-titulo').textContent === 'Pasta não encontrada'`, 'a pergunta da pasta');
      await j.clicarRemoverDoApp();
      await j.ate(`document.getElementById('modal-titulo').textContent === 'A pasta do projeto não existe mais' && !document.getElementById('modal-fundo').hidden`, 'a pergunta do texto');
    };
    await removerDoApp();
    assert.deepEqual([await j.modal(), await e.botoes()], ['A pasta do projeto não existe mais', ['Voltar', 'Remover e perder as alterações']]);
    assert.match(await j.js(`document.getElementById('modal-corpo').textContent`), /^As alterações não salvas em uCliente\.pas serão perdidas/);
    // Voltar: o projeto e o texto ficam, para copiar
    await e.clicarNoModal('Voltar');
    assert.deepEqual([await j.modal(), await e.abas(), await j.js(`!!document.querySelector('[data-foco="projeto-1"]')`), await j.avisos()],
      [null, ['uCliente.pas, não salvo *'], true, []]);
    await removerDoApp();
    await e.clicarNoModal('Remover e perder as alterações');
    await j.ate(`!document.querySelector('[data-foco="projeto-1"]')`, 'saiu dos recentes');
    assert.deepEqual(await j.avisos(), ['A pasta C:\\projetos\\erp-vendas não existe mais e foi removida dos recentes.']);
    assert.deepEqual((await j.pedidos()).naoSalvos.at(-1), 0, 'o main sabe que não sobrou nada por salvar');
  },
});

// Rodada de correção 2: o mesmo arquivo (os mesmos bytes) lido de outro jeito no meio da edição nunca some em silêncio.
Object.assign(cenarios, {
  // Esta janela não tem a espera do mouse da "Pasta não encontrada": quem segura o segundo clique aqui é só o "clique duplo não conta".
  async 'edição: clique duplo num recente com a pasta sumida e texto não salvo: o segundo clique cai em "Remover e perder as alterações" e não conta; um clique simples, na hora, conta'(abre) {
    const j = await abre([], base());
    const e = ed(j);
    const SIM = '#modal-acoes .btn-primario';
    const RECENTE = '.bv-recentes .bv-recente';
    const aberta = () => j.ate(`document.getElementById('modal-titulo').textContent === 'A pasta do projeto não existe mais' && !document.getElementById('modal-fundo').hidden`, 'a pergunta do texto');
    await e.abrir(CLIENTE);
    await e.editar();
    await e.digitar('z');
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\erp-vendas')`);
    await j.clicar('[data-foco="nav-inicio"]');
    await j.ate(`document.querySelectorAll('${RECENTE}').length === 1`, 'o recente');
    await j.js(`document.querySelector('${RECENTE}').scrollIntoView({ block: 'center' })`);
    // sem terminais, a pergunta do texto é a primeira: onde fica o "Remover e perder as alterações"
    await j.clicar(RECENTE);
    await aberta();
    const p = await j.meio(SIM);
    await j.tecla('Escape');
    // a lista dos recentes fica com o recente bem nesse lugar (na tela de cada um depende da altura e da rolagem)
    const r = await j.meio(RECENTE);
    await j.js(`document.querySelector('.bv-recentes').style.transform = 'translate(${p.x - r.x}px, ${p.y - r.y}px)'`);
    await j.assentar();
    const sob = (seletor) => j.js(`!!document.elementFromPoint(${p.x}, ${p.y})?.closest('${seletor}')`);
    assert.equal(await sob(RECENTE), true, 'o mouse está no recente');
    j.apertar(p, 1);
    await aberta();
    assert.equal(await sob(SIM), true, 'o segundo clique cai no botão');
    j.apertar(p, 2);
    await esperar(200);
    assert.deepEqual([await j.modal(), (await j.pedidos()).remover, (await j.pedidos()).naoSalvos.at(-1), await j.foco()],
      ['A pasta do projeto não existe mais', [], 1, 'Voltar'], 'o texto não se perde');
    await j.tecla('Escape');
    j.apertar(p, 1);
    await aberta();
    j.apertar(p, 1);
    await j.ate(`!document.querySelector('[data-foco="projeto-1"]')`, 'um clique simples remove');
    assert.deepEqual([(await j.pedidos()).remover, (await j.pedidos()).naoSalvos.at(-1)], [[1], 0]);
  },

  async 'edição: o main passa a ler os mesmos bytes de outro jeito no meio da edição: Ctrl+S mostra as duas versões, e "Gravar a minha por cima" grava'(abre) {
    const AMBIGUO = 'docs/parece.txt';
    const V = 'ab'.repeat(32);
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await j.js(`window.falso.criarArquivos(1, { '${AMBIGUO}': { texto: 'AÃ©\\r\\n', codificacao: 'Windows-1252', versao: '${V}', lida: 'Windows-1252' } })`);
    await e.abrir(AMBIGUO);
    await e.editar();
    assert.match(await j.rodape(), / · Windows-1252 · CRLF · salvo · /);
    await e.digitar('x');
    // a mesma versão, agora lida como UTF-8 ("Aé"): a aba avisa, e o texto da pessoa fica
    await j.js(`window.falso.mudarArquivo(1, '${AMBIGUO}', { texto: 'Aé\\r\\n', codificacao: 'UTF-8', versao: '${V}', lida: 'UTF-8' })`);
    await j.ate(`[...document.querySelectorAll('${VISTA} .aq-nota')].some((p) => p.textContent.startsWith('O arquivo mudou no disco'))`, 'aviso');
    assert.equal(await e.valor(), 'xAÃ©\n');
    // Ctrl+S: o main recusa (a pessoa leu de outro jeito), e a recusa vira a janela das duas versões, nunca silêncio
    await j.tecla('S', ['control']);
    await j.ate(`document.getElementById('modal-titulo')?.textContent === 'O arquivo mudou no disco' && !document.getElementById('modal-fundo').hidden`, 'as duas versões');
    assert.equal(await j.js(`document.querySelector('#modal .confirmar-texto').textContent`),
      'parece.txt não mudou no disco, mas o app agora o lê como UTF-8, e você editou o texto lido como Windows-1252. Nada foi gravado: escolha qual versão fica.');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('#modal .ed-versao-linhas')].map((p) => p.textContent)`), ['Aé', 'xAÃ©']);
    assert.equal(await e.disco(AMBIGUO), 'Aé\r\n', 'nada gravado');
    await e.clicarNoModal('Gravar a minha por cima');
    await j.ate(`document.getElementById('modal-titulo').textContent === 'Gravar a sua versão por cima?'`, 'confirmação');
    await e.clicarNoModal('Gravar por cima');
    await j.ate(`document.getElementById('modal-fundo').hidden && document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'parece.txt, editando'`, 'gravou');
    assert.equal(await e.disco(AMBIGUO), 'xAÃ©\r\n');
    assert.deepEqual((await j.pedidos()).gravar.map((g) => g[4].lida), ['Windows-1252', 'UTF-8']);
    assert.match(await j.rodape(), / · UTF-8 · CRLF · salvo · /);
    assert.ok(!(await e.notas()).some((n) => n.startsWith('O arquivo mudou no disco')), 'sem aviso');
  },
});

// Pedido do usuário: as teclas do editor como no VS Code. O desfazer é de cada arquivo (historico.ts) e passa por cima do
// Ctrl+S, do que veio do disco, de "Ficar com a do disco" e de descartar; só some quando a aba fecha.
Object.assign(cenarios, {
  async 'edição: Ctrl+Z, Ctrl+Y e Ctrl+Shift+Z como no VS Code: por palavra, por cima do Ctrl+S, do disco, de "Ficar com a do disco" e de descartar; cada arquivo o seu'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    const original = (await e.disco()).replace(/\r\n/g, '\n');
    const rotulo = () => j.js(`document.querySelector('${ABA_ARQ}[aria-selected="true"]').getAttribute('aria-label')`);
    const comeco = async () => (await e.valor()).slice(0, 16);
    const linha3 = async () => (await e.valor()).split('\n')[3];
    await e.abrir();
    await e.editar();
    // digitar, Ctrl+Z, Ctrl+Y e Ctrl+Shift+Z: o passo é a palavra (o espaço começa outra)
    await e.digitar('ab cd');
    assert.equal(await comeco(), 'ab cdunit uPedid');
    await j.tecla('Z', ['control']);
    assert.equal(await comeco(), 'abunit uPedido;\n');
    await j.tecla('Z', ['control']);
    assert.equal(await e.valor(), original);
    assert.equal(await rotulo(), 'uPedido.pas, editando', 'tudo desfeito: nada por salvar');
    await j.tecla('Y', ['control']);
    assert.equal(await comeco(), 'abunit uPedido;\n');
    await j.tecla('Z', ['control', 'shift']);
    assert.equal(await comeco(), 'ab cdunit uPedid');
    assert.equal(await rotulo(), 'uPedido.pas, não salvo');
    // Ctrl+S e depois Ctrl+Z: volta para antes do salvar; a aba, o rodapé e a margem dizem que não está salvo
    await j.tecla('S', ['control']);
    await j.ate(`window.falso.pedidos().gravar.length === 1 && document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uPedido.pas, editando'`, 'salvou');
    await j.tecla('Z', ['control']);
    assert.equal(await comeco(), 'abunit uPedido;\n');
    assert.equal(await rotulo(), 'uPedido.pas, não salvo');
    assert.match(await j.rodape(), / · não salvo · Ctrl\+S salva$/);
    await j.ate(`document.querySelector('${VISTA} .ed-n').classList.contains('alterada')`, 'a margem marca a linha mudada');
    await j.tecla('Y', ['control']);
    assert.equal(await comeco(), 'ab cdunit uPedid');
    assert.equal(await rotulo(), 'uPedido.pas, editando', 'refeito: de novo o que está salvo');
    // o disco mudou sem nada por salvar: o texto novo entra no editor, e Ctrl+Z o desfaz
    const daIa = (linha) => { const l = [...INICIO]; l[3] = linha; return pas({ texto: crlf(l) }); };
    await j.js(`window.falso.mudarArquivo(1, '${PEDIDO_CAMINHO}', ${JSON.stringify(daIa('// mexido pela IA'))})`);
    await j.ate(`document.querySelector('${TEXTO}').value.split('\\n')[3] === '// mexido pela IA'`, 'o disco entrou no editor');
    await j.tecla('Z', ['control']);
    assert.deepEqual([await comeco(), await linha3(), await rotulo()], ['ab cdunit uPedid', '', 'uPedido.pas, não salvo']);
    // "Ficar com a do disco" também: Ctrl+Z traz de volta o texto da pessoa
    await j.js(`window.falso.mudarArquivo(1, '${PEDIDO_CAMINHO}', ${JSON.stringify(daIa('// de novo'))})`);
    await j.ate(`!!document.querySelector('${VISTA} .aq-nota-btn')`, 'aviso com botão');
    await j.clicar(`${VISTA} .aq-nota-btn`);
    await j.ate(`document.getElementById('modal-titulo')?.textContent === 'O arquivo mudou no disco' && !document.getElementById('modal-fundo').hidden`, 'as duas versões');
    await e.clicarNoModal('Ficar com a do disco');
    await j.ate(`document.getElementById('modal-fundo').hidden`, 'fechou');
    assert.deepEqual([await comeco(), await linha3()], ['unit uPedido;\n\ni', '// de novo']);
    await j.js(`document.querySelector('${TEXTO}').focus()`);
    await j.tecla('Z', ['control']);
    assert.deepEqual([await comeco(), await linha3(), await rotulo()], ['ab cdunit uPedid', '', 'uPedido.pas, não salvo']);
    // descartar (fechar o projeto: "Descartar alterações" neste, "Voltar" no outro, e o projeto fica): a aba continua editando,
    // com o disco, e Ctrl+Z traz de volta o que foi descartado; cada arquivo tem o seu (o desfazer do navegador é um só para a
    // página toda)
    await e.abrir(CLIENTE);
    await e.editar();
    await e.digitar('Q');
    assert.ok((await e.valor()).startsWith('Qunit uCliente;'));
    await j.clicar('.tt-projeto');
    await e.clicarTexto('.menu:popover-open .menu-item', 'Fechar projeto');
    const pergunta = (nome) => `!document.getElementById('modal-fundo').hidden && document.getElementById('modal-titulo').textContent === 'Salvar as alterações em ${nome}?'`;
    await j.ate(pergunta('uPedido.pas'), 'a pergunta do uPedido.pas');
    await e.clicarNoModal('Descartar alterações');
    await j.ate(pergunta('uCliente.pas'), 'a pergunta do uCliente.pas');
    await e.clicarNoModal('Voltar');
    await j.ate(`document.getElementById('modal-fundo').hidden`, 'o projeto fica');
    await j.js(`[...document.querySelectorAll('${ABA_ARQ}')].find((a) => a.getAttribute('aria-label').startsWith('uPedido.pas')).setAttribute('data-teste', 'p')`);
    await j.clicar('[data-teste="p"]');
    await j.ate(`document.querySelector('${TEXTO}')?.getAttribute('aria-label') === 'Texto de uPedido.pas, editando'`, 'de volta ao uPedido.pas');
    assert.deepEqual([await linha3(), await rotulo()], ['// de novo', 'uPedido.pas, editando'], 'descartado: o disco');
    await j.js(`document.querySelector('${TEXTO}').focus()`);
    await j.tecla('Z', ['control']);
    assert.deepEqual([await comeco(), await linha3(), await rotulo()], ['ab cdunit uPedid', '', 'uPedido.pas, não salvo']);
    await j.tecla('Z', ['control']);
    assert.equal(await comeco(), 'abunit uPedido;\n');
    assert.ok((await j.js(`document.querySelector('.aq-vista[hidden] .ed-texto').value`)).startsWith('Qunit uCliente;'), 'o uCliente.pas continua como estava');
    await j.tecla('Y', ['control']);
    assert.equal(await comeco(), 'ab cdunit uPedid');
    // a aba fechada leva o histórico junto: aberto de novo, Ctrl+Z não tem o que desfazer
    await j.js(`document.querySelector('[data-teste="p"]')?.removeAttribute('data-teste')`);
    await j.mouse(`${ABA_ARQ}[aria-selected="true"]`);
    await j.clicar('.ab-item-arquivo:has(.ab-aba[aria-selected="true"]) .ab-x');
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'pergunta no X');
    await e.clicarNoModal('Descartar alterações');
    await j.ate(`document.querySelectorAll('${ABA_ARQ}').length === 1`, 'aba fechada');
    await e.abrir();
    await e.editar();
    const disco = await e.valor();
    await j.tecla('Z', ['control']);
    assert.equal(await e.valor(), disco, 'nada a desfazer');
  },

  // Digitar, apagar e Enter são do navegador (rápidos: só a linha mexida se refaz, e não o arquivo todo a cada tecla); colar e
  // recortar também, mas não são mandados aqui (a área de transferência é a do usuário). Ctrl+Backspace e Ctrl+Delete: o editor
  // diz a faixa, como no VS Code, e o navegador apaga.
  async 'edição: digitar, apagar e Enter são do navegador; Ctrl+Backspace e Ctrl+Delete como no VS Code; Ctrl+Z desfaz cada um'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    const original = (await e.disco()).replace(/\r\n/g, '\n');
    const comeco = async () => (await e.valor()).slice(0, 16);
    await e.abrir();
    await e.editar();
    await j.js(`(() => { window.__entradas = []; document.addEventListener('beforeinput', (ev) => {
      if (ev.target.matches('.ed-texto')) window.__entradas.push(ev.inputType + (ev.defaultPrevented ? ' (editor)' : '')); }); })()`);
    await e.digitar('ab cd');
    assert.equal(await comeco(), 'ab cdunit uPedid');
    await j.tecla('Backspace', ['control']); assert.equal(await comeco(), 'ab unit uPedido;', 'Ctrl+Backspace: a palavra');
    await j.tecla('Backspace'); assert.equal(await comeco(), 'abunit uPedido;\n');
    await j.tecla('Delete'); assert.equal(await comeco(), 'abnit uPedido;\n\n');
    await j.tecla('Delete', ['control']); assert.equal(await comeco(), 'ab uPedido;\n\nint', 'Ctrl+Delete: o resto da palavra');
    await j.tecla('Delete', ['control']); assert.equal(await comeco(), 'abuPedido;\n\ninte', 'Ctrl+Delete com espaço depois do cursor: só o espaço');
    await j.tecla('Enter'); assert.equal(await comeco(), 'ab\nuPedido;\n\nint');
    assert.deepEqual(await j.js('window.__entradas'), ['insertText', 'insertText', 'insertText', 'insertText', 'insertText',
      'deleteContentBackward', 'deleteContentForward', 'insertLineBreak'],
    'o navegador faz o que se digita e apaga, sem o editor cancelar (Ctrl+Backspace e Ctrl+Delete: no keydown, o editor diz a faixa)');
    assert.equal(await j.js(`document.queryCommandEnabled('undo')`), true, 'a edição foi do navegador (o setRangeText não deixa passo)');
    // no fim da linha, Ctrl+Delete junta a de baixo e tira o recuo dela (como no VS Code)
    await j.js(`(() => { const t = document.querySelector('${TEXTO}'); const p = t.value.indexOf('uses') + 4; t.setSelectionRange(p, p); })()`);
    await j.tecla('Delete', ['control']);
    assert.match(await e.valor(), /\nusesSystem\.SysUtils, System\.Classes, uConexao;\n/);
    // Ctrl+Z desfaz cada um, na ordem, até o texto do disco
    await j.tecla('Z', ['control']); assert.match(await e.valor(), /\nuses\n {2}System\.SysUtils/);
    await j.tecla('Z', ['control']); assert.equal(await comeco(), 'abuPedido;\n\ninte');
    await j.tecla('Z', ['control']); assert.equal(await comeco(), 'ab uPedido;\n\nint');
    for (let i = 0; i < 12 && (await e.valor()) !== original; i++) await j.tecla('Z', ['control']);
    assert.equal(await e.valor(), original);
  },

  // Achado da revisão: o Backspace no começo do texto não apaga nada (o navegador manda o beforeinput e nenhum input), e a
  // seleção dele ficava guardada para a mudança seguinte: o Ctrl+Z da digitação levava o cursor ao começo e rolava ao topo.
  async 'edição: o Backspace que não apaga nada (no começo do texto) não fica para a digitação seguinte: Ctrl+Z volta o cursor para onde se digitou'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    await e.editar();
    const original = await e.valor();
    const selecao = () => j.js(`(() => { const t = document.querySelector('${TEXTO}'); return [t.selectionStart, t.selectionEnd]; })()`);
    assert.deepEqual(await selecao(), [0, 0]);
    await j.tecla('Backspace');
    assert.equal(await e.valor(), original, 'nada a apagar');
    for (let i = 0; i < 20; i++) await j.tecla('Down');
    await j.tecla('End');
    const [onde] = await selecao();
    assert.equal(await e.cursor(), 20);
    await j.js(`document.querySelector('${TEXTO}').scrollTop = 100`);
    await e.digitar('ab');
    assert.equal(await e.valor(), original.slice(0, onde) + 'ab' + original.slice(onde));
    await j.tecla('Z', ['control']);
    assert.equal(await e.valor(), original);
    assert.deepEqual(await selecao(), [onde, onde], 'o cursor volta para onde se digitou, não para o começo');
    assert.equal(await j.js(`document.querySelector('${TEXTO}').scrollTop`), 100, 'e o texto não rola para o topo');
  },

  // Achado da revisão: com a busca aberta, cada tecla no texto refazia a busca e selecionava o achado, e a tecla seguinte o
  // trocava (digitar "a", "b" no começo com "Pedido" na busca dava "aunit ub;"). Agora a busca se refaz sem mexer no cursor
  // nem na seleção; só Enter, Shift+Enter e os botões vão ao achado.
  async 'edição: com a busca aberta, o que se digita entra como foi digitado; a busca se refaz sem mexer no cursor, e só Enter e os botões vão ao achado'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    await e.editar();
    const original = await e.valor();
    const conta = () => j.js(`document.querySelector('${VISTA} .ed-busca-conta').textContent`);
    const selecao = () => j.js(`(() => { const t = document.querySelector('${TEXTO}'); return [t.selectionStart, t.selectionEnd]; })()`);
    await j.tecla('F', ['control']);
    await j.ate(`document.activeElement?.matches('.ed-busca-campo')`, 'busca');
    await e.digitar('Pedido');
    const total = Number((await conta()).split(' de ')[1]);
    assert.ok(total > 2, await conta());
    await j.js(`(() => { const t = document.querySelector('${TEXTO}'); t.focus(); t.setSelectionRange(0, 0); })()`);
    await e.digitar('ab');
    assert.equal(await e.valor(), 'ab' + original, 'o que se digitou, e nada mais');
    assert.deepEqual(await selecao(), [2, 2], 'o cursor fica depois do que se digitou');
    // um achado novo entra na conta, sem a busca pular para ele
    await e.digitar('Pedido ');
    assert.equal(await e.valor(), 'abPedido ' + original);
    await j.ate(`document.querySelector('${VISTA} .ed-busca-conta').textContent.endsWith(' de ${total + 1}')`, 'a conta refeita');
    assert.deepEqual(await selecao(), [9, 9]);
    await esperar(500);
    assert.deepEqual(await selecao(), [9, 9], 'nem depois da pausa');
    // Enter na busca vai ao achado (o seleciona); o botão de próximo também
    await j.focar('.ed-busca-campo');
    await j.tecla('Enter');
    const [a, b] = await selecao();
    assert.equal((await e.valor()).slice(a, b).toLowerCase(), 'pedido', 'Enter seleciona o achado');
    await j.clicar(`${VISTA} .ed-busca button:nth-of-type(2)`);
    const [c, d] = await selecao();
    assert.ok(c !== a && (await e.valor()).slice(c, d).toLowerCase() === 'pedido', 'o botão Próximo também');
  },
});

// Pedido do usuário: abrir o arquivo como no VS Code. Um clique o mostra na pré-visualização (o nome da aba em itálico, só
// para ler, uma por vez); clique duplo ou Enter (na árvore, na aba ou no texto) fixam a aba, que já edita.
/** Os arquivos de sempre e mais estes. */
const comArquivos = (mais) => ({ 1: { ...ARQUIVOS[1], arquivos: { ...ARQUIVOS[1].arquivos, ...mais } } });
const ITENS = 'src/Vendas/uItens.pas';
/** O ponto (px da janela) sobre o caractere `col` da linha `i` da vista de leitura, um pouco à esquerda do meio dele. */
const pontoDaColuna = (j, i, col) => j.js(`(() => {
  const c = document.querySelector('${VISTA} .aq-bloco:nth-child(${Math.floor(i / 200) + 1}) > .aq-l:nth-child(${(i % 200) + 1}) .aq-c');
  const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
  let n = null, resto = ${col};
  while ((n = w.nextNode())) { if (resto < n.data.length) break; resto -= n.data.length; }
  const r = document.createRange(); r.setStart(n, resto); r.setEnd(n, resto + 1);
  const b = r.getBoundingClientRect();
  return { x: Math.round(b.left + b.width * 0.3), y: Math.round(b.top + b.height / 2) };
})()`);
/** O cursor do editor: [linha, coluna, a seleção está vazia]. */
const cursorDoEditor = (j) => j.js(`(() => { const t = document.querySelector('${TEXTO}'); const antes = t.value.slice(0, t.selectionStart).split('\\n');
  return [antes.length - 1, antes.at(-1).length, t.selectionStart === t.selectionEnd]; })()`);
/** O alto (px da janela) da linha `l` do editor. */
const yNoEditor = (j, l) => j.js(`(() => { const t = document.querySelector('${TEXTO}'); return t.getBoundingClientRect().top + 10 + ${l} * 21 - t.scrollTop; })()`);

Object.assign(cenarios, {
  async 'pré-visualização: um clique mostra o arquivo em itálico, só para ler, e o próximo clique troca o arquivo dela; clique duplo, Enter e clique duplo na aba fixam e editam'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    // a pré-visualização: o nome da aba em itálico, e o nome falado e a dica também dizem; o texto é só para ler
    assert.deepEqual(await e.abas(), ['uPedido.pas, pré-visualização *']);
    assert.deepEqual(await j.js(`(() => { const a = document.querySelector('${ABA_ARQ}'); return [a.title, getComputedStyle(a.querySelector('.ab-nome')).fontStyle]; })()`),
      ['src/Vendas/uPedido.pas (pré-visualização)', 'italic']);
    assert.match(await j.rodape(), / · Pascal · Windows-1252 · pré-visualização · 214 linhas · clique duplo ou Enter edita$/);
    assert.deepEqual(await j.js(`(() => { const t = document.querySelector('${VISTA} .aq-texto'); return [t.getAttribute('aria-label'), document.getElementById(t.getAttribute('aria-describedby'))?.textContent]; })()`),
      ['Texto de uPedido.pas, pré-visualização', 'Enter ou clique duplo no texto abre para editar.']);
    assert.deepEqual([await j.js(`!!document.querySelector('${TEXTO}')`), await j.js(`document.activeElement.matches('${LINHA(PEDIDO_CAMINHO)}')`)], [false, true],
      'sem editor, e o foco fica na árvore');
    // um clique em outro arquivo: a mesma aba, no mesmo lugar, mostra o outro (uma pré-visualização só)
    const idAntes = await j.js(`document.querySelector('${ABA_ARQ}').id`);
    await e.abrir(CLIENTE);
    assert.deepEqual([await e.abas(), await j.js(`document.querySelector('${ABA_ARQ}').id`)], [['uCliente.pas, pré-visualização *'], idAntes]);
    assert.deepEqual((await j.pedidos()).esquecer, [[1, PEDIDO_CAMINHO]], 'o main esquece o arquivo que saiu da pré-visualização');
    // clique duplo na árvore: a aba fixa, editando, com o foco no editor; o nome sem itálico
    await e.editar(CLIENTE);
    assert.deepEqual([await e.abas(), await j.foco()], [['uCliente.pas, editando *'], 'Texto de uCliente.pas, editando']);
    assert.equal(await j.js(`getComputedStyle(document.querySelector('${ABA_ARQ} .ab-nome')).fontStyle`), 'normal');
    // um clique em outro arquivo abre outra pré-visualização, e a fixa fica; um clique no da fixa só a mostra
    await e.abrir();
    assert.deepEqual(await e.abas(), ['uCliente.pas, editando', 'uPedido.pas, pré-visualização *']);
    await j.clicar(LINHA(CLIENTE));
    await j.ate(`document.querySelector('${TEXTO}')?.getAttribute('aria-label') === 'Texto de uCliente.pas, editando'`, 'a fixa à vista');
    assert.deepEqual(await e.abas(), ['uCliente.pas, editando *', 'uPedido.pas, pré-visualização']);
    // clique duplo na aba da pré-visualização: fixa, e o editor fica com o foco
    await j.js(`[...document.querySelectorAll('${ABA_ARQ}')].find((a) => a.getAttribute('aria-label').startsWith('uPedido.pas')).setAttribute('data-teste', 'p')`);
    await j.cliqueDuplo('[data-teste="p"]');
    await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'editor com o foco');
    assert.deepEqual(await e.abas(), ['uCliente.pas, editando', 'uPedido.pas, editando *']);
    // pelo teclado: espaço na árvore abre a pré-visualização com o foco no texto; Enter fixa, com o foco no editor
    await j.js(`document.querySelector('[data-teste]')?.removeAttribute('data-teste')`);
    await j.focar(LINHA('README.md'));
    await j.tecla('Space');
    await j.ate(`document.activeElement?.matches('${VISTA} .aq-texto')`, 'foco no texto da pré-visualização');
    assert.deepEqual([await e.abas(), await j.foco()], [['uCliente.pas, editando', 'uPedido.pas, editando', 'README.md, pré-visualização *'], 'Texto de README.md, pré-visualização']);
    await j.focar(LINHA('README.md'));
    await j.tecla('Enter');
    await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'Enter: o editor com o foco');
    assert.deepEqual([await e.abas(), await j.foco()], [['uCliente.pas, editando', 'uPedido.pas, editando', 'README.md, editando *'], 'Texto de README.md, editando']);
    // Enter num arquivo sem aba: ela já abre fixa, e o editor recebe o foco quando a leitura chega
    await j.clicar(LINHA('docs'));
    await j.ate(`!!document.querySelector('${LINHA('docs/notas.txt')}')`, 'docs aberta');
    await j.focar(LINHA('docs/notas.txt'));
    await j.tecla('Enter');
    await j.ate(`document.activeElement?.getAttribute('aria-label') === 'Texto de notas.txt, editando'`, 'Enter: aba nova fixa');
    assert.deepEqual(await e.abas(), ['uCliente.pas, editando', 'uPedido.pas, editando', 'README.md, editando', 'notas.txt, editando *']);
    // a tela sai e volta (Configurações e o projeto de novo): a pré-visualização e as fixas voltam como estavam
    await e.abrir('src/Vendas/uTravado.pas');
    const abasAntes = await e.abas();
    assert.equal(abasAntes.at(-1), 'uTravado.pas, pré-visualização *');
    await j.configuracoes('parametros');
    await j.clicar('#lateral .nav-projeto .nav-rotulo');
    await j.ate(`document.querySelectorAll('${ABA_ARQ}').length === 5 && !!document.querySelector('${VISTA} .aq-l')`, 'abas de volta');
    assert.deepEqual(await e.abas(), abasAntes);
    assert.equal(await j.js(`getComputedStyle(document.querySelector('${ABA_ARQ}[aria-selected="true"] .ab-nome')).fontStyle`), 'italic');
  },

  async 'pré-visualização: clique duplo no texto fixa a aba com o cursor onde se clicou, sem o texto sair do lugar; Enter no texto, na primeira linha à vista'(abre) {
    const itens = { texto: '', gerar: { modelo: 'linha {i} dos itens\r\n', vezes: 300 }, codificacao: 'Windows-1252' };
    const j = await abre([term(1, 'claude')], base({ arquivos: comArquivos({ [ITENS]: itens }) }));
    const e = ed(j);
    await e.abrir();
    // a linha 47 da vista é a 46 do arquivo (a versão anterior da 27 fica acima dela): "  FNumero := FNumero + 3;"
    await j.js(`document.querySelector('${VISTA} .aq-texto').scrollTop = 10 + 30 * 21 + 8`);
    await j.assentar();
    assert.equal(await j.js(`document.querySelector('${NA_VISTA(47)} .aq-c').textContent`), '  FNumero := FNumero + 3;');
    const yAntes = (await j.caixa(NA_VISTA(47))).y;
    const p = await pontoDaColuna(j, 47, 5); // na metade esquerda do "m" de FNumero: o cursor fica antes dele
    j.apertar(p, 1); await esperar(140); await j.assentar();
    j.apertar(p, 2);
    await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'editor com o foco');
    assert.deepEqual([await e.abas(), await cursorDoEditor(j)], [['uPedido.pas, editando *'], [46, 5, true]], 'o cursor onde se clicou, sem seleção');
    assert.ok(Math.abs((await yNoEditor(j, 46)) - yAntes) <= 2, `a linha fica no mesmo ponto: ${await yNoEditor(j, 46)} e ${yAntes}`);
    // digitar entra ali
    await e.digitar('x');
    assert.equal((await e.valor()).split('\n')[46], '  FNuxmero := FNumero + 3;');
    // Enter no texto de outra pré-visualização: o cursor no começo da primeira linha inteira à vista, e o texto fica onde estava
    await e.abrir(ITENS);
    await j.js(`document.querySelector('${VISTA} .aq-texto').scrollTop = 10 + 100 * 21 + 7`);
    await j.assentar();
    const yLinha = (await j.caixa(NA_VISTA(101))).y;
    await j.focar(`${VISTA} .aq-texto`);
    await j.tecla('Enter');
    await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'Enter: editor com o foco');
    assert.deepEqual([await e.abas(), await cursorDoEditor(j)], [['uPedido.pas, não salvo', 'uItens.pas, editando *'], [101, 0, true]]);
    assert.ok(Math.abs((await yNoEditor(j, 101)) - yLinha) <= 2, `a linha fica no mesmo ponto: ${await yNoEditor(j, 101)} e ${yLinha}`);
    assert.equal(await e.valor(), (await e.disco(ITENS)).replace(/\r\n/g, '\n'), 'o Enter não entrou no texto');
  },

  async 'pré-visualização: a aba fixa de um arquivo que só o git diz como ler diz "Lendo o arquivo…" até o git responder, e então edita'(abre) {
    const DUVIDA = 'docs/duvida.txt';
    const j = await abre([term(1, 'claude')], base({ demoras: { 'arquivos.lerComGit': 1500 }, arquivos: comArquivos({ [DUVIDA]: { texto: 'texto em dúvida\r\n', duvida: true } }) }));
    const e = ed(j);
    await e.abrir(DUVIDA);
    // Enter na árvore: a aba fixa, por enquanto só para ler, com o motivo no alto
    await j.focar(LINHA(DUVIDA));
    await j.tecla('Enter');
    await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'duvida.txt, só leitura'`, 'aba fixa');
    assert.deepEqual([await e.notas(), await j.js(`!!document.querySelector('${TEXTO}')`), await j.foco()], [['Lendo o arquivo…'], false, 'Texto de duvida.txt, só leitura']);
    assert.match(await j.rodape(), / · UTF-8 · só leitura · 1 linha$/);
    // o git respondeu: o editor abre, com o foco
    await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'editor com o foco');
    assert.deepEqual([await e.abas(), await e.notas(), await e.valor()], [['duvida.txt, editando *'], [], 'texto em dúvida\n']);
  },
});

// Decisão do coordenador: "Desfazer este trecho" também na aba fixa, como o "Revert Change" do VS Code na margem do editor.
/** Leva o mouse à linha `l` do editor, a um terço da largura do texto. */
async function mouseNoEditor(j, l) {
  const p = await j.js(`(() => { const t = document.querySelector('${TEXTO}'); const b = t.getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 3), y: Math.round(b.top + 10 + ${l} * 21 + 10 - t.scrollTop) }; })()`);
  j.pagina.sendInputEvent({ type: 'mouseMove', ...p });
  await esperar(60);
}
const BTN_ED = `${VISTA} .ed-desfazer`;

Object.assign(cenarios, {
  async 'edição: na aba fixa, "Desfazer este trecho" é uma edição: as linhas voltam no texto, a aba fica não salva e nada vai ao disco até o Ctrl+S; Ctrl+Z traz de volta; mexido no trecho, recusa'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    const original = await e.disco();
    const lf = original.replace(/\r\n/g, '\n');
    const NOVA = '    // soma os itens, já com o desconto à vista\n';
    await e.editar();
    await j.assentar();
    assert.equal(await j.js(`document.querySelector('${BTN_ED}').hidden`), true);
    // o mouse sobre a linha nova (14): o botão à direita do texto, na altura dela, com 32 px ou mais; fora dos trechos, some
    await mouseNoEditor(j, 13);
    await j.ate(`!document.querySelector('${BTN_ED}').hidden`, 'botão do trecho');
    assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${BTN_ED}'); return [b.textContent, b.getAttribute('aria-label')]; })()`),
      ['Desfazer este trecho', 'Desfazer este trecho: volta as linhas ao último commit (trecho 1 de 2)']);
    const [b, t, y] = [await j.caixa(BTN_ED), await j.caixa(TEXTO), await yNoEditor(j, 13)];
    assert.ok(b.altura >= 32 && b.y <= y && b.baixo >= y + 21 && b.direita <= t.direita && b.x > t.x + t.largura / 2, JSON.stringify([b, t, y]));
    await mouseNoEditor(j, 3);
    await j.ate(`document.querySelector('${BTN_ED}').hidden`, 'sem botão fora dos trechos');
    await mouseNoEditor(j, 13);
    await j.ate(`!document.querySelector('${BTN_ED}').hidden`, 'o botão de novo');
    await j.foto('desfazer-trecho-editando-grafite');
    // o clique: as linhas voltam no editor, a aba fica não salva, e nada vai ao disco nem ao main
    await j.clicar(BTN_ED);
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '1 trecho desde o último commit'`, 'desfeito no texto');
    assert.equal(await e.valor(), lf.replace(NOVA, ''));
    assert.deepEqual([await e.abas(), await j.foco()], [['uPedido.pas, não salvo *'], 'Texto de uPedido.pas, editando']);
    const p0 = await j.pedidos();
    assert.deepEqual([await e.disco(), p0.desfazer.length, p0.gravar.length], [original, 0, 0], 'nada no disco');
    assert.ok((await e.falas()).includes('Trecho desfeito. Ctrl+Z traz de volta.'), JSON.stringify(await e.falas()));
    // Ctrl+Z traz as linhas de volta, num passo só
    await j.tecla('Z', ['control']);
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '2 trechos desde o último commit'`, 'de volta pelo Ctrl+Z');
    assert.equal(await e.valor(), lf);
    // pelo teclado: F7 vai ao trecho e o botão fica nele; F6 sai do texto e o Tab chega ao botão antes de voltar ao texto
    await j.tecla('Home', ['control']);
    await j.tecla('F7'); await j.tecla('F7');
    await j.ate(`!document.querySelector('${BTN_ED}').hidden && document.querySelector('${BTN_ED}').getAttribute('aria-label').endsWith('(trecho 2 de 2)')`, 'botão no trecho 2');
    await j.tecla('F6');
    for (let passos = 0; !(await j.foco()).startsWith('Desfazer este trecho'); passos++) {
      assert.ok(passos < 15 && !(await j.foco()).startsWith('Texto de'), `o Tab não chegou ao botão: ${await j.foco()}`);
      await j.tecla('Tab');
    }
    assert.equal(await j.foco(), 'Desfazer este trecho: volta as linhas ao último commit (trecho 2 de 2)');
    assert.equal(await j.js(`document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle !== 'none'`), true, 'foco à vista');
    await j.tecla('Enter');
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '1 trecho desde o último commit'`, 'trecho 2 desfeito');
    const semT2 = lf.replace(INICIO.slice(26, 29).join('\n') + '\n', ANTIGA + '\n');
    assert.deepEqual([await e.valor(), await j.foco()], [semT2, 'Texto de uPedido.pas, editando']);
    // Ctrl+S grava, no formato do arquivo
    await j.tecla('S', ['control']);
    await j.ate(`window.falso.pedidos().gravar.length === 1`, 'Ctrl+S');
    await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uPedido.pas, editando'`, 'salvo');
    assert.equal(await e.disco(), semT2.replace(/\n/g, '\r\n'));
    // mexido no trecho depois das marcas (antes de a pausa refazê-las): recusa, sem adivinhar; na pausa, elas se refazem
    await j.tecla('Home', ['control']); // o F7 rolou o texto até o trecho 2
    await j.assentar();
    await mouseNoEditor(j, 13);
    await j.ate(`!document.querySelector('${BTN_ED}').hidden`, 'botão do trecho 1');
    await j.js(`(() => { const x = document.querySelector('${TEXTO}'); const p = x.value.indexOf('// soma'); x.focus(); x.setRangeText('X', p, p, 'end');
      x.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('${BTN_ED}').click(); })()`);
    const mexido = semT2.replace('// soma', 'X// soma');
    assert.ok((await j.avisos()).includes('Este trecho mudou depois de marcado: confira as marcas e tente de novo.'), JSON.stringify(await j.avisos()));
    assert.equal(await e.valor(), mexido, 'só o que se digitou');
    await j.assentar();
    await j.clicar(BTN_ED);
    await j.ate(`document.querySelector('${TEXTO}').value === ${JSON.stringify(semT2.replace(NOVA, ''))}`, 'desfeito com o que se digitou');
    await j.tecla('Z', ['control']);
    await j.ate(`document.querySelector('${TEXTO}').value === ${JSON.stringify(mexido)}`, 'Ctrl+Z: o trecho como estava, com o X');
  },
});

// Rodada de correção 1: o arquivo novo não oferece desfazer o trecho (seria o arquivo todo), e o clique duplo numa
// pré-visualização rolada de lado não tira o texto do lugar.
/** O x (px da janela) do começo do caractere `col` da linha `l` do editor (na camada de cores). */
const xNoEditor = (j, l, col) => j.js(`(() => {
  const d = [...document.querySelectorAll('${VISTA} .ed-l')].find((x) => x.style.top === '${10 + l * 21}px');
  const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
  let n = null, resto = ${col};
  while ((n = w.nextNode())) { if (resto < n.data.length) break; resto -= n.data.length; }
  const r = document.createRange(); r.setStart(n, resto); r.setEnd(n, resto + 1);
  return r.getBoundingClientRect().left;
})()`);

Object.assign(cenarios, {
  async 'edição: salvar não apaga e refaz as marcas da margem nem a contagem enquanto o git é lido de novo'(abre) {
    // gitDevagar: como no main, a leitura que não espera o git vem com ele "lendo", e outra leitura traz a comparação
    const j = await abre([term(1, 'claude')], base({ arquivos: { 1: { ...ARQUIVOS[1], gitDevagar: true } } }));
    const e = ed(j);
    await e.abrir();
    await e.editar();
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '2 trechos desde o último commit'`, 'a contagem');
    await j.assentar();
    const marcas = () => j.js(`(() => { const c = document.querySelector('${VISTA} .aq-conta'); return [c.hidden ? null : c.textContent,
      ...[...document.querySelectorAll('${VISTA} .ed-n:is(.nova, .alterada, .apagada)')].map((n) => n.textContent)]; })()`);
    // uma linha a mais no começo: as marcas descem uma linha, e ela é um trecho novo
    await inserir(j, '// nova\n');
    const certas = ['3 trechos desde o último commit', '1', '15', '28', '29', '30'];
    await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '3 trechos desde o último commit'`, 'o trecho novo');
    await j.assentar();
    assert.deepEqual(await marcas(), certas);
    // salvar: a vigia faz reler; com a leitura do git presa, as marcas continuam as mesmas
    await j.demorar('arquivos.lerComGit', 1500);
    const lidas = (await j.pedidos()).ler.length;
    await j.tecla('S', ['control']);
    await j.ate(`window.falso.pedidos().ler.length >= ${lidas + 2}`, 'relendo, à espera do git');
    await j.assentar();
    assert.equal((await j.pedidos()).ler.at(-1)[2], true);
    assert.deepEqual(await marcas(), certas, 'enquanto o git é lido');
    await esperar(1800);
    await j.assentar();
    assert.deepEqual(await marcas(), certas, 'depois do git');
    // o commit feito por fora troca a referência, como antes: sem mudanças
    await j.demorar('arquivos.lerComGit', 0);
    const disco = await e.disco();
    await j.js(`window.falso.mudarArquivo(1, '${PEDIDO_CAMINHO}', { texto: window.falso.textoArquivo(1, '${PEDIDO_CAMINHO}'), codificacao: 'Windows-1252' })`);
    await j.ate(`document.querySelectorAll('${VISTA} .ed-n:is(.nova, .alterada, .apagada)').length === 0`, 'sem marcas depois do commit');
    assert.equal(await e.disco(), disco);
  },

  async 'edição: o arquivo mudou no disco com o foco em "Desfazer este trecho": relido, o botão some, e o segundo clique (ou Enter) não desfaz o trecho que surgiu acima'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    /** A IA escreve mais `n` linhas (um trecho novo acima dos outros) no disco. */
    const daIa = (n) => { const l = [...INICIO]; l.splice(3, 0, ...Array.from({ length: n }, (_v, i) => `// da IA ${i}`)); return pas({ texto: crlf(l) }); };
    const mudar = async (n) => {
      await j.js(`window.falso.mudarArquivo(1, '${PEDIDO_CAMINHO}', ${JSON.stringify(daIa(n))})`);
      return e.disco();
    };
    const botaoSumiu = async (sel, oQue) => {
      assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${sel}'); return [b.hidden, b.dataset.trecho ?? null]; })()`), [true, null], oQue);
      assert.equal(await j.js(`document.activeElement.matches('${VISTA}')`), true, `${oQue}: o foco fica na vista (${await j.foco()})`);
    };
    const recusado = async (n) => {
      await j.ate(`document.querySelectorAll('#avisos .aviso-erro').length === ${n}`, 'o aviso');
      await j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '3 trechos desde o último commit'`, 'relido');
      await j.assentar();
    };
    await j.demorar('desfazer', 500);
    // lendo, pelo teclado: F7, Tab e Enter; o disco muda antes de o main desfazer
    await j.focar(`${VISTA} .aq-texto`);
    await j.tecla('F7');
    await j.tecla('Tab');
    assert.equal(await j.foco(), 'Desfazer este trecho: volta as linhas ao último commit (trecho 1 de 2)');
    await j.tecla('Enter');
    let disco = await mudar(1);
    await recusado(1);
    assert.match((await j.avisos())[0], /O texto foi lido de novo; confira e tente outra vez\.$/);
    await botaoSumiu(BTN, 'lendo, pelo teclado');
    await j.tecla('Enter');
    await esperar(700);
    assert.deepEqual([(await j.pedidos()).desfazer.length, await e.disco(), await e.abas()], [1, disco, ['uPedido.pas, pré-visualização *']], 'o segundo Enter não desfaz nada');
    // pelo mouse: o segundo clique cai onde o botão estava
    await j.mouse(NA_VISTA(14));
    await j.ate(`!document.querySelector('${BTN}').hidden`, 'o botão do trecho');
    const ponto = await j.meio(BTN);
    j.apertar(ponto);
    await j.ate(`window.falso.pedidos().desfazer.length === 2`, 'o primeiro clique');
    disco = await mudar(2);
    await recusado(2);
    await botaoSumiu(BTN, 'lendo, pelo mouse');
    j.apertar(ponto);
    await esperar(700);
    assert.deepEqual([(await j.pedidos()).desfazer.length, await e.disco()], [2, disco], 'o segundo clique não desfaz nada');
    // editando (sem nada a salvar, o editor fica com o texto do disco): o trecho visitado pelo F7 não é mais o mesmo
    await e.editar();
    await j.tecla('Home', ['control']);
    await j.tecla('F7');
    await j.ate(`!document.querySelector('${BTN_ED}').hidden`, 'o botão no editor');
    await j.tecla('F6');
    for (let passos = 0; !(await j.foco()).startsWith('Desfazer este trecho'); passos++) {
      assert.ok(passos < 15 && !(await j.foco()).startsWith('Texto de'), `o Tab não chegou ao botão: ${await j.foco()}`);
      await j.tecla('Tab');
    }
    disco = await mudar(4);
    await j.ate(`document.querySelector('${TEXTO}').value.includes('// da IA 3')`, 'o editor com o texto do disco');
    await j.assentar();
    await botaoSumiu(BTN_ED, 'editando');
    await j.tecla('Enter');
    assert.deepEqual([await e.valor(), await e.abas()], [disco.replace(/\r\n/g, '\n'), ['uPedido.pas, editando *']], 'o Enter não desfaz nem escreve');
    // e ele volta com o F7, no trecho certo
    await j.tecla('F7');
    await j.ate(`!document.querySelector('${BTN_ED}').hidden`, 'o botão de novo');
  },

  async 'edição: um commit feito por fora leva o primeiro trecho, com o foco em "Desfazer este trecho" e o texto igual: o botão some, e o segundo clique (ou Enter) não desfaz o trecho que ficou no lugar'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir();
    await e.editar();
    const texto = await e.valor();
    const conta = (t) => j.ate(`document.querySelector('${VISTA} .aq-conta').textContent === '${t}'`, t);
    /** O último commit com a linha 14 já nele (sobra o trecho das linhas 27 a 29), ou sem ela (os dois trechos). */
    const commit = (com14) => j.js(`window.falso.mudarArquivo(1, '${PEDIDO_CAMINHO}', ${JSON.stringify(pas(com14 ? { head: { texto: crlf([...INICIO.slice(0, 26), ANTIGA, ...INICIO.slice(29)]), gerar: GERAR } } : {}))})`);
    const naoDesfez = async (oQue) => {
      assert.deepEqual([await e.valor(), await e.abas()], [texto, ['uPedido.pas, editando *']], `${oQue}: nada é desfeito nem escrito`);
    };
    const sumiu = async (oQue) => {
      assert.deepEqual(await j.js(`(() => { const b = document.querySelector('${BTN_ED}'); return [b.hidden, b.dataset.trecho ?? null, document.activeElement.matches('${VISTA}')]; })()`), [true, null, true], `${oQue} (${await j.foco()})`);
    };
    const noBotao = 'Desfazer este trecho: volta as linhas ao último commit (trecho 1 de 2)';
    await conta('2 trechos desde o último commit');
    // pelo teclado: F7, F6 e Tab até o botão do primeiro trecho
    await j.tecla('Home', ['control']);
    await j.tecla('F7');
    await j.ate(`!document.querySelector('${BTN_ED}').hidden`, 'o botão do trecho');
    await j.tecla('F6');
    for (let passos = 0; (await j.foco()) !== noBotao; passos++) {
      assert.ok(passos < 15, `o Tab não chegou ao botão: ${await j.foco()}`);
      await j.tecla('Tab');
    }
    await commit(true);
    await conta('1 trecho desde o último commit');
    await j.assentar();
    await sumiu('pelo teclado');
    await j.tecla('Enter');
    await naoDesfez('Enter');
    // pelo mouse, com o ponteiro parado no botão
    await commit(false);
    await conta('2 trechos desde o último commit');
    await j.focar(TEXTO);
    await j.tecla('Home', ['control']);
    await j.tecla('F7');
    await j.ate(`!document.querySelector('${BTN_ED}').hidden`, 'o botão de novo');
    const ponto = await j.meio(BTN_ED);
    await j.mouse(BTN_ED);
    await j.focar(BTN_ED);
    await commit(true);
    await conta('1 trecho desde o último commit');
    await j.assentar();
    await sumiu('pelo mouse');
    j.apertar(ponto);
    await esperar(300);
    await naoDesfez('o clique');
  },

  async 'edição: arquivo novo (A) na aba fixa: o arquivo todo é um trecho, e não há "Desfazer este trecho" (desfazê-lo esvaziaria o arquivo)'(abre) {
    const NOVO = 'src/Vendas/uNovo.pas';
    const linhas = ['unit uNovo;', '', 'interface', '', 'implementation', '', 'end.'];
    const novo = { texto: crlf(linhas), codificacao: 'Windows-1252', marca: 'A', trechos: [{ linha: 0, novas: linhas.length, antigas: [] }] };
    const j = await abre([term(1, 'claude')], base({ arquivos: comArquivos({ [NOVO]: novo }) }));
    const e = ed(j);
    await e.abrir(NOVO);
    assert.equal(await j.js(`document.querySelector('${VISTA} > .aq-desfazer').hidden`), true, 'lendo, como antes');
    await e.editar();
    await j.assentar();
    // a margem marca as linhas como novas, mas o mouse sobre elas não mostra o botão
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .ed-n')].slice(0, 7).map((n) => n.classList.contains('nova'))`), Array(7).fill(true));
    for (const l of [0, 2, 6]) {
      await mouseNoEditor(j, l);
      assert.equal(await j.js(`document.querySelector('${BTN_ED}').hidden`), true, `sem desfazer na linha ${l + 1}`);
    }
    // nem pelo teclado, e a fala da mudança não manda a F6 e Tab
    await j.tecla('End', ['control']);
    await j.tecla('F7', ['shift']);
    assert.ok((await e.falas()).includes('Mudança 1 de 1, linha 1.'), JSON.stringify(await e.falas()));
    assert.equal(await j.js(`document.querySelector('${BTN_ED}').hidden`), true, 'nem pelo F7');
    assert.deepEqual([await e.valor(), await e.abas()], [linhas.join('\n') + '\n', ['uNovo.pas, editando *']]);
  },

  async 'edição: arquivo sem mudança no git, na aba fixa: o que se digita vira trecho, e "Desfazer este trecho" vale (a marca é do disco ao ler)'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const e = ed(j);
    await e.abrir(CLIENTE);
    const original = (await e.disco(CLIENTE)).replace(/\r\n/g, '\n');
    await e.editar();
    await j.assentar();
    assert.equal(await j.js(`document.querySelectorAll('${VISTA} .ed-n:is(.nova, .alterada, .apagada)').length`), 0, 'sem marcas ao abrir');
    // muda a linha 3 ("interface"): na pausa, a margem a marca como alterada
    await j.js(`(() => { const t = document.querySelector('${TEXTO}'); const p = t.value.indexOf('interface') + 'interface'.length; t.setSelectionRange(p, p); })()`);
    await e.digitar('X');
    await j.ate(`document.querySelector('${VISTA} .ed-n:nth-child(3)').classList.contains('alterada')`, 'linha 3 alterada');
    await mouseNoEditor(j, 2);
    await j.ate(`!document.querySelector('${BTN_ED}').hidden`, 'botão do trecho');
    assert.equal(await j.js(`document.querySelector('${BTN_ED}').getAttribute('aria-label')`), 'Desfazer este trecho: volta as linhas ao último commit (trecho 1 de 1)');
    // pelo teclado, a fala diz o caminho até ele
    await j.tecla('Home', ['control']);
    await j.tecla('F7');
    assert.ok((await e.falas()).includes('Mudança 1 de 1, linha 3. F6 e Tab: Desfazer este trecho.'), JSON.stringify(await e.falas()));
    // e ele volta a linha como no commit
    await j.clicar(BTN_ED);
    await j.ate(`document.querySelector('${TEXTO}').value === ${JSON.stringify(original)}`, 'a linha como no commit');
  },

  async 'pré-visualização: clique duplo num texto rolado de lado fixa a aba sem o texto sair do lugar (na horizontal também)'(abre) {
    const LONGO = 'src/Vendas/uLongo.pas';
    const longo = { texto: '', gerar: { modelo: `  Total := Total + Itens[{i}].Valor * Desconto; // ${'comentário comprido '.repeat(20)}fim {i}\r\n`, vezes: 60 }, codificacao: 'Windows-1252' };
    const j = await abre([term(1, 'claude')], base({ arquivos: comArquivos({ [LONGO]: longo }) }));
    const e = ed(j);
    await e.abrir(LONGO);
    await j.js(`document.querySelector('${VISTA} .aq-texto').scrollLeft = 900`);
    await j.assentar();
    // o caractere no meio da parte à vista da linha 6
    const alvo = await j.js(`(() => {
      const t = document.querySelector('${VISTA} .aq-texto'); const tr = t.getBoundingClientRect();
      const c = document.querySelector('${NA_VISTA(5)} .aq-c'); const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
      const n = w.nextNode(); const r = document.createRange(); r.setStart(n, 0); r.setEnd(n, 1); const largura = r.getBoundingClientRect().width;
      const col = Math.floor((tr.left + tr.width / 2 - c.getBoundingClientRect().left) / largura);
      return { col, scrollLeft: t.scrollLeft };
    })()`);
    assert.ok(alvo.scrollLeft >= 800 && alvo.col > 100, JSON.stringify(alvo));
    const p = await pontoDaColuna(j, 5, alvo.col);
    const xAntes = await j.js(`(() => { const c = document.querySelector('${NA_VISTA(5)} .aq-c'); const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
      let n = null, resto = ${alvo.col}; while ((n = w.nextNode())) { if (resto < n.data.length) break; resto -= n.data.length; }
      const r = document.createRange(); r.setStart(n, resto); r.setEnd(n, resto + 1); return r.getBoundingClientRect().left; })()`);
    const yAntes = (await j.caixa(NA_VISTA(5))).y;
    j.apertar(p, 1); await esperar(140); await j.assentar();
    j.apertar(p, 2);
    await j.ate(`document.activeElement?.matches('${TEXTO}')`, 'editor com o foco');
    await j.assentar();
    assert.deepEqual(await cursorDoEditor(j), [5, alvo.col, true], 'o cursor onde se clicou');
    const xDepois = await xNoEditor(j, 5, alvo.col);
    assert.ok(Math.abs(xDepois - xAntes) <= 1, `a letra clicada fica no mesmo ponto na horizontal: ${xDepois} e ${xAntes}`);
    assert.ok(Math.abs((await yNoEditor(j, 5)) - yAntes) <= 2, `e na vertical: ${await yNoEditor(j, 5)} e ${yAntes}`);
  },
});

Object.assign(cenarios, {
  async 'edição: botões, avisos, busca e margem com textos de 12px ou mais e contraste AA nos 13 temas'(abre) {
    let j = null;
    for (const tema of TEMAS) {
      j?.fechar(); // a última, quem roda fecha
      j = await abre([term(1, 'claude')], base({ tema }));
      const e = ed(j);
      await e.abrir('src/Vendas/uTravado.pas');
      const NOMES = '.ab-item-arquivo .ab-nome';
      assert.deepEqual(await ruins(j, `${VISTA} .aq-cab *, ${VISTA} .aq-nota, ${NOMES}`), [], `${tema}: pré-visualização (o nome em itálico) sem poder editar`);
      assert.equal(await j.js(`getComputedStyle(document.querySelector('${NOMES}')).fontStyle`), 'italic');
      await j.cliqueDuplo(LINHA('src/Vendas/uTravado.pas'));
      await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uTravado.pas, só leitura'`, 'aba fixa');
      assert.deepEqual(await ruins(j, `${VISTA} .aq-cab *, ${VISTA} .aq-nota, ${NOMES}`), [], `${tema}: aba fixa sem poder editar`);
      assert.equal(await j.js(`getComputedStyle(document.querySelector('${NOMES}')).fontStyle`), 'normal');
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
      await j.focar(TEXTO);
      await j.tecla('F7');
      await j.ate(`!document.querySelector('${BTN_ED}').hidden`, 'botão do trecho, editando');
      assert.deepEqual(await ruins(j, BTN_ED), [], `${tema}: desfazer o trecho editando`);
      assert.deepEqual(await ruins(j, `.tt-rodape p`), [], `${tema}: rodapé`);
      // os nomes das abas de arquivo fora de vista: a fixa e a pré-visualização (em itálico)
      await e.abrir('README.md');
      await j.clicar(aba('t1'));
      await j.ate(`document.querySelectorAll('${ABA_ARQ}[aria-selected="true"]').length === 0`, 'o terminal à vista');
      assert.deepEqual(await ruins(j, NOMES), [], `${tema}: as abas de arquivo fora de vista`);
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
        await j.foto(`previa-${tema}`);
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
        await j.mouse(ABA_ARQ);
        await j.clicar('.ab-item-arquivo .ab-x');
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
