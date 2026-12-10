import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anuncioDeTransicao, aposReproducao, contarEmExecucao, criarRegistroEstados, destinoF6, deveRedimensionar,
  ehRespostaAutomatica, estadoAoMontar, notaDoEstado, opcoesNovoTerminal, posicaoDeInsercao, precisaConfirmarFechar,
  proximoFoco, rotuloMensagem, rotuloRecolher, textoRamo, textoRodape, ATRASO_ENTER_MS, criarEnvioMensagem,
  atalhoAreaTransferencia,
} from '../src/renderer/telas/terminais-logica.ts';
import { CORES_ANSI, temaXterm } from '../src/renderer/componentes/xterm-tema.ts';
import { TEMAS, razaoContraste } from '../src/shared/temas.ts';
import type { Evento } from '../src/shared/eventos.ts';

const estado = (terminalId: string, e: 'ocupado' | 'ocioso' | 'pergunta' | 'encerrado' | 'indisponivel'): Evento =>
  ({ tipo: 'terminal.estado', terminalId, estado: e, ts: 1 });

test('registro guarda o estado de ids que ainda não têm cartão e devolve só transições', () => {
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

test('textoRodape com plural e singular', () => {
  assert.equal(textoRodape({ total: 3, emExecucao: 2, recolhidos: 1, projeto: 'api-pedidos' }),
    '3 terminais em api-pedidos · 2 em execução · 1 recolhido');
  assert.equal(textoRodape({ total: 1, emExecucao: 0, recolhidos: 0, projeto: 'p' }),
    '1 terminal em p · 0 em execução · 0 recolhidos');
  assert.equal(textoRodape({ total: 4, emExecucao: 4, recolhidos: 2, projeto: 'p' }),
    '4 terminais em p · 4 em execução · 2 recolhidos');
  assert.equal(textoRodape({ total: 0, emExecucao: 0, recolhidos: 0, projeto: 'p' }), 'Nenhum terminal em p');
});

test('anuncioDeTransicao só fala de pergunta e indisponível, e só na transição', () => {
  assert.equal(anuncioDeTransicao('1 · Codex', 'ocupado', 'pergunta'), '1 · Codex precisa da sua resposta');
  assert.equal(anuncioDeTransicao('1 · Codex', null, 'pergunta'), '1 · Codex precisa da sua resposta');
  assert.equal(anuncioDeTransicao('1 · Codex', 'pergunta', 'pergunta'), null);
  assert.equal(anuncioDeTransicao('2 · Gemini CLI', null, 'indisponivel'), 'Não foi possível iniciar 2 · Gemini CLI.');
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
  assert.match(notaDoEstado('indisponivel') ?? '', /CLI está instalada/);
  assert.match(notaDoEstado('encerrado') ?? '', /processo terminou ou o app foi fechado/);
  assert.match(notaDoEstado('encerrado') ?? '', /Abra um novo terminal/);
  for (const e of ['ocupado', 'ocioso', 'pergunta', null] as const) assert.equal(notaDoEstado(e), null);
});

test('rótulo da caixa de mensagem por tipo', () => {
  assert.equal(rotuloMensagem('claude'), 'Enviar mensagem para Claude Code');
  assert.equal(rotuloMensagem('codex'), 'Enviar mensagem para Codex');
  assert.equal(rotuloMensagem('gemini'), 'Enviar mensagem para Gemini CLI');
  assert.equal(rotuloMensagem('opencode'), 'Enviar mensagem para OpenCode');
  assert.equal(rotuloMensagem('comum'), 'Enviar comando para o terminal');
});

test('opcoesNovoTerminal: quatro CLIs na ordem fixa, ausentes indisponíveis, terminal comum sempre disponível no fim', () => {
  const o = opcoesNovoTerminal([
    { tipo: 'claude', nome: 'Claude Code', caminho: 'C:/c' },
    { tipo: 'gemini', nome: 'Gemini CLI', caminho: null },
  ]);
  assert.deepEqual(o.map((x) => x.tipo), ['claude', 'codex', 'gemini', 'opencode', 'comum']);
  assert.deepEqual(o.map((x) => x.disponivel), [true, false, false, false, true]);
  assert.equal(o[1]!.situacao, 'não encontrada');
  assert.equal(o[0]!.situacao, null);
  assert.equal(o[4]!.nome, 'Terminal comum');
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

test('posicaoDeInsercao mantém a ordem de criação ao mover cartões', () => {
  assert.equal(posicaoDeInsercao([], 5), 0);
  assert.equal(posicaoDeInsercao([1, 3, 7], 0), 0);
  assert.equal(posicaoDeInsercao([1, 3, 7], 4), 2);
  assert.equal(posicaoDeInsercao([1, 3, 7], 9), 3);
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

test('mensagem: texto numa escrita e o Enter em outra depois do intervalo; vazio não envia; Enter duplo é ignorado', () => {
  const escritas: string[] = [];
  const agendados: { fn: () => void; ms: number }[] = [];
  const envio = criarEnvioMensagem((d) => escritas.push(d), (fn, ms) => { agendados.push({ fn, ms }); });
  assert.equal(ATRASO_ENTER_MS, 40);
  assert.equal(envio.enviar(''), false);
  assert.equal(envio.enviar('   '), false);
  assert.deepEqual(escritas, []);
  assert.equal(envio.enviar('explique o projeto'), true);
  assert.deepEqual(escritas, ['explique o projeto']); // sem '\r' junto: não vira colagem
  assert.deepEqual(agendados.map((a) => a.ms), [ATRASO_ENTER_MS]);
  assert.equal(envio.ocupado(), true);
  assert.equal(envio.enviar('outra'), false); // Enter de novo durante o intervalo
  assert.deepEqual(escritas, ['explique o projeto']);
  agendados[0]!.fn();
  assert.deepEqual(escritas, ['explique o projeto', '\r']);
  assert.equal(envio.ocupado(), false);
  assert.equal(envio.enviar('segunda'), true);
  assert.deepEqual(escritas, ['explique o projeto', '\r', 'segunda']);
});

test('mensagem com o relógio padrão: o Enter sai só depois de ~40 ms', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const escritas: string[] = [];
  const envio = criarEnvioMensagem((d) => escritas.push(d));
  envio.enviar('ls');
  t.mock.timers.tick(ATRASO_ENTER_MS - 1);
  assert.deepEqual(escritas, ['ls']);
  t.mock.timers.tick(1);
  assert.deepEqual(escritas, ['ls', '\r']);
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

test('rotuloRecolher acompanha o estado do cartão', () => {
  assert.equal(rotuloRecolher('1 · Codex', false), 'Recolher 1 · Codex');
  assert.equal(rotuloRecolher('1 · Codex', true), 'Expandir 1 · Codex');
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

test('destinoF6 com 3 cartões: xterm -> mensagem -> próximo cabeçalho, com volta ao cabeçalho da página', () => {
  const c = abertos('a', 'b', 'c');
  assert.deepEqual(destinoF6(c, { tipo: 'xterm', id: 'a' }, false), { tipo: 'msg', id: 'a' });
  assert.deepEqual(destinoF6(c, { tipo: 'msg', id: 'a' }, false), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'b' }, false), { tipo: 'msg', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'xterm', id: 'b' }, false), { tipo: 'msg', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'msg', id: 'c' }, false), { tipo: 'pagina' }); // última: volta ao topo
  assert.deepEqual(destinoF6(c, { tipo: 'pagina' }, false), { tipo: 'cab', id: 'a' });
});

test('destinoF6 com Shift: caminho inverso', () => {
  const c = abertos('a', 'b', 'c');
  assert.deepEqual(destinoF6(c, { tipo: 'xterm', id: 'b' }, true), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'msg', id: 'b' }, true), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'b' }, true), { tipo: 'msg', id: 'a' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'a' }, true), { tipo: 'pagina' });
  assert.deepEqual(destinoF6(c, { tipo: 'pagina' }, true), { tipo: 'msg', id: 'c' });
});

