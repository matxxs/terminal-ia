import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aceitaEntrada, anuncioDeTransicao, aposReproducao, contarEmExecucao, criarRegistroEstados, destinoF6, deveRedimensionar,
  ehRespostaAutomatica, estadoAoMontar, layoutGrade, notaDoEstado, opcoesNovoTerminal, posicaoDeInsercao,
  precisaConfirmarFechar, proximoFoco, rotuloRecolher, textoRamo, textoRodape, atalhoAreaTransferencia, dicaDoTerminal,
  DICA_F6_RODAPE, acoesParaFocar, assinaturaTerminais, atendeFocoPendente,
} from '../src/renderer/telas/terminais-logica.ts';
import { CORES_ANSI, temaXterm } from '../src/renderer/componentes/xterm-tema.ts';
import { TEMAS, razaoContraste } from '../src/shared/temas.ts';
import type { Evento } from '../src/shared/eventos.ts';

const estado = (terminalId: string, e: 'ocupado' | 'ocioso' | 'pergunta' | 'encerrado' | 'indisponivel'): Evento =>
  ({ tipo: 'terminal.estado', terminalId, estado: e, ts: 1 });

test('registro guarda o estado de ids que a tela ainda não montou e devolve só transições', () => {
  const r = criarRegistroEstados();
  assert.equal(r.obter('a'), null);
  assert.deepEqual(r.aplicar(estado('a', 'indisponivel')), { id: 'a', anterior: null, novo: 'indisponivel' });
  assert.equal(r.obter('a'), 'indisponivel');
  assert.equal(r.aplicar(estado('a', 'indisponivel')), null); // repetido não é transição
  assert.deepEqual(r.aplicar(estado('a', 'encerrado')), { id: 'a', anterior: 'indisponivel', novo: 'encerrado' });
  assert.equal(r.aplicar({ tipo: 'agente.tokens', terminalId: 'a', entrada: 1, saida: 2, ts: 1 }), null);
  r.esquecer('a');
  assert.equal(r.obter('a'), null);
});

test('registro ignora evento malformado sem lançar', () => {
  const r = criarRegistroEstados();
  assert.equal(r.aplicar({ tipo: 'terminal.estado', terminalId: '', estado: 'ocioso', ts: 1 } as Evento), null);
  assert.equal(r.aplicar(null as unknown as Evento), null);
  assert.equal(r.aplicar({ tipo: 'terminal.estado', terminalId: 'x', estado: 'zumbi', ts: 1 } as unknown as Evento), null);
});

test('aposReproducao descarta pedaços que já estão no fim da reprodução (ordem do IPC preservada)', () => {
  assert.deepEqual(aposReproducao('prompt> abc', ['ab', 'c']), []);
  assert.deepEqual(aposReproducao('prompt> abc', ['c']), []);
});

test('aposReproducao mantém, em ordem, os pedaços que a reprodução não contém', () => {
  assert.deepEqual(aposReproducao('', ['x', 'y']), ['x', 'y']);
  assert.deepEqual(aposReproducao('prompt>', ['x', 'y']), ['x', 'y']);
  // parte já incluída (a) e parte nova (b, c): só a parte nova é escrita
  assert.deepEqual(aposReproducao('...a', ['a', 'b', 'c']), ['b', 'c']);
  assert.deepEqual(aposReproducao('abc', []), []);
});

test('contarEmExecucao conta trabalhando e precisando de resposta', () => {
  assert.equal(contarEmExecucao(['ocupado', 'pergunta', 'ocioso', 'encerrado', 'indisponivel', null]), 2);
  assert.equal(contarEmExecucao([]), 0);
});

