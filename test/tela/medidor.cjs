// Testes do medidor de consumo de cada pasta no menu e da linha "Computador". Quem roda é janela.cjs.
// Com TELA_FOTOS apontando para uma pasta, grava também as fotos para olhar (Grafite e Claro, detalhe, recolhido, 884x561 e
// Configurações).
const assert = require('node:assert/strict');
const { aba, escrever, esperar, projeto, term, X } = require('./apoio.cjs');

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const PROJETOS = [projeto(1, 'aurora-studio'), projeto(2, 'api-pedidos'), projeto(3, 'site-novo'), projeto(4, 'relatorios')];
const TERMINAIS = [
  term(1, 'claude', { nome: 'Login' }), term(2, 'codex'), term(3, 'comum'), term(4, 'claude'),
  term(5, 'claude', { projetoId: 2 }),
  term(6, 'codex', { projetoId: 4 }), term(7, 'comum', { projetoId: 4 }),
];
const LIGADA = { 'cpu.mostrar': true };
// aurora-studio: 62% (alto) e 3,4 GB; api-pedidos: 8% e 620 MB; relatorios: 37% (atenção) e 8,3 GB (alta, mais da metade de 16 GB).
const MEDIDA = {
  porTerminal: { t1: 48.2, t2: 10.4, t3: 0.8, t4: 2.6, t5: 7.6, t6: 31.2, t7: 6.1 },
  ramPorTerminal: { t1: 2.1 * GB, t2: 0.9 * GB, t3: 40 * MB, t4: 0.36 * GB, t5: 620 * MB, t6: 6.2 * GB, t7: 2.1 * GB },
  projetoPorTerminal: { t1: 1, t2: 1, t3: 1, t4: 1, t5: 2, t6: 4, t7: 4 },
  computador: { cpu: 71.3, ramUsada: 13.44 * GB, ramTotal: 16 * GB },
};
const comCpu = (v) => ({ ...MEDIDA, porTerminal: Object.fromEntries(Object.keys(MEDIDA.porTerminal).map((id) => [id, v])) });
const TEMAS = ['grafite', 'claro', 'dracula', 'nord', 'tokyo-night', 'catppuccin-mocha', 'one-dark', 'gruvbox-dark', 'solarized-dark',
  'solarized-light', 'github-light', 'catppuccin-latte'];
const LINHA = (id) => `[data-foco="projeto-${id}"]`;

/** Cada linha de pasta como aparece. */
const linhas = (j) => j.js(`[...document.querySelectorAll('.nav-projeto')].map((b) => {
  const m = b.querySelector(':scope > .medidor'), r = b.querySelector(':scope > .nav-ram');
  return { nome: b.querySelector('.nav-rotulo').textContent, consumo: b.hasAttribute('data-consumo'),
    numero: m ? m.querySelector(':scope > .medidor-num').textContent : null, cheio: m ? getComputedStyle(m).getPropertyValue('--cheio').trim() : null,
    nivel: m?.dataset.nivel ?? null, ram: r?.textContent ?? null, nivelRam: r?.dataset.nivel ?? null, icone: r?.querySelector('.icone') ? 1 : 0,
    altura: b.getBoundingClientRect().height };
})`);
/** Quanto do medidor está cheio, medido pelo que está na tela: de baixo para cima, o que o clique acha (o recorte vale para ele). */
const cheioNaTela = (j, id) => j.js(`(() => {
  const m = document.querySelector('${LINHA(id)} .medidor'), b = m.getBoundingClientRect();
  let cheio = 0, total = 0;
  for (let y = Math.ceil(b.top) + 1; y < Math.floor(b.bottom) - 1; y++) { total++; if (document.elementFromPoint(b.left + 2.5, y + 0.5)?.closest('.medidor-cheio')) cheio++; }
  return cheio / total;
})()`);
/** Texto que não cabe no lugar dele. */
const cortados = (j) => j.js(`[...document.querySelectorAll('.medidor-num, .nav-ram, .nav-computador-texto > *')].filter((e) => e.getClientRects().length > 0 && !e.closest('.lateral-recolhida .nav-computador') // recolhida, ela é só do leitor de tela
  && (e.scrollWidth > e.clientWidth + 0.5 || e.scrollHeight > e.clientHeight + 0.5 || e.getBoundingClientRect().right > e.closest('#lateral').getBoundingClientRect().right
    || (e.matches('.medidor-num') && e.getBoundingClientRect().width > e.closest('.medidor').clientWidth - 2)))
  .map((e) => [e.textContent, e.scrollWidth, e.clientWidth, e.scrollHeight, e.clientHeight].join(' '))`);
