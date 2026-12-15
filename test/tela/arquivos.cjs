// Painel Arquivos e aba de leitura de arquivo (src/renderer/arquivos/), com os arquivos do projeto em memória
// (preload-falso.cjs). Nenhum arquivo de verdade é lido aqui: isso está em test/arquivos-servico.test.ts.
const assert = require('node:assert/strict');
const { aba, escrever, esperar, projeto, ruins, term } = require('./apoio.cjs');

const BOTAO = '.tt-arquivos';
const PAINEL = '.aq-painel';
const LINHA = (c) => `.aq-item[data-caminho="${c}"]`;
const VISTA = '.aq-vista:not([hidden])';
const ABA_ARQ = '.ab-item-arquivo .ab-aba';

// uPedido.pas como no desenho: a linha 14 é nova, a 27 mudou (a anterior aparece acima) e as 28 e 29 são novas.
const PEDIDO = [
  'unit uPedido;', '', 'interface', '', 'uses', '  System.SysUtils, System.Classes, uConexao;', '', 'type', '  TPedido = class',
  '  private', '    FNumero: Integer;', '    FItens: TList;', '  public', '    // soma os itens, já com o desconto à vista',
  '    function Total: Currency;', '    procedure Gravar;', '  end;', '', 'implementation', '', 'function TPedido.Total: Currency;',
  'var', '  I: Integer;', 'begin', '  Result := 0;', '  for I := 0 to FItens.Count - 1 do',
  '    Result := Result + TItem(FItens[I]).Valor * 0.95;', '  if Result = 0 then', "    raise Exception.Create('Pedido sem itens válidos');",
  'end;', '',
];
// O resto das 214 linhas: um modelo repetido, que o preload falso monta (o cenário inteiro iria na linha de comando).
const GERAR = {
  modelo: 'procedure TPedido.Passo{i};\r\nbegin\r\n  { passo {i} da gravação }\r\n  FNumero := FNumero + {i};\r\nend;\r\n\r\n',
  vezes: 30, fim: 'initialization\r\nfinalization\r\nend.\r\n',
};
const INICIO = PEDIDO.join('\r\n') + '\r\n';
PEDIDO.push(...(Array.from({ length: GERAR.vezes }, (_v, i) => GERAR.modelo.replaceAll('{i}', String(i + 1))).join('') + GERAR.fim).split('\r\n').slice(0, -1));
assert.equal(PEDIDO.length, 214);
const TRECHOS = [{ linha: 13, novas: 1, antigas: [] }, { linha: 26, novas: 3, antigas: ['    Result := Result + TItem(FItens[I]).Valor;'] }];
const pas = (texto) => ({ ...(texto === undefined ? { texto: INICIO, gerar: GERAR } : { texto }), codificacao: 'Windows-1252', marca: 'M', trechos: TRECHOS });

const ARQUIVOS = {
  1: {
    git: true,
    escondidas: { '': ['.git', 'bin'], src: ['__history'] },
    arquivos: {
      'src/Vendas/uPedido.pas': pas(),
      'src/Vendas/uPedido.dfm': { texto: "object FPedido: TFPedido\r\n  Caption = 'Pedido'\r\nend\r\n", codificacao: 'Windows-1252' },
      'src/Vendas/uCliente.pas': { texto: 'unit uCliente;\r\n\r\ninterface\r\n\r\nimplementation\r\n\r\nend.\r\n', codificacao: 'Windows-1252' },
      'src/Banco/uConexao.pas': { texto: 'unit uConexao;\r\nend.\r\n' },
      'scripts/pedidos.sql': { texto: 'alter table pedidos add desconto_vista number(5,2);\ncomment on column pedidos.desconto_vista is \'%\';\n', marca: 'A' },
      'docs/Ação de cobrança.md': { texto: '# Ação de cobrança\n' },
      'dados/grande.sql': { texto: '', gerar: { modelo: "insert into pedidos values ({i}, 'Pedido {i}');\n", vezes: 10240 }, cortado: { bytesLidos: 1047552, bytesTotal: 3617587 } },
      'erp-vendas.dpr': { texto: 'program erp_vendas;\r\nbegin\r\nend.\r\n' },
      'logo.png': { binario: 18342 },
      'README.md': { texto: '# erp-vendas\n\nSistema de vendas.\n' },
    },
  },
  2: { git: false, escondidas: {}, arquivos: { 'index.html': { texto: '<!doctype html>\n<p>oi</p>\n' }, 'app/main.ts': { texto: 'export const x = 1;\n' } } },
};
const projetos = [projeto(1, 'erp-vendas'), projeto(2, 'painel-web')];
const base = (o = {}) => ({ projetos, arquivos: ARQUIVOS, ...o });

/**
 * Rola só a árvore, o mínimo, até a linha ficar inteira à vista, como a pessoa faria com a roda do mouse. scrollIntoView
 * rolaria também os ancestrais, e esconderia uma rolagem indevida da janela.
 */
const verLinha = (j, c) => j.js(`(() => { const r = document.querySelector('.aq-arvore-rolagem').getBoundingClientRect();
  const i = document.querySelector(${JSON.stringify(LINHA(c))}).getBoundingClientRect();
  document.querySelector('.aq-arvore-rolagem').scrollTop += i.top < r.top ? i.top - r.top : i.bottom > r.bottom ? i.bottom - r.bottom : 0; })()`);

/** Ajudas de leitura da tela. */
function aq(j) {
  return {
    pressionado: () => j.js(`document.querySelector('${BOTAO}').getAttribute('aria-pressed')`),
    painelAberto: () => j.js(`!document.querySelector('${PAINEL}').hidden`),
    /** As linhas da árvore como se vê: recuo, nome, marca. */
    arvore: (raiz = 'document') => j.js(`[...${raiz}.querySelectorAll('.aq-item')].map((i) =>
      '  '.repeat(Number(i.getAttribute('aria-level')) - 1) + (i.hasAttribute('aria-expanded') ? (i.ariaExpanded === 'true' ? 'v ' : '> ') : '')
      + i.querySelector('.aq-nome').textContent + (i.querySelector('.aq-sub') ? ' (' + i.querySelector('.aq-sub').textContent + ')' : '')
      + (i.querySelector('.aq-marca') ? ' ' + i.querySelector('.aq-marca').textContent : ''))`),
    escondidas: () => j.js(`(() => { const p = document.querySelector('.aq-escondidas'); return p.hidden ? null : p.textContent; })()`),
    focado: () => j.js(`document.activeElement.closest('.aq-item')?.dataset.caminho ?? null`),
    abasArquivo: () => j.js(`[...document.querySelectorAll('${ABA_ARQ}')].map((a) => a.getAttribute('aria-label') + (a.ariaSelected === 'true' ? ' *' : ''))`),
    /** Linhas da aba à vista: margem (número ou −, com +/~), texto do leitor e o texto. */
    linhas: (de = 0, ate = 40) => j.js(`[...document.querySelectorAll('${VISTA} .aq-l')].slice(${de}, ${ate}).map((l) =>
      ({ nova: '+', alterada: '~', apagada: '−' }[[...l.classList].find((c) => c !== 'aq-l' && c !== 'atual')] ?? ' ')
      + l.querySelector('.aq-n').textContent.padStart(3) + ' ' + (l.querySelector('.so-leitor')?.textContent ?? '') + l.querySelector('.aq-c').textContent)`),
    atual: () => j.js(`(() => { const l = document.querySelector('${VISTA} .aq-l.atual'); return l ? [...l.parentElement.parentElement.querySelectorAll('.aq-l')].indexOf(l) : null; })()`),
    cabecalho: () => j.js(`[...document.querySelector('${VISTA} .aq-caminho').childNodes].filter((n) => !n.classList?.contains('so-leitor')).map((n) => n.textContent).join('')`),
    conta: () => j.js(`document.querySelector('${VISTA} .aq-conta').textContent`),
    mensagem: () => j.js(`(() => { const m = document.querySelector('${VISTA} .aq-mensagem'); return m.hidden ? null : m.querySelector('p').textContent; })()`),
    notas: () => j.js(`[...document.querySelectorAll('${VISTA} .aq-nota')].map((p) => p.textContent)`),
    /** O que foi dito só ao leitor de tela, e os avisos à vista. */
    falas: () => j.js(`[...document.querySelectorAll('#avisos .so-leitor, #avisos .aviso')].map((a) => a.textContent)`),
    async abrirPainel() { await j.clicar(BOTAO); await j.ate(`document.querySelectorAll('.aq-item').length > 0`, 'árvore'); },
    async abrirArquivo(caminho) {
      const partes = caminho.split('/');
      for (let i = 1; i < partes.length; i++) {
        const pasta = partes.slice(0, i).join('/');
        if (await j.js(`document.querySelector('${LINHA(pasta)}').ariaExpanded`) !== 'true') {
          await verLinha(j, pasta);
          await j.clicar(LINHA(pasta));
          await j.ate(`!!document.querySelector('${LINHA(partes.slice(0, i + 1).join('/'))}')`, `abrir ${pasta}`);
        }
      }
      await verLinha(j, caminho);
      await j.clicar(LINHA(caminho));
      await j.ate(`!!document.querySelector('${VISTA}') && !document.querySelector('${VISTA} .aq-mensagem p').textContent.startsWith('Carregando')`, `abrir ${caminho}`);
      await j.assentar();
    },
  };
}
const digitar = async (j, texto) => { for (const c of texto) await j.tecla(c); };