test('textoRodape com plural e singular, sem o nome do projeto (o h1 já mostra)', () => {
  assert.equal(textoRodape({ total: 3, emExecucao: 2, recolhidos: 1 }), '3 terminais · 2 em execução · 1 painel recolhido');
  assert.equal(textoRodape({ total: 1, emExecucao: 0, recolhidos: 0 }), '1 terminal · 0 em execução · 0 painéis recolhidos');
  assert.equal(textoRodape({ total: 4, emExecucao: 4, recolhidos: 2 }), '4 terminais · 4 em execução · 2 painéis recolhidos');
  assert.equal(textoRodape({ total: 0, emExecucao: 0, recolhidos: 0 }), 'Nenhum terminal');
});

test('DICA_F6_RODAPE diz para onde o F6 leva', () => {
  assert.equal(DICA_F6_RODAPE, 'F6 sai do terminal para o próximo cartão ou Novo terminal');
});

test('dicaDoTerminal: vivo explica a digitação; encerrado ou indisponível avisa que é só leitura', () => {
  const vivo = dicaDoTerminal(true);
  assert.match(vivo, /^Digite direto no terminal\./);
  assert.match(vivo, /F6 sai do terminal para o cabeçalho do próximo cartão ou para Novo terminal/);
  assert.match(vivo, /Shift\+F6/);
  assert.match(vivo, /Ctrl\+Shift\+V cola/);
  const morto = dicaDoTerminal(false);
  assert.match(morto, /^Terminal somente leitura: a digitação é ignorada\./);
  assert.doesNotMatch(morto, /Digite direto/);
  assert.doesNotMatch(morto, /cola/); // nada a colar num terminal que não recebe entrada
  assert.match(morto, /F6 sai do terminal/);
  assert.match(morto, /Ctrl\+Shift\+C copia/);
});

test('anuncioDeTransicao só fala de pergunta e indisponível, e só na transição', () => {
  assert.equal(anuncioDeTransicao('1 · Codex', 'ocupado', 'pergunta'), '1 · Codex precisa da sua resposta');
  assert.equal(anuncioDeTransicao('1 · Codex', null, 'pergunta'), '1 · Codex precisa da sua resposta');
  assert.equal(anuncioDeTransicao('1 · Codex', 'pergunta', 'pergunta'), null);
  assert.equal(anuncioDeTransicao('2 · Gemini', null, 'indisponivel'), 'Não foi possível iniciar 2 · Gemini.');
  assert.equal(anuncioDeTransicao('1 · Codex', 'ocioso', 'ocupado'), null);
  assert.equal(anuncioDeTransicao('1 · Codex', 'ocupado', 'encerrado'), null);
});

test('confirmar ao fechar só quando o terminal pode estar vivo', () => {
  assert.equal(precisaConfirmarFechar('ocupado'), true);
  assert.equal(precisaConfirmarFechar('ocioso'), true);
  assert.equal(precisaConfirmarFechar('pergunta'), true);
  assert.equal(precisaConfirmarFechar(null), true);
  assert.equal(precisaConfirmarFechar('encerrado'), false);
  assert.equal(precisaConfirmarFechar('indisponivel'), false);
});

test('notaDoEstado explica só terminal encerrado ou indisponível', () => {
  assert.match(notaDoEstado('indisponivel') ?? '', /CLI está instalada.*feche este terminal e crie outro/);
  assert.match(notaDoEstado('encerrado') ?? '', /processo terminou ou o app foi fechado/);
  assert.match(notaDoEstado('encerrado') ?? '', /Abra um novo terminal/);
  for (const e of ['ocupado', 'ocioso', 'pergunta', null] as const) assert.equal(notaDoEstado(e), null);
});

test('opcoesNovoTerminal: quatro CLIs na ordem fixa, ausentes indisponíveis, terminal comum sempre disponível no fim', () => {
  const o = opcoesNovoTerminal([
    { tipo: 'claude', nome: 'Claude Code', caminho: 'C:/c' },
    { tipo: 'gemini', nome: 'Gemini', caminho: null },
  ]);
  assert.deepEqual(o.map((x) => x.tipo), ['claude', 'codex', 'gemini', 'opencode', 'comum']);
  assert.deepEqual(o.map((x) => x.disponivel), [true, false, false, false, true]);
  assert.equal(o[1]!.situacao, 'não encontrada');
  assert.equal(o[0]!.situacao, null);
  assert.equal(o[4]!.nome, 'Terminal');
  assert.equal(o[4]!.logo, null);
});

