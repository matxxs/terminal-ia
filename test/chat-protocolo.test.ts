import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LeitorLinhas } from '../src/main/chat/linhas.ts';
import { interpretarLinha, linhaInterromper, linhaPergunta } from '../src/main/chat/protocolo.ts';
import { Montador } from '../src/main/chat/montador.ts';
import type { Mudanca } from '../src/main/chat/montador.ts';

const ev = (event: object, extra: object = {}) => ({ type: 'stream_event', event, parent_tool_use_id: null, ...extra });
const inicio = (id: string) => ev({ type: 'message_start', message: { id, role: 'assistant', content: [] } });
const abre = (index: number, content_block: object) => ev({ type: 'content_block_start', index, content_block });
const abreTexto = (index = 0) => abre(index, { type: 'text', text: '' });
const delta = (texto: string, index = 0) => ev({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: texto } });
const fecha = (index = 0) => ev({ type: 'content_block_stop', index });
const assistente = (id: string, content: unknown, extra: object = {}) =>
  ({ type: 'assistant', message: { id, model: 'claude-x', role: 'assistant', content }, parent_tool_use_id: null, ...extra });
const texto = (t: string) => [{ type: 'text', text: t }];
const fim = (extra: object = {}) => ({ type: 'result', subtype: 'success', is_error: false, result: '', terminal_reason: 'completed', ...extra });

/** Passa as linhas pelo Montador e monta o texto como a tela faria: corta em `inicio` e cola o pedaço. */
function rodar(...linhas: unknown[]) {
  const m = new Montador();
  const mudancas: Mudanca[] = [];
  let tela = '';
  for (const l of linhas) {
    for (const item of interpretarLinha(typeof l === 'string' ? l : JSON.stringify(l))) {
      for (const x of m.receber(item)) {
        mudancas.push(x);
        if (x.tipo === 'texto') { assert.ok(x.inicio <= tela.length, 'sem buraco'); tela = tela.slice(0, x.inicio) + x.texto; }
      }
    }
  }
  const atividades = mudancas.flatMap((x) => (x.tipo === 'atividade' ? [x.atividade] : []));
  return { m, mudancas, tela, atividades };
}

// ---- linhas

function ler(blocos: (Buffer | string)[], limite?: number): string[] {
  const saida: string[] = [];
  const l = new LeitorLinhas((x) => saida.push(x), limite);
  for (const b of blocos) l.receber(typeof b === 'string' ? Buffer.from(b) : b);
  l.terminar();
  return saida;
}

test('linhas: cortadas em qualquer byte, inclusive no meio de acento e emoji', () => {
  const bruto = Buffer.from('{"a":"ação 👩‍💻"}\r\n\n  \n{"b":2}\n');
  for (let i = 0; i <= bruto.length; i++) assert.deepEqual(ler([bruto.subarray(0, i), bruto.subarray(i)]), ['{"a":"ação 👩‍💻"}', '{"b":2}']);
  assert.deepEqual(ler([...bruto].map((b) => Buffer.from([b]))), ['{"a":"ação 👩‍💻"}', '{"b":2}']);
});

test('linhas: UTF-8 inválido não derruba, e o resto sem fim de linha sai no fim', () => {
  assert.deepEqual(ler([Buffer.from([0x61, 0xc3, 0x0a]), Buffer.from([0xff, 0x62])]), ['a\ufffd', '\ufffdb']);
  assert.deepEqual(ler(['um\ndois']), ['um', 'dois']);
});

test('linhas: uma de 8 MB em pedaços de 64 KB chega inteira e sem custo quadrático', () => {
  const grande = Buffer.from(JSON.stringify({ t: 'x'.repeat(8 * 1024 * 1024) }) + '\n{"depois":1}\n');
  const blocos: Buffer[] = [];
  for (let i = 0; i < grande.length; i += 65536) blocos.push(grande.subarray(i, i + 65536));
  const t = performance.now();
  const r = ler(blocos);
  assert.equal(r.length, 2);
  assert.equal(r[0]!.length, 8 * 1024 * 1024 + 8);
  assert.ok(performance.now() - t < 1500);
});

test('linhas: acima do limite a linha é descartada e a seguinte continua valendo', () => {
  assert.deepEqual(ler(['a'.repeat(30), 'b'.repeat(30), '\nok\n', 'c'.repeat(200)], 50), ['ok']);
});