const cenarios = {
  async 'arquivos: o botão (só ícone, antes do "⋯") abre e fecha o painel à direita, mostra se está aberto e o app lembra'(abre) {
    const j = await abre([term(1, 'claude')], base({ lembrar: true }));
    const a = aq(j);
    assert.deepEqual([await a.pressionado(), await a.painelAberto(), await j.dica(BOTAO)], ['false', false, 'Arquivos']);
    assert.equal(await j.js(`document.querySelector('${BOTAO}').textContent`), '', 'só o ícone');
    const [b, p] = [await j.caixa(BOTAO), await j.caixa('.tt-projeto')];
    assert.ok(b.largura >= 32 && b.altura >= 32 && b.direita <= p.x, JSON.stringify([b, p]));
    await a.abrirPainel();
    const [painel, terminal] = [await j.caixa(PAINEL), await j.caixa('.tt-pilha')];
    assert.deepEqual([await a.pressionado(), painel.largura, painel.x >= terminal.direita], ['true', 296, true]);
    assert.equal(await j.js(`document.querySelector('${PAINEL} h2').textContent`), 'Arquivos');
    let pedidos = await j.pedidos();
    assert.deepEqual([pedidos.salvar.filter(([k]) => k === 'arquivos.painel'), pedidos.vigiar], [[['arquivos.painel', [1]]], [[1, true]]]);
    // recarregar: o painel volta aberto
    const pronta = new Promise((r) => { j.pagina.once('did-finish-load', r); });
    j.pagina.reload();
    await pronta;
    await j.ate(`document.querySelectorAll('.aq-item').length > 0 && document.querySelectorAll('.xterm-screen').length === 1`, 'de volta, com o painel');
    assert.deepEqual([await a.pressionado(), (await j.pedidos()).vigiar], ['true', [[1, true]]]);
    // o X do painel fecha, e o foco volta ao botão quando foi pelo teclado
    await j.focar(`${PAINEL} [aria-label="Fechar o painel Arquivos"]`); await j.tecla('Enter');
    pedidos = await j.pedidos();
    assert.deepEqual([await a.pressionado(), await a.painelAberto(), await j.foco()], ['false', false, 'Arquivos']);
    assert.deepEqual([pedidos.salvar.at(-1), pedidos.vigiar], [['arquivos.painel', []], [[1, true], [1, false]]]);
    // pelo teclado, abrir leva o foco para dentro do painel (do outro lado do terminal ele ficaria longe do Tab)
    await j.tecla('Enter');
    await j.ate(`document.activeElement.closest('.aq-painel') !== null`, 'foco no painel');
    // F6 dá a volta: painel → terminal → aba → painel
    assert.equal(await a.focado(), 'dados');
    await j.tecla('F6'); assert.equal(await j.foco(), 'Entrada do terminal Claude Code');
    await j.tecla('F6', ['shift']); assert.equal(await a.focado(), 'dados');
    await j.tecla('F6', ['shift']); assert.equal(await j.js(`document.activeElement.id`), 'ct-t1-aba');
    await j.tecla('F6'); assert.equal(await a.focado(), 'dados');
  },

  async 'arquivos: árvore com pastas primeiro e sem diferenciar acentos, escondidas numa linha, legenda do git e teclado'(abre) {
    const j = await abre([term(1, 'comum')], base());
    const a = aq(j);
    await a.abrirPainel();
    assert.deepEqual(await a.arvore(), ['> dados', '> docs', '> scripts', '> src', 'erp-vendas.dpr', 'logo.png', 'README.md']);
    assert.equal(await a.escondidas(), 'Escondidas: .git, bin');
    assert.deepEqual(await j.js(`document.querySelector('.aq-legenda').innerText.split('\\n').map((s) => s.trim()).filter(Boolean)`),
      ['M alterado', 'A novo', 'C em conflito', 'desde o último commit']);
    assert.equal(await j.js(`document.querySelector('[role="tree"]').getAttribute('aria-labelledby') === document.querySelector('${PAINEL} h2').id`), true);
    for (const s of [LINHA('dados'), '.aq-filtro input', `${PAINEL} .btn-icone`]) {
      const c = await j.caixa(s);
      assert.ok(c.altura >= 32, `${s}: ${c.altura}`);
    }
    // teclado, como numa árvore do Windows; andar não redesenha a árvore (numa pasta enorme, isso travaria a janela)
    await j.focar(LINHA('dados'));
    await j.js(`window.__redesenhos = 0; new MutationObserver((ms) => { window.__redesenhos += ms.length; }).observe(document.querySelector('.aq-arvore'), { childList: true })`);
    await j.tecla('Down'); assert.equal(await a.focado(), 'docs');
    await j.tecla('End'); assert.equal(await a.focado(), 'README.md');
    await j.tecla('Home'); assert.equal(await a.focado(), 'dados');
    for (let i = 0; i < 3; i++) await j.tecla('Down');
    assert.equal(await j.js('window.__redesenhos'), 0, 'as setas só mudam o foco');
    assert.equal(await j.js(`[...document.querySelectorAll('.aq-item')].filter((i) => i.tabIndex === 0).map((i) => i.dataset.caminho).join()`), 'src');
    await j.tecla('Right');
    await j.ate(`document.querySelector('${LINHA('src')}').ariaExpanded === 'true' && !!document.querySelector('${LINHA('src/Vendas')}')`, 'abriu src');
    await j.tecla('Right'); assert.equal(await a.focado(), 'src/Banco');
    await j.tecla('Down'); await j.tecla('Enter');
    await j.ate(`!!document.querySelector('${LINHA('src/Vendas/uPedido.pas')}')`, 'abriu Vendas');
    assert.deepEqual(await a.arvore(), ['> dados', '> docs', '> scripts', 'v src', '  > Banco', '  v Vendas', '    uCliente.pas', '    uPedido.dfm',
      '    uPedido.pas M', 'erp-vendas.dpr', 'logo.png', 'README.md']);
    assert.equal(await a.escondidas(), 'Escondidas: .git, bin, __history');
    assert.equal(await j.js(`document.querySelector('${LINHA('src/Vendas/uPedido.pas')} .so-leitor').textContent`), ', alterado', 'a marca não é só uma letra colorida');
    assert.deepEqual(await j.js(`(() => { const l = document.querySelector('${LINHA('src/Vendas/uPedido.pas')}'); return [l.getAttribute('aria-level'), l.getAttribute('aria-posinset'), l.getAttribute('aria-setsize')]; })()`), ['3', '3', '3']);
    await j.tecla('Down'); await j.tecla('Left'); assert.equal(await a.focado(), 'src/Vendas');
    await j.tecla('Left'); assert.equal(await j.js(`document.querySelector('${LINHA('src/Vendas')}').ariaExpanded`), 'false');
    await j.tecla('Left'); assert.equal(await a.focado(), 'src');
    assert.equal(await j.js(`[...document.querySelectorAll('.aq-item')].filter((i) => i.tabIndex === 0).length`), 1, 'um só ponto de Tab na árvore');
    // filtro: em toda a árvore, sem diferenciar maiúsculas e acentos; Esc limpa
    await j.focar('.aq-filtro input');
    await digitar(j, 'PEDIDO');
    await j.ate(`!!document.querySelector('.aq-sub')`, 'resultado do filtro');
    assert.deepEqual(await a.arvore(), ['pedidos.sql (scripts) A', 'uPedido.dfm (src/Vendas)', 'uPedido.pas (src/Vendas) M']);
    await j.tecla('Down'); assert.equal(await a.focado(), 'scripts/pedidos.sql');
    await j.focar('.aq-filtro input');
    for (let i = 0; i < 6; i++) await j.tecla('Backspace');
    await digitar(j, 'acao');
    await j.ate(`document.querySelectorAll('.aq-item').length === 1`, 'filtro sem acento');
    assert.deepEqual(await a.arvore(), ['Ação de cobrança.md (docs)']);
    await digitar(j, 'xyz');
    await j.ate(`document.querySelectorAll('.aq-item').length === 0`, 'nada');
    assert.equal(await j.js(`document.querySelector('.aq-painel-nota').textContent`), 'Nada com “acaoxyz” no nome.');
    await j.tecla('Escape');
    await j.ate(`document.querySelectorAll('.aq-item').length === 9`, 'filtro limpo'); // src continua aberta
    assert.equal(await j.js(`document.querySelector('.aq-filtro input').value`), '');
  },

  async 'arquivos: o arquivo abre numa aba ao lado dos terminais; o mesmo arquivo volta à mesma aba; fechar mostra a vizinha'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')], base());
    const a = aq(j);
    await a.abrirPainel();
    await a.abrirArquivo('src/Vendas/uPedido.pas');
    assert.deepEqual([await j.abas(), await a.abasArquivo()], [['Claude Code', 'Codex', 'uPedido.pas'], ['uPedido.pas, pré-visualização *']]);
    assert.equal(await j.js(`document.querySelector('${ABA_ARQ}').title`), 'src/Vendas/uPedido.pas (pré-visualização)');
    assert.equal(await j.js(`document.querySelector('${ABA_ARQ} .icone') !== null && document.querySelector('${ABA_ARQ} + .ab-x').getAttribute('aria-label')`), 'Fechar uPedido.pas');
    assert.deepEqual([await j.vista(), await a.cabecalho()], ['', 'src › Vendas › uPedido.pas'], 'nenhum terminal à vista');
    assert.match(await j.rodape(), /^erp-vendas · .* · 2 terminais · Pascal · Windows-1252 · pré-visualização · 214 linhas · clique duplo ou Enter edita$/);
    assert.equal(await j.js(`document.querySelector('${LINHA('src/Vendas/uPedido.pas')}').getAttribute('aria-current')`), 'true');
    assert.equal(await j.js(`document.querySelector('${VISTA}').getAttribute('aria-labelledby') === document.querySelector('${ABA_ARQ}').id`), true);
    // a aba do terminal volta; clicar no mesmo arquivo vai à aba que já existe
    await j.clicar(aba('t1'));
    assert.deepEqual([await j.vista(), await j.js(`!!document.querySelector('${VISTA}')`)], ['t1', false]);
    assert.doesNotMatch(await j.rodape(), /pré-visualização/);
    await j.clicar(LINHA('src/Vendas/uPedido.pas'));
    assert.deepEqual(await a.abasArquivo(), ['uPedido.pas, pré-visualização *']);
    assert.equal((await j.pedidos()).ler.length, 1, 'a aba que já existe não relê o arquivo');
    // clique duplo na aba: ela fica (fixa, editando), e o próximo arquivo abre em outra
    await j.cliqueDuplo(ABA_ARQ);
    await j.ate(`document.querySelector('${ABA_ARQ}').getAttribute('aria-label') === 'uPedido.pas, editando'`, 'aba fixa');
    await j.js(`window.__redesenhos = 0; new MutationObserver((ms) => { window.__redesenhos += ms.length; }).observe(document.querySelector('.aq-arvore'), { childList: true })`);
    await a.abrirArquivo('src/Vendas/uCliente.pas');
    assert.deepEqual(await a.abasArquivo(), ['uPedido.pas, editando', 'uCliente.pas, pré-visualização *']);
    assert.equal(await j.js('window.__redesenhos'), 0, 'abrir um arquivo só troca a marca de "à vista"');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.aq-item[aria-current]')].map((i) => i.dataset.caminho)`), ['src/Vendas/uCliente.pas']);
    // setas na barra passam por terminais e arquivos; Delete fecha a aba de arquivo e a vizinha (à esquerda) aparece
    await j.focar(ABA_ARQ); await j.tecla('Left'); assert.equal(await j.vista(), 't2');
    await j.tecla('Right'); await j.tecla('Right'); assert.deepEqual(await a.abasArquivo(), ['uPedido.pas, editando', 'uCliente.pas, pré-visualização *']);
    await j.tecla('Delete');
    assert.deepEqual([await a.abasArquivo(), await j.foco()], [['uPedido.pas, editando *'], 'uPedido.pas, editando']);
    // Ctrl+Shift+W fecha a aba de arquivo à vista sem perguntar, e o terminal lembrado volta
    await j.tecla('W', ['control', 'shift']);
    assert.deepEqual([await a.abasArquivo(), await j.vista(), await j.modal()], [[], 't2', null]);
    assert.deepEqual((await j.pedidos()).fechar, [], 'nenhum terminal fechou');
    // o X com o mouse
    await j.clicar(LINHA('src/Vendas/uPedido.pas'));
    await j.mouse(ABA_ARQ); await j.clicar(`${ABA_ARQ} + .ab-x`);
    assert.deepEqual([await a.abasArquivo(), await j.vista()], [[], 't2']);
    assert.deepEqual((await j.pedidos()).vigiar, [[1, true]], 'vigia até o painel fechar');
  },

  async 'arquivos: mudanças como no Tortoise (nova, alterada com a anterior acima, apagada), sempre à vista; anterior e próxima pelos botões, Ctrl+setas e F7, sem dar a volta'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const a = aq(j);
    await a.abrirPainel();
    await a.abrirArquivo('src/Vendas/uPedido.pas');
    assert.equal(await a.conta(), '2 trechos desde o último commit');
    assert.equal(await j.js(`document.querySelectorAll('${VISTA} .aq-alternar, ${VISTA} [aria-pressed]').length`), 0, 'sem o botão "Mostrar mudanças": as marcas estão sempre lá');
    assert.deepEqual(await a.linhas(12, 29), [
      '  13   public',
      '+ 14 linha nova:     // soma os itens, já com o desconto à vista',
      '  15     function Total: Currency;',
      ...PEDIDO.slice(15, 25).map((l, i) => ` ${String(16 + i).padStart(3)} ${l}`),
      '  26   for I := 0 to FItens.Count - 1 do',
      '−    versão anterior da linha 27:     Result := Result + TItem(FItens[I]).Valor;',
      '~ 27 linha alterada:     Result := Result + TItem(FItens[I]).Valor * 0.95;',
      '+ 28 linha nova:   if Result = 0 then',
    ]);
    assert.equal(await j.js(`document.querySelectorAll('${VISTA} .aq-l').length`), 215);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .aq-regua-marcas span')].map((s) => s.className)`), ['nova', 'apagada', 'alterada', 'nova']);
    // cores: palavra-chave, comentário e tipo vêm do tema
    assert.deepEqual(await j.js(`['.sx-k', '.sx-c', '.sx-t', '.sx-n', '.sx-s'].map((c) => document.querySelector('${VISTA} ' + c)?.textContent)`),
      ['unit', '// soma os itens, já com o desconto à vista', 'TPedido', '0', "'Pedido sem itens válidos'"]);
    // os botões dizem a tecla, para o mouse e para o leitor de tela
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .aq-acoes .btn-icone')].map((b) => [b.getAttribute('aria-label'), b.title, b.getAttribute('aria-keyshortcuts')])`), [
      ['Mudança anterior (Ctrl+↑)', 'Mudança anterior (Ctrl+↑)', 'Control+ArrowUp Shift+F7'],
      ['Próxima mudança (Ctrl+↓)', 'Próxima mudança (Ctrl+↓)', 'Control+ArrowDown F7'],
    ]);
    // pelos botões; depois da última, fica nela e avisa
    const PROXIMA = `${VISTA} .aq-proxima`;
    await j.clicar(PROXIMA); assert.equal(await a.atual(), 13);
    await j.clicar(PROXIMA); assert.equal(await a.atual(), 26);
    await j.clicar(PROXIMA); assert.equal(await a.atual(), 26, 'não dá a volta');
    assert.ok((await a.falas()).includes('Última mudança.'), JSON.stringify(await a.falas()));
    // cada aperto de novo avisa de novo; a tecla segurada avisa uma vez só
    const ultimas = async () => (await a.falas()).filter((f) => f === 'Última mudança.').length;
    await j.clicar(PROXIMA); assert.equal(await a.atual(), 26);
    assert.equal(await ultimas(), 2, 'clicou de novo');
    await j.focar(`${VISTA} .aq-texto`);
    await j.segurar('Down', 3, ['control']);
    assert.equal(await a.atual(), 26);
    assert.equal(await ultimas(), 3, 'segurou Ctrl+↓: o primeiro aperto avisa, as repetições não');
    await j.tecla('Down', ['control']);
    assert.equal(await ultimas(), 4, 'soltou e apertou de novo');
    // Ctrl+setas no texto, como o F7; antes da primeira, fica nela e avisa
    await j.focar(`${VISTA} .aq-texto`);
    await j.tecla('Up', ['control']); assert.equal(await a.atual(), 13);
    assert.ok((await a.falas()).includes('Trecho 1 de 2: linha nova, linha 14.'));
    await j.tecla('Up', ['control']); assert.equal(await a.atual(), 13);
    assert.ok((await a.falas()).includes('Primeira mudança.'));
    await j.tecla('Down', ['control']); assert.equal(await a.atual(), 26);
    assert.ok((await a.falas()).includes('Trecho 2 de 2: linha alterada, linha 27.'));
    await j.tecla('F7', ['shift']); assert.equal(await a.atual(), 13);
    await j.tecla('F7'); assert.equal(await a.atual(), 26);
    assert.equal(await j.js(`document.activeElement === document.querySelector('${VISTA} .aq-texto')`), true, 'o foco fica no texto');
    // no terminal, Ctrl+setas continuam sendo da CLI
    await j.clicar(aba('t1'));
    await j.tecla('Down', ['control']);
    await j.ate(`window.falso.pedidos().escrever.some(([id, d]) => id === 't1' && d === '\\x1b[1;5B')`, 'Ctrl+↓ chegou à CLI');
    // a tecla está em Configurações › Atalhos, com as outras
    await j.configuracoes('atalhos');
    assert.deepEqual(await j.js(`['arquivo.mudancaAnterior', 'arquivo.proximaMudanca'].map((id) => document.querySelector('[data-acao="' + id + '"]')?.innerText.replace(/\\s+/g, ' ').trim())`).then((l) => l.map((t) => /^(Mudança anterior|Próxima mudança) no arquivo .*Ctrl.*Seta para (cima|baixo)/.test(t ?? ''))), [true, true]);
  },

  async 'arquivos: arquivo novo e arquivo sem mudança'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const a = aq(j);
    await a.abrirPainel();
    // arquivo novo (A): todas as linhas novas
    await a.abrirArquivo('scripts/pedidos.sql');
    assert.deepEqual([await a.conta(), await a.linhas(0, 5)], ['Arquivo novo desde o último commit', [
      '+  1 linha nova: alter table pedidos add desconto_vista number(5,2);',
      "+  2 linha nova: comment on column pedidos.desconto_vista is '%';",
    ]]);
    // sem marca: nem botões de mudança, nem contagem
    await a.abrirArquivo('src/Vendas/uCliente.pas');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .aq-acoes > :not([hidden])')].map((e) => e.textContent)`), []);
  },

  async 'arquivos: binário com "Mostrar na pasta", arquivo grande avisa até onde foi, e o texto se seleciona'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const a = aq(j);
    await a.abrirPainel();
    await a.abrirArquivo('logo.png');
    assert.equal(await a.mensagem(), 'Este arquivo não é texto e não dá para mostrar aqui.');
    assert.match(await j.rodape(), /Não é texto · 18 KB$/);
    await j.clicar(`${VISTA} .aq-mensagem .btn`);
    assert.deepEqual((await j.pedidos()).mostrarNaPasta, [[1, 'logo.png']]);
    await a.abrirArquivo('dados/grande.sql');
    assert.deepEqual(await a.notas(), ['Arquivo grande: aqui está só o começo, até a linha 10.240 (1.023 KB de 3,4 MB).',
      'Não dá para editar nem desfazer mudanças: o app abriu só o começo deste arquivo, que é grande.']);
    assert.match(await j.rodape(), /SQL · UTF-8 · pré-visualização · 10\.240 linhas$/, 'não edita: sem "clique duplo ou Enter edita"');
    // as linhas entram aos poucos, mas todas chegam, e o fim se alcança rolando
    await j.ate(`document.querySelectorAll('${VISTA} .aq-l').length === 10240`, 'todas as linhas');
    await j.js(`document.querySelector('${VISTA} .aq-texto').scrollTop = 1e9`);
    await j.assentar();
    assert.equal(await j.js(`(() => { const t = document.querySelector('${VISTA} .aq-texto'); const b = t.getBoundingClientRect();
      return document.elementFromPoint(b.left + 100, b.bottom - 25).closest('.aq-l').querySelector('.aq-n').textContent; })()`), '10240');
    // selecionar e copiar é do sistema: o número da linha e a marca ficam fora da seleção
    assert.deepEqual(await j.js(`['.aq-n', '.aq-l .so-leitor'].map((s) => getComputedStyle(document.querySelector('${VISTA} ' + s) ?? document.body).userSelect)`), ['none', 'auto']);
    await a.abrirArquivo('src/Vendas/uPedido.pas');
    assert.deepEqual(await j.js(`['.aq-l .so-leitor', '.aq-l.apagada .aq-c', '.aq-l.nova .aq-c'].map((s) => getComputedStyle(document.querySelector('${VISTA} ' + s)).userSelect)`),
      ['none', 'none', 'auto'], 'copiar leva o arquivo como está');
  },

  async 'arquivos: o arquivo que muda no disco se atualiza mantendo a posição; apagado, a aba diz que ele não existe mais'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const a = aq(j);
    await a.abrirPainel();
    await a.abrirArquivo('src/Vendas/uPedido.pas');
    const topo = () => j.js(`(() => { const t = document.querySelector('${VISTA} .aq-texto'); const b = t.getBoundingClientRect();
      return document.elementFromPoint(b.left + 100, b.top + 15).closest('.aq-l').querySelector('.aq-c').textContent; })()`);
    await j.js(`document.querySelector('${VISTA} .aq-texto').scrollTop = 10 + 120 * 21`);
    await j.assentar();
    const antes = await topo();
    const lidos = (await j.pedidos()).ler.length;
    // a IA trocou uma linha lá embaixo: a aba relê e fica onde estava
    const novo = [...PEDIDO];
    novo[200] = '  // mexido pela IA';
    await j.js(`window.falso.mudarArquivo(1, 'src/Vendas/uPedido.pas', ${JSON.stringify(pas(novo.join('\r\n') + '\r\n'))})`);
    await j.ate(`window.falso.pedidos().ler.length > ${lidos} && [...document.querySelectorAll('${VISTA} .aq-c')].some((c) => c.textContent === '  // mexido pela IA')`, 'releu');
    await j.assentar();
    assert.equal(await topo(), antes);
    // outro arquivo da pasta mudou: esta aba não relê; a árvore mostra o novo
    const relidos = (await j.pedidos()).ler.length;
    await j.js(`window.falso.mudarArquivo(1, 'src/Vendas/uNovo.pas', { texto: 'unit uNovo;\\n', marca: 'A' })`);
    await j.ate(`!!document.querySelector('${LINHA('src/Vendas/uNovo.pas')}')`, 'novo na árvore');
    assert.equal(await j.js(`document.querySelector('${LINHA('src/Vendas/uNovo.pas')} .aq-marca').textContent`), 'A');
    assert.equal((await j.pedidos()).ler.length, relidos);
    // apagado
    await j.js(`window.falso.mudarArquivo(1, 'src/Vendas/uPedido.pas', null)`);
    await j.ate(`document.querySelector('${VISTA} .aq-mensagem p').textContent === 'Este arquivo não existe mais.'`, 'apagado');
    assert.deepEqual(await a.abasArquivo(), ['uPedido.pas, pré-visualização *'], 'a aba continua até a pessoa fechar');
    assert.equal(await j.js(`!!document.querySelector('${LINHA('src/Vendas/uPedido.pas')}')`), false);
    assert.doesNotMatch(await j.rodape(), /pré-visualização/);
  },

  async 'arquivos: dois projetos lado a lado, cada um com o seu painel, as suas abas e a sua vigia'(abre) {
    const config = { 'projetos.ladoALado': true, 'projetos.lados': { ids: [1, 2], proporcao: 0.5, emUso: 0 } };
    const j = await abre([term(1, 'claude'), term(2, 'codex', { projetoId: 2 })], base({ config, xterms: 2, largura: 1600 }));
    const LADO = (i) => `#principal > section.tt:nth-of-type(${i + 1})`;
    await j.clicar(`${LADO(0)} ${BOTAO}`);
    await j.ate(`document.querySelectorAll('${LADO(0)} .aq-item').length > 0`, 'painel 1');
    assert.equal(await j.js(`document.querySelector('${LADO(1)} ${PAINEL}').hidden`), true);
    await j.clicar(`${LADO(1)} ${BOTAO}`);
    await j.ate(`document.querySelectorAll('${LADO(1)} .aq-item').length > 0`, 'painel 2');
    const a = aq(j);
    assert.deepEqual(await a.arvore(`document.querySelector('${LADO(1)}')`), ['> app', 'index.html']);
    assert.equal(await j.js(`document.querySelector('${LADO(1)} .aq-legenda').hidden`), true, 'sem git: sem legenda e sem marcas');
    assert.deepEqual((await j.pedidos()).vigiar, [[1, true], [2, true]]);
    await j.clicar(`${LADO(1)} ${LINHA('index.html')}`);
    await j.clicar(`${LADO(0)} ${LINHA('README.md')}`);
    assert.deepEqual(await j.js(`[0, 1].map((i) => [...document.querySelectorAll('#principal > section.tt:nth-of-type(' + (i + 1) + ') ${ABA_ARQ}')].map((x) => x.getAttribute('aria-label')))`),
      [['README.md, pré-visualização'], ['index.html, pré-visualização']]);
    assert.equal(await j.js(`new Set([...document.querySelectorAll('[id]')].map((e) => e.id)).size === document.querySelectorAll('[id]').length`), true, 'ids únicos');
    await j.clicar(`${LADO(1)} ${PAINEL} [aria-label="Fechar o painel Arquivos"]`);
    assert.deepEqual((await j.pedidos()).vigiar, [[1, true], [2, true]], 'a aba aberta ainda precisa da vigia');
    await j.mouse(`${LADO(1)} ${ABA_ARQ}`); await j.clicar(`${LADO(1)} ${ABA_ARQ} + .ab-x`);
    assert.deepEqual((await j.pedidos()).vigiar, [[1, true], [2, true], [2, false]]);
  },

  async 'arquivos: o git devagar não segura a árvore nem o texto; pasta enorme, git que demorou, vigia parada e pasta apagada'(abre) {
    const projeto1 = { ...ARQUIVOS[1], gitDevagar: true, enormes: { logs: 25300 }, semVigia: true };
    const j = await abre([term(1, 'claude')], base({ arquivos: { ...ARQUIVOS, 1: projeto1 } }));
    const a = aq(j);
    await a.abrirPainel();
    // a árvore veio sem esperar o git; a página pediu de novo esperando, e as marcas entraram
    await a.abrirArquivo('scripts/pedidos.sql');
    await j.ate(`document.querySelector('${LINHA('scripts/pedidos.sql')} .aq-marca')?.textContent === 'A'`, 'marca depois do git');
    assert.ok((await j.pedidos()).listarEsperando.length >= 1);
    // a aba: o texto na hora; a leitura esperando o git trouxe as mudanças
    await a.abrirArquivo('src/Vendas/uPedido.pas');
    await j.ate(`document.querySelector('${VISTA} .aq-conta')?.textContent === '2 trechos desde o último commit'`, 'trechos');
    assert.deepEqual((await j.pedidos()).ler.filter(([, c]) => c === 'src/Vendas/uPedido.pas'), [[1, 'src/Vendas/uPedido.pas'], [1, 'src/Vendas/uPedido.pas', true]]);
    // pasta enorme: só as primeiras, e o aviso de como achar o resto
    await j.clicar(LINHA('logs'));
    await j.ate(`!!document.querySelector('${LINHA('logs/log02000.txt')}')`, 'logs');
    assert.equal(await j.js(`document.querySelectorAll('.aq-item[data-caminho^="logs/"]').length`), 2000);
    assert.equal(await j.js(`document.querySelector('.aq-cortes').textContent`), 'Em logs: mostrando 2.000 de 25.300. Use o filtro para achar o resto.');
    // andar pela pasta enorme não redesenha nada
    await j.focar(LINHA('logs/log00001.txt'));
    await j.js(`window.__redesenhos = 0; new MutationObserver((ms) => { window.__redesenhos += ms.length; }).observe(document.querySelector('.aq-arvore'), { childList: true })`);
    const t0 = Date.now();
    for (let i = 0; i < 20; i++) await j.tecla('Down');
    await j.tecla('End');
    assert.deepEqual([await a.focado(), await j.js('window.__redesenhos')], ['README.md', 0]);
    assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
    // a vigia não abriu: o painel e a aba dizem que não se atualizam sozinhos; quando ela volta, o aviso sai
    const SEM = 'Atualização automática desligada: o app não está conseguindo acompanhar esta pasta.';
    assert.equal(await j.js(`(() => { const p = document.querySelector('.aq-sem-vigia'); return p.hidden ? null : p.textContent; })()`), SEM);
    assert.ok((await a.notas()).includes(SEM));
    await j.js(`window.falso.avisoArquivos(1, { caminhos: null, git: false, vigia: true })`);
    await j.ate(`document.querySelector('.aq-sem-vigia').hidden`, 'vigia de volta');
    assert.ok(!(await a.notas()).includes(SEM));
    // a pasta do arquivo aberto foi apagada: a aba diz que ele não existe mais
    await j.js(`window.falso.apagarPasta(1, 'src/Vendas')`);
    await j.ate(`document.querySelector('${VISTA} .aq-mensagem p').textContent === 'Este arquivo não existe mais.'`, 'pasta apagada');
  },

  async 'arquivos: git que passou do tempo avisa na legenda; mudanças demais avisam na aba, sem marcar linha'(abre) {
    const projeto1 = { ...ARQUIVOS[1], gitEstado: 'demorou', arquivos: { ...ARQUIVOS[1].arquivos, 'muitas.txt': { texto: 'a\nb\n', marca: 'M', demais: true } } };
    const j = await abre([term(1, 'claude')], base({ arquivos: { ...ARQUIVOS, 1: projeto1 } }));
    const a = aq(j);
    await a.abrirPainel();
    assert.equal(await j.js(`document.querySelector('.aq-legenda').innerText.trim()`), 'Marcas do git demoraram demais.');
    assert.equal(await j.js(`document.querySelectorAll('.aq-marca').length`), 0);
    await a.abrirArquivo('README.md');
    assert.deepEqual(await a.notas(), ['O git demorou demais para responder: as marcas e as mudanças desde o último commit não aparecem.']);
    j.fechar();
    const j2 = await abre([term(1, 'claude')], base({ arquivos: { ...ARQUIVOS, 1: { ...projeto1, gitEstado: 'sim' } } }));
    const a2 = aq(j2);
    await a2.abrirPainel();
    await a2.abrirArquivo('muitas.txt');
    assert.deepEqual([await a2.notas(), await j2.js(`document.querySelectorAll('${VISTA} .aq-l:is(.nova, .alterada, .apagada)').length`)],
      [['Mudanças demais para marcar linha a linha.'], 0]);
  },
};