test('deveRedimensionar nunca manda tamanho zero, inválido ou repetido', () => {
  assert.equal(deveRedimensionar(null, { cols: 80, rows: 24 }), true);
  assert.equal(deveRedimensionar({ cols: 80, rows: 24 }, { cols: 80, rows: 24 }), false);
  assert.equal(deveRedimensionar({ cols: 80, rows: 24 }, { cols: 100, rows: 24 }), true);
  assert.equal(deveRedimensionar(null, { cols: 0, rows: 24 }), false);
  assert.equal(deveRedimensionar(null, { cols: 80, rows: 0 }), false);
  assert.equal(deveRedimensionar(null, { cols: Number.NaN, rows: 24 }), false);
});

test('posicaoDeInsercao mantém a ordem ao mover painéis entre a grade e a faixa', () => {
  assert.equal(posicaoDeInsercao([], 5), 0);
  assert.equal(posicaoDeInsercao([1, 3, 7], 0), 0);
  assert.equal(posicaoDeInsercao([1, 3, 7], 4), 2);
  assert.equal(posicaoDeInsercao([1, 3, 7], 9), 3);
  // filho da grade que não é painel de CLI (-1) continua ao lado do painel de antes
  assert.equal(posicaoDeInsercao([0, -1, 2], 1), 2);
});

test('proximoFoco após fechar: o seguinte, senão o anterior, senão nenhum', () => {
  assert.equal(proximoFoco(['a', 'b', 'c'], 'b'), 'c');
  assert.equal(proximoFoco(['a', 'b', 'c'], 'c'), 'b');
  assert.equal(proximoFoco(['a'], 'a'), null);
  assert.equal(proximoFoco(['a', 'b'], 'z'), null);
});

test('temaXterm usa os tokens do tema e corrige branco/preto em tema claro', () => {
  const tokens: Record<string, string> = {
    '--fundo': '#111111', '--texto': '#eeeeee', '--suave': '#aaaaaa', '--acento': '#5865f2', '--acento-texto': '#a5adff',
    '--verde': '#00ff00', '--amarelo': '#ffff00', '--vermelho': '#ff0000', '--borda': '#444444',
  };
  const ler = (t: string): string => tokens[t] ?? '';
  const escuro = temaXterm(ler, false);
  assert.equal(escuro.background, '#111111');
  assert.equal(escuro.foreground, '#eeeeee');
  assert.equal(escuro.cursor, '#eeeeee');
  assert.equal(escuro.red, '#ff0000');
  assert.equal(escuro.green, '#00ff00');
  assert.equal(escuro.yellow, '#ffff00');
  assert.equal(escuro.blue, '#a5adff');
  assert.equal(escuro.selectionBackground, '#5865f266');
  assert.equal(escuro.white, undefined); // escuro: mantém o branco padrão do xterm
  const claro = temaXterm(ler, true);
  assert.equal(claro.white, '#aaaaaa');
  assert.equal(claro.brightWhite, '#eeeeee');
  assert.equal(claro.black, '#eeeeee');
  // token ausente não vira cor inválida
  const vazio = temaXterm(() => '', false);
  assert.equal(vazio.background, undefined);
  assert.equal(vazio.selectionBackground, undefined);
});

test('estadoAoMontar: o instantâneo do main vence; null (ainda sem estado) mantém o atual', () => {
  assert.equal(estadoAoMontar(null, 'encerrado'), 'encerrado');
  assert.equal(estadoAoMontar('ocupado', 'pergunta'), 'pergunta');
  assert.equal(estadoAoMontar('ocupado', null), 'ocupado');
  assert.equal(estadoAoMontar(null, null), null);
});

