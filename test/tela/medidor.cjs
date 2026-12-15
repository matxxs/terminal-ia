// Testes da faixa de consumo de cada pasta no menu, do "Computador" na barra de baixo e das duas caixas em Configurações. Quem
// roda é janela.cjs. Com TELA_FOTOS apontando para uma pasta, grava também as fotos para olhar (Grafite e Claro, nomes
// compridos, detalhe, recolhido, 884x561, a dica do Computador e Configurações).
const assert = require('node:assert/strict');
const { aba, escrever, esperar, projeto, PROJETO, term, X } = require('./apoio.cjs');

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const PROJETOS = [projeto(1, 'aurora-studio'), projeto(2, 'api-pedidos'), projeto(3, 'site-novo'), projeto(4, 'relatorios')];
const TERMINAIS = [
  term(1, 'claude', { nome: 'Login' }), term(2, 'codex'), term(3, 'comum'), term(4, 'claude'),
  term(5, 'claude', { projetoId: 2 }),
  term(6, 'codex', { projetoId: 4 }), term(7, 'comum', { projetoId: 4 }),
];
/** Quem tinha a caixa de antes marcada começa com as duas marcadas. */
const LIGADA = { 'cpu.mostrar': true };
// aurora-studio: 62% (alto) e 3,4 GB; api-pedidos: 8% e 620 MB; relatorios: 37% (atenção) e 8,3 GB (alto: mais da metade de 16 GB).
const MEDIDA = {
  porTerminal: { t1: 48.2, t2: 10.4, t3: 0.8, t4: 2.6, t5: 7.6, t6: 31.2, t7: 6.1 },
  ramPorTerminal: { t1: 2.1 * GB, t2: 0.9 * GB, t3: 40 * MB, t4: 0.36 * GB, t5: 620 * MB, t6: 6.2 * GB, t7: 2.1 * GB },
  projetoPorTerminal: { t1: 1, t2: 1, t3: 1, t4: 1, t5: 2, t6: 4, t7: 4 },
  computador: { cpu: 71.3, ramUsada: 13.44 * GB, ramTotal: 16 * GB },
};
const comCpu = (v) => ({ ...MEDIDA, porTerminal: Object.fromEntries(Object.keys(MEDIDA.porTerminal).map((id) => [id, v])) });
const TEMAS = ['classico', 'grafite', 'claro', 'dracula', 'nord', 'tokyo-night', 'catppuccin-mocha', 'one-dark', 'gruvbox-dark', 'solarized-dark',
  'solarized-light', 'github-light', 'catppuccin-latte'];
const LINHA = (id) => `[data-foco="projeto-${id}"]`;
const PASTAS = '.cf-opcao:has(#cf-cpu-pastas)';
const BARRA = '.cf-opcao:has(#cf-cpu)';
const ir = (j, tela) => j.clicar(`[data-foco="nav-${tela}"]`);

/** Cada linha de pasta como aparece. */
const linhas = (j) => j.js(`[...document.querySelectorAll('.nav-projeto')].map((b) => {
  const f = b.querySelector(':scope > .faixa'), r = b.getBoundingClientRect();
  return { nome: b.querySelector('.nav-rotulo').textContent, consumo: b.hasAttribute('data-consumo'),
    numero: f ? f.querySelector(':scope > .faixa-num').textContent : null, cheio: f ? getComputedStyle(f).getPropertyValue('--cheio').trim() : null,
    nivel: f?.dataset.nivel ?? null, altura: r.height, xNome: b.querySelector('.nav-rotulo').getBoundingClientRect().left - r.left };
})`);
/** Quanto da faixa está cheio, pelo que está na tela (o que o clique acha no meio dela), e se enche de baixo para cima, sem buraco. */
const cheioNaTela = (j, id) => j.js(`(() => {
  const f = document.querySelector('${LINHA(id)} .faixa'), b = f.getBoundingClientRect();
  const nums = [...f.querySelectorAll('.faixa-num')];
  for (const n of nums) n.style.visibility = 'hidden'; // o número, no apoio dele, fica por cima do meio
  const cheias = [];
  for (let y = Math.ceil(b.top) + 0.5; y < b.bottom - 0.5; y++) cheias.push(!!document.elementFromPoint(b.left + b.width / 2, y)?.closest('.faixa-cheia'));
  for (const n of nums) n.style.visibility = '';
  const n = cheias.filter(Boolean).length;
  return [n / cheias.length, cheias.every((c, i) => c === (i >= cheias.length - n))];
})()`);
/** Número que não cabe na faixa (o texto dele, medido, contra a faixa). */
const cortados = (j) => j.js(`[...document.querySelectorAll('.faixa > .faixa-num')].filter((n) => n.getClientRects().length > 0).flatMap((n) => {
  const f = n.parentElement.getBoundingClientRect(), r = document.createRange();
  r.selectNodeContents(n);
  const t = r.getBoundingClientRect(), a = n.getBoundingClientRect(); // o texto, e o apoio dele (no menu aberto)
  const fora = (x, folga) => x.left < f.left + folga || x.right > f.right - folga || x.top < f.top - 0.01 || x.bottom > f.bottom + 0.01;
  return fora(t, 0.5) || fora(a, -0.01) ? [n.textContent + ' ' + t.width.toFixed(1) + ' (apoio ' + a.width.toFixed(1) + ') em ' + f.width.toFixed(1)] : [];
})`);
/**
 * O número fora do lugar. Menu aberto: uma cópia só, no meio da faixa, num apoio quase opaco e por cima do enchimento (a cor dele
 * não troca no meio dos algarismos). Recolhido: a cópia de dentro da parte cheia exatamente sobre a de fora.
 */