// ---- entrada

test('pergunta vai em JSON de uma linha, sem comando nem @arquivo do Claude, com o contexto em bloco separado', () => {
  const p = JSON.parse(linhaPergunta('resuma @C:/segredo.txt\n/model "x"', null));
  assert.equal(p.type, 'user');
  assert.equal(p.client_composed, true);
  assert.deepEqual(p.message, { role: 'user', content: [{ type: 'text', text: 'resuma @C:/segredo.txt\n/model "x"' }] });
  assert.deepEqual(JSON.parse(linhaPergunta('nova', 'antes')).message.content.map((b: { text: string }) => b.text), ['antes', 'nova']);
  for (const l of [linhaPergunta('a\nb\r\nc', 'd\ne'), linhaInterromper('r1')]) assert.match(l, /^[^\n]+\n$/);
  assert.deepEqual(JSON.parse(linhaInterromper('r1')), { type: 'control_request', request_id: 'r1', request: { subtype: 'interrupt' } });
  assert.equal(JSON.parse(linhaPergunta('metade \ud83d', null)).message.content[0].text, 'metade \ufffd', 'emoji partido não vira JSON que a API recusa');
});

// ---- resposta

test('resposta comum: pensa, escreve aos pedaços e termina; a mensagem completa não repete o texto', () => {
  const r = rodar({ type: 'system', subtype: 'init', tools: ['WebSearch'] }, { type: 'system', subtype: 'status', status: 'requesting' },
    inicio('m1'), abre(0, { type: 'thinking', thinking: '' }), ev({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'segredo' } }), assistente('m1', [{ type: 'thinking', thinking: 'segredo' }]), fecha(0),
    abreTexto(1), delta('Use ', 1), delta('git 👩‍💻', 1), delta(' reset', 1), assistente('m1', texto('Use git 👩‍💻 reset')), fecha(1),
    ev({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }), ev({ type: 'message_stop' }), fim({ result: 'Use git 👩‍💻 reset' }));
  assert.equal(r.m.texto, 'Use git 👩‍💻 reset');
  assert.equal(r.tela, r.m.texto);
  assert.deepEqual(r.mudancas.filter((x) => x.tipo === 'texto').map((x) => x.tipo === 'texto' && x.inicio), [0, 4, 4 + 'git 👩‍💻'.length]);
  assert.deepEqual(r.atividades, [null], 'já começa em "pensando"; só muda quando escreve');
  assert.equal(r.m.fim?.ok, true);
});

test('ordem das chaves e campos desconhecidos não importam; linhas desconhecidas são ignoradas', () => {
  const r = rodar('lixo', '{"type":', 'null', '[]', '3', '"x"', '{}', '{"type":5}', { type: 'novidade', message: 'x' }, { type: 'system', subtype: 'ui_invalidate' },
    { type: 'stream_event' }, { type: 'stream_event', event: null }, ev({ type: 'ping' }), ev({ type: 'content_block_delta', index: 0, delta: { type: 'citations_delta', citation: {} } }),
    ev({ type: 'content_block_delta', index: 0 }), { type: 'assistant' }, { type: 'assistant', message: { content: 7 } }, { type: 'user', message: { content: 'x' } },
    { type: 'control_response', response: { subtype: 'success', request_id: 'r' } }, { type: 'rate_limit_event' },
    '{"parent_tool_use_id":null,"event":{"delta":{"novo":1,"text":"oi","type":"text_delta"},"index":0,"type":"content_block_delta"},"type":"stream_event"}',
    '{"terminal_reason":"completed","is_error":false,"result":"oi","subtype":"success","type":"result","campo":{"a":[1]}}');
  assert.equal(r.m.texto, 'oi');
  assert.equal(r.tela, 'oi');
  assert.equal(r.m.fim?.ok, true);
});