test('terminal sem PTY (encerrado) fecha sem confirmar e explica como continuar', () => {
  const e = estadoAoMontar(null, 'encerrado');
  assert.equal(precisaConfirmarFechar(e), false);
  assert.match(notaDoEstado(e) ?? '', /novo terminal/);
});

test('atalhoAreaTransferencia: Ctrl+Shift+C copia e Ctrl+Shift+V cola; o resto segue para a CLI', () => {
  const t = (key: string, code: string, mod: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } = {}) => ({
    type: 'keydown', key, code, ctrlKey: !!mod.ctrl, shiftKey: !!mod.shift, altKey: !!mod.alt, metaKey: !!mod.meta,
  });
  assert.equal(atalhoAreaTransferencia(t('C', 'KeyC', { ctrl: true, shift: true })), 'copiar');
  assert.equal(atalhoAreaTransferencia(t('V', 'KeyV', { ctrl: true, shift: true })), 'colar');
  // layout que muda a letra: vale a tecla física
  assert.equal(atalhoAreaTransferencia(t('с', 'KeyC', { ctrl: true, shift: true })), 'copiar');
  assert.equal(atalhoAreaTransferencia({ ...t('V', 'KeyV', { ctrl: true, shift: true }), type: 'keyup' }), 'colar');
  // Ctrl+C (interromper), Ctrl+V, Ctrl+Alt+Shift+C, F6 e letras soltas não são atalhos do app
  assert.equal(atalhoAreaTransferencia(t('c', 'KeyC', { ctrl: true })), null);
  assert.equal(atalhoAreaTransferencia(t('v', 'KeyV', { ctrl: true })), null);
  assert.equal(atalhoAreaTransferencia(t('C', 'KeyC', { ctrl: true, shift: true, alt: true })), null);
  assert.equal(atalhoAreaTransferencia(t('C', 'KeyC', { ctrl: true, shift: true, meta: true })), null);
  assert.equal(atalhoAreaTransferencia(t('F6', 'F6')), null);
  assert.equal(atalhoAreaTransferencia(t('C', 'KeyC', { shift: true })), null);
});

test('textoRamo: ramo lido, sem git e qualquer falha silenciosa como "sem git"', () => {
  assert.equal(textoRamo({ ok: true, dados: 'main' }), 'ramo main');
  assert.equal(textoRamo({ ok: true, dados: '0123456' }), 'ramo 0123456');
  assert.equal(textoRamo({ ok: true, dados: null }), 'sem git');
  assert.equal(textoRamo({ ok: false, erro: 'Projeto não encontrado.' }), 'sem git');
  assert.equal(textoRamo(null), 'sem git');
});

test('rotuloRecolher acompanha o estado do painel', () => {
  assert.equal(rotuloRecolher('Codex', false), 'Recolher Codex');
  assert.equal(rotuloRecolher('Codex', true), 'Expandir Codex');
});

test('ehRespostaAutomatica reconhece só respostas do terminal, não digitação', () => {
  for (const r of ['\x1b[24;1R', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[0n', '\x1b[?2004;2$y', '\x1b[?0u',
    '\x1b]11;rgb:1e1e/1f1f/2323\x1b\\', '\x1b]10;rgb:ffff/ffff/ffff\x07', '\x1b[24;1R\x1b[?1;2c']) {
    assert.equal(ehRespostaAutomatica(r), true, JSON.stringify(r));
  }
  for (const d of ['', 'a', '\r', 'ls\r', '\x1b', '\x1b[A', '\x1b[15~', '\x1b[24;1Rx', '\x1b[200~colado\x1b[201~']) {
    assert.equal(ehRespostaAutomatica(d), false, JSON.stringify(d));
  }
});

const abertos = (...ids: string[]) => ids.map((id) => ({ id, recolhido: false }));

test('destinoF6 com 3 painéis: cabeçalho -> terminal -> cabeçalho do próximo, com volta ao cabeçalho da página', () => {
  const c = abertos('a', 'b', 'c');
  assert.deepEqual(destinoF6(c, { tipo: 'pagina' }, false), { tipo: 'cab', id: 'a' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'a' }, false), { tipo: 'xterm', id: 'a' });
  assert.deepEqual(destinoF6(c, { tipo: 'xterm', id: 'a' }, false), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'b' }, false), { tipo: 'xterm', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'xterm', id: 'b' }, false), { tipo: 'cab', id: 'c' });
  assert.deepEqual(destinoF6(c, { tipo: 'xterm', id: 'c' }, false), { tipo: 'pagina' }); // último: volta ao topo
});

