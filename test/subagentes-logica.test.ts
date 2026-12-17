import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapaEfetivo } from '../src/shared/atalhos.ts';
import type { EstadoSubagentes, SubagenteAtivo } from '../src/shared/eventos.ts';
import {
  agruparPorTerminal, anuncioSubagentesIniciados, AVISO_SUBAGENTES_INDISPONIVEIS, criarReceptor, destinoF6, dividirSubagentes,
  focoAposFecharSubagente, idDoPainel, MAX_SUBAGENTES_VISIVEIS, rotuloFaixaSubagentes, textoFaixaSubagentes, textoIndisponivel,
  dicaDoSubagente, teclaDoPainel, tituloSubagente,
} from '../src/renderer/telas/subagentes-logica.ts';

test('título do painel: à vista só o tipo; para o leitor de tela, com o nome inteiro do pai', () => {
  assert.deepEqual(tituloSubagente('Explore', 'Claude Code - Corrigir login do app'), {
    visivel: 'Subagente · Explore', falado: 'Subagente Explore de Claude Code - Corrigir login do app',
  });
  assert.equal(tituloSubagente('general-purpose', 'Claude Code #2').falado, 'Subagente general-purpose de Claude Code #2');
});

test('título do painel: tipo com marcas de direção ou sem nada que apareça', () => {
  assert.equal(tituloSubagente('a‮b', 'Claude Code').visivel, 'Subagente · ab');
  assert.deepEqual(tituloSubagente('‍ ', 'Claude Code'), { visivel: 'Subagente', falado: 'Subagente de Claude Code' });
});

test('textos ao usuário', () => {
  assert.equal(anuncioSubagentesIniciados(['Explore']), 'Subagente Explore iniciado');
  assert.equal(anuncioSubagentesIniciados(['\u200d']), 'Subagente iniciado');
  assert.equal(anuncioSubagentesIniciados(['Explore', 'Plan', 'Explore']), '3 subagentes iniciados');
  assert.equal(anuncioSubagentesIniciados([]), null);
  assert.equal(textoIndisponivel(null), AVISO_SUBAGENTES_INDISPONIVEIS);
  assert.equal(textoIndisponivel('Node.js não encontrado no PATH.'), 'Painéis de subagente indisponíveis: Node.js não encontrado no PATH.');
  assert.equal(textoFaixaSubagentes(1), '+1 subagente');
  assert.equal(textoFaixaSubagentes(3), '+3 subagentes');
  assert.equal(rotuloFaixaSubagentes(1, 0, 2), 'Mostrar outros subagentes: 1 oculto (página 1 de 2)');
  assert.equal(rotuloFaixaSubagentes(5, 1, 3), 'Mostrar outros subagentes: 5 ocultos (página 2 de 3)');
});

test('subagentes por terminal, na ordem de início e, empatados, pelo id', () => {
  const sub = (id: string, terminalId: string, iniciadoEm: number) => ({ id, terminalId, iniciadoEm });
  const grupos = agruparPorTerminal([sub('c', 't1', 5), sub('x', 't2', 9), sub('b', 't1', 2), sub('a', 't1', 5), sub('w', 't2', 1)]);
  assert.deepEqual([...grupos].map(([t, g]) => [t, g.map((s) => s.id)]).sort(), [['t1', ['b', 'a', 'c']], ['t2', ['w', 'x']]]);
  assert.equal(agruparPorTerminal([]).size, 0);
});