const desalinhados = (j) => j.js(`[...document.querySelectorAll('.faixa')].filter((f) => f.getClientRects().length > 0).flatMap((f) => {
  const caixa = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
  const fora = f.querySelector(':scope > .faixa-num'), dentro = f.querySelector('.faixa-cheia > .faixa-num');
  if (document.getElementById('app').classList.contains('lateral-recolhida')) {
    const a = caixa(fora), b = caixa(dentro);
    return Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width)) < 0.5 ? [] : [f.dataset.numero + ' com as cópias separadas'];
  }
  const r = [], ff = f.getBoundingClientRect(), n = fora.getBoundingClientRect(), t = caixa(fora);
  const meio = (a, b) => Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2) <= 0.5 && Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) <= 0.5;
  if (dentro.getClientRects().length > 0) r.push(f.dataset.numero + ' com duas cópias');
  if (!meio(n, ff)) r.push(f.dataset.numero + ' fora do meio da faixa');
  if (Math.abs((t.left + t.right) / 2 - (n.left + n.right) / 2) > 0.5) r.push(f.dataset.numero + ' fora do meio do apoio');
  const fundo = getComputedStyle(fora).backgroundColor.match(/[0-9.]+/g).map(Number);
  if ((fundo[3] ?? 1) < 0.5) r.push(f.dataset.numero + ' sem apoio');
  const acima = document.elementFromPoint((t.left + t.right) / 2, (t.top + t.bottom) / 2);
  if (!fora.contains(acima)) r.push(f.dataset.numero + ' embaixo de ' + acima?.className);
  return r;
})`);
/** Do número (com o apoio) e da faixa até o nome, e do ícone até o nome nas pastas sem faixa: a faixa não chega mais perto. */
const folgas = (j) => j.js(`(() => {
  const r = { icone: [], faixa: [] };
  for (const b of document.querySelectorAll('.nav-projeto')) {
    const nome = b.querySelector('.nav-rotulo').getBoundingClientRect().left, f = b.querySelector(':scope > .faixa'), i = b.querySelector(':scope > .icone');
    if (f) r.faixa.push(Math.round((nome - Math.max(f.getBoundingClientRect().right, f.querySelector(':scope > .faixa-num').getBoundingClientRect().right)) * 10) / 10);
    else if (i && i.getClientRects().length > 0) r.icone.push(Math.round((nome - i.getBoundingClientRect().right) * 10) / 10);
  }
  return r;
})()`);
const folgaBoa = async (j, quando) => {
  const { icone, faixa } = await folgas(j);
  assert.ok(icone.length > 0 && faixa.length > 0 && Math.min(...faixa) >= Math.min(...icone) - 0.05, `${quando}: da faixa ao nome ${faixa}, do ícone ao nome ${icone}`);
};
/** Linhas do menu uma sobre a outra, ou algo de uma pasta saindo da linha dela; nome em mais de uma linha. */
const sobrepostos = (j) => j.js(`(() => {
  const r = [];
  const itens = [...document.querySelectorAll('#lateral nav > *')].filter((e) => e.getClientRects().length > 0);
  for (let i = 1; i < itens.length; i++) {
    const a = itens[i - 1].getBoundingClientRect(), b = itens[i].getBoundingClientRect();
    if (a.bottom > b.top + 0.5) r.push(itens[i - 1].textContent + ' sobre ' + itens[i].textContent);
  }
  if (!document.getElementById('app').classList.contains('lateral-recolhida')) {
    for (const b of document.querySelectorAll('.nav-projeto')) {
      const c = b.getBoundingClientRect(), nome = b.querySelector('.nav-rotulo');
      for (const e of b.querySelectorAll(':scope > :is(.faixa, .nav-rotulo, .icone, .contador)')) {
        if (e.getClientRects().length === 0) continue;
        const x = e.getBoundingClientRect();
        if (x.top < c.top - 0.5 || x.bottom > c.bottom + 0.5 || x.right > c.right + 0.5) r.push(nome.textContent + ': ' + e.getAttribute('class') + ' fora da linha');
      }
      if (nome.getClientRects().length !== 1 || nome.getBoundingClientRect().height > 20) r.push(nome.textContent + ': nome em mais de uma linha');
    }
  }
  return r;
})()`);
/** O consumo da barra de baixo que aparece (com dois projetos lado a lado, cada lado tem a sua barra, e só a do lado em uso aparece). */
const CPU_A_VISTA = `([...document.querySelectorAll('.tt-cpu')].find((e) => e.checkVisibility({ visibilityProperty: true })) ?? document.querySelector('.tt-cpu'))`;
/** O texto à vista na barra de baixo, sem o 0 oculto que guarda o lugar de um algarismo; null se não há. */
const visto = (j) => j.js(`(() => {
  const raiz = ${CPU_A_VISTA};
  if (!raiz || raiz.hidden) return null;
  const [soma, completa] = raiz.children;
  const v = completa.getBoundingClientRect().top < raiz.getBoundingClientRect().bottom ? completa : soma;
  const b = v.getBoundingClientRect();
  const inteiro = [b.left + 1, b.right - 1].every((x) => document.elementFromPoint(x, b.top + b.height / 2) === v);
  const texto = v.cloneNode(true);
  for (const s of texto.querySelectorAll('.tt-cpu-lugar')) s.remove();
  return (inteiro ? '' : 'CORTADO ') + texto.textContent;
})()`);
const dicaDaBarra = (j) => j.js(`(() => { const d = [...document.querySelectorAll('.tt-cpu-dica')].find((e) => !e.hidden); return d ? d.textContent : null; })()`);
/** A dica do mouse do consumo da barra de baixo que aparece. */
const dicaDoConsumo = (j) => j.js(`${CPU_A_VISTA}.title`);
const dicaDoMenu = (j) => j.js(`(() => { const d = document.querySelector('.lateral-dica'); return d.hidden ? null : d.textContent; })()`);
/** Nomes acessíveis de botões e grupos, pela árvore que o leitor de tela recebe. */
async function nomesAcessiveis(j) {
  j.pagina.debugger.attach();
  try {
    const { nodes } = await j.pagina.debugger.sendCommand('Accessibility.getFullAXTree');
    return nodes.filter((n) => ['button', 'group'].includes(n.role?.value) && !n.ignored).map((n) => [n.role.value, n.name?.value ?? '']);
  } finally { j.pagina.debugger.detach(); }
}
const irConfiguracoes = async (j) => {
  await j.configuracoes('parametros'); // as caixas estão em Parâmetros
  await j.ate(`!!document.querySelector('.cf-opcao')`, 'Configurações aberta');
};
const marcadas = (j) => j.js(`['#cf-cpu-pastas', '#cf-cpu'].map((s) => document.querySelector(s).checked)`);
/** O menu de hoje, para comparar: o HTML de cada pasta e o lugar de cada item. */
const menu = (j) => j.js(`[[...document.querySelectorAll('.nav-projeto')].map((b) => b.outerHTML),
  [...document.querySelectorAll('#lateral nav > *')].filter((e) => e.getClientRects().length > 0).map((e) => { const b = e.getBoundingClientRect(); return [e.className, b.y, b.height]; })]`);
const fecharAba = async (j, id) => {
  await j.clicar(aba(id));
  await j.assentar();
  await j.clicar(X(id));
  await j.clicar('#modal-acoes .btn-primario');
  await j.ate(`window.falso.pedidos().fechar.includes('${id}')`, `aba ${id} fechada`);
};