test('destinoF6 com Shift: caminho inverso, também circular', () => {
  const c = abertos('a', 'b', 'c');
  assert.deepEqual(destinoF6(c, { tipo: 'xterm', id: 'b' }, true), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'b' }, true), { tipo: 'xterm', id: 'a' });
  assert.deepEqual(destinoF6(c, { tipo: 'xterm', id: 'a' }, true), { tipo: 'cab', id: 'a' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'a' }, true), { tipo: 'pagina' });
  assert.deepEqual(destinoF6(c, { tipo: 'pagina' }, true), { tipo: 'xterm', id: 'c' }); // volta ao último
});

test('destinoF6: painel recolhido continua parada pelo cabeçalho, sem parada no terminal', () => {
  const c = [{ id: 'a', recolhido: false }, { id: 'b', recolhido: true }, { id: 'c', recolhido: false }];
  assert.deepEqual(destinoF6(c, { tipo: 'xterm', id: 'a' }, false), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'b' }, false), { tipo: 'cab', id: 'c' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'c' }, true), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'b' }, true), { tipo: 'xterm', id: 'a' });
  // todos recolhidos: só cabeçalhos e a página
  const r = [{ id: 'a', recolhido: true }, { id: 'b', recolhido: true }];
  assert.deepEqual(destinoF6(r, { tipo: 'cab', id: 'b' }, false), { tipo: 'pagina' });
});

test('destinoF6 com painel maximizado (só ele visível) e com um painel só', () => {
  const max = abertos('b');
  assert.deepEqual(destinoF6(max, { tipo: 'xterm', id: 'b' }, false), { tipo: 'pagina' });
  assert.deepEqual(destinoF6(max, { tipo: 'pagina' }, false), { tipo: 'cab', id: 'b' });
  // foco num painel escondido pela maximização conta como fora da lista
  assert.deepEqual(destinoF6(max, { tipo: 'cab', id: 'a' }, false), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(max, { tipo: 'xterm', id: 'a' }, true), { tipo: 'xterm', id: 'b' });
  const um = abertos('a');
  assert.deepEqual(destinoF6(um, { tipo: 'cab', id: 'a' }, false), { tipo: 'xterm', id: 'a' });
  assert.deepEqual(destinoF6(um, { tipo: 'xterm', id: 'a' }, false), { tipo: 'pagina' });
  assert.deepEqual(destinoF6(um, { tipo: 'xterm', id: 'a' }, true), { tipo: 'cab', id: 'a' });
  assert.deepEqual(destinoF6(um, { tipo: 'pagina' }, true), { tipo: 'xterm', id: 'a' });
});

test('destinoF6 sem painéis e com foco fora das paradas', () => {
  assert.deepEqual(destinoF6([], { tipo: 'pagina' }, false), { tipo: 'pagina' });
  assert.deepEqual(destinoF6([], { tipo: 'fora' }, true), { tipo: 'pagina' });
  assert.deepEqual(destinoF6(abertos('a', 'b'), { tipo: 'fora' }, false), { tipo: 'cab', id: 'a' });
  assert.deepEqual(destinoF6(abertos('a', 'b'), { tipo: 'fora' }, true), { tipo: 'xterm', id: 'b' });
});