test('até 3 à vista ao lado do terminal e 2 embaixo dele; o resto em páginas circulares', () => {
  const n = (q: number) => Array.from({ length: q }, (_, i) => i);
  const { aoLado, embaixo } = MAX_SUBAGENTES_VISIVEIS;
  assert.deepEqual([aoLado, embaixo], [3, 2]);
  assert.deepEqual(dividirSubagentes(n(0), 0, aoLado), { visiveis: [], ocultos: 0, pagina: 0, paginas: 1 });
  assert.deepEqual(dividirSubagentes(n(3), 0, aoLado), { visiveis: [0, 1, 2], ocultos: 0, pagina: 0, paginas: 1 });
  assert.deepEqual(dividirSubagentes(n(5), 0, aoLado), { visiveis: [0, 1, 2], ocultos: 2, pagina: 0, paginas: 2 });
  assert.deepEqual(dividirSubagentes(n(5), 1, aoLado), { visiveis: [3, 4], ocultos: 3, pagina: 1, paginas: 2 });
  assert.equal(dividirSubagentes(n(5), 2, aoLado).pagina, 0);
  assert.deepEqual(dividirSubagentes(n(3), 1, aoLado), { visiveis: [0, 1, 2], ocultos: 0, pagina: 0, paginas: 1 }, 'página que deixou de existir');
  assert.deepEqual(dividirSubagentes(n(5), 1, embaixo), { visiveis: [2, 3], ocultos: 3, pagina: 1, paginas: 3 });
});

test('foco ao fechar: só muda se estava no painel, e vai para o terminal do pai', () => {
  assert.equal(focoAposFecharSubagente(false), null);
  assert.equal(focoAposFecharSubagente(true), 'pai');
});

test('F6: terminal → painéis à vista → aba; Shift+F6 ao contrário', () => {
  const volta = (paineis: string[], voltando: boolean, inicio = 'terminal') => {
    const r = [inicio];
    for (let i = 0; i < paineis.length + 2; i++) r.push(destinoF6(paineis, r.at(-1)!, voltando));
    return r;
  };
  assert.deepEqual(volta(['sub:a', 'sub:b'], false), ['terminal', 'sub:a', 'sub:b', 'aba', 'terminal']);
  assert.deepEqual(volta(['sub:a', 'sub:b'], true), ['terminal', 'aba', 'sub:b', 'sub:a', 'terminal']);
  for (const voltando of [false, true]) assert.deepEqual(volta([], voltando), ['terminal', 'aba', 'terminal']);
});

test('F6 com a faixa da grade: terminal → Recolher → painéis → aba; sem a faixa, nada muda', () => {
  const volta = (paineis: string[], voltando: boolean, inicio = 'terminal') => {
    const r = [inicio];
    for (let i = 0; i < paineis.length + 3; i++) r.push(destinoF6(paineis, r.at(-1)!, voltando, true));
    return r;
  };
  assert.deepEqual(volta(['sub:a'], false), ['terminal', 'faixa', 'sub:a', 'aba', 'terminal']);
  assert.deepEqual(volta(['sub:a'], true), ['terminal', 'aba', 'sub:a', 'faixa', 'terminal']);
  assert.deepEqual(volta([], false), ['terminal', 'faixa', 'aba', 'terminal']);
  assert.equal(destinoF6(['sub:a'], 'mais', true, true), 'sub:a');
  assert.equal(destinoF6(['sub:a'], 'faixa', false), 'terminal', 'sem o quarto argumento a faixa não existe: conta como a aba, como qualquer outro lugar');
});

test('F6 no botão "+N subagentes", que vem depois dos painéis, e num painel que já saiu da vista', () => {
  assert.equal(destinoF6(['sub:a', 'sub:b'], 'mais', false), 'aba');
  assert.equal(destinoF6(['sub:a', 'sub:b'], 'mais', true), 'sub:b');
  assert.equal(destinoF6(['sub:a'], 'sub:x', false), 'terminal');
});