// Projeto grande: centenas de arquivos, pastas fundas e nomes compridos, e um arquivo de milhares de linhas com mudanças
// no começo, no meio e no fim. Entra pela página (window.falso.criarArquivos), não pela linha de comando.
const LONGO = 'modulo-de-integracao-com-o-sistema-de-faturamento-eletronico-da-receita';
const FUNDO = ['pacotes', 'servicos', 'fiscal', 'nfe', 'emissao', 'validacao', 'regras', 'estaduais', 'goias', 'icms', 'st', 'mva', 'ajustada', 'calculo',
  'interno', 'substituicao-tributaria-com-margem-de-valor-agregado-ajustada'];
const NOME_FUNDO = 'uCalculoDaSubstituicaoTributariaComMargemDeValorAgregadoAjustadaParaGoias.pas';
const GRANDE = 'grande/uRelatorioDeVendasPorVendedorComComissaoEMetaMensal.pas';
const LINHAS_GRANDE = 6000;
const TRECHOS_GRANDE = [{ linha: 0, novas: 3, antigas: [] }, { linha: 2999, novas: 1, antigas: ['  antiga do meio;'] }, { linha: 5990, novas: 0, antigas: ['  apagada perto do fim;'] }];
function projetoGrande() {
  const mapa = {};
  for (let m = 1; m <= 12; m++) {
    for (let a = 1; a <= 25; a++) mapa[`${LONGO}-${String(m).padStart(2, '0')}/uUnidadeDeNegocioComNomeMuitoComprido${String(a).padStart(3, '0')}DoModulo${m}.pas`] = { texto: `unit u${a};\nend.\n`, ...(a % 7 === 0 ? { marca: 'M', trechos: [{ linha: 0, novas: 1, antigas: ['x'] }] } : {}) };
  }
  mapa[[...FUNDO, NOME_FUNDO].join('/')] = { texto: 'unit uCalculo;\nend.\n', marca: 'A' };
  mapa[GRANDE] = { texto: '', gerar: { modelo: '  Total := Total + Valor[{i}]; // linha {i} do relatório\n', vezes: LINHAS_GRANDE }, marca: 'M', trechos: TRECHOS_GRANDE };
  return mapa;
}
/** Medidas de rolagem: o documento, #app e cada ancestral da árvore, do texto e da lista de pastas. */
const MEDIR_ROLAGEM = `(() => {
  const r = [];
  const ver = (e) => { if (!e) return; const n = e === document.scrollingElement ? 'documento' : e.id ? '#' + e.id : e.localName + '.' + [...e.classList].join('.');
    r.push({ n, sh: e.scrollHeight, ch: e.clientHeight, sw: e.scrollWidth, cw: e.clientWidth, st: e.scrollTop, sl: e.scrollLeft }); };
  ver(document.scrollingElement); ver(document.body);
  const pais = new Set();
  for (const s of ['.aq-arvore-rolagem', '.aq-vista:not([hidden]) .aq-texto', '#lateral nav']) {
    for (let e = document.querySelector(s)?.parentElement; e && e !== document.body; e = e.parentElement) pais.add(e);
  }
  for (const e of pais) ver(e);
  return r;
})()`;

