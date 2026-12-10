import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CentralSubagentes } from '../src/main/subagentes/central.ts';
import { metaTerminou, VigiaFim } from '../src/main/subagentes/fim-sem-hook.ts';
import { LeitorTranscript } from '../src/main/subagentes/leitor-transcript.ts';
import { criarFormatadorTranscript, linhaDeInterrupcao, linhaDeTrabalho } from '../src/main/subagentes/transcript.ts';
import type { SinalSubagente } from '../src/main/subagentes/sinais.ts';
import type { Evento } from '../src/shared/eventos.ts';

// Cenários medidos com o Claude 2.1.341 e 2.1.345 (fixtures fim-* e continuado): o Esc num subagente em primeiro plano e o
// erro final da API terminam o subagente sem nenhum hook.
type Linha = Record<string, unknown>;
const fx = (n: string) => readFileSync(new URL(`./fixtures/subagente/${n}`, import.meta.url), 'utf8');
const linhas = (n: string): Linha[] => fx(n).split('\n').filter(Boolean).map((l) => JSON.parse(l));
const meta = (n: string): Linha => JSON.parse(fx(n));
const INTERROMPIDO = '[Request interrupted by user]';
const INTERROMPIDO_FERRAMENTA = '[Request interrupted by user for tool use]';
const interrupcao = linhas('fim-esc-resposta.jsonl').at(-1)!;
const resposta = (t: string): Linha => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: t }] } });
const usuario = (content: unknown, extra: Linha = {}): Linha => ({ type: 'user', message: { role: 'user', content }, ...extra });
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const esperar = async (cond: () => boolean, ms = 5000) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await pausa(5); }
};

test('a linha de interrupção é reconhecida nas duas formas reais, e nenhuma outra linha das amostras é', () => {
  for (const n of ['fim-esc-resposta.jsonl', 'fim-esc-ferramenta.jsonl']) {
    const l = linhas(n);
    assert.deepEqual(l.map(linhaDeInterrupcao), l.map((_, i) => i === l.length - 1), n);
  }
  for (const n of ['transcript-agente.jsonl', 'fim-erro.jsonl', 'fim-bloqueado.jsonl']) assert.equal(linhas(n).some(linhaDeInterrupcao), false, n);
  const { rowSource: _, ...semMarca } = interrupcao;
  assert.equal(linhaDeInterrupcao(semMarca), false, 'sem a marca do Claude não há como saber quem escreveu');
});

const texto = (t: string) => ({ type: 'text', text: t });
const HOSTIS: [string, Linha][] = [
  ['pedido digitado com as mesmas palavras', usuario(INTERROMPIDO, { rowSource: 'recorded' })],
  ['pedido sem origem', usuario(INTERROMPIDO)],
  ['pedido em bloco, com origem de pedido', usuario([texto(INTERROMPIDO)], { rowSource: 'recorded' })],
  ['mensagem do Claude principal', usuario([texto(INTERROMPIDO)], { isMeta: true, origin: { kind: 'coordinator' } })],
  ['mensagem com origem e sem isMeta', usuario([texto(INTERROMPIDO)], { origin: { kind: 'coordinator' } })],
  ['retorno de um hook da pessoa', usuario([texto(INTERROMPIDO)], { isMeta: true, rowSource: 'hook' })],
  ['arquivo lido pelo subagente', usuario([{ type: 'tool_result', tool_use_id: 'x', content: INTERROMPIDO }], { rowSource: 'harness' })],
  ['resultado em blocos', usuario([{ type: 'tool_result', tool_use_id: 'x', content: [texto(INTERROMPIDO_FERRAMENTA)] }])],
  ['arquivo que contém uma linha de registro inteira', usuario([{ type: 'tool_result', tool_use_id: 'x', content: `a\n${JSON.stringify(interrupcao)}\n` }])],
  ['resposta do subagente', { ...resposta(INTERROMPIDO), rowSource: 'harness' }],
  ['frase dentro de um texto maior', usuario([texto(`Vi ${INTERROMPIDO} no arquivo.`)], { rowSource: 'harness' })],
  ['frase com espaço ou quebra a mais', usuario([texto(`${INTERROMPIDO}\n`)], { rowSource: 'harness' })],
  ['frase com outro bloco junto', usuario([texto(INTERROMPIDO), texto('e mais')], { rowSource: 'harness' })],
];

