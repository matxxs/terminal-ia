// A quebra é conferida no xterm de verdade (o headless): o que conta é o que fica na tela.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import xterm from '@xterm/headless';
import type { IBuffer } from '@xterm/xterm';
import { acharLugar, criarQuebrador, LARGURAS, marcarLugar, quebrarLinha, textoEntre, textoMarcado } from '../src/renderer/componentes/quebra-linha.ts';

type Term = InstanceType<typeof xterm.Terminal>;
const tela = (t: Term): IBuffer => t.buffer.active as unknown as IBuffer;
const mandar = (t: Term, texto: string): Promise<void> => new Promise((ok) => { t.write(texto, ok); });

function novo(cols: number, rows = 10, scrollback = 5000): Term {
  const t = new xterm.Terminal({ cols, rows, scrollback, allowProposedApi: true });
  t.unicode.register(LARGURAS);
  t.unicode.activeVersion = LARGURAS.version;
  return t;
}

/** Como o painel: refaz tudo no começo e quando o quebrador pede. */
async function mostrar(pedacos: string[], cols: number, rows = 10, scrollback = 5000) {
  const t = novo(cols, rows, scrollback);
  const q = criarQuebrador();
  await mandar(t, q.refazer(cols) + pedacos.map((p) => q.escrever(p, rows) ?? q.refazer(cols)).join(''));
  const mudar = async (c: number): Promise<void> => { t.resize(c, rows); await mandar(t, q.refazer(c)); };
  return { t, q, mudar };
}

const fim = (t: Term): number => t.buffer.active.baseY + t.buffer.active.cursorY;
const linhas = (t: Term): string[] =>
  Array.from({ length: fim(t) + 1 }, (_, y) => t.buffer.active.getLine(y)!.translateToString(true).trimEnd());
/** Letra, cor, negrito e continuação de cada célula escrita. */
const celulas = (t: Term): string => JSON.stringify(Array.from({ length: fim(t) + 1 }, (_, y) => {
  const l = t.buffer.active.getLine(y)!;
  return [l.isWrapped, Array.from({ length: t.cols }, (_c, x) => {
    const c = l.getCell(x)!;
    return [c.getChars().trim(), c.getChars().trim() ? c.getFgColor() : 0, c.getChars().trim() ? c.isBold() : 0];
  })];
}));
const copiarTudo = (t: Term): string => textoEntre(tela(t), { x: 0, y: 0 }, { x: t.cols, y: fim(t) }, t.cols);

const FRASE = 'O teste cobre o erro de senha e a função que abre a sessão.';

test('quebra entre palavras, sem cortar nenhuma', async () => {
  const { t } = await mostrar([FRASE], 20);
  assert.deepEqual(linhas(t), ['O teste cobre o', 'erro de senha e a', 'função que abre a', 'sessão.']);
});

test('só parte a palavra ou o caminho que não cabe numa linha inteira', async () => {
  const { t } = await mostrar(['Li src/main/autenticacao/sessao.ts agora'], 12);
  assert.deepEqual(linhas(t), ['Li', 'src/main/aut', 'enticacao/se', 'ssao.ts', 'agora']);
});

test('a altura informada é a que o xterm usa, em qualquer largura', async () => {
  const textos = [FRASE, `\x1b[90m  Resultado: ${FRASE}\x1b[39m`, '漢字かな交じり文 と 🚀🚀🚀 ⚠️ 👩‍💻 fim', 'a'.repeat(95), `\t${FRASE}`, ' '.repeat(30) + FRASE, '', '   '];
  const larguras = Array.from({ length: 53 }, (_, i) => i + 8);
  await Promise.all(textos.flatMap((texto) => larguras.map(async (cols) => {
    const t = novo(cols, 60);
    const r = quebrarLinha(texto, cols);
    await mandar(t, r.saida);
    assert.equal(t.buffer.active.cursorY + 1, r.linhas, `${JSON.stringify(texto)} em ${cols}`);
    for (let y = 1; y < r.linhas; y++) assert.equal(t.buffer.active.getLine(y)!.isWrapped, true);
  })));
});