const computador = (j) => j.js(`(() => { const e = document.querySelector('.nav-computador'); return e.hidden ? null : [...e.querySelectorAll('.nav-computador-texto > *')].map((s) => s.textContent).join(': '); })()`);
/** Com o medidor, a lista fica mais alta: Configurações pode estar abaixo da dobra. */
const irConfiguracoes = async (j) => {
  await j.js(`document.querySelector('[data-foco="nav-configuracoes"]').scrollIntoView({ block: 'nearest' })`);
  await j.clicar('[data-foco="nav-configuracoes"]');
  await j.ate(`!!document.querySelector('.cf-opcao')`, 'Configurações aberta');
};

// Contraste medido na página, pelas cores que o navegador calculou: cada texto contra o fundo de verdade atrás dele.
const CONTRASTES = `(() => {
  const rgb = (c) => c.match(/[\\d.]+/g).map(Number);
  const lum = (c) => c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const razao = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const fundo = (e) => { for (let x = e; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c.length < 4 || c[3] > 0) return c; } return [0, 0, 0]; };
  const par = (nome, e, minimo) => [nome, Math.round(razao(rgb(getComputedStyle(e).color), fundo(e)) * 100) / 100, minimo];
  const r = [];
  for (const m of document.querySelectorAll('.medidor')) {
    const linha = m.closest('.nav-projeto').querySelector('.nav-rotulo').textContent;
    r.push(par(linha + ': número na parte vazia', m.querySelector(':scope > .medidor-num'), 4.5));
    r.push(par(linha + ': número na parte cheia (' + m.dataset.nivel + ')', m.querySelector('.medidor-cheio .medidor-num'), 4.5));
    r.push(['divisa entre a parte cheia e a vazia (' + m.dataset.nivel + ')', Math.round(razao(fundo(m.querySelector('.medidor-cheio')), fundo(m)) * 100) / 100, 3]);
  }
  for (const e of document.querySelectorAll('.nav-ram')) r.push(par(e.closest('.nav-projeto').querySelector('.nav-rotulo').textContent + ': RAM', e, 4.5));
  for (const e of document.querySelectorAll('.nav-ram .icone')) r.push(par('sinal da RAM (' + e.closest('.nav-ram').dataset.nivel + ')', e, 3));
  const k = document.querySelector('.nav-computador');
  if (!k.hidden) r.push(par('Computador', k, 4.5));
  return r;
})()`;