test('as mesmas palavras em qualquer outro lugar não são uma interrupção: são trabalho', () => {
  for (const [nome, l] of HOSTIS) {
    assert.equal(linhaDeInterrupcao(l), false, nome);
    assert.equal(linhaDeTrabalho(l), true, nome);
  }
  for (const l of [{}, { type: 'user' }, { type: 'user', message: null }, { type: 'user', message: { role: 'user', content: [null] } }]) assert.equal(linhaDeInterrupcao(l), false);
  for (const tipo of ['attachment', 'api-request', 'api-request-blob', 'data-flow-records']) assert.equal(linhaDeTrabalho({ type: tipo }), false, tipo);
  assert.equal(linhaDeTrabalho(linhas('fim-erro.jsonl').at(-1)!), false, 'a linha de erro final não é trabalho');
});

test('arquivo meta: só finished ou stoppedByUser verdadeiros, escritos nesta execução, dizem que terminou', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meta-'));
  const raiz = join(dir, 'projects');
  const fora = join(dir, 'fora');
  mkdirSync(raiz); mkdirSync(fora);
  const arq = join(raiz, 'agent-a1.meta.json');
  const terminou = (conteudo: string, desde = 0) => { writeFileSync(arq, conteudo); return metaTerminou(arq, raiz, desde); };
  try {
    assert.equal(metaTerminou(arq, raiz, 0), false, 'ainda não existe');
    assert.equal(terminou(fx('fim-erro.meta.json')), true, 'finished');
    assert.equal(terminou(fx('fim-parado.meta.json')), true, 'stoppedByUser');
    assert.equal(terminou(fx('fim-esc.meta.json')), false, 'o Esc não muda o arquivo');
    for (const c of ['', '{"finished":tr', 'null', '[]', '"finished"', '{"finished":"true"}', '{"finished":1}', '{"x":{"finished":true}}', '{"description":"\\"finished\\":true"}']) assert.equal(terminou(c), false, c);
    assert.equal(terminou(JSON.stringify({ finished: true, x: 'a'.repeat(64 * 1024) })), false, 'grande demais');
    writeFileSync(arq, '{"finished":true}');
    utimesSync(arq, new Date(50_000), new Date(50_000));
    assert.equal(metaTerminou(arq, raiz, 50_000), true);
    assert.equal(metaTerminou(arq, raiz, 50_001), false, 'fim de uma execução anterior');
    rmSync(arq);
    mkdirSync(arq);
    assert.equal(metaTerminou(arq, raiz, 0), false, 'pasta no lugar do arquivo');
    writeFileSync(join(fora, 'agent-a1.meta.json'), '{"finished":true}');
    symlinkSync(fora, join(raiz, 'ligada'), 'junction');
    assert.equal(metaTerminou(join(raiz, 'ligada', 'agent-a1.meta.json'), raiz, 0), false, 'a pasta leva para fora da raiz');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('o arquivo meta é conferido no máximo uma vez por segundo, e nunca depois do fim', () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  try {
    let conferencias = 0;
    let terminado = false;
    let fins = 0;
    const v = new VigiaFim({ desde: 0, terminou: () => { conferencias++; return terminado; }, lerRegistro: () => {}, aoFim: () => { fins++; } });
    v.iniciar();
    mock.timers.tick(999);
    assert.equal(conferencias, 0);
    for (let i = 0; i < 9; i++) mock.timers.tick(1000);
    assert.equal(conferencias, 9);
    terminado = true;
    mock.timers.tick(1000);
    assert.equal(fins, 0, 'a primeira vez só abre a espera');
    mock.timers.tick(1000);
    assert.deepEqual([conferencias, fins], [11, 1]);
    mock.timers.tick(60_000);
    assert.deepEqual([conferencias, fins], [11, 1]);
    const parada = new VigiaFim({ desde: 0, terminou: () => { conferencias++; return true; }, lerRegistro: () => {}, aoFim: () => { fins++; } });
    parada.iniciar();
    parada.linha(interrupcao);
    parada.parar();
    mock.timers.tick(60_000);
    assert.deepEqual([conferencias, fins], [11, 1], 'parada: nem o arquivo nem a espera da linha');
  } finally { mock.timers.reset(); }
});

test('a espera de 1 s lê o registro antes de decidir: trabalho que chegou no último instante cancela', () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  try {
    let fins = 0;
    let naoLido: Linha[] = [];
    let terminado = false;
    const v: VigiaFim = new VigiaFim({
      desde: 0, terminou: () => terminado, aoFim: () => { fins++; },
      lerRegistro: () => { for (const l of naoLido.splice(0)) v.linha(l); },
    });
    v.iniciar();
    v.linha(interrupcao);
    naoLido = [resposta('continuo')];
    mock.timers.tick(5000);
    assert.equal(fins, 0, 'a linha de interrupção');
    terminado = true;
    mock.timers.tick(1000);
    naoLido = [resposta('continuo')];
    mock.timers.tick(1000);
    assert.equal(fins, 0, 'o arquivo meta: espera mais um segundo sem trabalho');
    mock.timers.tick(1000);
    assert.equal(fins, 1);
  } finally { mock.timers.reset(); }
});

