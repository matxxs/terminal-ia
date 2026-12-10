import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CentralSubagentes } from '../src/main/subagentes/central.ts';
import { interpretarLinhaFila } from '../src/main/subagentes/fila.ts';
import type { Leitor, OpcoesLeitor } from '../src/main/subagentes/leitor-transcript.ts';
import type { SinalSubagente } from '../src/main/subagentes/sinais.ts';
import type { DadosSubagente, Evento } from '../src/shared/eventos.ts';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/subagente/${n}`, import.meta.url), 'utf8'));
const ini = fx('hook-subagent-start.json');
const fim = fx('hook-subagent-stop.json');
const agente = (e: Evento) => ('agentId' in e ? e.agentId : undefined);
const RAIZ = 'C:\\Users\\usuario\\.claude\\projects';

class LeitorFalso implements Leitor {
  o: OpcoesLeitor;
  log: string[];
  constructor(o: OpcoesLeitor, log: string[]) { this.o = o; this.log = log; }
  iniciar(): void { this.log.push(`iniciar:${this.o.arquivo}`); }
  finalizar(): void { this.o.aoTexto('resto'); this.log.push('finalizar'); }
  parar(): void { this.log.push('parar'); }
  // A confirmação do fim é do leitor (test/fim-sem-hook.test.ts); este confirma na hora.
  fimAvisado = false;
  avisarFim(_hora: number): void { this.o.aoFim?.(); }
  recomecar(hora: number): void { this.log.push(`recomecar:${hora}`); }
}

function montar() {
  const log: string[] = [];
  const eventos: Evento[] = [];
  const dados: DadosSubagente[] = [];
  const descartes: string[] = [];
  const leitores: LeitorFalso[] = [];
  const central = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32', agora: () => 999,
    aoEvento: (e) => { eventos.push(e); log.push(`evento:${e.tipo}`); },
    aoDados: (d) => { dados.push(d); log.push(`dados:${d.texto}`); },
    aoDescartar: (m) => descartes.push(m),
    criarLeitor: (o) => { const l = new LeitorFalso(o, log); leitores.push(l); return l; },
  });
  return { central, log, eventos, dados, descartes, leitores };
}
const inicio = (extra: Partial<Extract<SinalSubagente, { tipo: 'inicio' }>> = {}): SinalSubagente => ({
  tipo: 'inicio', terminalId: 't1', sessionId: ini.session_id, agentId: ini.agent_id, agentType: ini.agent_type,
  transcriptPath: ini.transcript_path, ts: 10, ...extra,
});
const sinalFim = (agentId = ini.agent_id): SinalSubagente => ({ tipo: 'fim', terminalId: 't1', sessionId: ini.session_id, agentId, ts: 20 });

test('inicio: evento antes do leitor começar, com o caminho do transcript do subagente', () => {
  const m = montar();
  m.central.receber(inicio());
  assert.deepEqual(m.log, ['evento:subagente.iniciado', `iniciar:${fim.agent_transcript_path}`]);
  assert.deepEqual(m.eventos[0], {
    tipo: 'subagente.iniciado', terminalId: 't1', sessionId: ini.session_id, agentId: ini.agent_id,
    agentType: ini.agent_type, transcriptPath: fim.agent_transcript_path, ts: 10,
  });
});

test('texto do leitor vira dados e fica no snapshot de ativos', () => {
  const m = montar();
  m.central.receber(inicio());
  m.leitores[0]!.o.aoTexto('olá');
  assert.deepEqual(m.dados, [{ terminalId: 't1', agentId: ini.agent_id, texto: 'olá', inicio: 0 }]);
  assert.deepEqual(m.central.listarAtivos(), [{
    terminalId: 't1', sessionId: ini.session_id, agentId: ini.agent_id, agentType: ini.agent_type, texto: 'olá', entregues: 3, iniciadoEm: 10,
  }]);
});

test('cada trecho diz quantos caracteres vieram antes dele, por agente e até o último, do finalizar', () => {
  const m = montar();
  m.central.receber(inicio({ agentId: 'a1' }));
  m.central.receber(inicio({ agentId: 'a2' }));
  m.leitores[0]!.o.aoTexto('olá');
  m.leitores[1]!.o.aoTexto('x');
  m.leitores[0]!.o.aoTexto('🚀\r\n');
  assert.deepEqual(m.central.listarAtivos().map((a) => [a.agentId, a.texto, a.entregues]), [['a1', 'olá🚀\r\n', 7], ['a2', 'x', 1]]);
  m.central.receber(sinalFim('a1')); // o leitor falso entrega 'resto'
  assert.deepEqual(m.dados.map((d) => [d.agentId, d.inicio, d.texto]), [['a1', 0, 'olá'], ['a2', 0, 'x'], ['a1', 3, '🚀\r\n'], ['a1', 7, 'resto']]);
});

test('texto do snapshot cortado no limite: entregues continua contando tudo o que foi mandado', () => {
  const m = montar();
  m.central.receber(inicio());
  const bloco = 'x'.repeat(200 * 1024);
  m.leitores[0]!.o.aoTexto(bloco);
  m.leitores[0]!.o.aoTexto('aviso');
  const a = m.central.listarAtivos()[0]!;
  assert.deepEqual([a.texto.length, a.entregues], [bloco.length, bloco.length + 5]);
  m.leitores[0]!.o.aoTexto('depois');
  assert.equal(m.dados.at(-1)!.inicio, a.entregues, 'o trecho seguinte começa onde o snapshot terminou');
});

test('aoDados que consulta os ativos já encontra o trecho contado', () => {
  let visto: [number, number] | null = null;
  const leitores: LeitorFalso[] = [];
  const central: CentralSubagentes = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32', aoEvento: () => {},
    aoDados: (d) => { visto = [d.inicio + d.texto.length, central.listarAtivos()[0]!.entregues]; },
    criarLeitor: (o) => { const l = new LeitorFalso(o, []); leitores.push(l); return l; },
  });
  central.receber(inicio());
  leitores[0]!.o.aoTexto('olá');
  assert.deepEqual(visto, [3, 3]);
});

test('fim: o resto do texto sai antes do encerrado; depois disso, nada do mesmo agente', () => {
  const m = montar();
  m.central.receber(inicio());
  m.central.receber(sinalFim());
  assert.deepEqual(m.log.slice(2), ['dados:resto', 'finalizar', 'evento:subagente.encerrado']);
  assert.deepEqual(m.eventos[1], { tipo: 'subagente.encerrado', terminalId: 't1', agentId: ini.agent_id, motivo: 'fim', ts: 999 });
  assert.deepEqual(m.central.listarAtivos(), []);
  m.central.receber(sinalFim());
  m.central.receber(inicio());
  assert.equal(m.eventos.length, 2);
});

test('inicio repetido é ignorado; fim sem inicio bloqueia um inicio atrasado', () => {
  const m = montar();
  m.central.receber(inicio());
  m.central.receber(inicio());
  assert.equal(m.leitores.length, 1);
  m.central.receber(sinalFim('outro'));
  m.central.receber(inicio({ agentId: 'outro' }));
  assert.equal(m.leitores.length, 1);
  assert.deepEqual(m.eventos.map((e) => e.tipo), ['subagente.iniciado']);
});

test('início repetido de um ativo não abre outro painel: só avisa o leitor, e só se for mais novo', () => {
  const m = montar();
  m.central.receber(inicio());
  for (const ts of [5, 10, 15, 15]) m.central.receber(inicio({ ts }));
  assert.deepEqual(m.eventos.map((e) => e.tipo), ['subagente.iniciado']);
  assert.deepEqual(m.log.filter((l) => l.startsWith('recomecar')), ['recomecar:15']);
});

test('execução nova do mesmo id: abre de novo, com a hora do início como limite das provas; a primeira tolera o atraso do hook', () => {
  const m = montar();
  m.central.receber(inicio({ ts: 100_000 }));
  m.central.receber({ ...sinalFim(), ts: 101_000 });
  m.central.receber(inicio({ ts: 100_500 })); // mais velho que o fim: não é outra execução
  assert.equal(m.leitores.length, 1);
  m.central.receber(inicio({ ts: 104_000 }));
  m.central.receber({ ...sinalFim(), ts: 105_000 });
  assert.deepEqual(m.eventos.map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado', 'subagente.iniciado', 'subagente.encerrado']);
  assert.deepEqual(m.leitores.map((l) => l.o.desde), [95_000, 104_000]);
});

test('o fim passou na frente do início: o início atrasado não abre; o da continuação, depois, abre', () => {
  const m = montar();
  m.central.receber({ ...sinalFim(), ts: 100_000 });
  m.central.receber(inicio({ ts: 100_300 }));
  assert.equal(m.eventos.length, 0, 'um painel assim não teria quem o fechasse');
  m.central.receber(inicio({ ts: 102_000 }));
  assert.deepEqual(m.eventos.map((e) => e.tipo), ['subagente.iniciado']);
  m.central.receber({ ...sinalFim('outro'), ts: 100_000 });
  m.central.receber(inicio({ agentId: 'outro', ts: 109_000 }));
  assert.equal(m.eventos.length, 2, 'longe do fim não é atraso');
});

test('painel fechado com X: some nesta execução; um início mais novo é outra execução e abre outro', () => {
  const m = montar();
  m.central.receber(inicio({ ts: 100 }));
  m.central.dispensar('t1', ini.agent_id);
  m.central.receber(inicio({ ts: 100 }));
  assert.deepEqual([m.leitores.length, m.central.listarAtivos().length], [1, 0], 'a mesma execução segue escondida');
  m.central.receber(inicio({ ts: 150 }));
  assert.deepEqual([m.leitores.length, m.central.listarAtivos().length], [2, 1], 'continuado: abre outro painel');
  assert.deepEqual(m.eventos.map((e) => (e.tipo === 'subagente.encerrado' ? `${e.tipo}:${e.motivo}` : e.tipo)),
    ['subagente.iniciado', 'subagente.encerrado:fim', 'subagente.iniciado'], 'a escondida acaba antes de a nova abrir');
  assert.equal(m.leitores[1]!.o.desde, 150, 'só vale a prova de fim mais nova que este início');
  m.central.receber({ ...sinalFim(), ts: 200 });
  m.central.receber(inicio({ ts: 300 }));
  assert.deepEqual([m.leitores.length, m.central.listarAtivos().length], [3, 1]);
});

test('compactação: SubagentStop de ids que nunca começaram não abre nem fecha nada', () => {
  const m = montar();
  m.central.receber(inicio());
  const antes = m.log.length;
  const linhas = readFileSync(new URL('./fixtures/subagente/fila-compactacao.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean);
  const sinais = linhas.map((l) => interpretarLinhaFila(l, 't1'));
  assert.deepEqual(sinais.map((r) => r.tipo === 'sinal' && r.sinal.tipo), ['fim', 'fim', 'fim', 'fim', 'sessao-fim']);
  for (const r of sinais) if (r.tipo === 'sinal') m.central.receber(r.sinal);
  assert.equal(m.log.length, antes);
  assert.equal(m.central.listarAtivos().length, 1);
});

test('SubagentStop ainda por confirmar quando a sessão ou o terminal acaba: o motivo é o fim, e o resto do texto sai', () => {
  for (const acabar of [
    (c: CentralSubagentes) => c.encerrarTerminal('t1'),
    (c: CentralSubagentes) => c.receber({ tipo: 'sessao-fim', terminalId: 't1', sessionId: ini.session_id, ts: 30 }),
  ]) {
    const m = montar();
    m.central.receber(inicio());
    m.leitores[0]!.avisarFim = () => { m.leitores[0]!.fimAvisado = true; };
    m.central.receber(sinalFim());
    assert.equal(m.eventos.length, 1);
    acabar(m.central);
    assert.deepEqual(m.log.slice(2), ['dados:resto', 'finalizar', 'evento:subagente.encerrado']);
    assert.equal((m.eventos[1] as { motivo?: string }).motivo, 'fim');
  }
});

test('leitor que não começou ou que falha ao confirmar: o SubagentStop fecha na hora', () => {
  const m = montar();
  m.central.receber(inicio());
  m.leitores[0]!.avisarFim = () => { throw new Error('x'); };
  m.central.receber(sinalFim());
  assert.deepEqual(m.eventos.map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado']);
  const eventos: string[] = [];
  const central = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32', aoEvento: (e) => eventos.push(e.tipo), aoDados: () => {},
    criarLeitor: (o) => Object.assign(new LeitorFalso(o, []), { iniciar: () => { throw new Error('x'); }, avisarFim: () => {} }),
  });
  central.receber(inicio());
  central.receber(sinalFim());
  assert.deepEqual(eventos, ['subagente.iniciado', 'subagente.encerrado']);
});

test('sessao-fim fecha só os subagentes daquela sessão, com motivo sessao', () => {
  const m = montar();
  m.central.receber(inicio({ agentId: 'a1' }));
  m.central.receber(inicio({ agentId: 'a2', sessionId: 'outra-sessao', transcriptPath: `${RAIZ}\\C--dev-projeto-demo\\outra-sessao.jsonl` }));
  m.central.receber({ tipo: 'sessao-fim', terminalId: 't1', sessionId: ini.session_id, ts: 30 });
  const encerrados = m.eventos.filter((e) => e.tipo === 'subagente.encerrado');
  assert.deepEqual(encerrados.map((e) => e.tipo === 'subagente.encerrado' && [e.agentId, e.motivo]), [['a1', 'sessao']]);
  assert.deepEqual(m.central.listarAtivos().map((a) => a.agentId), ['a2']);
});

test('painel fechado pela pessoa: o registro não é mais lido nem listado, e o fim ainda é avisado uma vez', () => {
  const m = montar();
  m.central.receber(inicio({ agentId: 'a1' }));
  m.central.receber(inicio({ agentId: 'a2' }));
  m.central.dispensar('t1', 'a1');
  m.central.dispensar('t1', 'a1');
  m.central.dispensar('t1', 'desconhecido');
  m.central.dispensar('t9', 'a1');
  assert.deepEqual(m.log.filter((l) => l === 'parar'), ['parar']);
  assert.deepEqual(m.central.listarAtivos().map((a) => a.agentId), ['a2'], 'ao recarregar a página o painel não volta');
  assert.equal(m.eventos.filter((e) => e.tipo === 'subagente.encerrado').length, 0, 'o subagente continua trabalhando');
  m.central.receber(sinalFim('a1'));
  m.central.receber(sinalFim('a1'));
  assert.deepEqual(m.eventos.filter((e) => e.tipo === 'subagente.encerrado').map(agente), ['a1']);
});

test('encerrarTerminal para os leitores (sem ler mais), avisa motivo terminal e recusa o resto', () => {
  const m = montar();
  m.central.receber(inicio({ agentId: 'a1' }));
  m.central.encerrarTerminal('t1');
  assert.deepEqual(m.log.slice(-2), ['parar', 'evento:subagente.encerrado']);
  const ultimo = m.eventos.at(-1);
  assert.equal(ultimo?.tipo === 'subagente.encerrado' && ultimo.motivo, 'terminal');
  m.central.receber(inicio({ agentId: 'a3' }));
  assert.equal(m.leitores.length, 1);
  m.central.encerrarTerminal('t1');
  assert.equal(m.eventos.length, 2);
});

test('transcript fora da raiz é descartado sem evento', () => {
  const m = montar();
  m.central.receber(inicio({ transcriptPath: `C:\\outro\\lugar\\${ini.session_id}.jsonl` }));
  assert.deepEqual(m.eventos, []);
  assert.equal(m.descartes.length, 1);
});

test('parar desliga todos os leitores sem emitir eventos', () => {
  const m = montar();
  m.central.receber(inicio({ agentId: 'a1' }));
  m.central.parar();
  assert.equal(m.log.at(-1), 'parar');
  assert.equal(m.eventos.length, 1);
  assert.deepEqual(m.central.listarAtivos(), []);
});

// ---- Acréscimos: ordem, reentrância, falhas e limites ----

test('o leitor recebe a raiz dos projetos', () => {
  const m = montar();
  m.central.receber(inicio());
  assert.equal(m.leitores[0]!.o.raiz, RAIZ);
});

test('dois agentes intercalados: iniciado antes dos dados e dados antes do encerrado, um de cada', () => {
  const m = montar();
  m.central.receber(inicio({ agentId: 'a1' }));
  m.central.receber(inicio({ agentId: 'a2' }));
  m.leitores[1]!.o.aoTexto('b');
  m.leitores[0]!.o.aoTexto('a');
  m.central.receber(sinalFim('a1'));
  m.leitores[1]!.o.aoTexto('c');
  m.central.receber(sinalFim('a2'));
  m.central.receber(sinalFim('a1'));
  m.central.receber(sinalFim('a2'));
  for (const id of ['a1', 'a2']) {
    const seq = [
      ...m.eventos.map((e) => ({ k: e.tipo, id: agente(e) })),
    ].filter((x) => x.id === id).map((x) => x.k);
    assert.deepEqual(seq, ['subagente.iniciado', 'subagente.encerrado']);
  }
  const i = (s: string) => m.log.indexOf(s);
  assert.ok(i('dados:a') > i('evento:subagente.iniciado'));
  assert.deepEqual(m.log.filter((l) => l.startsWith('evento:')).length, 4);
  assert.equal(m.dados.filter((d) => d.agentId === 'a1').length, 2); // 'a' e 'resto'
});

test('texto depois do encerrado, ou de agente que nunca iniciou, não sai', () => {
  const m = montar();
  m.central.receber(inicio());
  const o = m.leitores[0]!.o;
  m.central.receber(sinalFim());
  const n = m.dados.length;
  o.aoTexto('tarde');
  assert.equal(m.dados.length, n);
});

test('fim e inicio no mesmo lote: o que vem primeiro decide, sem duplicar', () => {
  const m = montar();
  m.central.receber(inicio());
  m.central.receber(sinalFim());
  m.central.receber(inicio());
  m.central.receber(sinalFim());
  assert.deepEqual(m.eventos.map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado']);
});

test('encerrarTerminal chamado dentro do aoEvento do iniciado: leitor nunca inicia e só um encerrado sai', () => {
  const m = montar();
  const log: string[] = [];
  const eventos: Evento[] = [];
  const leitores: LeitorFalso[] = [];
  const central: CentralSubagentes = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32',
    aoEvento: (e) => { eventos.push(e); if (e.tipo === 'subagente.iniciado') central.encerrarTerminal('t1'); },
    aoDados: () => {},
    criarLeitor: (o) => { const l = new LeitorFalso(o, log); leitores.push(l); return l; },
  });
  central.receber(inicio());
  assert.deepEqual(eventos.map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado']);
  assert.ok(!log.some((l) => l.startsWith('iniciar')));
  assert.deepEqual(central.listarAtivos(), []);
  central.receber(sinalFim());
  assert.equal(eventos.length, 2);
  assert.equal(m.eventos.length, 0);
});

test('encerrarTerminal dentro do aoDados do finalizar: um encerrado só, nada depois da volta', () => {
  const eventos: Evento[] = [];
  const log: string[] = [];
  const central: CentralSubagentes = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32',
    aoEvento: (e) => eventos.push(e),
    aoDados: () => central.encerrarTerminal('t1'),
    criarLeitor: (o) => new LeitorFalso(o, log),
  });
  central.receber(inicio({ agentId: 'a1' }));
  central.receber(inicio({ agentId: 'a2' }));
  central.receber(sinalFim('a1'));
  const encerrados = eventos.filter((e) => e.tipo === 'subagente.encerrado');
  assert.equal(encerrados.length, 2);
  assert.deepEqual(new Set(encerrados.map((e) => e.agentId)), new Set(['a1', 'a2']));
  const n = eventos.length;
  central.receber(inicio({ agentId: 'a9' }));
  central.receber(sinalFim('a2'));
  assert.equal(eventos.length, n);
  assert.deepEqual(central.listarAtivos(), []);
});

test('parar dentro do aoEvento: nada mais sai, nem o iniciar do leitor; parar duas vezes é inofensivo', () => {
  const eventos: Evento[] = [];
  const log: string[] = [];
  const dados: DadosSubagente[] = [];
  const central: CentralSubagentes = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32',
    aoEvento: (e) => { eventos.push(e); central.parar(); },
    aoDados: (d) => dados.push(d),
    criarLeitor: (o) => new LeitorFalso(o, log),
  });
  central.receber(inicio());
  assert.ok(!log.some((l) => l.startsWith('iniciar')));
  assert.ok(log.includes('parar'));
  central.parar();
  central.encerrarTerminal('t1');
  central.receber(sinalFim());
  central.receber(inicio({ agentId: 'x' }));
  assert.equal(eventos.length, 1);
  assert.deepEqual(dados, []);
  assert.deepEqual(central.listarAtivos(), []);
});

test('parar dentro do aoDados do finalizar: o encerrado não sai', () => {
  const eventos: Evento[] = [];
  const central: CentralSubagentes = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32',
    aoEvento: (e) => eventos.push(e),
    aoDados: () => central.parar(),
    criarLeitor: (o) => new LeitorFalso(o, []),
  });
  central.receber(inicio());
  central.receber(sinalFim());
  assert.deepEqual(eventos.map((e) => e.tipo), ['subagente.iniciado']);
});

test('receber dentro de um callback fica consistente (fim do mesmo agente durante o iniciado)', () => {
  const eventos: Evento[] = [];
  const log: string[] = [];
  const central: CentralSubagentes = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32',
    aoEvento: (e) => { eventos.push(e); if (e.tipo === 'subagente.iniciado') central.receber(sinalFim()); },
    aoDados: () => {},
    criarLeitor: (o) => new LeitorFalso(o, log),
  });
  central.receber(inicio());
  assert.deepEqual(eventos.map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado']);
  assert.ok(!log.some((l) => l.startsWith('iniciar')));
  assert.deepEqual(central.listarAtivos(), []);
});

test('callback que lança não derruba os outros agentes nem deixa leitor vivo', () => {
  const eventos: Evento[] = [];
  const descartes: string[] = [];
  const log: string[] = [];
  const central = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32',
    aoEvento: (e) => { eventos.push(e); throw new Error('boom'); },
    aoDados: () => { throw new Error('boom2'); },
    aoDescartar: (m) => descartes.push(m),
    criarLeitor: (o) => new LeitorFalso(o, log),
  });
  central.receber(inicio({ agentId: 'a1' }));
  central.receber(inicio({ agentId: 'a2' }));
  central.receber(sinalFim('a1'));
  central.receber({ tipo: 'sessao-fim', terminalId: 't1', sessionId: ini.session_id, ts: 1 });
  assert.deepEqual(eventos.map((e) => e.tipo), [
    'subagente.iniciado', 'subagente.iniciado', 'subagente.encerrado', 'subagente.encerrado',
  ]);
  assert.deepEqual(central.listarAtivos(), []);
  assert.ok(descartes.length > 0);
  assert.equal(log.filter((l) => l.startsWith('iniciar')).length, 2);
});

test('criarLeitor que lança descarta o sinal sem evento e sem travar o agente seguinte', () => {
  const eventos: Evento[] = [];
  const descartes: string[] = [];
  let n = 0;
  const central = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32',
    aoEvento: (e) => eventos.push(e), aoDados: () => {}, aoDescartar: (m) => descartes.push(m),
    criarLeitor: (o) => { if (n++ === 0) throw new Error('sem leitor'); return new LeitorFalso(o, []); },
  });
  central.receber(inicio({ agentId: 'a1' }));
  central.receber(inicio({ agentId: 'a2' }));
  assert.deepEqual(eventos.map(agente), ['a2']);
  assert.equal(descartes.length, 1);
});

test('leitor.finalizar que lança: o leitor é parado e o encerrado sai mesmo assim', () => {
  const m = montar();
  m.central.receber(inicio());
  m.leitores[0]!.finalizar = () => { throw new Error('falha'); };
  m.central.receber(sinalFim());
  assert.equal(m.log.at(-2), 'parar');
  assert.equal(m.eventos.at(-1)?.tipo, 'subagente.encerrado');
});

test('memória limitada: agentes finalizados e terminais fechados antigos são esquecidos', () => {
  const m = montar();
  for (let i = 0; i < 600; i++) m.central.receber({ tipo: 'fim', terminalId: 't1', sessionId: 's', agentId: `x${i}`, ts: 1 });
  m.central.receber(inicio({ agentId: 'x0' })); // esquecido: o limite foi passado
  m.central.receber(inicio({ agentId: 'x599' })); // recente: continua bloqueado
  assert.deepEqual(m.eventos.map(agente), ['x0']);
  for (let i = 0; i < 10_500; i++) m.central.encerrarTerminal(`tx${i}`);
  m.central.receber(inicio({ terminalId: 'tx0' }));
  m.central.receber(inicio({ terminalId: 'tx10499' }));
  assert.deepEqual(m.eventos.map((e) => e.terminalId), ['t1', 'tx0']);
});

test('parar dentro do encerrado do encerrarTerminal: todos os leitores são parados e nada sai depois', () => {
  const eventos: Evento[] = [];
  const log: string[] = [];
  const central: CentralSubagentes = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32',
    aoEvento: (e) => { eventos.push(e); if (e.tipo === 'subagente.encerrado') central.parar(); },
    aoDados: () => {},
    criarLeitor: (o) => new LeitorFalso(o, log),
  });
  for (const id of ['a1', 'a2', 'a3']) central.receber(inicio({ agentId: id }));
  central.encerrarTerminal('t1');
  assert.equal(log.filter((l) => l === 'parar').length, 3);
  assert.equal(eventos.filter((e) => e.tipo === 'subagente.encerrado').length, 1);
  const n = eventos.length;
  central.receber(inicio({ agentId: 'a9' }));
  central.encerrarTerminal('t1');
  assert.equal(eventos.length, n);
  assert.deepEqual(central.listarAtivos(), []);
});

test('receber e encerrarTerminal do mesmo terminal dentro do encerrado são recusados', () => {
  const eventos: Evento[] = [];
  const central: CentralSubagentes = new CentralSubagentes({
    raizProjetos: RAIZ, plataforma: 'win32',
    aoEvento: (e) => {
      eventos.push(e);
      if (e.tipo === 'subagente.encerrado') { central.receber(inicio({ agentId: 'novo' })); central.encerrarTerminal('t1'); }
    },
    aoDados: () => {},
    criarLeitor: (o) => new LeitorFalso(o, []),
  });
  central.receber(inicio({ agentId: 'a1' }));
  central.receber(inicio({ agentId: 'a2' }));
  central.encerrarTerminal('t1');
  assert.deepEqual(eventos.map((e) => agente(e)), ['a1', 'a2', 'a1', 'a2']);
});