test('layoutGrade: 1 ocupa tudo, 2 lado a lado, 3 com um alto à esquerda e dois empilhados, 4 em 2x2', () => {
  const um = layoutGrade(1);
  assert.equal(um.colunas, 'minmax(0, 1fr)');
  assert.equal(um.linhas, 'minmax(0, 1fr)');
  assert.equal(um.areas, '"a"');
  assert.deepEqual(um.nomes, ['a']);
  const dois = layoutGrade(2);
  assert.equal(dois.colunas, 'repeat(2, minmax(0, 1fr))');
  assert.equal(dois.linhas, 'minmax(0, 1fr)');
  assert.equal(dois.areas, '"a b"');
  assert.deepEqual(dois.nomes, ['a', 'b']);
  const tres = layoutGrade(3);
  assert.equal(tres.colunas, 'repeat(2, minmax(0, 1fr))');
  assert.equal(tres.linhas, 'repeat(2, minmax(0, 1fr))');
  assert.equal(tres.areas, '"a b" "a c"'); // o primeiro ocupa a coluna esquerda inteira
  assert.deepEqual(tres.nomes, ['a', 'b', 'c']);
  const quatro = layoutGrade(4);
  assert.equal(quatro.colunas, 'repeat(2, minmax(0, 1fr))');
  assert.equal(quatro.linhas, 'repeat(2, minmax(0, 1fr))');
  assert.equal(quatro.areas, '"a b" "c d"');
  assert.deepEqual(quatro.nomes, ['a', 'b', 'c', 'd']);
});

