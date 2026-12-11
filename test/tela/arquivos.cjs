// Painel Arquivos e aba de leitura de arquivo (src/renderer/arquivos/), com os arquivos do projeto em memória
// (preload-falso.cjs). Nenhum arquivo de verdade é lido aqui: isso está em test/arquivos-servico.test.ts.
const assert = require('node:assert/strict');
const { aba, esperar, projeto, term } = require('./apoio.cjs');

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
    mudancas: () => j.js(`document.querySelector('${VISTA} .aq-alternar:not(.aq-editar)').getAttribute('aria-pressed')`),
    mensagem: () => j.js(`(() => { const m = document.querySelector('${VISTA} .aq-mensagem'); return m.hidden ? null : m.querySelector('p').textContent; })()`),
    notas: () => j.js(`[...document.querySelectorAll('${VISTA} .aq-nota')].map((p) => p.textContent)`),
    async abrirPainel() { await j.clicar(BOTAO); await j.ate(`document.querySelectorAll('.aq-item').length > 0`, 'árvore'); },
    async abrirArquivo(caminho) {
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
      ['M alterado', 'A novo', 'desde o último commit']);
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
    assert.equal(await j.js(`document.querySelector('.aq-painel-nota').textContent`), 'Nenhum arquivo com “acaoxyz” no nome.');
    await j.tecla('Escape');
    await j.ate(`document.querySelectorAll('.aq-item').length === 9`, 'filtro limpo'); // src continua aberta
    assert.equal(await j.js(`document.querySelector('.aq-filtro input').value`), '');
  },

  async 'arquivos: o arquivo abre numa aba ao lado dos terminais; o mesmo arquivo volta à mesma aba; fechar mostra a vizinha'(abre) {
    const j = await abre([term(1, 'claude'), term(2, 'codex')], base());
    const a = aq(j);
    await a.abrirPainel();
    await a.abrirArquivo('src/Vendas/uPedido.pas');
    assert.deepEqual([await j.abas(), await a.abasArquivo()], [['Claude Code', 'Codex', 'uPedido.pas'], ['uPedido.pas, só leitura *']]);
    assert.equal(await j.js(`document.querySelector('${ABA_ARQ}').title`), 'src/Vendas/uPedido.pas (só leitura)');
    assert.equal(await j.js(`document.querySelector('${ABA_ARQ} .icone') !== null && document.querySelector('${ABA_ARQ} + .ab-x').getAttribute('aria-label')`), 'Fechar uPedido.pas');
    assert.deepEqual([await j.vista(), await a.cabecalho()], ['', 'src › Vendas › uPedido.pas'], 'nenhum terminal à vista');
    assert.match(await j.rodape(), /^erp-vendas · .* · 2 terminais · Pascal · Windows-1252 · só leitura · 214 linhas$/);
    assert.equal(await j.js(`document.querySelector('${LINHA('src/Vendas/uPedido.pas')}').getAttribute('aria-current')`), 'true');
    assert.equal(await j.js(`document.querySelector('${VISTA}').getAttribute('aria-labelledby') === document.querySelector('${ABA_ARQ}').id`), true);
    // a aba do terminal volta; clicar no mesmo arquivo vai à aba que já existe
    await j.clicar(aba('t1'));
    assert.deepEqual([await j.vista(), await j.js(`!!document.querySelector('${VISTA}')`)], ['t1', false]);
    assert.doesNotMatch(await j.rodape(), /só leitura/);
    await j.clicar(LINHA('src/Vendas/uPedido.pas'));
    assert.deepEqual(await a.abasArquivo(), ['uPedido.pas, só leitura *']);
    assert.equal((await j.pedidos()).ler.length, 1, 'a aba que já existe não relê o arquivo');
    await j.js(`window.__redesenhos = 0; new MutationObserver((ms) => { window.__redesenhos += ms.length; }).observe(document.querySelector('.aq-arvore'), { childList: true })`);
    await a.abrirArquivo('src/Vendas/uCliente.pas');
    assert.deepEqual(await a.abasArquivo(), ['uPedido.pas, só leitura', 'uCliente.pas, só leitura *']);
    assert.equal(await j.js('window.__redesenhos'), 0, 'abrir um arquivo só troca a marca de "à vista"');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.aq-item[aria-current]')].map((i) => i.dataset.caminho)`), ['src/Vendas/uCliente.pas']);
    // setas na barra passam por terminais e arquivos; Delete fecha a aba de arquivo e a vizinha (à esquerda) aparece
    await j.focar(ABA_ARQ); await j.tecla('Left'); assert.equal(await j.vista(), 't2');
    await j.tecla('Right'); await j.tecla('Right'); assert.deepEqual(await a.abasArquivo(), ['uPedido.pas, só leitura', 'uCliente.pas, só leitura *']);
    await j.tecla('Delete');
    assert.deepEqual([await a.abasArquivo(), await j.foco()], [['uPedido.pas, só leitura *'], 'uPedido.pas, só leitura']);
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

  async 'arquivos: mudanças como no Tortoise (nova, alterada com a anterior acima, apagada), anterior e próxima, desligar'(abre) {
    const j = await abre([term(1, 'claude')], base());
    const a = aq(j);
    await a.abrirPainel();
    await a.abrirArquivo('src/Vendas/uPedido.pas');
    assert.deepEqual([await a.conta(), await a.mudancas()], ['2 trechos desde o último commit', 'true']);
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
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .aq-regua span')].map((s) => s.className)`), ['nova', 'apagada', 'alterada', 'nova']);
    // cores: palavra-chave, comentário e tipo vêm do tema
    assert.deepEqual(await j.js(`['.sx-k', '.sx-c', '.sx-t', '.sx-n', '.sx-s'].map((c) => document.querySelector('${VISTA} ' + c)?.textContent)`),
      ['unit', '// soma os itens, já com o desconto à vista', 'TPedido', '0', "'Pedido sem itens válidos'"]);
    // próxima e anterior, pelos botões e pelo F7
    await j.clicar(`${VISTA} [aria-label="Próxima mudança"]`); assert.equal(await a.atual(), 13);
    await j.clicar(`${VISTA} [aria-label="Próxima mudança"]`); assert.equal(await a.atual(), 26);
    await j.clicar(`${VISTA} [aria-label="Próxima mudança"]`); assert.equal(await a.atual(), 13, 'dá a volta');
    await j.focar(`${VISTA} .aq-texto`);
    await j.tecla('F7'); assert.equal(await a.atual(), 26);
    await j.tecla('F7', ['shift']); assert.equal(await a.atual(), 13);
    assert.ok((await j.js(`[...document.querySelectorAll('#avisos .so-leitor')].map((a) => a.textContent)`)).includes('Trecho 1 de 2: linha nova, linha 14.'));
    // desligado: só o arquivo como está
    await j.clicar(`${VISTA} .aq-alternar:not(.aq-editar)`);
    assert.equal(await a.mudancas(), 'false');
    assert.equal(await j.js(`document.querySelectorAll('${VISTA} .aq-l:is(.nova, .alterada, .apagada)').length`), 0);
    assert.equal(await j.js(`document.querySelectorAll('${VISTA} .aq-l').length`), 214);
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .aq-acoes .btn-icone')].map((b) => b.hidden)`), [true, true]);
    await j.clicar(`${VISTA} .aq-alternar:not(.aq-editar)`);
    assert.equal(await j.js(`document.querySelectorAll('${VISTA} .aq-l.nova').length`), 3);
    // arquivo novo (A): todas as linhas novas
    await a.abrirArquivo('scripts/pedidos.sql');
    assert.deepEqual([await a.conta(), await a.linhas(0, 5)], ['Arquivo novo desde o último commit', [
      '+  1 linha nova: alter table pedidos add desconto_vista number(5,2);',
      "+  2 linha nova: comment on column pedidos.desconto_vista is '%';",
    ]]);
    // sem marca: nem botões de mudança, nem contagem (só "Editar")
    await a.abrirArquivo('src/Vendas/uCliente.pas');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('${VISTA} .aq-acoes > :not([hidden])')].map((e) => e.textContent)`), ['Editar']);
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
    assert.match(await j.rodape(), /SQL · UTF-8 · só leitura · 10\.240 linhas$/);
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
    assert.deepEqual(await a.abasArquivo(), ['uPedido.pas, só leitura *'], 'a aba continua até a pessoa fechar');
    assert.equal(await j.js(`!!document.querySelector('${LINHA('src/Vendas/uPedido.pas')}')`), false);
    assert.doesNotMatch(await j.rodape(), /só leitura/);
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
      [['README.md, só leitura'], ['index.html, só leitura']]);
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

module.exports = cenarios;