test('dica do painel: as teclas configuradas, para onde cada uma leva, e nada sobre a ação sem tecla', () => {
  const inicio = 'Somente leitura: mostra o que o subagente está fazendo e fecha sozinho quando ele termina.';
  const rolar = 'Shift mais Page Up e Shift mais Page Down rolam o texto.';
  assert.equal(dicaDoSubagente(mapaEfetivo({})),
    `${inicio} F6 vai ao próximo painel ou, do último, à aba do Claude. Shift mais F6 vai ao painel anterior ou, do primeiro, ao terminal do Claude. ${rolar} Control mais C ou Control mais Shift mais C copia a seleção.`);
  assert.equal(dicaDoSubagente(mapaEfetivo({ 'terminal.sairProximo': 'F8', 'terminal.sairAnterior': 'F9', 'terminal.copiar': null })), // as de sair nunca ficam sem tecla
    `${inicio} F8 vai ao próximo painel ou, do último, à aba do Claude. F9 vai ao painel anterior ou, do primeiro, ao terminal do Claude. ${rolar} Control mais C copia a seleção.`);
  assert.match(dicaDoSubagente(mapaEfetivo({ 'terminal.copiar': 'Ctrl+C' })), /rolam o texto\. Control mais C copia a seleção\.$/, 'uma vez só');
  const outraAcao = { ...mapaEfetivo({}), 'terminal.novo': 'Ctrl+C' as const };
  assert.match(dicaDoSubagente(outraAcao), /rolam o texto\. Control mais Shift mais C copia a seleção\.$/, 'Ctrl+C dada a outra ação não copia');
});

test('teclas no painel: rolar e Ctrl+C, que só copia; o resto não fica com o xterm', () => {
  const tecla = (key: string, mod = '') => teclaDoPainel({
    key, ctrlKey: mod.includes('c'), shiftKey: mod.includes('s'), altKey: false, metaKey: false,
  });
  for (const k of ['PageUp', 'PageDown']) assert.equal(tecla(k, 's'), 'rolar', k);
  for (const k of ['c', 'C']) assert.equal(tecla(k, 'c'), 'copiar', k); // com Caps Lock vem 'C'
  for (const [k, mod] of [['Tab', ''], ['Tab', 's'], ['Tab', 'c'], ['F6', ''], ['F6', 's'], ['a', ''], ['Enter', ''], ['V', 'cs'], ['C', 'cs'], ['c', ''], ['v', 'c'], ['PageUp', 'c']] as const) {
    assert.equal(tecla(k, mod), null, `${mod} ${k}`);
  }
});

// Receptor: junta o retrato do main com o que chega por mensagem. A tela de mentira guarda o que cada painel mostra.
function tela(dispensados = new Map<string, number>(), terminais = ['t1', 't2']) {
  const abertos = new Map<string, string>();
  const historia: string[] = [];
  const r = criarReceptor({
    temTerminal: (id) => terminais.includes(id),
    abrir: (id, a, aoVivo) => { abertos.set(id, ''); historia.push(`abrir ${a.agentId}${aoVivo ? ' ao vivo' : ''}`); },
    escrever: (id, texto) => { abertos.set(id, abertos.get(id)! + texto); historia.push(`escrever ${texto}`); },
    fechar: (id) => { abertos.delete(id); historia.push(`fechar ${id.split(':')[2]}`); },
  }, dispensados);
  return { r, abertos, historia, dispensados };
}
const iniciado = (agentId: string, terminalId = 't1', ts = 1) =>
  ({ tipo: 'subagente.iniciado', terminalId, sessionId: 's', agentId, agentType: 'Explore', transcriptPath: 'x', ts });
const encerrado = (agentId: string, terminalId = 't1') => ({ tipo: 'subagente.encerrado', terminalId, agentId, motivo: 'fim', ts: 9 });
const dados = (agentId: string, inicio: number, texto: string, terminalId = 't1') => ({ terminalId, agentId, texto, inicio });
const ativo = (agentId: string, texto: string, terminalId = 't1'): SubagenteAtivo =>
  ({ terminalId, sessionId: 's', agentId, agentType: 'Explore', texto, entregues: texto.length, iniciadoEm: 1 });
const retrato = (...ativos: SubagenteAtivo[]): EstadoSubagentes => ({ disponivel: true, motivo: null, ativos });
const P = (agentId: string, terminalId = 't1') => idDoPainel(terminalId, agentId);