// Contraste medido na página, pelas cores que o navegador calculou (rgb() ou color(srgb ...), com transparência): cada número
// contra o fundo de verdade atrás dele, as camadas transparentes somadas sobre a primeira opaca.
const CONTRASTES = `(() => {
  const cor = (c) => { const n = c.match(/[\\d.]+(e-?\\d+)?/g).map(Number); return c.startsWith('color(') ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : [n[0], n[1], n[2], n[3] ?? 1]; };
  const lum = (c) => c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const razao = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return Math.round((x + 0.05) / (y + 0.05) * 100) / 100; };
  const fundo = (e) => {
    const camadas = [];
    for (let x = e; x; x = x.parentElement) { const c = cor(getComputedStyle(x).backgroundColor); if (c[3] > 0) { camadas.push(c); if (c[3] >= 1) break; } }
    return camadas.reverse().reduce((b, c) => [0, 1, 2].map((i) => c[i] * c[3] + b[i] * (1 - c[3])).concat(1), [255, 255, 255, 1]);
  };
  const r = [];
  const sobre = (c, base) => [0, 1, 2].map((i) => c[i] * c[3] + base[i] * (1 - c[3])).concat(1);
  for (const f of document.querySelectorAll('.faixa')) {
    const b = f.closest('.nav-projeto'), nome = b.querySelector('.nav-rotulo').textContent;
    const onde = b.matches(':hover') ? 'com o mouse' : b.getAttribute('aria-current') ? 'aberta' : 'parada';
    // O número fica no apoio dele, por cima do trilho ou da parte cheia, conforme a altura do enchimento: valem os dois.
    const num = f.querySelector(':scope > .faixa-num'), c = cor(getComputedStyle(num).color), apoio = cor(getComputedStyle(num).backgroundColor);
    const trilho = fundo(f), cheia = sobre(cor(getComputedStyle(f.querySelector('.faixa-cheia')).backgroundColor), trilho);
    r.push([nome + ' (' + onde + '): número sobre o trilho', razao(c, sobre(apoio, trilho)), 4.5]);
    r.push([nome + ': número sobre a parte cheia (' + f.dataset.nivel + ')', razao(c, sobre(apoio, cheia)), 4.5]);
  }
  const k = document.querySelector('.tt-cpu-completa');
  if (k) r.push(['Computador na barra de baixo', razao(cor(getComputedStyle(k).color), fundo(k)), 4.5]);
  return r;
})()`;