test('SubagentStop: confere logo e a cada 100 ms no primeiro segundo, depois a cada segundo; sem finished, fecha com 10 s de silêncio', () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  try {
    let conferencias = 0;
    let fins = 0;
    const v = new VigiaFim({ desde: 0, terminou: () => { conferencias++; return false; }, lerRegistro: () => {}, aoFim: () => { fins++; } });
    const passar = (ms: number) => { for (let i = 0; i < ms; i += 100) mock.timers.tick(100); };
    v.iniciar();
    v.linha({ ...resposta('pronto'), timestamp: new Date(5000).toISOString() });
    v.avisarFim(6000);
    assert.deepEqual([conferencias, v.fimAvisado], [1, true]);
    passar(1000);
    assert.equal(conferencias, 11);
    passar(4000);
    assert.equal(conferencias, 15);
    v.linha({ type: 'attachment' }); // linha interna: não cancela, mas recomeça a contagem do silêncio
    passar(9900);
    assert.equal(fins, 0);
    passar(100);
    assert.equal(fins, 1);
    const total = conferencias;
    passar(30_000);
    assert.deepEqual([fins, conferencias], [1, total]);
  } finally { mock.timers.reset(); }
});

test('SubagentStop desmentido: quem tem uma mensagem por responder, ou já respondeu depois, segue trabalhando', () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  try {
    const em = (l: Linha, hora: number): Linha => ({ ...l, timestamp: new Date(hora).toISOString() });
    const retorno = usuario('Stop hook feedback', { isMeta: true, rowSource: 'hook' });
    const casos: [string, Linha[], Linha[], number][] = [
      ['retorno do hook lido depois', [em(resposta('a'), 5000)], [em(retorno, 6009)], 0],
      ['retorno do hook lido antes do aviso, e com hora anterior à dele', [em(resposta('a'), 5000), em(retorno, 5990)], [], 0],
      ['resposta nova já lida quando o aviso chega', [em(retorno, 6009), em(resposta('b'), 7000)], [], 0],
      ['mensagem sem hora', [em(resposta('a'), 5000)], [resposta('b')], 0],
      ['resposta final que o disco entregou atrasada', [], [em(resposta('a'), 5000)], 1],
      ['registro que nunca apareceu', [], [], 1],
    ];
    for (const [nome, antes, depois, esperado] of casos) {
      let fins = 0;
      const v = new VigiaFim({ desde: 0, terminou: () => false, lerRegistro: () => {}, aoFim: () => { fins++; } });
      v.iniciar();
      antes.forEach((l) => v.linha(l));
      v.avisarFim(6000);
      depois.forEach((l) => v.linha(l));
      mock.timers.tick(120_000);
      assert.equal(fins, esperado, nome);
      v.parar();
    }
  } finally { mock.timers.reset(); }
});