test('receptor: abre, escreve e fecha na ordem em que chega, com o último texto antes de fechar', () => {
  const { r, abertos, historia } = tela();
  r.repor(retrato());
  r.evento(iniciado('a')); r.dados(dados('a', 0, 'olá ')); r.dados(dados('a', 4, 'fim'));
  assert.equal(abertos.get(P('a')), 'olá fim');
  r.evento(encerrado('a'));
  assert.deepEqual(historia, ['abrir a ao vivo', 'escrever olá ', 'escrever fim', 'fechar a']);
});

test('receptor: subagente continuado, com o mesmo id, abre outro painel só com o texto novo, também depois de fechado com X', () => {
  for (const comX of [false, true]) {
    const { r, abertos, dispensados } = tela();
    r.repor(retrato());
    r.evento(iniciado('a')); r.dados(dados('a', 0, 'primeira'));
    if (comX) r.dispensar(P('a'));
    r.evento(iniciado('a', 't1', 2));
    assert.equal(abertos.size, comX ? 0 : 1, 'início repetido na mesma execução não muda nada');
    r.evento(encerrado('a'));
    r.evento(iniciado('a', 't1', 3)); r.dados(dados('a', 0, 'segunda'));
    assert.deepEqual([...abertos], [[P('a'), 'segunda']]);
    assert.equal(dispensados.size, 0);
  }
});

test('receptor: fim e recomeço que chegaram antes do retrato: fica só o texto da execução nova, uma vez', () => {
  const { r, abertos } = tela();
  r.dados(dados('a', 4, 'resto')); r.evento(encerrado('a')); r.evento(iniciado('a', 't1', 3)); r.dados(dados('a', 0, 'novo '));
  r.repor(retrato(ativo('a', 'novo ')));
  r.dados(dados('a', 5, 'texto'));
  assert.deepEqual([...abertos], [[P('a'), 'novo texto']]);
});

test('receptor: até o retrato chegar nada aparece; depois, o texto sai uma vez só, seja qual for a ordem', () => {
  const trechos = [dados('a', 0, 'um '), dados('a', 3, 'dois '), dados('a', 8, 'três')];
  for (let noRetrato = 0; noRetrato <= 3; noRetrato++) {
    for (let antes = 0; antes <= 3; antes++) {
      const { r, abertos, historia } = tela();
      r.evento(iniciado('a'));
      for (const d of trechos.slice(0, antes)) r.dados(d);
      assert.equal(historia.length, 0);
      r.repor(retrato(ativo('a', trechos.slice(0, noRetrato).map((d) => d.texto).join(''))));
      r.evento(iniciado('a')); // repetido, depois do retrato: ignorado
      for (const d of trechos.slice(antes)) r.dados(d);
      assert.equal(abertos.get(P('a')), 'um dois três', `${noRetrato} no retrato, ${antes} antes dele`);
      assert.equal(historia.filter((h) => h.startsWith('abrir')).length, 1);
      assert.equal(historia.some((h) => h.includes('ao vivo')), false, 'já estava em andamento quando a tela abriu');
    }
  }
});

test('receptor: "encerrado" que chegou antes do retrato vale, com o subagente no retrato ou não', () => {
  for (const r0 of [retrato(ativo('a', 'x')), retrato()]) {
    const { r, abertos } = tela();
    r.evento(iniciado('a')); r.dados(dados('a', 0, 'x')); r.evento(encerrado('a'));
    r.repor(r0);
    assert.equal(abertos.size, 0);
  }
  const { r, abertos } = tela(); // só o fim: o começo veio antes de a tela abrir
  r.evento(encerrado('a'));
  r.repor(retrato(ativo('a', 'x'), ativo('b', 'y')));
  assert.deepEqual([...abertos], [[P('b'), 'y']]);
});