/** Abre o projeto grande com o arquivo de 6.000 linhas, a pasta funda e três pastas de 25 arquivos abertas, e o texto à vista. */
async function abrirGrande(abre, o = {}) {
  const j = await abre([term(1, 'claude')], base(o));
  await j.js(`window.falso.criarArquivos(1, ${JSON.stringify(projetoGrande())})`);
  const a = aq(j);
  await a.abrirPainel();
  // um clique em cada (a pré-visualização troca de arquivo): a pasta funda fica aberta na árvore, e o grande, na aba
  await a.abrirArquivo([...FUNDO, NOME_FUNDO].join('/'));
  await a.abrirArquivo(GRANDE);
  for (let i = 1; i <= 3; i++) {
    await verLinha(j, `${LONGO}-0${i}`);
    await j.clicar(LINHA(`${LONGO}-0${i}`));
    await j.ate(`!document.querySelector('[aria-busy]') && !!document.querySelector('${LINHA(`${LONGO}-0${i}`)}[aria-expanded="true"]')`, `abrir ${LONGO}-0${i}`);
  }
  await j.clicar(ABA_ARQ);
  await j.ate(`document.querySelectorAll('${VISTA} .aq-l').length === ${LINHAS_GRANDE + 2}`, 'todas as linhas');
  await j.assentar();
  return { j, a };
}
/** A régua da aba à vista: medidas da rolagem, o trilho, o polegar e as marcas (px a partir do alto do trilho). */
const REGUA = `(() => {
  const t = document.querySelector('${VISTA} .aq-texto'); const r = document.querySelector('${VISTA} .aq-regua'); const rr = r.getBoundingClientRect();
  const p = r.querySelector('.aq-polegar'); const pr = p.getBoundingClientRect();
  return { topo: t.scrollTop, total: t.scrollHeight, visivel: t.clientHeight, trilho: r.clientHeight, x: rr.left + rr.width / 2, y: rr.top,
    polegar: p.hidden ? null : { inicio: pr.top - rr.top, tamanho: pr.height },
    marcas: [...r.querySelectorAll('.aq-regua-marcas span')].map((s) => { const b = s.getBoundingClientRect(); return { tipo: s.className, inicio: b.top - rr.top, tamanho: b.height }; }) };
})()`;
/** O polegar esperado (o mesmo cálculo que se pede à régua, refeito aqui): mínimo de 24 px. */
function polegarEsperado({ topo, total, visivel, trilho }) {
  const tamanho = Math.min(trilho, Math.max(24, (visivel / total) * trilho));
  return { inicio: (trilho - tamanho) * Math.min(1, Math.max(0, topo / (total - visivel))), tamanho };
}
/**
 * Espera a rolagem do texto satisfazer `ok`, desenhando quadros: na janela oculta, o mouse e as animações do teclado só
 * andam quando ela desenha (e outras janelas de teste disputam a máquina).
 */
async function rolou(j, ok, oQue) {
  for (let k = 0; k < 15; k++) {
    const t = await j.js(`document.querySelector('${VISTA} .aq-texto').scrollTop`);
    if (ok(t)) return;
    await j.assentar();
  }
  assert.fail(`não rolou: ${oQue}`);
}
const perto = (a, b, folga, oQue) => assert.ok(Math.abs(a - b) <= folga, `${oQue}: ${a} em vez de ${b}`);
/** Espera a régua mostrar a rolagem atual (a janela oculta desenha devagar) e confere o polegar. */
async function conferirPolegar(j, oQue) {
  await j.ate(`(() => { const g = ${REGUA}; if (!g.polegar) return false; const tam = Math.min(g.trilho, Math.max(24, g.visivel / g.total * g.trilho));
    return Math.abs(g.polegar.inicio - (g.trilho - tam) * Math.min(1, g.topo / (g.total - g.visivel))) <= 1; })()`, `polegar ${oQue}`);
  const g = await j.js(REGUA);
  const e = polegarEsperado(g);
  perto(g.polegar.inicio, e.inicio, 1, `${oQue}: começo do polegar`);
  perto(g.polegar.tamanho, e.tamanho, 1, `${oQue}: tamanho do polegar`);
  return g;
}