test('destinoF6 pula a caixa de mensagem de cartão recolhido', () => {
  const c = [{ id: 'a', recolhido: false }, { id: 'b', recolhido: true }, { id: 'c', recolhido: false }];
  assert.deepEqual(destinoF6(c, { tipo: 'msg', id: 'a' }, false), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'b' }, false), { tipo: 'cab', id: 'c' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'c' }, true), { tipo: 'cab', id: 'b' });
  assert.deepEqual(destinoF6(c, { tipo: 'cab', id: 'b' }, true), { tipo: 'msg', id: 'a' });
});

test('destinoF6 com cartão maximizado (só ele visível) e com um cartão só', () => {
  const max = abertos('b');
  assert.deepEqual(destinoF6(max, { tipo: 'msg', id: 'b' }, false), { tipo: 'pagina' });
  assert.deepEqual(destinoF6(max, { tipo: 'pagina' }, false), { tipo: 'cab', id: 'b' });
  // foco num cartão escondido pela maximização conta como fora da lista
  assert.deepEqual(destinoF6(max, { tipo: 'cab', id: 'a' }, false), { tipo: 'cab', id: 'b' });
  const um = abertos('a');
  assert.deepEqual(destinoF6(um, { tipo: 'xterm', id: 'a' }, false), { tipo: 'msg', id: 'a' });
  assert.deepEqual(destinoF6(um, { tipo: 'msg', id: 'a' }, false), { tipo: 'pagina' });
  assert.deepEqual(destinoF6(um, { tipo: 'pagina' }, true), { tipo: 'msg', id: 'a' });
});

test('destinoF6 sem cartões e com foco fora das paradas', () => {
  assert.deepEqual(destinoF6([], { tipo: 'pagina' }, false), { tipo: 'pagina' });
  assert.deepEqual(destinoF6([], { tipo: 'fora' }, true), { tipo: 'pagina' });
  assert.deepEqual(destinoF6(abertos('a', 'b'), { tipo: 'fora' }, false), { tipo: 'cab', id: 'a' });
  assert.deepEqual(destinoF6(abertos('a', 'b'), { tipo: 'fora' }, true), { tipo: 'msg', id: 'b' });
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