test('layoutGrade: 5 ou mais em colunas automáticas de no mínimo 360px e linhas iguais', () => {
  for (const n of [5, 6, 9, 20]) {
    const l = layoutGrade(n);
    assert.equal(l.colunas, 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', String(n));
    assert.equal(l.linhas, 'none');
    assert.equal(l.areas, 'none');
    assert.deepEqual(l.nomes, []); // posição automática, na ordem do DOM
    assert.equal(l.linhasAuto, 'minmax(160px, 1fr)'); // linhas iguais; abaixo de 160px a lista rola
  }
});

test('layoutGrade: zero ou valor inválido cai no layout de um painel; até 4 as linhas automáticas não criam sobra', () => {
  for (const n of [0, -1, Number.NaN, 1.5]) assert.deepEqual(layoutGrade(n), layoutGrade(1), String(n));
  for (const n of [1, 2, 3, 4]) assert.equal(layoutGrade(n).linhasAuto, 'minmax(0, 1fr)', String(n));
  // toda área nomeada é usada exatamente por um painel
  for (const n of [1, 2, 3, 4]) {
    const l = layoutGrade(n);
    const usadas = new Set(l.areas.replace(/"/g, '').split(/\s+/));
    assert.deepEqual([...usadas].sort(), [...l.nomes].sort(), String(n));
  }
});

test('aceitaEntrada: terminal encerrado ou indisponível não recebe digitação', () => {
  for (const e of ['ocupado', 'ocioso', 'pergunta', null] as const) assert.equal(aceitaEntrada(e), true, String(e));
  assert.equal(aceitaEntrada('encerrado'), false);
  assert.equal(aceitaEntrada('indisponivel'), false);
});

const kebab = (s: string): string => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

test('cores ANSI definidas pelo app têm contraste >= 4,5:1 sobre o fundo do terminal nos 10 temas', () => {
  for (const t of TEMAS) {
    const valores = t as unknown as Record<string, string>;
    const ler = (token: string): string => {
      const chave = Object.keys(valores).find((k) => '--' + kebab(k) === token);
      return chave ? valores[chave]! : '';
    };
    const tema = temaXterm(ler, !t.escuro) as Record<string, string | undefined>;
    assert.equal(tema.background, t.fundo, t.id);
    assert.ok(razaoContraste(tema.foreground!, t.fundo) >= 4.5, `${t.id} foreground`);
    const definidas = CORES_ANSI.filter((k) => tema[k] !== undefined);
    // claro: as 16 cores; escuro: todas menos preto/branco/branco-claro (padrão do xterm, feitas para fundo escuro)
    assert.equal(definidas.length, t.escuro ? 13 : 16, `${t.id}: ${definidas.join(',')}`);
    for (const k of definidas) {
      const r = razaoContraste(tema[k]!, t.fundo);
      assert.ok(r >= 4.5, `${t.id} ${k} ${tema[k]} ${r.toFixed(2)}`);
    }
  }
});

test('registro avisa o ouvinte só nas transições (a barra lateral troca o texto do status)', () => {
  const vistas: string[] = [];
  const r = criarRegistroEstados((t) => { vistas.push(`${t.id}:${t.anterior}>${t.novo}`); });
  r.aplicar(estado('a', 'ocupado'));
  r.aplicar(estado('a', 'ocupado'));
  r.aplicar(estado('a', 'pergunta'));
  r.aplicar(null as unknown as Evento);
  assert.deepEqual(vistas, ['a:null>ocupado', 'a:ocupado>pergunta']);
});

test('acoesParaFocar: ir a um terminal expande o recolhido e sai do maximizado que o esconde', () => {
  assert.deepEqual(acoesParaFocar('a', { recolhido: false, maximizado: null }), { expandir: false, restaurar: false });
  assert.deepEqual(acoesParaFocar('a', { recolhido: true, maximizado: null }), { expandir: true, restaurar: false });
  assert.deepEqual(acoesParaFocar('a', { recolhido: false, maximizado: 'b' }), { expandir: false, restaurar: true });
  assert.deepEqual(acoesParaFocar('a', { recolhido: true, maximizado: 'b' }), { expandir: true, restaurar: true });
  // o próprio terminal maximizado já está à vista: continua maximizado
  assert.deepEqual(acoesParaFocar('a', { recolhido: false, maximizado: 'a' }), { expandir: false, restaurar: false });
});

test('atendeFocoPendente: só se o foco continua onde o clique na barra lateral o deixou', () => {
  // navegou de outra tela: irPara deixou o foco no conteúdo principal
  assert.equal(atendeFocoPendente('a', { local: 'principal' }), true);
  // o item clicado foi redesenhado e o foco caiu no body: ninguém mexeu
  assert.equal(atendeFocoPendente('a', { local: 'nenhum' }), true);
  // a tela ainda carregava e o foco está no próprio item clicado
  assert.equal(atendeFocoPendente('a', { local: 'elemento', foco: 'lt-term-a' }), true);
  // foi para outro terminal da lista, outro botão, um campo ou o modal: não rouba o foco
  assert.equal(atendeFocoPendente('a', { local: 'elemento', foco: 'lt-term-b' }), false);
  assert.equal(atendeFocoPendente('a', { local: 'elemento', foco: 'tt-novo' }), false);
  assert.equal(atendeFocoPendente('a', { local: 'elemento' }), false);
  assert.equal(atendeFocoPendente(null, { local: 'principal' }), false);
});

test('assinaturaTerminais muda ao criar, fechar ou renomear; não muda com os mesmos dados', () => {
  const t = (id: string, nome: string | null = null) => ({ id, nome });
  const base = assinaturaTerminais([t('a'), t('b')]);
  assert.equal(assinaturaTerminais([t('a'), t('b')]), base);
  assert.notEqual(assinaturaTerminais([t('a')]), base);
  assert.notEqual(assinaturaTerminais([t('a'), t('b'), t('c')]), base);
  assert.notEqual(assinaturaTerminais([t('a'), t('b', 'revisor')]), base);
  // nome vazio e sem nome são o mesmo; separadores no nome não confundem dois terminais com um
  assert.notEqual(assinaturaTerminais([t('a', 'x')]), assinaturaTerminais([t('a'), t('x')]));
});