Object.assign(cenarios, {
  async 'arquivos: projeto grande e 30 pastas, na janela de 1280x800 e na mínima: a janela nunca rola, só a árvore, o texto e a lista de pastas; nomes compridos com reticências'(abre) {
    // pastas que não cabem na barra lateral (umas 15 cabem em 1280x800): o texto para o leitor de tela de cada contador fica nela
    const pastas = [...projetos, ...Array.from({ length: 28 }, (_v, i) => projeto(3 + i, `cliente-${String(i + 1).padStart(2, '0')}-com-um-nome-de-pasta-comprido`))];
    for (const [largura, altura] of [[1280, 800], [900, 600]]) {
      const { j } = await abrirGrande(abre, { largura, altura, projetos: pastas });
      assert.equal(await j.js(`document.querySelectorAll('#lateral .nav-projeto').length`), 30);
      const semRolar = async (quando) => {
        const r = await j.js(MEDIR_ROLAGEM);
        assert.equal(r.length >= 8, true, JSON.stringify(r));
        const rolam = r.filter((x) => x.sh > x.ch || x.sw > x.cw || x.st !== 0 || x.sl !== 0);
        assert.deepEqual(rolam, [], `${largura}x${altura}, ${quando}: a janela, #app e os ancestrais da árvore, do texto e das pastas não rolam`);
      };
      const conferir = async (quando) => {
        await semRolar(quando);
        const arv = await j.js(`(() => { const a = document.querySelector('.aq-arvore-rolagem'); return [a.scrollWidth, a.clientWidth, a.scrollLeft]; })()`);
        assert.ok(arv[0] <= arv[1] && arv[2] === 0, `${largura}x${altura}, ${quando}: a árvore não rola de lado (${arv})`);
      };
      await conferir('aberto');
      // o texto até o fim, pela rolagem e pelo teclado
      await j.js(`document.querySelector('${VISTA} .aq-texto').scrollTop = 1e9`);
      await j.assentar();
      await conferir('texto no fim');
      // a roda do mouse na árvore, no texto e no menu lateral, além do fim: nada além deles rola
      for (const s of ['.aq-arvore-rolagem', `${VISTA} .aq-texto`, '#lateral']) {
        const m = await j.meio(s);
        for (const d of [-4000, 4000, -4000]) { j.pagina.sendInputEvent({ type: 'mouseWheel', ...m, deltaX: 0, deltaY: d, canScroll: true }); await esperar(60); }
      }
      await j.assentar();
      assert.ok(await j.js(`document.querySelector('.aq-arvore-rolagem').scrollTop > 0`), 'a roda rolou a árvore');
      await conferir('depois da roda');
      // o teclado na árvore até a última linha
      await j.focar(LINHA(GRANDE));
      await j.tecla('End');
      await j.assentar();
      await conferir('End na árvore');
      // nomes compridos: cortados com reticências, inteiros na dica; nenhuma linha passa da largura, nem a mais funda
      const nomes = await j.js(`[${JSON.stringify(LINHA(`${LONGO}-01`))}, ${JSON.stringify(LINHA([...FUNDO, NOME_FUNDO].join('/')))}].map((s) => {
        const i = document.querySelector(s); const n = i.querySelector('.aq-nome');
        return [i.title, n.scrollWidth > n.clientWidth, getComputedStyle(n).textOverflow, i.getBoundingClientRect().right <= document.querySelector('.aq-arvore-rolagem').getBoundingClientRect().right]; })`);
      assert.deepEqual(nomes, [[`${LONGO}-01`, true, 'ellipsis', true], [NOME_FUNDO, true, 'ellipsis', true]]);
      assert.equal(await j.js(`[...document.querySelectorAll('.aq-item')].filter((i) => i.scrollWidth > i.clientWidth).length`), 0);
      assert.equal(await j.js(`document.querySelector(${JSON.stringify(LINHA([...FUNDO, NOME_FUNDO].join('/')))}).getAttribute('aria-level')`), String(FUNDO.length + 1));
      // o texto tem um só indicador de rolagem: a régua (sem a barra do sistema na vertical)
      assert.deepEqual(await j.js(`(() => { const t = document.querySelector('${VISTA} .aq-texto');
        return [t.offsetWidth - t.clientWidth, document.querySelectorAll('${VISTA} .aq-regua').length, document.querySelectorAll('${VISTA} .aq-polegar:not([hidden])').length]; })()`), [0, 1, 1]);
      // linha mais larga que a área (na janela mínima): a barra do sistema fica só na horizontal, para rolar de lado com o mouse
      const lado = await j.js(`(() => { const t = document.querySelector('${VISTA} .aq-texto'); return [t.scrollWidth > t.clientWidth, t.offsetHeight - t.clientHeight]; })()`);
      if (lado[0]) assert.ok(lado[1] > 0, `barra horizontal: ${lado}`);
      if (largura === 900) assert.equal(lado[0], true, 'na janela mínima, as linhas do arquivo grande passam da largura');
      await j.foto(`projeto-grande-${largura}x${altura}`);
      // a lista de pastas rola sozinha, com o painel aberto e fechado
      /**
       * Roda na lista de pastas até ela andar. Na janela oculta a roda só anda quando ela desenha, e uma roda logo depois da
       * de outra rolagem fica presa a ela: tenta de novo, de pouco em pouco.
       */
      const rolarPastas = async (d) => {
        const m = await j.meio('#lateral nav');
        const onde = () => j.js(`document.querySelector('#lateral nav').scrollTop`);
        const antes = await onde();
        for (let tentativa = 0; tentativa < 6 && (await onde()) === antes; tentativa++) {
          j.pagina.sendInputEvent({ type: 'mouseMove', ...m });
          await esperar(60);
          j.pagina.sendInputEvent({ type: 'mouseWheel', ...m, deltaX: 0, deltaY: d, canScroll: true });
          for (let k = 0; k < 3 && (await onde()) === antes; k++) await j.assentar();
        }
        await j.assentar();
      };
      await rolarPastas(-400);
      assert.ok(await j.js(`document.querySelector('#lateral nav').scrollTop > 0`), 'a roda rolou a lista de pastas');
      await semRolar('lista de pastas no fim');
      if (largura === 1280) await j.foto('lateral-muitas-pastas');
      await j.clicar(BOTAO);
      await j.ate(`!document.querySelector('${PAINEL}')?.checkVisibility()`, 'painel fechado');
      await j.assentar();
      await semRolar('painel fechado');
      await rolarPastas(400);
      await rolarPastas(-400);
      await semRolar('painel fechado, depois da roda nas pastas');
      j.fechar();
    }
  },

  async 'arquivos: a régua à direita do texto é a barra de rolagem, com as marcas das mudanças: polegar, clique, arraste, roda e teclado, sem redesenhar'(abre) {
    const { j } = await abrirGrande(abre);
    // as marcas no lugar das linhas: 10 px de respiro, 21 px por linha, no texto inteiro (6.002 linhas na tela)
    let g = await conferirPolegar(j, 'no começo');
    const altura = 20 + (LINHAS_GRANDE + 2) * 21;
    const esperadas = [['nova', 0, 3], ['apagada', 2999, 1], ['alterada', 3000, 1], ['apagada', 5991, 1]];
    assert.deepEqual(g.marcas.map((m) => m.tipo), esperadas.map(([t]) => t));
    g.marcas.forEach((m, k) => {
      const [, linha, n] = esperadas[k];
      perto(m.inicio, Math.min(((10 + linha * 21) / altura) * g.trilho, g.trilho - 3), 1, `marca ${k}`); // a do fim fica inteira no trilho
      assert.ok(m.tamanho >= 3 && m.tamanho <= Math.max(3, (n * 21 / altura) * g.trilho) + 1, `marca ${k}: ${m.tamanho} px`);
    });
    assert.ok(g.polegar.tamanho >= 24, 'polegar que dá para pegar');
    // as marcas ficam por cima do polegar e não pegam o mouse
    assert.deepEqual(await j.js(`(() => { const r = document.querySelector('${VISTA} .aq-regua'); const m = r.querySelector('.aq-regua-marcas');
      return [r.getAttribute('aria-hidden'), getComputedStyle(m).pointerEvents, [...r.children].indexOf(m) > [...r.children].indexOf(r.querySelector('.aq-polegar'))]; })()`), ['true', 'none', true]);
    // rolar não redesenha nada: nem as linhas, nem as marcas; só o polegar anda
    await j.js(`window.__mudou = []; window.__marcas = [...document.querySelectorAll('${VISTA} .aq-regua-marcas span')];
      new MutationObserver((ms) => { for (const m of ms) window.__mudou.push(m.type === 'attributes' ? m.target.className + ':' + m.attributeName : 'filhos'); })
        .observe(document.querySelector('${VISTA} .aq-corpo'), { childList: true, subtree: true, attributes: true });`);
    for (const f of [1 / 3, 1, 0]) {
      await j.js(`(() => { const t = document.querySelector('${VISTA} .aq-texto'); t.scrollTop = ${f} * (t.scrollHeight - t.clientHeight); })()`);
      await conferirPolegar(j, `rolado a ${f}`);
    }
    // clique no trilho: o polegar vai para lá, com o meio onde se clicou
    const yClique = Math.round(g.y + g.trilho * 0.75);
    j.apertar({ x: Math.round(g.x), y: yClique });
    await rolou(j, (t) => t > 0, 'clique no trilho');
    g = await conferirPolegar(j, 'clique no trilho');
    perto(g.polegar.inicio + g.polegar.tamanho / 2, yClique - g.y, 2, 'meio do polegar no clique');
    // arrastar o polegar (mesmo saindo da régua): rola na proporção do curso
    const antes = g.topo;
    const meio = { x: Math.round(g.x), y: Math.round(g.y + g.polegar.inicio + g.polegar.tamanho / 2) };
    j.pagina.sendInputEvent({ type: 'mouseMove', ...meio });
    j.pagina.sendInputEvent({ type: 'mouseDown', ...meio, button: 'left', clickCount: 1 });
    for (const d of [-20, -40, -60]) { j.pagina.sendInputEvent({ type: 'mouseMove', x: meio.x - 300, y: meio.y + d, button: 'left', modifiers: ['leftButtonDown'] }); await esperar(40); }
    await j.assentar(); // janela oculta: os movimentos do ponteiro chegam a cada quadro desenhado
    j.pagina.sendInputEvent({ type: 'mouseUp', x: meio.x - 300, y: meio.y - 60, button: 'left', clickCount: 1 });
    await rolou(j, (t) => t < antes, 'arraste');
    g = await conferirPolegar(j, 'arrastado');
    perto(g.topo, antes - 60 * (g.total - g.visivel) / (g.trilho - g.polegar.tamanho), 3 * (g.total - g.visivel) / (g.trilho - g.polegar.tamanho), 'rolagem do arraste');
    // a roda sobre a régua rola o texto
    const t0 = g.topo;
    j.pagina.sendInputEvent({ type: 'mouseWheel', x: Math.round(g.x), y: Math.round(g.y + 40), deltaX: 0, deltaY: -240, canScroll: true });
    await j.ate(`document.querySelector('${VISTA} .aq-texto').scrollTop !== ${t0}`, 'roda na régua');
    await conferirPolegar(j, 'roda na régua');
    // teclado no texto: Ctrl+Home, Page Down, Ctrl+End
    await j.focar(`${VISTA} .aq-texto`);
    await j.tecla('Home', ['control']); g = await conferirPolegar(j, 'Ctrl+Home'); assert.equal(g.topo, 0);
    await j.tecla('PageDown');
    await rolou(j, (t) => t > 0, 'Page Down'); // a rolagem do teclado é animada
    await j.assentar();
    g = await conferirPolegar(j, 'Page Down'); assert.ok(g.topo > 0);
    await j.tecla('End', ['control']); g = await conferirPolegar(j, 'Ctrl+End');
    perto(g.polegar.inicio + g.polegar.tamanho, g.trilho, 1, 'no fim, o polegar encosta embaixo');
    // Ctrl+setas e F7 andam pelas mudanças, e o polegar vai junto
    await j.tecla('Home', ['control']);
    const a = aq(j);
    for (const linha of [0, 2999, 5991]) { await j.tecla('Down', ['control']); assert.equal(await a.atual(), linha); }
    g = await conferirPolegar(j, 'na última mudança');
    assert.ok(g.topo > 0.9 * (g.total - g.visivel));
    await j.tecla('Down', ['control']); assert.equal(await a.atual(), 5991);
    assert.ok((await a.falas()).includes('Última mudança.'));
    await j.tecla('F7', ['shift']); assert.equal(await a.atual(), 2999);
    assert.deepEqual(await j.js(`window.__mudou.filter((m) => !m.startsWith('aq-polegar') && !m.startsWith('aq-l'))`), [], 'nada além do polegar (e da linha marcada) mudou');
    assert.equal(await j.js(`[...document.querySelectorAll('${VISTA} .aq-regua-marcas span')].every((s, k) => s === window.__marcas[k])`), true);
  },

  async 'arquivos: a barra horizontal que aparece depois (linha comprida mais abaixo, desenhada aos poucos) não deixa o polegar velho'(abre) {
    // 230 linhas: as 200 primeiras vão para a tela na hora; o resto, com a linha comprida, logo depois, sem rolar nem mudar a janela
    const linhas = Array.from({ length: 230 }, (_v, i) => (i === 220 ? `  Texto := '${'x'.repeat(600)}';` : `  Total := Total + ${i};`));
    const j = await abre([term(1, 'claude')], base());
    await j.js(`window.falso.criarArquivos(1, ${JSON.stringify({ 'larga/uLarga.pas': { texto: linhas.join('\n') + '\n' } })})`);
    const a = aq(j);
    await a.abrirPainel();
    await a.abrirArquivo('larga/uLarga.pas');
    await j.ate(`document.querySelectorAll('${VISTA} .aq-l').length === 230`, 'todas as linhas');
    await j.assentar();
    const lado = await j.js(`(() => { const t = document.querySelector('${VISTA} .aq-texto'); return [t.scrollTop, t.scrollWidth > t.clientWidth, t.offsetHeight - t.clientHeight]; })()`);
    assert.deepEqual([lado[0], lado[1], lado[2] > 0], [0, true, true], `barra horizontal: ${lado}`);
    const g = await j.js(REGUA);
    const e = polegarEsperado(g);
    perto(g.polegar.tamanho, e.tamanho, 0.5, 'tamanho do polegar com a barra horizontal');
  },
});