test('pesquisa: mostra o termo assim que ele fica completo e separa o texto de antes e de depois', () => {
  const r = rodar(inicio('m1'), abreTexto(0), delta('Vou pesquisar.'), assistente('m1', texto('Vou pesquisar.')), fecha(0),
    abre(1, { type: 'tool_use', id: 't', name: 'WebSearch', input: {} }),
    ev({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"que' } }),
    ev({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: 'ry":"Node 24\\nLTS"}' } }), fecha(1),
    assistente('m1', [{ type: 'tool_use', id: 't', name: 'WebSearch', input: { query: 'Node 24\nLTS' } }]),
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'Links: …' }] }, parent_tool_use_id: null },
    inicio('m2'), abreTexto(0), delta('O Node 24 é LTS.'), assistente('m2', texto('O Node 24 é LTS.')), fecha(0), fim({ result: 'O Node 24 é LTS.' }));
  assert.deepEqual(r.atividades, [null, { tipo: 'pesquisando', termo: null }, { tipo: 'pesquisando', termo: 'Node 24 LTS' }, { tipo: 'pensando' }, null]);
  assert.equal(r.m.texto, 'Vou pesquisar.\n\nO Node 24 é LTS.');
  assert.equal(r.tela, r.m.texto);
});

test('pesquisa feita pela própria API (server_tool_use) e outra ferramenta não quebram', () => {
  const r = rodar(inicio('m1'), abre(0, { type: 'server_tool_use', name: 'web_search', input: { query: 'cotação' } }), fecha(0), abre(1, { type: 'web_search_tool_result', content: [] }), fecha(1),
    abre(2, { type: 'tool_use', name: 'Outra', input: {} }), fecha(2));
  assert.deepEqual(r.atividades, [{ tipo: 'pesquisando', termo: null }, { tipo: 'pesquisando', termo: 'cotação' }, { tipo: 'pensando' }]);
});

test('blocos de texto seguidos da mesma mensagem (citações) se juntam sem quebra', () => {
  const r = rodar(inicio('m1'), abreTexto(0), delta('A ', 0), assistente('m1', texto('A ')), fecha(0), abreTexto(1), delta('B', 1), assistente('m1', texto('B')), fecha(1), fim());
  assert.equal(r.m.texto, 'A B');
});

test('sem pedaços (o Claude trocou para resposta de uma vez só): vale a mensagem completa', () => {
  const r = rodar(assistente('m1', texto('tudo de uma vez'), { uuid: 'u1' }), assistente('m1', texto('tudo de uma vez'), { uuid: 'u1' }), fim({ result: 'tudo de uma vez' }));
  assert.equal(r.m.texto, 'tudo de uma vez');
  assert.equal(r.tela, r.m.texto);
  assert.equal(rodar(fim({ result: 'só no fim' })).tela, 'só no fim');
});

test('tentativa cortada no meio e refeita pelo Claude não duplica o começo', () => {
  const r = rodar(inicio('m1'), abreTexto(), delta('Use git re'), inicio('m2'), abreTexto(), delta('Use git '), delta('reset'), assistente('m2', texto('Use git reset')), fecha(), fim());
  assert.equal(r.m.texto, 'Use git reset');
  assert.equal(r.tela, r.m.texto);
  const noMeio = rodar(inicio('m1'), abreTexto(), delta('Use git re'), inicio('m2'), abreTexto(), delta('Use '));
  assert.deepEqual([noMeio.m.texto, noMeio.tela], ['Use ', 'Use '], 'já durante a escrita: é o que fica se a pessoa parar aqui');
  const semNovoInicio = rodar(inicio('m1'), abreTexto(), delta('Use git re'), assistente('m9', texto('Use git reset')), fim());
  assert.equal(semNovoInicio.tela, 'Use git reset');
});

test('mensagem completa diferente dos pedaços vale mais; mensagem substituída sai do texto', () => {
  const r = rodar(inicio('m1'), abreTexto(), delta('abc'), assistente('m1', texto('abd!'), { uuid: 'u1' }), fim());
  assert.equal(r.tela, 'abd!');
  const s = rodar(inicio('m1'), abreTexto(), delta('recusa'), assistente('m1', texto('recusa'), { uuid: 'u1' }), inicio('m2'), abreTexto(), delta('certa'), assistente('m2', texto('certa'), { uuid: 'u2', supersedes: ['u1'] }), fim());
  assert.equal(s.m.texto, 'certa');
  assert.equal(s.tela, 'certa');
});

