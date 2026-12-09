import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anuncioDeTransicao, aposReproducao, contarEmExecucao, criarRegistroEstados, deveRedimensionar, notaDoEstado,
  opcoesNovoTerminal, posicaoDeInsercao, precisaConfirmarFechar, proximoFoco, rotuloMensagem, textoRodape,
} from '../src/renderer/telas/terminais-logica.ts';
import { temaXterm } from '../src/renderer/componentes/xterm-tema.ts';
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
  assert.match(notaDoEstado('encerrado') ?? '', /processo terminou/);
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