test('as continuações de um resultado recuado mantêm o recuo, também com a cor antes dele', async () => {
  const { t } = await mostrar([`\x1b[90m  Resultado: ${FRASE}\x1b[39m\r\n`], 24);
  assert.deepEqual(linhas(t), ['  Resultado: O teste', '  cobre o erro de senha', '  e a função que abre a', '  sessão.', '']);
  // Recuo que tomaria mais da metade da linha: as continuações começam na margem, sem linha em branco antes.
  const largo = await mostrar([`${' '.repeat(16)}palavra comprida`], 20);
  assert.deepEqual(linhas(largo.t), ['palavra comprida']);
});

test('letras largas e emoji contam as colunas que ocupam', async () => {
  const largura = async (s: string): Promise<number> => { const t = novo(40); await mandar(t, s); return t.buffer.active.cursorX; };
  for (const [s, n] of [['ação', 4], ['é', 1], ['漢字', 4], ['🚀', 2], ['✅', 2], ['⚠️', 2], ['👍🏽', 2], ['👩‍💻', 2], ['한글', 4], ['…', 1], ['→', 1]] as const) {
    assert.equal(await largura(s), n, s);
  }
  const { t } = await mostrar(['aa 🚀🚀 bb ✅ cc'], 8);
  assert.deepEqual(linhas(t), ['aa 🚀🚀', 'bb ✅', 'cc']);
});

test('caracteres invisíveis depois de um espaço não mudam a quebra', async () => {
  const certo = celulas((await mostrar([FRASE], 20)).t);
  for (const c of ['\u200b', '\u2060', '\ufeff']) {
    assert.ok(celulas((await mostrar([c + FRASE.replaceAll(' ', ` ${c}`)], 20)).t) === certo, `U+${c.charCodeAt(0).toString(16)}`);
  }
});

test('a cor segue a palavra na quebra e nunca passa para a linha de baixo', async () => {
  const { t } = await mostrar(['\x1b[31mvermelho sem fim\r\nnormal\r\n', '\x1b[1mnegrito', ' aberto\r\nfim'], 12);
  assert.deepEqual(linhas(t), ['vermelho', 'sem fim', 'normal', 'negrito', 'aberto', 'fim']);
  const cor = (y: number): unknown[] => { const c = t.buffer.active.getLine(y)!.getCell(0)!; return [c.isFgPalette(), c.isBold() !== 0]; };
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(cor), [[true, false], [true, false], [false, false], [false, true], [false, true], [false, false]]);
});

test('em pedaços, cortado em qualquer ponto, fica igual ao texto de uma vez', async () => {
  const texto = `\x1b[1mTarefa\x1b[22m\r\n${FRASE}\r\n\r\n\x1b[36mFerramenta Read\x1b[39m: src/main/autenticacao/sessao.ts\r\n\x1b[90m  Resultado: 漢字 🚀 👩‍💻 ⚠️ ${FRASE}\x1b[39m\r\nfim sem quebra de linha no final`;
  for (const rows of [3, 30]) { // com 3, a linha aberta fica mais alta que a tela
    const inteiro = celulas((await mostrar([texto], 18, rows)).t);
    await Promise.all(Array.from({ length: texto.length - 1 }, async (_, i) => {
      const { t } = await mostrar([texto.slice(0, i + 1), texto.slice(i + 1)], 18, rows);
      assert.ok(celulas(t) === inteiro, `cortado em ${i + 1}, ${rows} linhas`);
    }));
    assert.ok(celulas((await mostrar(texto.split(''), 18, rows)).t) === inteiro, 'uma letra por vez');
  }
});

test('ao mudar a largura, o que já estava na tela fica como se tivesse chegado nela', async () => {
  const texto = `${FRASE}\r\n  Resultado: ${FRASE}\r\n${FRASE}`;
  const { t, q, mudar } = await mostrar([texto], 40);
  for (const cols of [17, 60, 23]) {
    await mudar(cols);
    assert.equal(celulas(t), celulas((await mostrar([texto], cols)).t), String(cols));
  }
  await mandar(t, q.escrever(' E mais.', 10)!);
  assert.equal(celulas(t), celulas((await mostrar([`${texto} E mais.`], 23)).t));
});

test('só cores chegam ao xterm: perguntas, links, títulos e movimentos do cursor saem', () => {
  const r = quebrarLinha('\x1b]8;;https://exemplo.com\x07clique\x1b]8;;\x1b\\ \x1b[6n\x1b[2J\x1b[?1$p\x1b]0;t\x07\x9b5n\x1bcaqui\x07 \x1b[31mok', 40);
  assert.equal(r.saida, 'clique 5ncaqui \x1b[31mok');
});