test('SubagentStop com linhas ainda por ler: o que foi escrito antes dele não é trabalho novo', () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  try {
    let fins = 0;
    const em = (l: Linha, hora: number): Linha => ({ ...l, timestamp: new Date(hora).toISOString() });
    const naoLido = [em(usuario([{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }]), 4000), em(resposta('pronto'), 5000)];
    const v: VigiaFim = new VigiaFim({ desde: 0, terminou: () => false, aoFim: () => { fins++; }, lerRegistro: () => { for (const l of naoLido.splice(0)) v.linha(l); } });
    v.iniciar();
    v.avisarFim(6000);
    assert.equal(v.fimAvisado, true);
    mock.timers.tick(10_000);
    assert.equal(fins, 1);
  } finally { mock.timers.reset(); }
});

// Leitor e central de verdade, com as esperas encurtadas: 60 ms no lugar de 1 s.
const ESPERA = 60;
const SILENCIO = 400; // no lugar de 10 s
const SESSAO = 's1';
function montar(opcoes: { limiteBytes?: number } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'fim-sem-hook-'));
  const raiz = join(tmp, 'projects');
  const registro = join(raiz, 'C--dev-projeto-demo', SESSAO, 'subagents', 'agent-a1.jsonl');
  const arqMeta = registro.replace(/\.jsonl$/, '.meta.json');
  mkdirSync(dirname(registro), { recursive: true });
  const eventos: Evento[] = [];
  let saida = '';
  const central = new CentralSubagentes({
    raizProjetos: raiz, intervaloLeitorMs: 10, aoEvento: (e) => { eventos.push(e); saida += `<${e.tipo}>`; }, aoDados: (d) => { saida += d.texto; },
    criarLeitor: (o) => new LeitorTranscript({ ...o, ...opcoes, intervaloMetaMs: ESPERA, esperaFimMs: ESPERA, silencioFimMs: SILENCIO }),
  });
  const sinal = (tipo: 'inicio' | 'fim' | 'sessao-fim', ts = Date.now()): void => central.receber({
    tipo, terminalId: 't1', sessionId: SESSAO, agentId: 'a1', agentType: 'general-purpose',
    transcriptPath: join(raiz, 'C--dev-projeto-demo', `${SESSAO}.jsonl`), ts,
  } as SinalSubagente);
  return {
    central, eventos, registro, arqMeta, sinal,
    saida: () => saida,
    fins: () => eventos.filter((e) => e.tipo === 'subagente.encerrado').length,
    inicios: () => eventos.filter((e) => e.tipo === 'subagente.iniciado').length,
    /** Acrescenta ao registro, com a hora de agora (ou a pedida) nas linhas que têm hora. */
    escrever: (l: Linha[], quando = Date.now()) => appendFileSync(registro, l.map((o) => JSON.stringify(o.timestamp ? { ...o, timestamp: new Date(quando).toISOString() } : o) + '\n').join('')),
    /** Como o Claude: grava ao lado e renomeia por cima. */
    gravarMeta: (o: Linha, quando?: number) => {
      writeFileSync(`${arqMeta}.tmp.1a2b`, JSON.stringify(o));
      if (quando !== undefined) utimesSync(`${arqMeta}.tmp.1a2b`, new Date(quando), new Date(quando));
      renameSync(`${arqMeta}.tmp.1a2b`, arqMeta);
    },
    limpar: () => { central.parar(); rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); },
  };
}
type Bancada = ReturnType<typeof montar>;
const { finished: _fim, ...METATRABALHANDO } = meta('fim-erro.meta.json');
const trabalhando = (m: Bancada, l: Linha[]): void => { m.sinal('inicio'); m.gravarMeta(METATRABALHANDO); m.escrever(l); };
/** Tudo o que ainda pode chegar depois do fim (ou por cima dele): nada disso pode repetir o aviso. */
const tudoDepois = async (m: Bancada): Promise<void> => {
  m.sinal('fim'); m.sinal('sessao-fim');
  await pausa(ESPERA * 4);
  m.central.encerrarTerminal('t1');
  assert.equal(m.fins(), 1, 'um encerrado só');
};