// Fotos para conferir a olho (TELA_FOTOS=<pasta>, TELA_SO="arquivos, fotos"): nada a afirmar além de a tela abrir.
if (process.env.TELA_FOTOS) {
  const CLAUDE = '\x1b[2mClaude Code · erp-vendas\x1b[0m\r\n\r\n> Aplique 5% de desconto à vista no total do pedido\r\n\r\n'
    + '\x1b[38;5;147m●\x1b[0m Lendo src/Vendas/uPedido.pas\r\n'
    + '\x1b[33m✎\x1b[0m Editando src/Vendas/uPedido.pas \x1b[32m+12\x1b[0m \x1b[31m−3\x1b[0m\r\n'
    + '\x1b[32m✎\x1b[0m Criando scripts/pedidos.sql\r\n\r\n'
    + '\x1b[32m✓\x1b[0m Pronto. O total já sai com o desconto, e o script cria a coluna nova.\r\n';
  const terminais = () => [term(1, 'codex'), term(2, 'claude', { nome: 'Desconto à vista' })];
  const preparar = async (abre, o = {}) => {
    const j = await abre(terminais(), base(o));
    await j.js(`window.falso.dados('t2', ${JSON.stringify(CLAUDE)})`);
    await j.clicar(aba('t2'));
    const a = aq(j);
    await a.abrirPainel();
    for (const p of ['src', 'src/Vendas', 'scripts']) {
      await j.clicar(LINHA(p));
      await j.ate(`document.querySelector('${LINHA(p)}').ariaExpanded === 'true' && !document.querySelector('[aria-busy]')`, p);
    }
    return { j, a };
  };
  Object.assign(cenarios, {
    async 'arquivos, fotos: a aba de leitura com mudanças e o painel ao lado do terminal, em Grafite e em Claro, 1280x800'(abre) {
      for (const tema of ['grafite', 'claro']) {
        const { j, a } = await preparar(abre, { tema });
        await j.foto(`painel-ao-lado-${tema}`);
        await a.abrirArquivo('src/Vendas/uPedido.pas');
        await j.foto(`arquivo-mudancas-${tema}`);
        j.fechar();
      }
    },
    async 'arquivos, fotos: binário, arquivo grande e a janela mínima (900x600) com o painel'(abre) {
      const { j, a } = await preparar(abre);
      await a.abrirArquivo('logo.png');
      await j.foto('arquivo-binario');
      await a.abrirArquivo('dados/grande.sql');
      await j.foto('arquivo-grande');
      j.fechar();
      const m = await preparar(abre, { largura: 900, altura: 600 });
      await m.a.abrirArquivo('src/Vendas/uPedido.pas');
      await m.j.foto('minima-900x600-arquivo');
      await m.j.clicar(aba('t2'));
      await m.j.foto('minima-900x600-terminal');
      await esperar(10);
    },
  });
}

// ---------- pastas que levam às mudanças e "Só alterados" ----------
const TEMAS = ['classico', 'grafite', 'claro', 'dracula', 'nord', 'tokyo-night', 'catppuccin-mocha', 'one-dark', 'gruvbox-dark', 'solarized-dark',
  'solarized-light', 'github-light', 'catppuccin-latte'];
const SO_ALT = '.aq-so-alt';
/** Um projeto com git: um arquivo alterado três níveis abaixo de "app", um conflito, um novo na raiz e pastas sem mudança. */
const COM_MUDANCAS = {
  git: true,
  escondidas: {},
  arquivos: {
    'app/src/Vendas/uPedido.pas': { texto: 'unit uPedido;\n', marca: 'M' },
    'app/src/Vendas/uCliente.pas': { texto: 'unit uCliente;\n' },
    'app/src/uMain.pas': { texto: 'unit uMain;\n' },
    'docs/Leia-me.md': { texto: '# oi\n', marca: 'C' },
    'docs/Outro.md': { texto: '# outro\n', marca: 'A' },
    'sobras/velho.txt': { texto: 'velho\n' },
    'novo.txt': { texto: 'novo\n', marca: 'A' },
  },
};
const dadosDe = (arquivos) => base({ arquivos: { 1: arquivos, 2: ARQUIVOS[2] } });
/** Cada linha como se vê: recuo, pasta aberta (v) ou fechada (>), nome, "● n" da pasta e a marca do arquivo. */
const arvoreComContagem = (j) => j.js(`[...document.querySelectorAll('.aq-item')].map((i) =>
  '  '.repeat(Number(i.getAttribute('aria-level')) - 1) + (i.hasAttribute('aria-expanded') ? (i.ariaExpanded === 'true' ? 'v ' : '> ') : '')
  + i.querySelector('.aq-nome').textContent + (i.querySelector('.aq-contagem') ? ' ' + i.querySelector('.aq-contagem').textContent : '')
  + (i.querySelector('.aq-marca') ? ' ' + i.querySelector('.aq-marca').textContent : ''))`);
const salvos = async (j) => (await j.pedidos()).salvar.filter(([k]) => k === 'arquivos.soAlterados');