module.exports = {
  async 'faixa: três pastas (alto, normal e atenção) e uma sem terminal; uma linha por pasta, da altura de hoje, nome no mesmo lugar, cheia de baixo para cima'(abre) {
    const j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA });
    const hoje = await linhas(j);
    assert.deepEqual(hoje.map((l) => l.consumo), [false, false, false, false], 'antes da primeira medida, o menu de hoje');
    assert.equal(await visto(j), 'Computador: CPU … · RAM …', 'antes da primeira medida: a forma do Computador, com reticências');
    assert.equal(await j.js(`document.querySelector('.tt-cpu').tabIndex`), 0, 'e já recebe o foco');
    await j.consumo(MEDIDA);
    await j.assentar();
    const agora = await linhas(j);
    assert.deepEqual(agora.map(({ altura, xNome, ...l }) => l), [
      { nome: 'aurora-studio', consumo: true, numero: '62%', cheio: '0.62', nivel: 'alto' },
      { nome: 'api-pedidos', consumo: true, numero: '8%', cheio: '0.08', nivel: 'normal' },
      { nome: 'site-novo', consumo: false, numero: null, cheio: null, nivel: null },
      { nome: 'relatorios', consumo: true, numero: '37%', cheio: '0.37', nivel: 'atencao' },
    ]);
    // A mesma altura de hoje e o nome no mesmo lugar, com e sem faixa: a faixa ocupa o lugar do ícone.
    assert.deepEqual(agora.map((l) => [l.altura, Math.round(l.xNome * 2) / 2]), hoje.map((l) => [l.altura, Math.round(l.xNome * 2) / 2]));
    assert.ok(agora.every((l) => l.altura >= 32));
    // Nada embaixo do nome: sem linha da RAM, sem sinal, sem a linha Computador no menu.
    assert.equal(await j.js(`document.querySelectorAll('#lateral :is(.nav-ram, .nav-computador, .medidor), .nav-projeto[data-consumo] > :not(.faixa, .icone, .nav-rotulo, .contador, .nav-consumo-leitor)').length`), 0);
    for (const [id, esperado] of [[1, 0.62], [2, 0.08], [4, 0.37]]) {
      const [medido, deBaixo] = await cheioNaTela(j, id);
      assert.ok(Math.abs(medido - esperado) < 0.05, `pasta ${id}: cheio na tela ${medido.toFixed(2)}, esperado ${esperado}`);
      assert.ok(deBaixo, `pasta ${id}: a parte cheia não sai de baixo`);
    }
    assert.deepEqual([await cortados(j), await desalinhados(j), await sobrepostos(j)], [[], [], []]);
    await folgaBoa(j, 'três pastas');
    assert.deepEqual(await j.js(`[...document.querySelectorAll('.faixa-num')].map((e) => parseFloat(getComputedStyle(e).fontSize)).filter((t) => t < 12)`), []);
    assert.equal(await j.js(`getComputedStyle(document.querySelector('.faixa')).borderStyle`), 'none', 'sem moldura');
    // Barra de baixo: o computador inteiro; a CPU por IA do projeto vai para a dica, com o total igual ao da faixa da pasta aberta.
    assert.equal(await visto(j), 'Computador: CPU 71% · RAM 84%');
    assert.equal(await j.dica('.tt-cpu'), [
      'Computador inteiro: CPU 71% · memória em uso 13,4 GB de 16,0 GB',
      'CPU neste projeto: 62% (Claude Code 51% · Codex 10% · Terminal 1%)',
      'Claude Code - Login: 48,2%', 'Codex: 10,4%', 'Terminal: 0,8%', 'Claude Code: 2,6%',
    ].join('\n'));
    // Pelo teclado: recebe o foco, mostra a dica ao lado e o leitor de tela ouve tudo; Esc fecha a dica.
    assert.equal(await j.js(`document.querySelector('.tt-cpu').tabIndex`), 0);
    await j.tecla('Shift');
    await j.focar('.tt-cpu');
    assert.equal(await j.js(`document.activeElement.matches('.tt-cpu:focus-visible')`), true);
    assert.equal(await dicaDaBarra(j), await j.dica('.tt-cpu'));
    assert.deepEqual(await j.js(`(() => { const d = document.querySelector('.tt-cpu-dica').getBoundingClientRect(), t = document.querySelector('.tt-cpu').getBoundingClientRect();
      return [d.bottom <= t.top, d.right <= window.innerWidth, d.top >= 0]; })()`), [true, true, true], 'a dica fica acima do texto, à vista');
    await j.foto('medidor-dica-computador');
    const grupo = (await nomesAcessiveis(j)).find(([papel, nome]) => papel === 'group' && nome.startsWith('Computador'));
    assert.equal(grupo?.[1], 'Computador inteiro: CPU 71%, RAM 84%, 13,4 GB de 16,0 GB. CPU neste projeto: 62%; Claude Code - Login: 48,2%; Codex: 10,4%; Terminal: 0,8%; Claude Code: 2,6%');
    await j.consumo(comCpu(10));
    assert.match(await dicaDaBarra(j), /CPU neste projeto: 40%/, 'a dica à vista acompanha a medida');
    await j.tecla('Escape');
    assert.equal(await dicaDaBarra(j), null);
    await j.consumo(MEDIDA);
    // O leitor de tela ouve a pasta, a CPU com o nível e a RAM; nada disso é lido a cada medida.
    const nomes = (await nomesAcessiveis(j)).filter(([papel]) => papel === 'button').map(([, n]) => n);
    for (const [pasta, texto] of [['aurora-studio', 'CPU 62%, alto. RAM 3,4 GB'], ['api-pedidos', 'CPU 8%, normal. RAM 620 MB'], ['relatorios', 'CPU 37%, atenção. RAM 8,3 GB, alto']]) {
      assert.ok(nomes.some((n) => n.startsWith(pasta) && n.includes(texto)), `${pasta}: ${JSON.stringify(nomes.filter((n) => n.startsWith(pasta)))}`);
    }
    assert.ok(nomes.some((n) => n.startsWith('site-novo') && !n.includes('CPU')));
    assert.deepEqual(await j.js(`['#lateral nav', '.tt-cpu'].map((s) => document.querySelector(s).closest('[aria-live], [role="status"], [role="alert"]'))`), [null, null]);
    await j.js(`document.activeElement.blur()`);
    await j.foto('medidor-grafite-1280x800');
    j.janela.setContentSize(884, 561);
    await j.assentar();
    assert.ok(['Computador: CPU 71% · RAM 84%', 'CPU 71% · RAM 84%'].includes(await visto(j)), await visto(j));
    assert.deepEqual([await cortados(j), await sobrepostos(j)], [[], []]);
    await j.foto('medidor-884x561');
    // Na menor janela (a do app é 900x600) e com dois terminais pedindo resposta (a preferência é deles): sem "Computador:".
    for (const id of ['t1', 't2']) await j.estado(id, 'pergunta');
    await j.assentar();
    assert.equal(await visto(j), 'CPU 71% · RAM 84%');
    await j.consumo({ ...MEDIDA, computador: { cpu: 100, ramUsada: 16 * GB, ramTotal: 16 * GB } });
    assert.equal(await visto(j), 'CPU 100% · RAM 100%', 'o maior texto também cabe');
    assert.equal(await j.js(`(() => { const p = document.querySelector('.tt-pedindo'), b = p.getBoundingClientRect(); return document.elementFromPoint(b.right - 2, b.top + 13) === p; })()`), true, 'o pedido de resposta continua inteiro');
    await j.consumo(MEDIDA);
    j.janela.setContentSize(1280, 800);
    await j.assentar();
    await irConfiguracoes(j);
    await j.foto('medidor-configuracoes');
  },

  async 'faixa: nomes de pasta compridos e reais, com 4+ pastas a 1280x800 e a 884x561: uma linha, "…", o nome inteiro na dica e no nome acessível, nada sobre a linha de baixo'(abre) {
    const nomes = ['terminal_ia_v2_cpu', 'relatorios-mensais', 'um-nome-de-projeto-bem-comprido-que-nao-cabe', 'api-pedidos', 'site-novo'];
    const projetos = nomes.map((n, i) => projeto(i + 1, n));
    const terminais = [term(1, 'claude'), term(2, 'codex'), term(3, 'claude', { projetoId: 2 }), term(4, 'comum', { projetoId: 3 }), term(5, 'codex', { projetoId: 4 })];
    const medida = { porTerminal: { t1: 100, t2: 30, t3: 64.4, t4: 9.9, t5: 0.2 }, ramPorTerminal: { t1: 3 * GB, t2: GB, t3: 2 * GB, t4: 90 * MB, t5: 300 * MB },
      projetoPorTerminal: { t1: 1, t2: 1, t3: 2, t4: 3, t5: 4 }, computador: MEDIDA.computador };
    const conferir = async (j, quando) => {
      assert.deepEqual(await sobrepostos(j), [], quando);
      // A dica do mouse: o nome inteiro só quando ele está cortado; com a faixa, o detalhe, que começa pelo nome.
      const dicas = [];
      for (let i = 1; i <= nomes.length; i++) {
        await j.js(`document.querySelector('${LINHA(i)}').scrollIntoView({ block: 'nearest' })`);
        await j.mouse(LINHA(i));
        dicas.push(await j.js(`document.querySelector('${LINHA(i)}').title.split('\\n')[0]`));
      }
      await j.mouse('#principal');
      const l = await j.js(`[...document.querySelectorAll('.nav-projeto')].map((b) => { const n = b.querySelector('.nav-rotulo');
        return [Math.round(b.getBoundingClientRect().height), n.scrollWidth > n.clientWidth, getComputedStyle(n).textOverflow, b.hasAttribute('data-consumo')]; })`);
      assert.deepEqual(l.map(([altura]) => altura), [40, 40, 40, 40, 40], `${quando}: uma linha, da altura de hoje`);
      assert.deepEqual(l.map(([, , fim]) => fim), nomes.map(() => 'ellipsis'), `${quando}: termina em "…"`);
      assert.deepEqual(dicas, l.map(([, cortado, , faixa], i) => (cortado || faixa ? nomes[i] : '')), `${quando}: nome inteiro na dica só se cortado (ou no detalhe da faixa)`);
      assert.deepEqual(l.map(([, cortado]) => cortado), [true, true, true, false, false], `${quando}: os nomes de 18 e de 44 letras não cabem`);
      const acessiveis = (await nomesAcessiveis(j)).map(([, n]) => n);
      for (const n of nomes) assert.ok(acessiveis.some((a) => a.startsWith(n)), `${quando}: ${n} no nome acessível`);
      return l;
    };
    // Desmarcada (o menu de hoje) e marcada, a 1280x800 e a 884x561 (onde a lista rola).
    let j = await abre(terminais, { projetos });
    await j.consumo(medida); await j.assentar();
    await conferir(j, 'desmarcada');
    // Pelo teclado, a dica ao lado do menu também só aparece com o nome cortado.
    await j.tecla('Shift');
    await j.focar(LINHA(3));
    assert.equal(await dicaDoMenu(j), nomes[2]);
    await j.focar(LINHA(4));
    assert.equal(await dicaDoMenu(j), null, 'o nome cabe: sem dica');
    j.fechar();
    j = await abre(terminais, { projetos, config: LIGADA });
    await j.consumo(medida); await j.assentar();
    const marcada = await conferir(j, 'marcada, 1280x800');
    assert.deepEqual((await linhas(j)).map((l) => l.numero), ['100%', '64%', '10%', '0%', null]);
    assert.deepEqual(await cortados(j), []);
    await folgaBoa(j, 'nomes compridos');
    await j.foto('medidor-nomes-reais-1280x800');
    j.janela.setContentSize(884, 561);
    await j.assentar();
    assert.equal(await j.js(`(() => { const n = document.querySelector('#lateral nav'); return n.scrollHeight > n.clientHeight; })()`), true, 'a lista rola');
    assert.deepEqual(await conferir(j, 'marcada, 884x561'), marcada);
    await j.foto('medidor-nomes-reais-884x561');
  },

  async 'faixa: a linha nunca muda de altura com a medida, 100% cabe, e valores velhos dizem "medindo" (também para o leitor de tela, com o foco)'(abre) {
    const j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA });
    const alturas = async () => (await linhas(j)).map((l) => l.altura);
    const lugares = () => j.js(`[...document.querySelectorAll('#lateral nav > *')].map((e) => { const b = e.getBoundingClientRect(); return [b.y, b.height].map(Math.round).join(); }).join(' ')`);
    const inicio = (await j.pedidos()).redimensionar.length;
    const hoje = [await alturas(), await lugares()];
    await j.consumo(MEDIDA);
    await j.assentar();
    assert.deepEqual([await alturas(), await lugares()], hoje, 'a faixa não muda a altura de nada');
    for (const v of [0, 100, 9.4, 55.5]) {
      await j.consumo(comCpu(v)); await j.assentar();
      assert.deepEqual([await alturas(), await lugares()], hoje, `${v}%`);
    }
    assert.deepEqual((await linhas(j)).map((l) => l.numero), ['100%', '56%', null, '100%'], 'a soma passa de 100: fica em 100%');
    assert.deepEqual([await cortados(j), await desalinhados(j)], [[], []], '100% cabe');
    await folgaBoa(j, '100%');
    assert.deepEqual(await cheioNaTela(j, 1), [1, true]);
    // Medida sem a RAM e sem o computador: nada inventado; a barra de baixo volta à CPU por IA.
    await j.consumo({ porTerminal: MEDIDA.porTerminal, projetoPorTerminal: MEDIDA.projetoPorTerminal });
    assert.match(await j.dica(LINHA(1)), /^aurora-studio\nCPU 62% \(alto\) · RAM medindo…\n/);
    assert.equal(await visto(j), 'CPU: Claude Code 51% · Codex 10% · Terminal 1%');
    assert.deepEqual([await alturas(), await lugares()], hoje);
    // Sem medida nova por 10 s (aqui, 0,2 s): nenhum número velho, nem no nome acessível da linha com o foco.
    await j.js(`{ const original = window.setTimeout; window.setTimeout = (fn, ms) => original(fn, ms === 10000 ? 200 : ms); } 0`);
    await j.consumo(MEDIDA);
    await j.focar(LINHA(1));
    const leitor = () => j.js(`document.querySelector('${LINHA(1)} .nav-consumo-leitor').textContent`);
    assert.equal(await leitor(), ', CPU 62%, alto. RAM 3,4 GB');
    await esperar(400); await j.assentar();
    assert.deepEqual((await linhas(j)).map((l) => [l.numero, l.cheio, l.nivel]), [['…', '0', null], ['…', '0', null], [null, null, null], ['…', '0', null]]);
    assert.equal(await leitor(), ', CPU medindo. RAM medindo', 'com o foco, o número velho não fica como se fosse atual');
    assert.equal(await visto(j), 'Computador: CPU … · RAM …', 'a forma do Computador fica, com reticências');
    assert.deepEqual([await alturas(), await lugares()], hoje);
    // A barra de baixo com o foco do teclado: os números envelhecem e o foco fica; indisponível, também, até sair dela.
    const barra = () => j.js(`(() => { const b = document.querySelector('.tt-cpu');
      return [document.activeElement === b, b.getAttribute('tabindex'), b.getAttribute('role')]; })()`);
    await j.consumo(MEDIDA);
    await j.tecla('Shift');
    await j.focar('.tt-cpu');
    assert.deepEqual([await barra(), await visto(j)], [[true, '0', 'group'], 'Computador: CPU 71% · RAM 84%']);
    await esperar(400); await j.assentar();
    assert.deepEqual([await barra(), await visto(j)], [[true, '0', 'group'], 'Computador: CPU … · RAM …'], 'números velhos: o foco não se perde');
    assert.equal((await nomesAcessiveis(j)).find(([papel]) => papel === 'group')?.[1].split('.')[0], 'Computador inteiro: CPU medindo…, RAM medindo…');
    await j.cpu(null);
    assert.deepEqual([await barra(), await visto(j)], [[true, '0', 'group'], 'CPU indisponível'], 'indisponível: o foco fica');
    await j.js(`document.activeElement.blur()`);
    assert.deepEqual(await barra(), [false, null, null], 'saindo dela, deixa de ser parada do Tab');
    await j.consumo(MEDIDA);
    await esperar(400); await j.assentar();
    // Com movimento reduzido, a faixa não anima.
    j.pagina.debugger.attach();
    await j.pagina.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.ok(parseFloat(await j.js(`getComputedStyle(document.querySelector('.faixa-cheia')).transitionDuration`)) < 0.01);
    await j.pagina.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [] });
    j.pagina.debugger.detach();
    assert.ok(parseFloat(await j.js(`getComputedStyle(document.querySelector('.faixa-cheia')).transitionDuration`)) > 0.1);
    // Janela escondida e de volta: o mesmo.
    await j.consumo(MEDIDA);
    await j.js(`Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden`);
    assert.deepEqual([(await linhas(j)).map((l) => l.numero), await alturas()], [['…', '…', null, '…'], hoje[0]]);
    // O único terminal de api-pedidos termina: a linha volta a ser a de hoje na hora; as outras seguem.
    await j.consumo(MEDIDA);
    await j.estado('t5', 'encerrado');
    const depois = await linhas(j);
    assert.deepEqual(depois.map((l) => l.consumo), [true, false, false, true]);
    assert.deepEqual([await alturas(), await lugares()], hoje);
    assert.equal((await j.pedidos()).redimensionar.length, inicio, 'nenhum terminal foi redimensionado');
  },

  async 'faixa: fechar uma aba tira o terminal da soma da pasta na hora, como na barra de baixo'(abre) {
    const j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA });
    await j.consumo(MEDIDA);
    await j.ate(`document.querySelector('${LINHA(1)}').title.includes('Login')`, 'nomes no detalhe');
    await j.clicar(aba('t1'));
    await j.assentar();
    await j.clicar(X('t1'));
    assert.equal(await j.modal(), 'Fechar Claude Code - Login?');
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`window.falso.pedidos().fechar.join() === 't1'`, 'aba fechada');
    await j.ate(`document.querySelector('${LINHA(1)} .faixa-num').textContent === '14%'`, 'a soma sem a aba fechada, antes da medida seguinte');
    assert.match(await j.dica('.tt-cpu'), /^CPU neste projeto: 14% /m);
    assert.doesNotMatch(await j.dica(LINHA(1)), /Login/);
    // A medida seguinte (sem ele) não muda nada; as outras pastas seguem como estavam.
    const { t1: _t1, ...semT1 } = MEDIDA.porTerminal;
    await j.consumo({ ...MEDIDA, porTerminal: semT1 });
    assert.deepEqual((await linhas(j)).map((l) => l.numero), ['14%', '8%', null, '37%']);
  },

  async 'faixa: fechar a última aba viva de uma pasta (que tem uma encerrada) e remover uma pasta: nada fica com número velho'(abre) {
    const projetos = [projeto(1, 'exemplo'), projeto(2, 'outro'), projeto(3, 'terceiro')];
    const terminais = [term(1, 'claude'), term(2, 'codex', { estado: 'encerrado' }), term(3, 'claude', { projetoId: 2 }), term(4, 'codex', { projetoId: 3 })];
    const j = await abre(terminais, { projetos, config: LIGADA });
    const medida = { porTerminal: { t1: 20, t3: 5, t4: 3 }, ramPorTerminal: { t1: 500 * MB, t3: 200 * MB, t4: 100 * MB },
      projetoPorTerminal: { t1: 1, t3: 2, t4: 3 }, computador: { cpu: 30, ramUsada: 8 * GB, ramTotal: 16 * GB } };
    await j.consumo(medida);
    await j.assentar();
    assert.deepEqual([(await linhas(j)).map((l) => l.numero), await visto(j)], [['20%', '5%', '3%'], 'Computador: CPU 30% · RAM 50%']);
    // Fechar o último vivo: a aba encerrada continua contando no número de abas, e nenhum evento avisa. A faixa sai na hora, sem
    // esperar medida nenhuma (o main pode nem mandar outra), e a barra de baixo some (nenhum terminal rodando no projeto).
    await fecharAba(j, 't1');
    await j.ate(`!document.querySelector('${LINHA(1)}').hasAttribute('data-consumo')`, 'a pasta volta a ser a de hoje');
    assert.deepEqual([(await linhas(j)).map((l) => l.numero), await visto(j)], [[null, '5%', '3%'], null]);
    await esperar(300);
    assert.deepEqual((await linhas(j)).map((l) => l.numero), [null, '5%', '3%'], 'e não volta');
    // Remover uma pasta (ela sumiu do disco e, com um terminal guardado, o app pergunta antes): a linha sai; quando nenhum terminal
    // vive mais, o main manda uma medida vazia, e nada fica com número velho.
    await j.js(`window.falso.sumir('C:\\\\projetos\\\\outro')`);
    await j.clicar(LINHA(2));
    await j.ate(`!document.getElementById('modal-fundo').hidden`, 'a pergunta');
    await j.clicar('#modal-acoes .btn-primario');
    await j.ate(`!document.querySelector('${LINHA(2)}')`, 'pasta removida dos recentes');
    assert.deepEqual((await linhas(j)).map((l) => [l.nome, l.numero]), [['exemplo', null], ['terceiro', '3%']]);
    await j.consumo({ porTerminal: {} });
    assert.equal(await j.js(`document.querySelectorAll('[data-consumo], .faixa').length`), 0);
    await j.clicar(LINHA(1));
    await j.assentar();
    assert.equal(await visto(j), null);
  },

  async 'faixa: o detalhe traz a RAM e cada terminal, com o nome de agora, no mouse e no foco; recolhido, a faixa no lugar das iniciais, sem o número de terminais por cima'(abre) {
    const j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA });
    await j.clicar('.lateral-alternar');
    await j.assentar();
    const recolhidaHoje = await j.js(`[...document.querySelectorAll('.nav-projeto')].map((b) => b.getBoundingClientRect().height)`);
    await j.clicar('.lateral-alternar');
    await j.assentar();
    await j.consumo(MEDIDA);
    const detalhe = ['aurora-studio', 'CPU 62% (alto) · RAM 3,4 GB', 'Claude Code - Login: 48% · 2,1 GB', 'Codex: 10% · 922 MB', 'Terminal: 1% · 40 MB', 'Claude Code: 3% · 369 MB'].join('\n');
    await j.ate(`document.querySelector('${LINHA(1)}').title === ${JSON.stringify(detalhe)}`, 'detalhe com os nomes dos terminais');
    assert.equal(await j.dica(LINHA(4)), ['relatorios', 'CPU 37% (atenção) · RAM 8,3 GB (alto)', 'Codex: 31% · 6,2 GB', 'Terminal: 6% · 2,1 GB'].join('\n'));
    await j.mouse(LINHA(3));
    assert.equal(await j.dica(LINHA(3)), '', 'sem terminal vivo e com o nome inteiro à vista: sem dica');
    // Foco pelo teclado: a dica ao lado da barra traz o detalhe, e acompanha a medida nova.
    await j.tecla('Shift');
    await j.focar(LINHA(1));
    assert.equal(await j.js(`document.activeElement.matches(':focus-visible')`), true);
    assert.equal(await dicaDoMenu(j), detalhe);
    await j.foto('medidor-detalhe');
    await j.consumo(comCpu(10));
    assert.match(await dicaDoMenu(j), /^aurora-studio\nCPU 40% \(atenção\)/);
    // Já o nome acessível fica o de quando o foco chegou (o leitor de tela não repete a linha a cada medida).
    const leitor = () => j.js(`document.querySelector('${LINHA(1)} .nav-consumo-leitor').textContent`);
    assert.equal(await leitor(), ', CPU 62%, alto. RAM 3,4 GB');
    await j.focar(LINHA(2));
    await j.consumo(comCpu(10));
    assert.equal(await leitor(), ', CPU 40%, atenção. RAM 3,4 GB');
    await j.consumo(MEDIDA);
    // Renomear um terminal à mão ("⋯ > Renomear"): ninguém avisa; o detalhe relê os nomes quando vai aparecer.
    await j.clicar(aba('t2'));
    await j.clicar(PROJETO);
    await j.tecla('Enter');
    for (const c of 'abc') await j.tecla(c);
    await j.tecla('Enter');
    await j.assentar();
    await j.mouse(LINHA(1));
    await j.ate(`document.querySelector('${LINHA(1)}').title.includes('Codex - abc: 10%')`, 'o nome novo no detalhe');
    await j.focar(LINHA(4));
    await j.focar(LINHA(1));
    assert.match(await dicaDoMenu(j), /\nCodex - abc: 10% · 922 MB\n/);
    // Recolhido: a mesma altura de hoje, a faixa no lugar das iniciais, o número de terminais fora dela.
    await j.clicar('.lateral-alternar');
    await j.assentar();
    const recolhida = await j.js(`[1, 2, 3, 4].map((id) => { const b = document.querySelector('[data-foco="projeto-' + id + '"]'), f = b.querySelector('.faixa');
      const vis = (s) => { const e = b.querySelector(s); return !!e && e.getClientRects().length > 0; };
      const c = b.querySelector('.contador').getBoundingClientRect(), r = f?.getBoundingClientRect();
      const cobre = r ? c.bottom > r.top + 0.5 && c.left < r.right - 0.5 && c.top < r.bottom - 0.5 && c.right > r.left + 0.5 : null;
      const dentro = r ? r.left >= b.getBoundingClientRect().left - 0.5 && r.right <= b.getBoundingClientRect().right + 0.5 && r.bottom <= b.getBoundingClientRect().bottom + 0.5 : null;
      return [b.getAttribute('aria-label'), b.getBoundingClientRect().height, vis('.faixa'), vis('.nav-iniciais'), f ? f.querySelector(':scope > .faixa-num').innerText : null, cobre, dentro]; })`);
    assert.deepEqual(recolhida.map(([rotulo, altura, ...resto]) => [rotulo, ...resto]), [
      ['aurora-studio, 4 terminais, CPU 62%, alto. RAM 3,4 GB', true, false, '62%', false, true],
      ['api-pedidos, 1 terminal, CPU 8%, normal. RAM 620 MB', true, false, '8%', false, true],
      ['site-novo, 0 terminais', false, true, null, null, null],
      ['relatorios, 2 terminais, CPU 37%, atenção. RAM 8,3 GB, alto', true, false, '37%', false, true],
    ]);
    assert.deepEqual(recolhida.map((l) => l[1]), recolhidaHoje, 'recolhida, a mesma altura de hoje');
    assert.match(await j.dica(LINHA(1)), /^aurora-studio, 4 terminais\nCPU 62% \(alto\) · RAM 3,4 GB\nClaude Code - Login: 48% · 2,1 GB/);
    assert.deepEqual([await cortados(j), await desalinhados(j), await sobrepostos(j)], [[], [], []]);
    await j.foto('medidor-recolhido');
    await j.consumo(comCpu(100));
    await j.assentar();
    const cem = await j.js(`document.querySelector('${LINHA(1)} .faixa > .faixa-num').innerText`);
    escrever(`       recolhida, 100%: ${JSON.stringify(cem)}`);
    assert.ok(['100%', '100'].includes(cem));
    assert.deepEqual(await cortados(j), [], '100 cabe recolhido');
    assert.ok((await j.caixa(LINHA(1))).altura >= 32);
  },

  async 'faixa: as duas caixas em Configurações; só as pastas, só a barra de baixo, as duas e nenhuma (aí nada é medido)'(abre) {
    let j = await abre(TERMINAIS, { projetos: PROJETOS });
    const hoje = await menu(j);
    await j.consumo(MEDIDA);
    assert.deepEqual([await menu(j), await visto(j), (await j.pedidos()).cpu], [hoje, null, []], 'desmarcadas: o menu e a barra de hoje, e nada é medido');
    await j.foto('medidor-desmarcadas-1280x800'); // para comparar com a foto das caixas marcadas
    await irConfiguracoes(j);
    // As caixas do bloco "Terminais" (o bloco "IA do Chat", depois dele, tem as suas).
    const caixas = await j.js(`[...document.querySelector('#cf-cpu').closest('.cf-bloco').querySelectorAll('.cf-opcao input')].map((c) => [c.id, c.checked, c.labels[0].textContent,
      document.getElementById(c.getAttribute('aria-describedby')).textContent])`);
    assert.deepEqual(caixas.slice(0, 2), [
      ['cf-cpu-pastas', false, 'Mostrar consumo nas pastas do menu', 'Uma faixa com a CPU no lugar do ícone da pasta; a RAM e cada terminal aparecem passando o mouse.'],
      ['cf-cpu', false, 'Mostrar consumo na barra de baixo', 'CPU e RAM do computador, à direita; passando o mouse, a CPU de cada IA do projeto aberto.'],
    ]);
    assert.deepEqual(caixas.map(([id]) => id), ['cf-cpu-pastas', 'cf-cpu', 'cf-paineis', 'cf-lados', 'cf-codex-tela-cheia'], 'no lugar da caixa de CPU, antes das outras três');
    assert.equal(await j.js(`document.querySelector('#cf-cpu-pastas').closest('.cf-bloco') === document.querySelector('#cf-cpu').closest('.cf-bloco')`), true, 'juntas, no mesmo lugar');
    for (const s of [PASTAS, BARRA]) assert.ok((await j.caixa(s)).altura >= 32);
    const naConfig = await menu(j);
    // Só as pastas: mede, a faixa aparece e a barra de baixo não.
    await j.clicar(PASTAS);
    assert.deepEqual((await j.pedidos()).cpu.at(-1), [true, 1]);
    await j.consumo(MEDIDA);
    assert.deepEqual((await linhas(j)).map((l) => l.numero), ['62%', '8%', null, '37%']);
    await ir(j, 'terminais');
    assert.equal(await visto(j), null, 'só as pastas: nada na barra de baixo');
    // As duas.
    await irConfiguracoes(j);
    await j.clicar(BARRA);
    assert.deepEqual([(await j.pedidos()).cpu, (await linhas(j)).map((l) => l.numero)], [[[true, 1]], ['62%', '8%', null, '37%']],
      'marcar a outra caixa não recomeça a medição: as faixas não somem');
    await j.consumo(MEDIDA);
    await ir(j, 'terminais');
    assert.deepEqual([await visto(j), (await linhas(j)).map((l) => l.numero)], ['Computador: CPU 71% · RAM 84%', ['62%', '8%', null, '37%']]);
    // Só a barra de baixo: continua medindo, e o menu volta a ser o de hoje.
    await irConfiguracoes(j);
    await j.clicar(PASTAS);
    assert.deepEqual((await j.pedidos()).cpu, [[true, 1]], 'a barra de baixo ainda usa: a medição segue, sem pedir de novo');
    await j.consumo(MEDIDA);
    assert.deepEqual(await menu(j), naConfig);
    await ir(j, 'terminais');
    assert.equal(await visto(j), 'Computador: CPU 71% · RAM 84%');
    // Nenhuma: a medição para, e uma medida atrasada não muda nada.
    await irConfiguracoes(j);
    await j.clicar(BARRA);
    assert.deepEqual((await j.pedidos()).cpu, [[true, 1], [false, 1]]);
    await j.consumo(MEDIDA);
    assert.deepEqual(await menu(j), naConfig);
    await ir(j, 'terminais');
    assert.equal(await visto(j), null);
    assert.deepEqual((await j.pedidos()).salvar.filter(([k]) => k.startsWith('cpu.')),
      [['cpu.pastas', true], ['cpu.mostrar', true], ['cpu.pastas', false], ['cpu.mostrar', false]]);
    j.fechar();
    // A caixa de antes marcada: começa com as duas marcadas; desmarcada, com as duas desmarcadas.
    for (const [antes, esperado] of [[true, [true, true]], [false, [false, false]]]) {
      j = await abre(TERMINAIS, { projetos: PROJETOS, config: { 'cpu.mostrar': antes } });
      await irConfiguracoes(j);
      assert.deepEqual(await marcadas(j), esperado, `caixa de antes ${antes}`);
      if (antes) await j.foto('medidor-configuracoes-duas');
      j.fechar();
    }
    j = await abre(TERMINAIS, { projetos: PROJETOS, config: { 'cpu.mostrar': true, 'cpu.pastas': false } });
    await irConfiguracoes(j);
    assert.deepEqual(await marcadas(j), [false, true], 'a das pastas gravada vale');
  },

  async 'faixa: dois projetos lado a lado: faixa nas pastas dos dois lados e nas outras com terminal, a marca de cada lado continua; a dica da barra de baixo é a do lado em uso, e o Computador é o mesmo'(abre) {
    const lados = { 'projetos.ladoALado': true, 'projetos.lados': { ids: [1, 4], proporcao: 0.5, emUso: 0 } };
    const j = await abre(TERMINAIS, { projetos: PROJETOS, config: { ...LIGADA, ...lados }, xterms: 6 });
    await j.ate(`document.querySelectorAll('#principal > section.tt').length === 2`, 'os dois lados');
    // A marca de cada lado: a borda e o que o leitor de tela ouve (como em lados.cjs).
    const marcas = () => j.js(`[...document.querySelectorAll('.nav-projeto')].map((b) => [(b.getAttribute('aria-current') ? '*' : '') + b.querySelector('.nav-rotulo').textContent
      + [...b.querySelectorAll(':scope > .so-leitor:not(.nav-consumo-leitor)')].map((s) => s.textContent).join(''), getComputedStyle(b).borderLeftWidth])`);
    const hoje = [await linhas(j), await marcas()];
    assert.deepEqual(hoje[1], [['*aurora-studio, à vista à esquerda, em uso', '3px'], ['api-pedidos', '1px'], ['site-novo', '1px'], ['relatorios, à vista à direita', '2px']]);
    await j.consumo(MEDIDA);
    await j.assentar();
    const agora = await linhas(j);
    assert.deepEqual(agora.map((l) => [l.nome, l.numero]), [['aurora-studio', '62%'], ['api-pedidos', '8%'], ['site-novo', null], ['relatorios', '37%']],
      'a faixa nas pastas dos dois lados e na que não está à vista');
    assert.deepEqual(agora.map((l) => [l.altura, l.xNome]), hoje[0].map((l) => [l.altura, l.xNome]), 'a mesma altura, e o nome no mesmo lugar, também com a marca fina do outro lado');
    assert.deepEqual(await marcas(), hoje[1], 'a marca de cada lado continua');
    assert.deepEqual([await cortados(j), await desalinhados(j), await sobrepostos(j)], [[], [], []]);
    await folgaBoa(j, 'lado a lado');
    // Barra de baixo: a do lado em uso. O Computador é o mesmo; a CPU por IA é a do projeto daquele lado.
    const computador = 'Computador inteiro: CPU 71% · memória em uso 13,4 GB de 16,0 GB';
    assert.equal(await visto(j), 'Computador: CPU 71% · RAM 84%');
    assert.equal(await dicaDoConsumo(j), [computador, 'CPU neste projeto: 62% (Claude Code 51% · Codex 10% · Terminal 1%)',
      'Claude Code - Login: 48,2%', 'Codex: 10,4%', 'Terminal: 0,8%', 'Claude Code: 2,6%'].join('\n'));
    await j.foto('medidor-lado-a-lado-grafite-1280x800');
    await j.clicar('#ct-t6-corpo .xterm-screen');
    await j.ate(`document.querySelector('#principal > section.tt:nth-of-type(2)').classList.contains('ld-em-uso')`, 'o lado direito em uso');
    await j.assentar();
    const direita = [computador, 'CPU neste projeto: 37% (Codex 31% · Terminal 6%)', 'Codex: 31,2%', 'Terminal: 6,1%'].join('\n');
    assert.deepEqual([await visto(j), await dicaDoConsumo(j)], ['Computador: CPU 71% · RAM 84%', direita]);
    assert.equal((await linhas(j)).find((l) => l.nome === 'relatorios').numero, '37%', 'a faixa do lado em uso é o total da dica');
    // Pelo teclado, a dica desenhada e o nome acessível são os do lado em uso.
    await j.tecla('Shift');
    await j.js(`${CPU_A_VISTA}.focus()`);
    assert.equal(await dicaDaBarra(j), direita);
    const grupo = (await nomesAcessiveis(j)).find(([papel, nome]) => papel === 'group' && nome.startsWith('Computador'));
    assert.equal(grupo?.[1], 'Computador inteiro: CPU 71%, RAM 84%, 13,4 GB de 16,0 GB. CPU neste projeto: 37%; Codex: 31,2%; Terminal: 6,1%');
    await j.tecla('Escape');
    // A próxima medida pinta as duas barras; a de cada lado continua com o seu projeto.
    await j.consumo(comCpu(10));
    assert.match(await dicaDoConsumo(j), /^CPU neste projeto: 20% \(Codex 10% · Terminal 10%\)$/m);
  },

  async 'faixa: 8%, 37%, 48%, 62% e 100% se leem de relance: o número num apoio, no meio da faixa, longe do nome, em Grafite e em Claro'(abre) {
    const projetos = [projeto(1, 'aurora-studio'), projeto(2, 'api-pedidos'), projeto(3, 'site-novo'), projeto(4, 'relatorios'),
      projeto(5, 'loja-online'), projeto(6, 'backup-noturno')];
    const terminais = [term(1, 'claude', { nome: 'Login' }), term(2, 'codex'), term(3, 'claude', { projetoId: 2 }), term(4, 'codex', { projetoId: 4 }),
      term(5, 'claude', { projetoId: 5 }), term(6, 'comum', { projetoId: 6 })];
    const medida = {
      porTerminal: { t1: 50.2, t2: 11.6, t3: 7.8, t4: 37.1, t5: 48.2, t6: 100 },
      ramPorTerminal: { t1: 2.1 * GB, t2: 0.9 * GB, t3: 620 * MB, t4: 6.2 * GB, t5: 1.4 * GB, t6: 300 * MB },
      projetoPorTerminal: { t1: 1, t2: 1, t3: 2, t4: 4, t5: 5, t6: 6 }, computador: MEDIDA.computador,
    };
    let j = null;
    for (const tema of ['grafite', 'claro']) {
      j?.fechar(); // a última, quem roda fecha
      j = await abre(terminais, { projetos, config: LIGADA, tema });
      await j.consumo(medida);
      await j.assentar();
      assert.deepEqual((await linhas(j)).map((l) => [l.numero, l.nivel]),
        [['62%', 'alto'], ['8%', 'normal'], [null, null], ['37%', 'atencao'], ['48%', 'atencao'], ['100%', 'alto']], tema);
      // O 48% é o caso do revisor: a linha do enchimento passa no meio da faixa, onde fica o número, que não troca de cor ali.
      assert.deepEqual([await cortados(j), await desalinhados(j), await sobrepostos(j)], [[], [], []], tema);
      await folgaBoa(j, tema);
      const ruins = (await j.js(CONTRASTES)).filter(([, r, minimo]) => !(r >= minimo));
      assert.deepEqual(ruins, [], tema);
      await j.js(`document.activeElement.blur()`);
      await j.foto(`medidor-valores-${tema}-1280x800`);
    }
  },

  async 'faixa: o número sobre a parte cheia e sobre a vazia e o Computador da barra de baixo têm contraste AA nos 13 temas'(abre) {
    const piores = [];
    let j = null;
    for (const tema of TEMAS) {
      j?.fechar(); // a última, quem roda fecha
      j = await abre(TERMINAIS, { projetos: PROJETOS, config: LIGADA, tema });
      await j.consumo(MEDIDA);
      await j.mouse(LINHA(4)); // a linha com o mouse em cima tem outro fundo (e a aberta, outro)
      await j.assentar();
      const medidas = await j.js(CONTRASTES);
      assert.equal(medidas.length, 7, JSON.stringify(medidas));
      const ruins = medidas.filter(([, r, minimo]) => !(r >= minimo));
      assert.deepEqual(ruins, [], tema);
      const pior = medidas.reduce((a, b) => (b[1] / b[2] < a[1] / a[2] ? b : a));
      piores.push(`${tema} ${pior[1]} (${pior[0]})`);
      if (tema === 'claro') await j.foto('medidor-claro-1280x800');
    }
    escrever(`       pior contraste por tema: ${piores.join('; ')}`);
  },
};