test('fim normal: SubagentStop e, logo depois, finished: fecha uma vez, com o texto inteiro', async () => {
  const m = montar();
  try {
    trabalhando(m, linhas('transcript-agente.jsonl'));
    await pausa(10);
    m.sinal('fim');
    assert.equal(m.fins(), 0);
    m.gravarMeta(meta('agente.meta.json'));
    const antes = Date.now();
    await esperar(() => m.fins() === 1);
    assert.ok(Date.now() - antes < SILENCIO, 'não esperou o silêncio');
    const f = criarFormatadorTranscript();
    assert.equal(m.saida(), `<subagente.iniciado>${linhas('transcript-agente.jsonl').map((l) => f(l)).join('')}<subagente.encerrado>`);
    await tudoDepois(m);
  } finally { m.limpar(); }
});

test('fim bloqueado por um hook da pessoa: o primeiro SubagentStop não fecha, nem com silêncio longo; o segundo, com finished, fecha', async () => {
  const m = montar();
  try {
    const l = linhas('fim-bloqueado.jsonl');
    const retorno = l.findIndex((o) => o.rowSource === 'hook');
    const segunda = l.findIndex((o, i) => i > retorno && o.type === 'assistant');
    trabalhando(m, l.slice(0, retorno));
    await pausa(10);
    m.sinal('fim');
    await pausa(20);
    m.escrever(l.slice(retorno, segunda));
    await pausa(SILENCIO * 2);
    assert.equal(m.fins(), 0, 'o subagente ainda vai responder');
    m.escrever(l.slice(segunda));
    await pausa(10);
    m.sinal('fim');
    m.gravarMeta(meta('fim-erro.meta.json'));
    await esperar(() => m.fins() === 1);
    assert.match(m.saida(), /Sub falou 1\.[^]*Sub falou 2\.[^<]*<subagente\.encerrado>$/);
    assert.equal(m.inicios(), 1);
    await tudoDepois(m);
  } finally { m.limpar(); }
});

test('SubagentStop sem finished nem linha nova (um Claude que não marca o fim no arquivo meta): fecha depois do silêncio', async () => {
  const m = montar();
  try {
    trabalhando(m, linhas('transcript-agente.jsonl'));
    await pausa(10);
    m.sinal('fim');
    await pausa(SILENCIO / 2);
    assert.equal(m.fins(), 0);
    await esperar(() => m.fins() === 1);
    await tudoDepois(m);
  } finally { m.limpar(); }
});

test('SessionEnd perdido na saída: o fim do terminal sozinho fecha tudo', () => {
  const m = montar();
  try {
    trabalhando(m, linhas('transcript-agente.jsonl'));
    m.central.encerrarTerminal('t1');
    assert.equal(m.fins(), 1);
    assert.deepEqual(m.central.listarAtivos(), []);
  } finally { m.limpar(); }
});

for (const [nome, arquivo] of [['esperando a resposta', 'fim-esc-resposta.jsonl'], ['com uma ferramenta em andamento', 'fim-esc-ferramenta.jsonl']] as const) {
  test(`Esc num subagente em primeiro plano, ${nome}: fecha sem hook, uma vez, com o texto até o fim`, async () => {
    const m = montar();
    try {
      const l = linhas(arquivo);
      trabalhando(m, l.slice(0, -1));
      await pausa(ESPERA * 4);
      assert.equal(m.fins(), 0, 'o silêncio não é o fim');
      m.escrever(l.slice(-1));
      await esperar(() => m.fins() === 1);
      assert.match(m.saida(), /Interrompido[^<]*<subagente\.encerrado>$/);
      await tudoDepois(m);
    } finally { m.limpar(); }
  });
}