test('receptor: se o main não guardou todo o texto, uma linha "[…]" marca o que falta', () => {
  const a = (texto: string, entregues: number) => ({ terminalId: 't1', sessionId: 's', agentId: 'a', agentType: 'Explore', texto, entregues, iniciadoEm: 1 });
  const mostrar = (texto: string, entregues: number): string => {
    let visto = '';
    const r = criarReceptor({ temTerminal: () => true, abrir: () => {}, escrever: (_id, t) => { visto += t; }, fechar: () => {} }, new Map());
    r.repor({ disponivel: true, motivo: null, ativos: [a(texto, entregues)] });
    r.dados({ terminalId: 't1', agentId: 'a', texto: 'novo\r\n', inicio: entregues });
    return visto;
  };
  assert.equal(mostrar('um\r\n', 4), 'um\r\nnovo\r\n');
  assert.equal(mostrar('um\r\n', 50), 'um\r\n[…]\r\nnovo\r\n');
  assert.equal(mostrar('um', 50), 'um\r\n[…]\r\nnovo\r\n', 'cortado no meio de uma linha');
  assert.equal(mostrar('', 50), '[…]\r\nnovo\r\n');
});

test('receptor: sem resposta do main, vale o que chegou por mensagem', () => {
  const { r, abertos } = tela();
  r.evento(iniciado('a')); r.dados(dados('a', 0, 'x'));
  r.repor(null);
  assert.deepEqual([...abertos], [[P('a'), 'x']]);
});

test('receptor: ignora terminal de outro projeto, mensagem inválida, outros eventos e texto de painel fechado', () => {
  const { r, historia } = tela();
  r.repor({ disponivel: true, motivo: null, ativos: [ativo('a', 'x', 't9'), { ...ativo('b', 'x'), entregues: 0 }] });
  for (const e of [iniciado('a', 't9'), { ...iniciado('c'), agentType: '' }, { tipo: 'terminal.estado', terminalId: 't1', estado: 'ocioso', ts: 1 }, null, encerrado('z')]) r.evento(e);
  r.dados(dados('a', 0, 'x')); r.dados(dados('a', -1, 'x')); r.dados(undefined);
  assert.deepEqual(historia, []);
});

test('receptor: painel dispensado não volta, nem ao abrir a tela de novo; o fim dele limpa a lembrança', () => {
  const { r, historia, dispensados } = tela();
  r.repor(retrato(ativo('a', 'x'), ativo('b', 'y')));
  r.dispensar(P('a'));
  r.dados(dados('a', 1, 'mais')); r.evento(iniciado('a'));
  assert.deepEqual(historia.slice(4), ['fechar a']);
  const outra = tela(dispensados);
  outra.r.repor(retrato(ativo('a', 'x'), ativo('b', 'y')));
  assert.deepEqual([...outra.abertos.keys()], [P('b')]);
  outra.r.evento(encerrado('a'));
  assert.equal(dispensados.size, 0);
});

test('receptor: dispensados que terminaram com a tela fechada são esquecidos ao abri-la; sem resposta do main, não', () => {
  const dispensados = new Map([[P('a'), 1], [P('b', 't9'), 1]]);
  tela(dispensados).r.repor(null);
  assert.equal(dispensados.size, 2);
  tela(dispensados).r.repor(retrato(ativo('b', 'x', 't9')));
  assert.deepEqual([...dispensados.keys()], [P('b', 't9')]);
});

test('receptor: dispensado que começou outra execução com a tela fechada volta a ter painel; a mesma execução, não', () => {
  const { r, dispensados } = tela();
  r.repor(retrato(ativo('a', 'x'), ativo('b', 'y')));
  r.dispensar(P('a')); r.dispensar(P('b'));
  const outra = tela(dispensados);
  outra.r.repor(retrato({ ...ativo('a', 'novo'), iniciadoEm: 5 }, ativo('b', 'y')));
  assert.deepEqual([[...outra.abertos], [...dispensados.keys()]], [[[P('a'), 'novo']], [P('b')]]);
});

test('receptor: fechar a aba fecha só os painéis dela, e o que ainda chega deles é ignorado', () => {
  const { r, abertos } = tela();
  r.repor(retrato(ativo('a', 'x'), ativo('b', 'y'), ativo('c', 'z', 't2')));
  r.fecharTerminal('t1');
  r.dados(dados('a', 1, 'mais')); r.evento(encerrado('a')); r.evento(encerrado('b'));
  assert.deepEqual([...abertos], [[P('c', 't2'), 'z']]);
});