test('posição conta em UTF-16 e nunca parte um emoji', () => {
  const r = rodar(inicio('m1'), abreTexto(), delta('😀'), assistente('m1', texto('😁 fim')), fim()); // mesma metade alta
  assert.deepEqual(r.mudancas.filter((x) => x.tipo === 'texto'), [{ tipo: 'texto', inicio: 0, texto: '😀' }, { tipo: 'texto', inicio: 0, texto: '😁 fim' }]);
});

test('linhas de subagente são ignoradas', () => {
  const r = rodar({ ...assistente('m1', texto('de dentro')), parent_tool_use_id: 't1' }, { ...delta('de dentro'), parent_tool_use_id: 't1' });
  assert.equal(r.m.texto, '');
});

test('sem login (linhas medidas no Claude 2.1.341): erro, e o aviso não vira resposta', () => {
  const r = rodar({ type: 'assistant', message: { id: 'x', model: '<synthetic>', role: 'assistant', content: texto('Not logged in · Please run /login') }, parent_tool_use_id: null, error: 'authentication_failed', is_api_error_message: true, api_error: 'no_credential' },
    { duration_api_ms: 0, stop_reason: 'stop_sequence', terminal_reason: 'api_error', is_error: true, subtype: 'success', api_error_status: null, result: 'Not logged in · Please run /login', type: 'result' });
  assert.equal(r.m.texto, '');
  assert.equal(r.tela, '');
  assert.deepEqual(r.m.fim, { ok: false, categoria: 'authentication_failed', mensagem: 'Not logged in · Please run /login', status: null, renovaEm: null, recusada: false, demorou: false });
});

test('limite do plano: guarda o aviso do Claude, a hora de renovação e o texto que já tinha vindo', () => {
  const r = rodar(inicio('m1'), abreTexto(), delta('Começo'), assistente('m1', texto('Começo')), fecha(),
    { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1796940000, rateLimitType: 'five_hour' } },
    { ...assistente('e', texto("You've hit your session limit · resets 3:45pm")), error: 'rate_limit', message: { id: 'e', model: '<synthetic>', content: texto("You've hit your session limit · resets 3:45pm") } },
    fim({ is_error: true, api_error_status: 429, terminal_reason: 'api_error', result: "You've hit your session limit · resets 3:45pm" }));
  assert.equal(r.m.texto, 'Começo');
  assert.deepEqual(r.m.fim, { ok: false, categoria: 'rate_limit', mensagem: "You've hit your session limit · resets 3:45pm", status: 429, renovaEm: 1796940000_000, recusada: false, demorou: false });
});

test('aviso de uso perto do limite não é erro', () => {
  const r = rodar({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: 1 } }, assistente('m', texto('ok')), fim({ result: 'ok' }));
  assert.equal(r.m.fim?.ok, true);
  assert.equal(r.m.fim?.renovaEm, null);
});