test('Esc com o subagente em segundo plano: nada muda para ele, e o painel segue até o SubagentStop', async () => {
  const m = montar();
  try {
    const l = linhas('transcript-agente.jsonl');
    trabalhando(m, l.slice(0, 4));
    await pausa(ESPERA * 4);
    m.escrever(l.slice(4));
    await pausa(ESPERA * 4);
    assert.equal(m.fins(), 0);
    m.sinal('fim');
    await tudoDepois(m);
  } finally { m.limpar(); }
});

test('parado pelo atalho da pessoa: fecha pelo arquivo meta, com ou sem a linha no registro', async () => {
  for (const comLinha of [true, false]) {
    const m = montar();
    try {
      const l = linhas('fim-esc-resposta.jsonl');
      trabalhando(m, l.slice(0, -1));
      m.gravarMeta(meta('fim-parado.meta.json'));
      if (comLinha) m.escrever(l.slice(-1));
      await esperar(() => m.fins() === 1);
      await tudoDepois(m);
    } finally { m.limpar(); }
  }
});

test('erro final da API: o silêncio das novas tentativas não fecha; o finished fecha, com o erro no texto', async () => {
  const m = montar();
  try {
    const l = linhas('fim-erro.jsonl');
    trabalhando(m, l.slice(0, 13));
    await pausa(ESPERA * 4);
    assert.equal(m.fins(), 0, 'durante as tentativas nada é escrito');
    m.gravarMeta(meta('fim-erro.meta.json'));
    await pausa(20);
    m.escrever(l.slice(13)); // o resto, com o erro, chega depois do finished
    await esperar(() => m.fins() === 1);
    assert.match(m.saida(), /Terminou com erro: API Error: 400 pedido falso recusado[^<]*<subagente\.encerrado>$/);
    await tudoDepois(m);
  } finally { m.limpar(); }
});

test('as mesmas palavras num arquivo lido, num resultado, numa resposta ou numa mensagem nunca fecham o painel', async () => {
  const m = montar();
  try {
    trabalhando(m, []);
    for (const [nome, l] of HOSTIS) {
      m.escrever([{ ...l, timestamp: 'agora' }]);
      await pausa(ESPERA * 2);
      assert.equal(m.fins(), 0, nome);
    }
  } finally { m.limpar(); }
});

test('trabalho novo, ou outro SubagentStart, durante a espera cancela o fim', async () => {
  for (const cancelar of [(m: Bancada) => m.escrever([resposta('sigo em frente')]), (m: Bancada) => m.sinal('inicio', Date.now() + 1)]) {
    const m = montar();
    try {
      trabalhando(m, linhas('fim-esc-resposta.jsonl'));
      await esperar(() => m.saida().includes('Interrompido'));
      cancelar(m);
      await pausa(ESPERA * 4);
      assert.deepEqual([m.inicios(), m.fins()], [1, 0]);
      m.sinal('fim');
      await tudoDepois(m);
    } finally { m.limpar(); }
  }
});

test('finished que volta atrás antes de ser confirmado não fecha', async () => {
  const m = montar();
  try {
    trabalhando(m, linhas('transcript-agente.jsonl'));
    for (let i = 0; i < 4; i++) {
      m.gravarMeta(meta('fim-erro.meta.json'));
      await pausa(ESPERA / 2);
      m.gravarMeta(METATRABALHANDO);
      await pausa(ESPERA * 2);
    }
    assert.equal(m.fins(), 0);
  } finally { m.limpar(); }
});