Object.assign(cenarios, {
  async 'arquivos: pasta fechada com mudança três níveis abaixo leva a cor e "● 1"; conflito tem a marca C'(abre) {
    const j = await abre([term(1, 'claude')], dadosDe(COM_MUDANCAS));
    const a = aq(j);
    await a.abrirPainel();
    assert.deepEqual(await arvoreComContagem(j), ['> app ● 1', '> docs ● 2', '> sobras', 'novo.txt A']);
    // a pasta continua fechada e a cor é a da mudança de maior prioridade (docs: conflito vence novo; app: alterado)
    const cor = (sel, token) => j.js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}); const t = document.createElement('i'); t.style.color = 'var(${token})'; document.body.append(t);
      const certo = getComputedStyle(t).color; t.remove(); return [getComputedStyle(r.querySelector('.aq-nome')).color === certo, getComputedStyle(r.querySelector('.aq-contagem')).color === certo]; })()`);
    assert.deepEqual(await cor(LINHA('app'), '--amarelo'), [true, true]);
    assert.deepEqual(await cor(LINHA('docs'), '--vermelho'), [true, true]);
    assert.equal(await j.js(`document.querySelector('${LINHA('sobras')} .aq-contagem')`), null, 'pasta sem mudança fica como era');
    // o leitor de tela: "docs, 2 arquivos mudados dentro" (a bolinha e o número ficam escondidos dele)
    assert.deepEqual(await j.js(`['app', 'docs'].map((p) => { const i = document.querySelector('.aq-item[data-caminho="' + p + '"]');
      return [i.querySelector('.aq-contagem').ariaHidden, i.querySelector('.so-leitor').textContent]; })`),
    [['true', ', 1 arquivo mudado dentro'], ['true', ', 2 arquivos mudados dentro']]);
    await j.clicar(LINHA('docs'));
    await j.ate(`!!document.querySelector('${LINHA('docs/Leia-me.md')}')`, 'docs aberta');
    assert.deepEqual(await j.js(`(() => { const m = document.querySelector('${LINHA('docs/Leia-me.md')} .aq-marca'); return [m.textContent, m.ariaHidden, document.querySelector('${LINHA('docs/Leia-me.md')} .so-leitor').textContent, m.className]; })()`),
    ['C', 'true', ', em conflito', 'aq-marca aq-marca-C']);
    assert.match(await j.js(`document.querySelector('.aq-legenda-marcas').textContent`), /C em conflito/);
  },

  async 'arquivos: "Só alterados" mostra só o caminho até os mudados, já aberto; o filtro vale junto; desligar devolve a árvore'(abre) {
    const j = await abre([term(1, 'claude')], dadosDe(COM_MUDANCAS));
    const a = aq(j);
    await a.abrirPainel();
    await j.clicar(LINHA('docs')); // a pessoa tinha aberto "docs"
    await j.ate(`!!document.querySelector('${LINHA('docs/Leia-me.md')}')`, 'docs aberta');
    const antes = await arvoreComContagem(j);
    assert.deepEqual(await j.js(`[document.querySelector('${SO_ALT}').textContent, document.querySelector('${SO_ALT}').getAttribute('aria-pressed'), document.querySelector('${SO_ALT}').hidden]`), ['Só alterados', 'false', false]);
    await j.clicar(SO_ALT);
    await j.ate(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed') === 'true' && !!document.querySelector('${LINHA('app/src/Vendas/uPedido.pas')}')`, 'só alterados');
    assert.deepEqual(await arvoreComContagem(j), [
      'v app ● 1', '  v src ● 1', '    v Vendas ● 1', '      uPedido.pas M', 'v docs ● 2', '  Leia-me.md C', '  Outro.md A', 'novo.txt A',
    ]);
    assert.equal(await j.js(`document.querySelector('${LINHA('sobras')}')`), null);
    assert.deepEqual(await salvos(j), [['arquivos.soAlterados', true]]);
    // o filtro por nome continua valendo junto
    await j.focar('.aq-filtro input');
    await digitar(j, 'leia');
    await j.ate(`document.querySelectorAll('.aq-item').length === 2`, 'filtro junto');
    assert.deepEqual(await arvoreComContagem(j), ['v docs ● 2', '  Leia-me.md C']);
    await j.js(`(() => { const e = document.querySelector('.aq-filtro input'); e.value = 'zzz'; e.dispatchEvent(new Event('input')); })()`);
    await j.ate(`document.querySelector('.aq-painel-nota').textContent.startsWith('Nenhum arquivo mudado com')`, 'sem achado');
    assert.equal(await j.js(`document.querySelector('.aq-painel-nota').textContent`), 'Nenhum arquivo mudado com “zzz” no nome.');
    await j.js(`(() => { const e = document.querySelector('.aq-filtro input'); e.value = ''; e.dispatchEvent(new Event('input')); })()`);
    await j.ate(`document.querySelectorAll('.aq-item').length === 8`, 'filtro limpo');
    // abrir o arquivo mudado por aqui
    await j.clicar(LINHA('app/src/Vendas/uPedido.pas'));
    await j.ate(`!!document.querySelector('${VISTA}')`, 'aba do arquivo');
    // desligar: a árvore volta como estava, com a pasta que estava aberta
    await j.clicar(SO_ALT);
    await j.ate(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed') === 'false' && !!document.querySelector('${LINHA('sobras')}')`, 'desligado');
    assert.deepEqual(await arvoreComContagem(j), antes);
    assert.deepEqual(await salvos(j), [['arquivos.soAlterados', true], ['arquivos.soAlterados', false]]);
  },

  async 'arquivos: em "Só alterados", as pastas abrem e fecham como na árvore normal (←, →, Enter, Espaço e clique), sem mexer nas pastas abertas dela'(abre) {
    const j = await abre([term(1, 'claude')], dadosDe(COM_MUDANCAS));
    const a = aq(j);
    await a.abrirPainel();
    await j.clicar(LINHA('docs')); // na árvore normal, "docs" aberta e "app" fechada
    await j.ate(`!!document.querySelector('${LINHA('docs/Leia-me.md')}')`, 'docs aberta');
    const normal = await arvoreComContagem(j);
    await j.clicar(SO_ALT);
    await j.ate(`!!document.querySelector('${LINHA('app/src/Vendas/uPedido.pas')}')`, 'só alterados');
    const tudo = ['v app ● 1', '  v src ● 1', '    v Vendas ● 1', '      uPedido.pas M', 'v docs ● 2', '  Leia-me.md C', '  Outro.md A', 'novo.txt A'];
    assert.deepEqual(await arvoreComContagem(j), tudo);
    // ← fecha a pasta aberta (o foco fica nela); ← de novo vai à pasta de cima; ← nela a fecha
    await j.focar(LINHA('app/src/Vendas'));
    await j.tecla('Left');
    await j.ate(`document.querySelector('${LINHA('app/src/Vendas')}').ariaExpanded === 'false'`, 'Vendas fechada');
    assert.deepEqual([await arvoreComContagem(j), await a.focado()],
      [['v app ● 1', '  v src ● 1', '    > Vendas ● 1', 'v docs ● 2', '  Leia-me.md C', '  Outro.md A', 'novo.txt A'], 'app/src/Vendas']);
    await j.tecla('Left');
    assert.deepEqual([await a.focado(), await j.js(`document.querySelector('${LINHA('app/src')}').ariaExpanded`)], ['app/src', 'true']);
    await j.tecla('Left');
    await j.ate(`document.querySelector('${LINHA('app/src')}').ariaExpanded === 'false'`, 'src fechada');
    assert.deepEqual(await arvoreComContagem(j), ['v app ● 1', '  > src ● 1', 'v docs ● 2', '  Leia-me.md C', '  Outro.md A', 'novo.txt A']);
    // → abre, e a de dentro volta como a pessoa a deixou (fechada)
    await j.tecla('Right');
    await j.ate(`document.querySelector('${LINHA('app/src')}').ariaExpanded === 'true'`, 'src aberta');
    assert.deepEqual(await arvoreComContagem(j), ['v app ● 1', '  v src ● 1', '    > Vendas ● 1', 'v docs ● 2', '  Leia-me.md C', '  Outro.md A', 'novo.txt A']);
    // Enter e Espaço na pasta abrem e fecham
    await j.tecla('Down'); assert.equal(await a.focado(), 'app/src/Vendas');
    await j.tecla('Enter');
    await j.ate(`!!document.querySelector('${LINHA('app/src/Vendas/uPedido.pas')}')`, 'Enter abriu');
    assert.deepEqual([await arvoreComContagem(j), await a.focado()], [tudo, 'app/src/Vendas']);
    await j.tecla('Space');
    await j.ate(`document.querySelector('${LINHA('app/src/Vendas')}').ariaExpanded === 'false'`, 'Espaço fechou');
    await j.tecla('Space');
    await j.ate(`document.querySelector('${LINHA('app/src/Vendas')}').ariaExpanded === 'true'`, 'Espaço abriu');
    // o clique também
    await j.clicar(LINHA('docs'));
    await j.ate(`document.querySelector('${LINHA('docs')}').ariaExpanded === 'false'`, 'clique fechou');
    assert.deepEqual(await arvoreComContagem(j), ['v app ● 1', '  v src ● 1', '    v Vendas ● 1', '      uPedido.pas M', '> docs ● 2', 'novo.txt A']);
    assert.equal(await a.focado(), 'docs');
    // desligar devolve a árvore normal como estava ("docs" aberta lá); ligar de novo, "docs" continua fechada aqui
    await j.clicar(SO_ALT);
    await j.ate(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed') === 'false' && !!document.querySelector('${LINHA('sobras')}')`, 'desligado');
    assert.deepEqual(await arvoreComContagem(j), normal);
    await j.clicar(SO_ALT);
    await j.ate(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed') === 'true' && !!document.querySelector('${LINHA('app/src/Vendas/uPedido.pas')}')`, 'ligado de novo');
    assert.deepEqual(await arvoreComContagem(j), ['v app ● 1', '  v src ● 1', '    v Vendas ● 1', '      uPedido.pas M', '> docs ● 2', 'novo.txt A']);
  },

  async 'arquivos: "Só alterados" abre pelo teclado (Tab e Enter ou Espaço), lembra a opção e diz quando não há mudança; sem git, o botão some'(abre) {
    const j = await abre([term(1, 'claude')], dadosDe(COM_MUDANCAS));
    const a = aq(j);
    await a.abrirPainel();
    await j.focar(`${PAINEL} .btn-icone`);
    await j.tecla('Shift');
    await j.js(`document.querySelector('${SO_ALT}').focus()`);
    assert.equal(await j.js(`getComputedStyle(document.activeElement).outlineStyle !== 'none' && parseFloat(getComputedStyle(document.activeElement).outlineWidth) >= 2`), true, 'foco à vista');
    await j.tecla('Enter');
    await j.ate(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed') === 'true'`, 'ligado pelo Enter');
    await j.tecla('Space');
    await j.ate(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed') === 'false'`, 'desligado pelo Espaço');
    await j.ate(`!!document.querySelector('${LINHA('sobras')}')`, 'árvore de volta');
    j.fechar();
    // opção lembrada: abre ligado, também sem nada mudado (a árvore diz)
    const limpo = { git: true, escondidas: {}, arquivos: { 'README.md': { texto: 'oi\n' }, 'src/a.pas': { texto: 'a\n' } } };
    const k = await abre([term(1, 'claude')], { ...dadosDe(limpo), config: { 'arquivos.soAlterados': true } });
    await aq(k).abrirPainel().catch(() => {});
    await k.ate(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed') === 'true' && document.querySelector('.aq-painel-nota').textContent === 'Nenhum arquivo mudado.'`, 'ligado e vazio');
    assert.equal(await k.js(`document.querySelectorAll('.aq-item').length`), 0);
    k.fechar();
    // fora de um repositório: o botão some
    const m = await abre([term(2, 'claude', { projetoId: 2 })], { ...base({ projetos: [projeto(2, 'painel-web')], config: { 'arquivos.soAlterados': true } }) });
    await m.clicar(BOTAO);
    await m.ate(`document.querySelectorAll('.aq-item').length > 0`, 'árvore sem git');
    assert.equal(await m.js(`document.querySelector('${SO_ALT}').hidden`), true);
    assert.equal(await m.js(`document.querySelectorAll('.aq-marca, .aq-contagem').length`), 0);
  },

  async 'arquivos: o painel aberto e o "Só alterados" que não foram gravados (o main recusou ou não respondeu) avisam, e na tela valem assim mesmo'(abre) {
    const j = await abre([term(1, 'claude')], dadosDe(COM_MUDANCAS));
    const a = aq(j);
    const PAINEL_NAO = (qual) => `Não foi possível salvar se o painel ${qual} fica aberto ou fechado. Vale só até fechar o app.`;
    const SO_ALT_NAO = 'Não foi possível salvar a opção "Só alterados".';
    const limpar = () => j.js(`document.getElementById('avisos').replaceChildren()`);
    const erros = async (lista) => {
      await j.ate(`document.querySelectorAll('#avisos .aviso-erro').length >= ${lista.length}`, `aviso: ${lista[0]}`);
      await esperar(200);
      assert.deepEqual(await j.avisos(), lista);
      await limpar();
    };
    for (const falha of ['salvar', 'salvarRejeita']) {
      await j.falhar(falha);
      await j.clicar(BOTAO); // abre
      await erros([PAINEL_NAO('Arquivos')]);
      assert.equal(await a.painelAberto(), true);
      await j.ate(`document.querySelectorAll('.aq-item').length > 0`, 'árvore');
      await j.clicar(SO_ALT); // liga
      await erros([SO_ALT_NAO]);
      assert.equal(await j.js(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed')`), 'true');
      await j.clicar(SO_ALT);
      await erros([SO_ALT_NAO]);
      await j.clicar(BOTAO);
      await erros([PAINEL_NAO('Arquivos')]);
      await j.falhar(falha, false);
    }
    // gravou: nenhum aviso
    await j.clicar(BOTAO);
    await j.clicar(SO_ALT);
    await esperar(300);
    assert.deepEqual([await j.avisos(), (await salvos(j)).at(-1)], [[], ['arquivos.soAlterados', true]]);
  },

  async 'arquivos: a busca que não olhou tudo, com resultados, diz que parou; "os primeiros" só quando foi a quantidade'(abre) {
    const j = await abre([term(1, 'claude')], dadosDe(COM_MUDANCAS));
    await aq(j).abrirPainel();
    const procurar = async (termo) => {
      await j.js(`(() => { const e = document.querySelector('.aq-filtro input'); e.value = '${termo}'; e.dispatchEvent(new Event('input')); })()`);
      await esperar(500); // a espera do filtro, e a resposta
    };
    for (const [motivo, termo, texto] of [
      ['pasta', 'u', 'Mostrando 4 resultados. A procura parou antes de olhar todas as pastas.'],
      ['pasta', 'novo', 'Mostrando 1 resultado. A procura parou antes de olhar todas as pastas.'],
      ['limite', 'u', 'Mostrando os primeiros 4 resultados.'],
      ['pasta', 'zzz', 'A procura parou antes de olhar todas as pastas e não achou “zzz” até ali.'],
    ]) {
      await j.js(`window.falso.pararFiltro('${motivo}')`);
      await procurar(termo);
      assert.equal(await j.js(`document.querySelector('.aq-painel-nota').textContent`), texto);
    }
  },

  async 'arquivos: "Só alterados" com o git que demorou demais diz isso, e não "Nenhum arquivo mudado."'(abre) {
    const j = await abre([term(1, 'claude')], dadosDe({ ...COM_MUDANCAS, gitEstado: 'demorou' }));
    await aq(j).abrirPainel();
    const nota = () => j.js(`document.querySelector('.aq-painel-nota').textContent`);
    const DEMOROU = 'O git demorou para responder. Tente de novo daqui a pouco.';
    await j.clicar(SO_ALT);
    await j.ate(`!['', 'Carregando…'].includes(document.querySelector('.aq-painel-nota').textContent)`, 'a nota');
    assert.deepEqual([await nota(), await j.js(`document.querySelectorAll('.aq-item').length`)], [DEMOROU, 0]);
    // com um nome no filtro, idem: não se sabe o que mudou
    await j.focar('.aq-filtro input');
    await digitar(j, 'leia');
    await esperar(500);
    assert.equal(await nota(), DEMOROU);
  },

  async 'arquivos: botão direito e Shift+F10 numa pasta ou arquivo abrem "Abrir no Explorador de Arquivos", na árvore e em "Só alterados"; Esc devolve o foco à linha'(abre) {
    const j = await abre([term(1, 'claude')], dadosDe(COM_MUDANCAS));
    const a = aq(j);
    const ITEM = '.menu:popover-open .menu-item';
    const pedidos = async () => (await j.pedidos()).abrirNoExplorador;
    await a.abrirPainel();
    // pasta, pelo mouse
    await j.clicar(LINHA('docs'), 'right');
    assert.deepEqual([await j.menu(), await j.foco()], [['Abrir no Explorador de Arquivos'], 'Abrir no Explorador de Arquivos']);
    assert.equal(await j.js(`document.querySelector('.menu:popover-open .menu-texto').textContent`), 'docs');
    assert.equal(await j.js(`document.querySelector('${LINHA('docs')}').ariaExpanded`), 'false', 'o botão direito não abre nem fecha a pasta');
    await j.clicar(ITEM);
    assert.deepEqual([await pedidos(), await j.menu()], [[[1, 'docs']], null]);
    // arquivo, pelo teclado, e Esc devolve o foco à linha sem mexer na navegação da árvore
    await j.focar(LINHA('novo.txt')); await j.tecla('F10', ['shift']);
    assert.deepEqual([await j.menu(), await j.foco()], [['Abrir no Explorador de Arquivos'], 'Abrir no Explorador de Arquivos']);
    await j.tecla('Escape');
    assert.deepEqual([await j.menu(), await a.focado()], [null, 'novo.txt']);
    await j.tecla('Up');
    assert.equal(await a.focado(), 'sobras', 'as setas seguem andando pela árvore');
    await j.js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }))`); // a tecla de menu
    await j.assentar();
    assert.deepEqual([await j.menu(), await j.js(`document.querySelector('.menu:popover-open .menu-texto').textContent`)], [['Abrir no Explorador de Arquivos'], 'sobras']);
    await j.tecla('Enter');
    assert.deepEqual(await pedidos(), [[1, 'docs'], [1, 'sobras']]);
    // "Só alterados": a pasta do meio do caminho e o arquivo
    await j.clicar(SO_ALT);
    await j.ate(`!!document.querySelector('${LINHA('app/src/Vendas/uPedido.pas')}')`, 'só alterados');
    await j.clicar(LINHA('app/src'), 'right');
    await j.clicar(ITEM);
    await j.focar(LINHA('app/src/Vendas/uPedido.pas')); await j.tecla('F10', ['shift']); await j.tecla('Enter');
    assert.deepEqual(await pedidos(), [[1, 'docs'], [1, 'sobras'], [1, 'app/src'], [1, 'app/src/Vendas/uPedido.pas']]);
    await j.focar(LINHA('docs')); await j.tecla('F10', ['shift']); await j.tecla('Escape');
    assert.deepEqual([await j.menu(), await a.focado()], [null, 'docs']);
  },

  async 'arquivos: a busca acha pastas (primeiro, com ícone e "pasta" para o leitor); clicar numa pasta limpa a busca e a mostra aberta, com foco e à vista'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const a = aq(j);
    await a.abrirPainel();
    await j.focar('.aq-filtro input');
    await digitar(j, 'VENDAS');
    await j.ate(`document.querySelectorAll('.aq-item').length === 2`, 'resultado');
    assert.deepEqual(await a.arvore(), ['> Vendas (src)', 'erp-vendas.dpr']);
    assert.deepEqual(await j.js(`(() => { const l = document.querySelector('${LINHA('src/Vendas')}');
      return [l.classList.contains('aq-item-pasta'), !!l.querySelector('svg'), l.querySelector('.so-leitor').textContent, l.getAttribute('aria-level')]; })()`),
    [true, true, ', pasta', '1'], 'o ícone de pasta da árvore e o aviso ao leitor de tela');
    assert.equal(await j.js(`!!document.querySelector('${LINHA('erp-vendas.dpr')} .so-leitor')`), false, 'arquivo sem o aviso');
    await j.clicar(LINHA('src/Vendas'));
    await j.ate(`!!document.querySelector('${LINHA('src/Vendas/uPedido.pas')}')`, 'pasta aberta na árvore');
    await j.assentar();
    assert.equal(await j.js(`document.querySelector('.aq-filtro input').value`), '', 'a busca foi limpa');
    assert.deepEqual(await a.arvore(), ['> dados', '> docs', '> scripts', 'v src', '  > Banco', '  v Vendas', '    uCliente.pas', '    uPedido.dfm',
      '    uPedido.pas M', 'erp-vendas.dpr', 'logo.png', 'README.md'], 'a pasta e a de cima abertas, as outras como estavam');
    assert.equal(await a.focado(), 'src/Vendas');
    assert.equal(await j.js(`(() => { const r = document.querySelector('.aq-arvore-rolagem').getBoundingClientRect(), i = document.querySelector('${LINHA('src/Vendas')}').getBoundingClientRect();
      return i.top >= r.top && i.bottom <= r.bottom; })()`), true, 'à vista');
    // Enter com uma única pasta como resultado: o mesmo
    await j.focar('.aq-filtro input');
    await digitar(j, 'banco');
    await j.tecla('Enter');
    await j.ate(`!!document.querySelector('${LINHA('src/Banco/uConexao.pas')}')`, 'Banco aberta');
    await j.assentar();
    assert.equal(await j.js(`document.querySelector('.aq-filtro input').value`), '');
    assert.equal(await a.focado(), 'src/Banco');
    assert.equal(await j.js(`document.querySelector('${LINHA('src/Banco')}').ariaExpanded`), 'true');
    assert.equal(await j.js(`document.querySelector('${LINHA('src/Vendas')}').ariaExpanded`), 'true', 'a que já estava aberta continua');
    assert.deepEqual(await j.js(`document.querySelectorAll('${VISTA}').length`), 0, 'nenhum arquivo foi aberto');
    // Enter numa pasta da lista (com mais de um resultado) também revela
    await j.focar('.aq-filtro input');
    await digitar(j, 'vendas');
    await j.ate(`document.querySelectorAll('.aq-item').length === 2`, 'resultado de novo');
    await j.tecla('Down'); await j.tecla('Enter');
    await j.ate(`document.querySelectorAll('.aq-item').length > 2`, 'busca limpa pelo Enter');
    assert.equal(await a.focado(), 'src/Vendas');
  },

  // Achado da revisão final: o primeiro clique revela a pasta e redesenha a árvore na hora; o segundo clique do duplo caía na
  // linha que ficou embaixo do mouse, e se era um ARQUIVO o dblclick o abria fixo, em edição.
  async 'arquivos: clique duplo numa pasta achada não abre o arquivo que fica embaixo do mouse depois que a árvore se redesenha'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const a = aq(j);
    await a.abrirPainel();
    await j.focar('.aq-filtro input');
    await digitar(j, 'VENDAS');
    await j.ate(`document.querySelectorAll('.aq-item').length === 2`, 'resultado');
    const lerAntes = (await j.pedidos()).ler.length;
    // os três eventos de um clique duplo, na mesma hora: o 1º na pasta achada, o 2º e o dblclick na linha de ARQUIVO que a árvore nova pôs ali
    const evento = await j.js(`(() => {
      const ev = (tipo, detail) => new MouseEvent(tipo, { bubbles: true, cancelable: true, detail });
      document.querySelector('${LINHA('src/Vendas')}').dispatchEvent(ev('click', 1));
      const arq = document.querySelector('${LINHA('erp-vendas.dpr')}');
      if (!arq) return 'a árvore não tinha o arquivo';
      arq.dispatchEvent(ev('click', 2));
      arq.dispatchEvent(ev('dblclick', 2));
      return 'ok';
    })()`);
    assert.equal(evento, 'ok');
    await j.ate(`!!document.querySelector('${LINHA('src/Vendas/uPedido.pas')}')`, 'pasta aberta na árvore');
    await j.assentar();
    assert.deepEqual([await j.js(`document.querySelectorAll('${VISTA}').length`), (await j.pedidos()).ler.length - lerAntes, (await a.abasArquivo()).length],
      [0, 0, 0], 'nenhum arquivo foi lido nem aberto');
    assert.equal(await j.js(`document.querySelector('${LINHA('src/Vendas')}').ariaExpanded`), 'true', 'a pasta ficou revelada');
  },

  async 'arquivos: "Só alterados" também acha a pasta do caminho mudado e a mostra aberta ao clicar'(abre) {
    const j = await abre([term(1, 'claude')], dadosDe(COM_MUDANCAS));
    const a = aq(j);
    await a.abrirPainel();
    await j.clicar(SO_ALT);
    await j.ate(`!!document.querySelector('${LINHA('app/src/Vendas/uPedido.pas')}')`, 'só alterados');
    await j.clicar(LINHA('app/src/Vendas')); // a pessoa a fechou
    await j.ate(`document.querySelector('${LINHA('app/src/Vendas')}').ariaExpanded === 'false'`, 'fechada');
    await j.focar('.aq-filtro input');
    await digitar(j, 'VENDAS');
    await j.ate(`document.querySelectorAll('.aq-item').length === 3`, 'pasta achada');
    assert.deepEqual(await a.arvore(), ['v app', '  v src', '    > Vendas'], 'a pasta achada, fechada como a pessoa a deixou, com o caminho até ela');
    await j.clicar(LINHA('app/src/Vendas'));
    await j.ate(`!!document.querySelector('${LINHA('app/src/Vendas/uPedido.pas')}')`, 'Vendas aberta em só alterados');
    await j.assentar();
    assert.equal(await j.js(`document.querySelector('.aq-filtro input').value`), '');
    assert.equal(await a.focado(), 'app/src/Vendas');
    assert.equal(await j.js(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed')`), 'true', 'continua em só alterados');
    assert.equal(await j.js(`document.querySelector('${LINHA('sobras')}')`), null);
  },

  async 'arquivos: se o Windows não abre o Explorador, o aviso de erro aparece com o texto devolvido (pasta e arquivo da árvore)'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const a = aq(j);
    await a.abrirPainel();
    await j.falhar('abrirNoExplorador');
    for (const c of ['docs', 'logo.png']) {
      await j.clicar(LINHA(c), 'right');
      await j.clicar('.menu:popover-open .menu-item');
    }
    await j.ate(`document.querySelectorAll('.aviso').length > 0`, 'o aviso');
    assert.deepEqual([await j.avisos(), (await j.pedidos()).abrirNoExplorador], [['Falhou.', 'Falhou.'], [[1, 'docs'], [1, 'logo.png']]]);
  },

  async 'arquivos: botão direito numa pasta ou arquivo da lista de resultados da busca mostra "Abrir no Explorador de Arquivos"'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const a = aq(j);
    const ITEM = '.menu:popover-open .menu-item';
    await a.abrirPainel();
    await j.focar('.aq-filtro input');
    await digitar(j, 'vendas');
    await j.ate(`document.querySelectorAll('.aq-item').length === 2`, 'resultado');
    await j.clicar(LINHA('src/Vendas'), 'right');
    assert.deepEqual(await j.menu(), ['Abrir no Explorador de Arquivos']);
    assert.equal(await j.js(`document.querySelector('.menu:popover-open .menu-texto').textContent`), 'src/Vendas');
    assert.equal(await j.js(`document.querySelector('.aq-filtro input').value`), 'vendas', 'o botão direito não limpa a busca');
    await j.clicar(ITEM);
    await j.clicar(LINHA('erp-vendas.dpr'), 'right');
    await j.clicar(ITEM);
    assert.deepEqual((await j.pedidos()).abrirNoExplorador, [[1, 'src/Vendas'], [1, 'erp-vendas.dpr']]);
  },

  async 'arquivos: textos de 12px ou mais, alvos de 32px, foco à vista e contraste AA nos 13 temas (pastas coloridas, "Só alterados", linha em foco)'(abre) {
    for (const tema of TEMAS) {
      const j = await abre([term(1, 'claude')], { ...dadosDe(COM_MUDANCAS), tema });
      const a = aq(j);
      await a.abrirPainel();
      for (const p of ['app', 'docs']) { await j.clicar(LINHA(p)); await j.ate(`document.querySelector('${LINHA(p)}').ariaExpanded === 'true'`, p); }
      // o fundo da linha com o mouse ou à vista é o mesmo do arquivo aberto: o nome colorido tem de passar também nele
      const sobreRealce = () => j.js(`document.querySelectorAll('.aq-item').forEach((i) => { i.style.background = 'var(--principal)'; })`);
      assert.deepEqual(await ruins(j, `${PAINEL} *`), [], `${tema}: árvore`);
      await sobreRealce();
      assert.deepEqual(await ruins(j, `${PAINEL} *`), [], `${tema}: árvore, linha em destaque`);
      await j.clicar(SO_ALT);
      await j.ate(`document.querySelector('${SO_ALT}').getAttribute('aria-pressed') === 'true' && !!document.querySelector('${LINHA('app/src')}')`, 'só alterados');
      assert.deepEqual(await ruins(j, `${PAINEL} *`), [], `${tema}: só alterados`);
      await sobreRealce();
      assert.deepEqual(await ruins(j, `${PAINEL} *`), [], `${tema}: só alterados, linha em destaque`);
      const pequenos = await j.js(`[...document.querySelectorAll('${PAINEL} button, ${PAINEL} [role="treeitem"]')].filter((e) => e.checkVisibility())
        .map((e) => { const b = e.getBoundingClientRect(); return [e.className, Math.round(b.width), Math.round(b.height)]; }).filter(([, l, h]) => l < 32 || h < 32)`);
      assert.deepEqual(pequenos, [], `${tema}: alvos`);
      await j.tecla('Shift');
      assert.deepEqual(await j.js(`(() => { document.querySelector('${SO_ALT}').focus(); const s = getComputedStyle(document.activeElement);
        return [s.outlineStyle !== 'none', parseFloat(s.outlineWidth) >= 2]; })()`), [true, true], `${tema}: foco`);
      // o estado do botão não é só a cor: o visto aparece ligado e some desligado
      assert.equal(await j.js(`getComputedStyle(document.querySelector('${SO_ALT} .icone')).display !== 'none'`), true, `${tema}: visto do botão ligado`);
      j.fechar();
    }
  },
});

module.exports = cenarios;