module.exports = {
  async 'medidor: três pastas (alto, normal e atenção) e uma sem terminal; número, altura, RAM e Computador, iguais ao rodapé'(abre) {
    const j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA });
    const antes = await linhas(j);
    assert.deepEqual(antes.map((l) => l.consumo), [false, false, false, false], 'antes da primeira medida, o menu de hoje');
    assert.equal(await computador(j), null);
    await j.consumo(MEDIDA);
    await j.assentar();
    const agora = await linhas(j);
    assert.deepEqual(agora.map(({ altura, ...l }) => l), [
      { nome: 'aurora-studio', consumo: true, numero: '62%', cheio: '0.62', nivel: 'alto', ram: 'RAM 3,4 GB', nivelRam: null, icone: 0 },
      { nome: 'api-pedidos', consumo: true, numero: '8%', cheio: '0.08', nivel: 'normal', ram: 'RAM 620 MB', nivelRam: null, icone: 0 },
      { nome: 'site-novo', consumo: false, numero: null, cheio: null, nivel: null, ram: null, nivelRam: null, icone: 0 },
      { nome: 'relatorios', consumo: true, numero: '37%', cheio: '0.37', nivel: 'atencao', ram: 'RAM 8,3 GB', nivelRam: 'alto', icone: 1 },
    ]);
    assert.equal(agora[2].altura, antes[2].altura, 'a pasta sem terminal fica como hoje');
    for (const [id, esperado] of [[1, 0.62], [2, 0.08], [4, 0.37]]) {
      const medido = await cheioNaTela(j, id);
      assert.ok(Math.abs(medido - esperado) < 0.06, `pasta ${id}: cheio na tela ${medido.toFixed(2)}, esperado ${esperado}`);
    }
    assert.equal(await computador(j), 'Computador: CPU 71% · RAM 84%');
    assert.deepEqual(await cortados(j), []);
    // O rodapé da pasta aberta mostra o mesmo número que o medidor dela.
    assert.equal(await j.js(`document.querySelector('.tt-cpu-soma').textContent.replace(/0(?=CPU)|\\u2007/g, '')`), 'CPU 62%');
    // Texto de 12px ou mais, alvo de 32px ou mais.
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.medidor-num, .nav-ram, .nav-computador')].map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((t) => t < 12)`), []);
    assert.ok(agora.every((l) => l.altura >= 32));
    // O leitor de tela ouve a pasta, a CPU com o nível e a RAM; nada disso é lido a cada medida.
    j.pagina.debugger.attach();
    const { nodes } = await j.pagina.debugger.sendCommand('Accessibility.getFullAXTree');
    const nomes = nodes.filter((n) => n.role?.value === 'button').map((n) => n.name?.value ?? '');
    for (const [pasta, texto] of [['aurora-studio', 'CPU 62%, alto. RAM 3,4 GB'], ['api-pedidos', 'CPU 8%, normal. RAM 620 MB'], ['relatorios', 'CPU 37%, atenção. RAM 8,3 GB, alta']]) {
      assert.ok(nomes.some((n) => n.startsWith(pasta) && n.includes(texto)), `${pasta}: ${JSON.stringify(nomes.filter((n) => n.startsWith(pasta)))}`);
    }
    assert.ok(nomes.some((n) => n.startsWith('site-novo') && !n.includes('CPU')));
    assert.equal(await j.js(`document.querySelector('#lateral').querySelector('[aria-live], [role="status"], [role="alert"]')`), null);
    j.pagina.debugger.detach();
    await j.foto('medidor-grafite-1280x800');
    j.janela.setContentSize(884, 561);
    await j.assentar();
    assert.deepEqual(await cortados(j), []);
    await j.foto('medidor-884x561');
    await irConfiguracoes(j);
    await j.foto('medidor-configuracoes');
  },

  async 'medidor: a linha só muda de altura quando a pasta ganha ou perde terminal vivo, e nada redimensiona os terminais'(abre) {
    const j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA });
    const alturas = async () => (await linhas(j)).map((l) => l.altura);
    const lugares = () => j.js(`[...document.querySelectorAll('#lateral nav > *')].map((e) => { const b = e.getBoundingClientRect(); return [b.y, b.height].map(Math.round).join(); }).join(' ')`);
    const inicio = (await j.pedidos()).redimensionar.length;
    await j.consumo(MEDIDA);
    await j.assentar();
    const medindo = [await alturas(), await lugares()];
    for (const v of [0, 100, 9.4, 55.5]) {
      await j.consumo(comCpu(v)); await j.assentar();
      assert.deepEqual([await alturas(), await lugares()], medindo, `${v}%`);
    }
    assert.deepEqual((await linhas(j)).map((l) => l.numero), ['100%', '56%', null, '100%'], 'a soma passa de 100: fica em 100%');
    assert.deepEqual(await cortados(j), [], '100% cabe');
    // Medida sem a RAM e sem o computador: nada inventado, mesma altura.
    await j.consumo({ porTerminal: MEDIDA.porTerminal, projetoPorTerminal: MEDIDA.projetoPorTerminal });
    assert.deepEqual([(await linhas(j)).map((l) => l.ram), await computador(j)], [['RAM medindo…', 'RAM medindo…', null, 'RAM medindo…'], 'Computador: medindo…']);
    assert.deepEqual([await alturas(), await lugares()], medindo);
    // Sem medida nova por 10 s (aqui, 0,2 s): nenhum número velho, e a linha não muda.
    await j.js(`{ const original = window.setTimeout; window.setTimeout = (fn, ms) => original(fn, ms === 10000 ? 200 : ms); } 0`);
    await j.consumo(MEDIDA);
    await esperar(400); await j.assentar();
    assert.deepEqual((await linhas(j)).map((l) => [l.numero, l.cheio, l.nivel, l.ram]),
      [['…', '0', null, 'RAM medindo…'], ['…', '0', null, 'RAM medindo…'], [null, null, null, null], ['…', '0', null, 'RAM medindo…']]);
    assert.equal(await computador(j), 'Computador: medindo…');
    assert.deepEqual([await alturas(), await lugares()], medindo);
    // Janela escondida e de volta: o mesmo.
    await j.consumo(MEDIDA);
    await j.js(`Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden`);
    assert.deepEqual([(await linhas(j)).map((l) => l.numero), await alturas()], [['…', '…', null, '…'], medindo[0]]);
    // O único terminal de api-pedidos termina: a linha volta a ser a de hoje na hora; as outras seguem.
    await j.consumo(MEDIDA);
    const semTerminal = (await linhas(j))[2].altura;
    await j.estado('t5', 'encerrado');
    const depois = await linhas(j);
    assert.deepEqual(depois.map((l) => l.consumo), [true, false, false, true]);
    assert.equal(depois[1].altura, semTerminal);
    assert.equal((await j.pedidos()).redimensionar.length, inicio, 'nenhum terminal foi redimensionado');
  },

  async 'medidor: fechar uma aba tira o terminal da soma da pasta na hora, como no rodapé'(abre) {
    const j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA });
    await j.consumo(MEDIDA);
    await j.ate(`document.querySelector('${LINHA(1)}').title.includes('Login')`, 'nomes no detalhe');
    await j.clicar(aba('t1'));
    await j.assentar();
    await j.clicar(X('t1'));
    assert.equal(await j.modal(), 'Fechar Claude Code - Login?');
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`window.falso.pedidos().fechar.join() === 't1'`, 'aba fechada');
    await j.ate(`document.querySelector('${LINHA(1)} .medidor-num').textContent === '14%'`, 'a soma sem a aba fechada, antes da medida seguinte');
    assert.equal(await j.js(`document.querySelector('.tt-cpu-soma').textContent.replace(/0(?=CPU)|\\u2007/g, '')`), 'CPU 14%');
    assert.doesNotMatch(await j.dica(LINHA(1)), /Login/);
    // A medida seguinte (sem ele) não muda nada; as outras pastas seguem como estavam.
    const { t1: _t1, ...semT1 } = MEDIDA.porTerminal;
    await j.consumo({ ...MEDIDA, porTerminal: semT1 });
    assert.deepEqual((await linhas(j)).map((l) => l.numero), ['14%', '8%', null, '37%']);
  },

  async 'medidor: com a caixinha desligada o menu é o de hoje, e desmarcar volta a ele'(abre) {
    const j = await abre(TERMINAIS, { projetos: PROJETOS });
    const menu = () => j.js(`[[...document.querySelectorAll('.nav-projeto')].map((b) => b.outerHTML),
      [...document.querySelectorAll('#lateral nav > *')].filter((e) => e.getClientRects().length > 0).map((e) => { const b = e.getBoundingClientRect(); return [e.className, b.y, b.height]; })]`);
    const hoje = await menu();
    await j.consumo(MEDIDA);
    assert.deepEqual(await menu(), hoje, 'desligada: a medida que chegasse não muda nada');
    await irConfiguracoes(j);
    const naConfig = await menu();
    await j.clicar('.cf-opcao');
    await j.consumo(MEDIDA);
    assert.deepEqual((await linhas(j)).map((l) => l.numero), ['62%', '8%', null, '37%']);
    await j.clicar('.cf-opcao');
    assert.deepEqual(await menu(), naConfig);
  },

  async 'medidor: o detalhe mostra cada terminal no mouse e no foco; recolhido, o medidor fica no lugar das iniciais e a RAM só no detalhe'(abre) {
    const j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA });
    await j.consumo(MEDIDA);
    const detalhe = ['aurora-studio', 'CPU 62% (alto) · RAM 3,4 GB', 'Claude Code - Login: 48% · 2,1 GB', 'Codex: 10% · 922 MB', 'Terminal: 1% · 40 MB', 'Claude Code: 3% · 369 MB'].join('\n');
    await j.ate(`document.querySelector('${LINHA(1)}').title === ${JSON.stringify(detalhe)}`, 'detalhe com os nomes dos terminais');
    assert.equal(await j.dica(LINHA(4)), ['relatorios', 'CPU 37% (atenção) · RAM 8,3 GB (alta)', 'Codex: 31% · 6,2 GB', 'Terminal: 6% · 2,1 GB'].join('\n'));
    assert.equal(await j.dica(LINHA(3)), '', 'sem terminal vivo, sem dica');
    // Foco pelo teclado: a dica ao lado da barra traz o detalhe, e acompanha a medida nova.
    await j.focar(LINHA(1));
    const dica = () => j.js(`(() => { const d = document.querySelector('.lateral-dica'); return d.hidden ? null : d.textContent; })()`);
    assert.equal(await j.js(`document.activeElement.matches(':focus-visible')`), true);
    assert.equal(await dica(), detalhe);
    await j.foto('medidor-detalhe');
    await j.consumo(comCpu(10));
    assert.match(await dica(), /^aurora-studio\nCPU 40% \(atenção\)/);
    // Já o nome acessível fica o de quando o foco chegou (o leitor de tela não repete a linha a cada medida).
    const leitor = () => j.js(`document.querySelector('${LINHA(1)} .nav-consumo-leitor').textContent`);
    assert.equal(await leitor(), ', CPU 62%, alto. RAM 3,4 GB');
    await j.focar(LINHA(2));
    await j.consumo(comCpu(10));
    assert.equal(await leitor(), ', CPU 40%, atenção. RAM 3,4 GB');
    await j.consumo(MEDIDA);
    // Recolhido.
    await j.clicar('.lateral-alternar');
    await j.assentar();
    const recolhida = await j.js(`[1, 2, 3, 4].map((id) => { const b = document.querySelector('[data-foco="projeto-' + id + '"]'), m = b.querySelector('.medidor');
      const vis = (s) => { const e = b.querySelector(s); return !!e && e.getClientRects().length > 0; };
      // O número de terminais (no canto) não pode cobrir o percentual.
      const n = m?.querySelector(':scope > .medidor-num').getBoundingClientRect(), c = b.querySelector('.contador').getBoundingClientRect();
      const cobre = n ? c.bottom > n.top + 0.5 && c.left < n.right - 0.5 && c.top < n.bottom && c.right > n.left : null;
      return [b.getAttribute('aria-label'), vis('.medidor'), vis('.nav-iniciais'), vis('.nav-ram'), m ? m.querySelector(':scope > .medidor-num').innerText : null, cobre]; })`);
    assert.deepEqual(recolhida, [
      ['aurora-studio, 4 terminais, CPU 62%, alto. RAM 3,4 GB', true, false, false, '62', false],
      ['api-pedidos, 1 terminal, CPU 8%, normal. RAM 620 MB', true, false, false, '8', false],
      ['site-novo, 0 terminais', false, true, false, null, null],
      ['relatorios, 2 terminais, CPU 37%, atenção. RAM 8,3 GB, alta', true, false, false, '37', false],
    ]);
    assert.match(await j.dica(LINHA(1)), /^aurora-studio, 4 terminais\nCPU 62% \(alto\) · RAM 3,4 GB\nClaude Code - Login: 48% · 2,1 GB/);
    assert.deepEqual(await cortados(j), []);
    await j.foto('medidor-recolhido');
    await j.consumo(comCpu(100));
    await j.assentar();
    assert.deepEqual(await cortados(j), [], '100% cabe recolhido');
    assert.ok((await j.caixa(LINHA(1))).altura >= 32);
  },

  async 'medidor: o número sobre a parte cheia e sobre a vazia, a RAM e o Computador têm contraste AA nos 12 temas'(abre) {
    const piores = [];
    let j = null;
    for (const tema of TEMAS) {
      j?.fechar(); // a última, quem roda fecha
      j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA, tema });
      // No Claro, relatorios em atenção na RAM (5,1 GB de 16), para a foto mostrar também esse sinal.
      await j.consumo(tema === 'claro' ? { ...MEDIDA, ramPorTerminal: { ...MEDIDA.ramPorTerminal, t6: 3 * GB } } : MEDIDA);
      await j.mouse(LINHA(4)); // a linha com o mouse em cima tem outro fundo
      await j.assentar();
      const medidas = await j.js(CONTRASTES);
      assert.ok(medidas.length >= 13, JSON.stringify(medidas));
      const ruins = medidas.filter(([, r, minimo]) => !(r >= minimo));
      assert.deepEqual(ruins, [], tema);
      const pior = medidas.reduce((a, b) => (b[1] / b[2] < a[1] / a[2] ? b : a));
      piores.push(`${tema} ${pior[1]} (${pior[0]})`);
      if (tema === 'claro') await j.foto('medidor-claro-1280x800');
    }
    escrever(`       pior contraste por tema: ${piores.join('; ')}`);
  },
};