test('continuado depois do fim: o painel volta, e nem a interrupção nem o finished de antes o fecham', async () => {
  const m = montar();
  try {
    const l = linhas('continuado.jsonl');
    const corte = l.findIndex(linhaDeInterrupcao) + 1;
    trabalhando(m, l.slice(0, corte));
    await esperar(() => m.fins() === 1);
    m.gravarMeta(meta('fim-erro.meta.json'));
    await pausa(20);
    m.sinal('inicio'); // o arquivo meta ainda é o de antes: o Claude só o regrava ~60 ms depois
    await pausa(ESPERA * 4);
    assert.deepEqual([m.inicios(), m.fins()], [2, 1]);
    assert.equal(m.central.listarAtivos().length, 1);
    m.gravarMeta(METATRABALHANDO);
    m.escrever(l.slice(corte));
    await esperar(() => m.saida().includes('Sub falou 2.'));
    const daSegunda = m.saida().split('<subagente.iniciado>')[2]!;
    assert.doesNotMatch(daSegunda, /Tarefa|SUB:tc|Interrompido/, 'o painel novo mostra o texto daqui em diante');
    assert.match(daSegunda, /Mensagem do Claude principal[^]*continue por favor/);
    m.gravarMeta(meta('fim-erro.meta.json')); // esta execução também termina sem hook
    await esperar(() => m.fins() === 2);
    m.sinal('fim'); m.sinal('sessao-fim');
    m.central.encerrarTerminal('t1');
    assert.deepEqual([m.inicios(), m.fins()], [2, 2]);
  } finally { m.limpar(); }
});

test('subagente de uma conversa retomada, que o app nunca viu: o fim antigo no disco não fecha o painel', async () => {
  const m = montar();
  try {
    const ontem = Date.now() - 86_400_000;
    m.escrever(linhas('fim-esc-resposta.jsonl'), ontem);
    m.gravarMeta(meta('fim-erro.meta.json'), ontem);
    m.sinal('inicio');
    await pausa(ESPERA * 4);
    assert.deepEqual([m.inicios(), m.fins()], [1, 0]);
  } finally { m.limpar(); }
});

test('subagente que falha antes de o hook do início escrever: o fim, um pouco mais velho que o início, vale', async () => {
  const m = montar();
  try {
    m.escrever(linhas('fim-erro.jsonl'));
    m.gravarMeta(meta('fim-erro.meta.json'));
    m.sinal('inicio', Date.now() + 1500);
    await esperar(() => m.fins() === 1);
  } finally { m.limpar(); }
});

test('painel cheio: o texto parou no limite, mas a interrupção ainda é vista', async () => {
  const m = montar({ limiteBytes: 100 });
  try {
    const l = linhas('fim-esc-resposta.jsonl');
    trabalhando(m, [resposta('x'.repeat(90)), resposta('y'.repeat(90)), ...l.slice(0, -1)]);
    await esperar(() => m.saida().includes('Saída longa'));
    m.escrever([resposta('mais trabalho'), ...l.slice(-1)]);
    await esperar(() => m.fins() === 1);
    assert.equal(m.saida().split('Saída longa').length, 2);
    assert.doesNotMatch(m.saida(), /mais trabalho|Interrompido/);
  } finally { m.limpar(); }
});

test('painel fechado pela pessoa: nada mais é conferido; continuado, abre outro painel só com o texto novo', async () => {
  const m = montar();
  try {
    const l = linhas('fim-esc-resposta.jsonl');
    trabalhando(m, l.slice(0, -1));
    m.central.dispensar('t1', 'a1');
    m.escrever(l.slice(-1));
    m.gravarMeta(meta('fim-parado.meta.json'));
    await pausa(ESPERA * 4);
    assert.equal(m.fins(), 0);
    m.sinal('inicio', Date.now() + 1);
    assert.deepEqual([m.fins(), m.inicios(), m.central.listarAtivos().length], [1, 2, 1], 'a execução escondida acabou, e esta aparece');
    m.escrever([resposta('texto novo')]);
    await esperar(() => m.saida().includes('texto novo'));
    await pausa(ESPERA * 4);
    const novo = m.saida().split('<subagente.iniciado>')[2]!;
    assert.match(novo, /texto novo/);
    assert.doesNotMatch(novo, /Interrompido|Tarefa/, 'nada da execução anterior');
    assert.equal(m.fins(), 1, 'o fim antigo, mais velho que o início, não fecha a nova');
    m.sinal('sessao-fim');
    assert.equal(m.fins(), 2);
  } finally { m.limpar(); }
});