test('o lugar de quem rolou vale em outra largura, também depois de o xterm descartar o começo', async () => {
  const textos = Array.from({ length: 60 }, (_, i) => `marca${i} ${FRASE}`);
  for (const scrollback of [5000, 60]) {
    const { t, mudar } = await mostrar([textos.join('\r\n')], 40, 10, scrollback);
    const y = linhas(t).findIndex((l) => l.startsWith('marca45'));
    const inicio = marcarLugar(tela(t), y);
    const meio = marcarLugar(tela(t), y + 1);
    const comeco = linhas(t)[y + 1]!.slice(0, 8);
    assert.equal(comeco, 'a função');
    for (const cols of [25, 70, 40]) {
      await mudar(cols);
      assert.match(linhas(t)[acharLugar(tela(t), inicio)]!, /^marca45 /);
      const achada = acharLugar(tela(t), meio);
      assert.ok(linhas(t)[achada]!.includes(comeco), `${cols}: "${linhas(t)[achada]}" deveria ter "${comeco}"`);
    }
  }
});

test('copiar devolve o texto sem as quebras, os recuos e as sobras da tela', async () => {
  const texto = `${FRASE}\r\n\r\n  Resultado: ${FRASE}\r\nsrc/main/autenticacao/sessao.ts depois\r\n漢字かな交じり文漢字かな交じり文 🚀\r\nfim`;
  await Promise.all(Array.from({ length: 59 }, async (_, i) => {
    assert.equal(copiarTudo((await mostrar([texto], i + 12)).t), texto, `em ${i + 12} colunas`);
  }));
});

test('copiar um trecho começa e acaba nas letras marcadas', async () => {
  const { t } = await mostrar([`  ${FRASE}`], 20); // '  O teste cobre o' / '  erro de senha e a' / …
  assert.equal(textoEntre(tela(t), { x: 4, y: 0 }, { x: 6, y: 1 }, 20), 'teste cobre o erro');
  assert.equal(textoEntre(tela(t), { x: 7, y: 1 }, { x: 15, y: 1 }, 20), 'de senha');
  assert.equal(textoEntre(tela(t), { x: 7, y: 1 }, { x: 8, y: 2 }, 20), 'de senha e a função');
});

test('a seleção comum é copiada sem as quebras da tela; a retangular, como o xterm a vê', async () => {
  const { t } = await mostrar([FRASE], 20);
  const linha = (y: number, de: number, ate: number): string => t.buffer.active.getLine(y)!.translateToString(true, de, ate);
  const copiar = (selecao: string, start: { x: number; y: number }, end: { x: number; y: number }): string =>
    textoMarcado({ cols: 20, buffer: { active: tela(t) }, getSelection: () => selecao, getSelectionPosition: () => ({ start, end }) });
  assert.equal(copiar(linha(0, 2, 20) + linha(1, 0, 4), { x: 2, y: 0 }, { x: 4, y: 1 }), 'teste cobre o erro');
  const retangulo = `${linha(0, 2, 7)}\r\n${linha(1, 2, 7)}`;
  assert.equal(copiar(retangulo, { x: 2, y: 0 }, { x: 7, y: 1 }), retangulo);
  assert.equal(textoMarcado({ cols: 20, buffer: { active: tela(t) }, getSelection: () => '', getSelectionPosition: () => undefined }), '');
});

test('um texto muito longo não cresce sem fim: sobra o final, a partir de uma linha inteira', () => {
  const q = criarQuebrador();
  for (let i = 0; i < 12_000; i++) q.escrever(`linha ${i} ${'x'.repeat(30)}\r\n`, 10);
  const linhasDoTexto = q.refazer(80).split('\r\n');
  assert.ok(linhasDoTexto.length > 4000 && linhasDoTexto.length < 11_000, String(linhasDoTexto.length));
  assert.ok(/linha \d+ x{30}\x1b\[0m$/.test(linhasDoTexto[0]!), linhasDoTexto[0]);
  assert.ok(linhasDoTexto.at(-2)!.startsWith('linha 11999 '));
});