test('interrompida (linhas medidas no Claude 2.1.341): mantém o que veio', () => {
  const r = rodar(inicio('m1'), abreTexto(), delta('pela met'), { type: 'user', message: { role: 'user', content: texto('[Request interrupted by user]') }, parent_tool_use_id: null },
    { type: 'result', subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_streaming', errors: ['[ede_diagnostic] x'] });
  assert.equal(r.m.texto, 'pela met');
  assert.equal(r.m.fim?.ok, false);
});

test('fim com sucesso mas sem texto nenhum não conta como resposta', () => {
  assert.equal(rodar(fim({ result: '' })).m.fim?.ok, false);
  assert.equal(rodar(fim({ result: '  \n' })).m.fim?.ok, false);
  assert.equal(rodar({ type: 'result' }).m.fim?.ok, false);
});

test('o motivo de uma tentativa que deu certo não explica um silêncio posterior', () => {
  const falhou = { type: 'system', subtype: 'api_retry', attempt: 1, error: 'rate_limit', error_status: 429 };
  assert.deepEqual([rodar(falhou).m.desistir().categoria, rodar(falhou).m.desistir().status], ['rate_limit', 429]);
  assert.equal(rodar(falhou, inicio('m1')).m.desistir().categoria, null);
});

test('bloco de texto vazio antes do texto não duplica a resposta', () => {
  const r = rodar(inicio('m1'), abreTexto(0), fecha(0), abreTexto(1), delta('Oi ', 1), delta('tudo', 1), assistente('m1', texto('Oi tudo')), fecha(1), fim());
  assert.deepEqual([r.m.texto, r.tela], ['Oi tudo', 'Oi tudo']);
  const depois = rodar(inicio('m1'), abreTexto(0), delta('Oi'), assistente('m1', texto('Oi')), fecha(0), abreTexto(1), fecha(1), abreTexto(2), delta(' tudo', 2), assistente('m1', texto(' tudo')), fim());
  assert.deepEqual([depois.m.texto, depois.tela], ['Oi tudo', 'Oi tudo']);
  // Só a mensagem completa traz o texto: vai para o bloco aberto, e não para um novo.
  assert.equal(rodar(inicio('m1'), abreTexto(0), assistente('m1', texto('Inteiro')), fim()).m.texto, 'Inteiro');
});

test('mensagem recomeçada com o mesmo id: o que não foi confirmado sai', () => {
  const r = rodar(inicio('m1'), abreTexto(), delta('Primeira tent'), inicio('m1'), abreTexto(), delta('Segunda'), assistente('m1', texto('Segunda')), fim());
  assert.deepEqual([r.m.texto, r.tela], ['Segunda', 'Segunda']);
});

test('duas pesquisas juntas: com uma ainda aberta, continua "pesquisando"', () => {
  const pede = (id: string, query: string) => assistente('m1', [{ type: 'tool_use', id, name: 'WebSearch', input: { query } }]);
  const resultado = (id: string) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'x' }] }, parent_tool_use_id: null });
  const uma = rodar(inicio('m1'), pede('a', 'um'), pede('b', 'dois'), resultado('a'));
  assert.deepEqual(uma.m.atividade, { tipo: 'pesquisando', termo: 'dois' });
  assert.deepEqual(rodar(inicio('m1'), pede('a', 'um'), pede('b', 'dois'), resultado('a'), resultado('b')).m.atividade, { tipo: 'pensando' });
});

test('aviso de erro que chega só no resultado, mesmo marcado como sucesso, não vira resposta', () => {
  const aviso = assistente('x', texto('Please run /login'), { error: 'authentication_failed' });
  for (const linhas of [[fim({ result: 'API Error: 400 {"type":"error"}' })], [aviso, fim({ result: 'Please run /login' })]]) {
    const r = rodar(...linhas);
    assert.deepEqual([r.m.texto, r.m.fim!.ok], ['', false]);
  }
  // A resposta do modelo pode falar de "API Error": essa chega aos pedaços ou completa, e fica.
  assert.equal(rodar(inicio('m1'), abreTexto(), delta('API Error é'), assistente('m1', texto('API Error é')), fim({ result: 'API Error é' })).m.texto, 'API Error é');
});

test('pedido sem stream: só com a API falando há pouco, fora de pesquisa, e até a próxima tentativa', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const passar = (ms: number) => t.mock.timers.setTime(Date.now() + ms);
  const m = new Montador();
  m.receber({ tipo: 'sinal' });
  assert.equal(m.semStream, false, 'nada acabou ainda');
  m.receber({ tipo: 'resposta', id: 'a' });
  m.receber({ tipo: 'fim-resposta', cortada: false });
  passar(30_000);
  m.receber({ tipo: 'sinal' });
  assert.equal(m.semStream, true);
  m.receber({ tipo: 'tentativa', categoria: 'unknown', status: null });
  assert.equal(m.semStream, false, 'aquele pedido acabou');
  m.receber({ tipo: 'sinal' });
  assert.equal(m.semStream, false, 'sem resposta do servidor há 30 s');
  m.receber({ tipo: 'tentativa', categoria: 'overloaded', status: 529 });
  m.receber({ tipo: 'sinal' });
  assert.equal(m.semStream, true, 'recusa com status: o servidor falou agora');
  const p = new Montador();
  p.receber({ tipo: 'resposta', id: 'a' });
  p.receber({ tipo: 'completa', id: 'a', uuid: 'u', substitui: [], blocos: [{ tipo: 'pesquisa', texto: '', termo: 'x' }] });
  p.receber({ tipo: 'fim-resposta', cortada: false });
  p.receber({ tipo: 'sinal' });
  assert.deepEqual([p.semStream, p.atividade], [false, { tipo: 'pesquisando', termo: 'x' }], 'a pesquisa tem o prazo dela');
});
