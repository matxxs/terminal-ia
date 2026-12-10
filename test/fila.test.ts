import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, closeSync, existsSync, openSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { interpretarLinhaFila, ObservadorFila } from '../src/main/subagentes/fila.ts';
import type { SinalSubagente } from '../src/main/subagentes/sinais.ts';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/subagente/${n}`, import.meta.url), 'utf8'));
// Linha como o hook.cjs grava: { evento, ts, ...campos permitidos }.
const linhaDe = (evento: string, n: string, extra: Record<string, unknown> = {}) => JSON.stringify({ evento, ts: 100, ...fx(n), ...extra });
const ini = fx('hook-subagent-start.json');

test('SubagentStart vira inicio com o transcript da sessão pai', () => {
  const r = interpretarLinhaFila(linhaDe('SubagentStart', 'hook-subagent-start.json'), 't1');
  assert.deepEqual(r, { tipo: 'sinal', sinal: {
    tipo: 'inicio', terminalId: 't1', sessionId: ini.session_id, agentId: ini.agent_id,
    agentType: ini.agent_type, transcriptPath: ini.transcript_path, ts: 100,
  } });
});

test('SubagentStop vira fim; SessionEnd vira sessao-fim', () => {
  const fim = interpretarLinhaFila(linhaDe('SubagentStop', 'hook-subagent-stop.json'), 't1');
  assert.equal(fim.tipo === 'sinal' && fim.sinal.tipo, 'fim');
  const sessao = interpretarLinhaFila(linhaDe('SessionEnd', 'hook-session-end.json'), 't1');
  assert.equal(sessao.tipo === 'sinal' && sessao.sinal.tipo, 'sessao-fim');
});

test('linhas inválidas viram invalido com motivo', () => {
  const casos: [string, string][] = [
    ['{quebrado', 'json'],
    ['[1]', 'objeto'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { ts: 'x' }), 'ts'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { session_id: '../x' }), 'session_id'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { agent_id: 'a/b' }), 'agent_id'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { agent_type: '' }), 'agent_type'],
    [linhaDe('SubagentStart', 'hook-subagent-start.json', { transcript_path: 3 }), 'transcript_path'],
    [linhaDe('Outro', 'hook-subagent-start.json'), 'evento'],
  ];
  for (const [linha, motivo] of casos) assert.deepEqual(interpretarLinhaFila(linha, 't1'), { tipo: 'invalido', motivo }, motivo);
});

function montar() {
  const pasta = mkdtempSync(join(tmpdir(), 'fila-'));
  const sinais: SinalSubagente[] = [];
  const descartes: string[] = [];
  const obs = new ObservadorFila({ pasta, aoSinal: (s) => sinais.push(s), aoDescartar: (m) => descartes.push(m), intervaloMs: 20 });
  return { pasta, sinais, descartes, obs, limpar: () => { obs.parar(); rmSync(pasta, { recursive: true, force: true }); } };
}
const esperar = async (cond: () => boolean, ms = 3000) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 10)); }
};

test('iniciar apaga filas órfãs de uma execução anterior', () => {
  const m = montar();
  try {
    writeFileSync(join(m.pasta, 'velho.jsonl'), linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.iniciar();
    assert.equal(existsSync(join(m.pasta, 'velho.jsonl')), false);
    assert.equal(m.obs.ativo, true);
    assert.deepEqual(m.sinais, []);
  } finally { m.limpar(); }
});

test('lê linhas novas, guarda linha parcial até o \\n e não repete sinal', async () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    const l = linhaDe('SubagentStart', 'hook-subagent-start.json');
    appendFileSync(arq, l.slice(0, 40));
    m.obs.varrerAgora();
    assert.equal(m.sinais.length, 0);
    appendFileSync(arq, l.slice(40) + '\n' + l + '\n');
    await esperar(() => m.sinais.length >= 1);
    m.obs.varrerAgora();
    assert.equal(m.sinais.length, 1, 'a linha repetida não gera segundo inicio');
    appendFileSync(arq, linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio', 'fim']);
  } finally { m.limpar(); }
});

test('subagente continuado: o mesmo id começa e termina de novo, e cada linha vale uma vez mesmo que a fila seja relida', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    const l = (evento: string, ts: number) => linhaDe(evento, evento === 'SubagentStart' ? 'hook-subagent-start.json' : 'hook-subagent-stop.json', { ts }) + '\n';
    const tudo = l('SubagentStart', 1) + l('SubagentStop', 2) + l('SubagentStart', 3) + l('SubagentStop', 4);
    writeFileSync(arq, tudo);
    m.obs.varrerAgora();
    const esperado = [['inicio', 1], ['fim', 2], ['inicio', 3], ['fim', 4]];
    assert.deepEqual(m.sinais.map((s) => [s.tipo, s.ts]), esperado);
    rmSync(arq);
    writeFileSync(arq, tudo); // outro arquivo com o mesmo conteúdo: lido do começo
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => [s.tipo, s.ts]), esperado);
  } finally { m.limpar(); }
});

test('a mesma sessão pode terminar mais de uma vez (retomada com /resume): cada SessionEnd vira sinal', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    for (const n of [1, 2]) {
      appendFileSync(arq, linhaDe('SessionEnd', 'hook-session-end.json') + '\n');
      m.obs.varrerAgora();
      assert.deepEqual(m.sinais.map((s) => s.tipo), Array(n).fill('sessao-fim'));
    }
  } finally { m.limpar(); }
});

test('arquivo com nome inválido é ignorado; linha inválida conta como descartada', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    writeFileSync(join(m.pasta, 'nome com espaco.jsonl'), linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    writeFileSync(join(m.pasta, 't1.jsonl'), '{quebrado\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais, []);
    assert.equal(m.obs.descartados, 1);
    assert.deepEqual(m.descartes, ['json']);
  } finally { m.limpar(); }
});

test('linha gigante (> 64 KB) é descartada sem travar as próximas', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    appendFileSync(arq, 'x'.repeat(70 * 1024));
    m.obs.varrerAgora();
    appendFileSync(arq, 'y'.repeat(10) + '\n' + linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio']);
    assert.equal(m.obs.descartados, 1);
  } finally { m.limpar(); }
});

test('fila apagada ou recriada menor é lida do começo', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    appendFileSync(arq, linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    rmSync(arq);
    m.obs.varrerAgora();
    writeFileSync(arq, linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\n');
    m.obs.varrerAgora();
    writeFileSync(arq, linhaDe('SessionEnd', 'hook-session-end.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio', 'fim', 'sessao-fim']);
  } finally { m.limpar(); }
});

test('esquecerTerminal apaga a fila e libera o estado; parar desliga', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    writeFileSync(arq, linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    m.obs.esquecerTerminal('t1');
    assert.equal(existsSync(arq), false);
    m.obs.parar();
    assert.equal(m.obs.ativo, false);
    mkdirSync(m.pasta, { recursive: true });
  } finally { m.limpar(); }
});

// ---- Casos de tempo e robustez acrescentados nesta task ----

test('linha sem campo obrigatório é ignorada e as seguintes seguem', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const semCaminho = JSON.stringify({ evento: 'SubagentStart', ts: 1, session_id: ini.session_id, agent_id: ini.agent_id, agent_type: ini.agent_type });
    const semSessao = JSON.stringify({ evento: 'SubagentStop', ts: 1, agent_id: ini.agent_id });
    appendFileSync(join(m.pasta, 't1.jsonl'), semCaminho + '\n' + semSessao + '\n' + linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['fim']);
    assert.deepEqual(m.descartes, ['transcript_path', 'session_id']);
  } finally { m.limpar(); }
});

test('caractere multibyte cortado entre duas leituras não corrompe a linha', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    const bytes = Buffer.from(linhaDe('SubagentStart', 'hook-subagent-start.json', { transcript_path: 'C:/pasta/ação-日本/t.jsonl' }) + '\n', 'utf8');
    const corte = bytes.indexOf(Buffer.from('日')) + 1; // no meio dos 3 bytes
    appendFileSync(arq, bytes.subarray(0, corte));
    m.obs.varrerAgora();
    assert.equal(m.sinais.length, 0);
    appendFileSync(arq, bytes.subarray(corte));
    m.obs.varrerAgora();
    assert.equal(m.sinais.length, 1);
    const s = m.sinais[0];
    assert.equal(s?.tipo === 'inicio' && s.transcriptPath, 'C:/pasta/ação-日本/t.jsonl');
    assert.equal(m.obs.descartados, 0);
  } finally { m.limpar(); }
});

test('fila criada depois de iniciar é lida só pelo observador, sem varrerAgora', async () => {
  const m = montar();
  try {
    m.obs.iniciar();
    await new Promise((r) => setTimeout(r, 60));
    writeFileSync(join(m.pasta, 't9.jsonl'), linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    await esperar(() => m.sinais.length === 1);
    assert.equal(m.sinais[0]?.terminalId, 't9');
  } finally { m.limpar(); }
});

test('a varredura periódica entrega várias linhas sem varrerAgora', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'fila-'));
  const sinais: SinalSubagente[] = [];
  const obs = new ObservadorFila({ pasta, aoSinal: (s) => sinais.push(s), intervaloMs: 15 });
  try {
    obs.iniciar();
    for (let i = 0; i < 3; i++) appendFileSync(join(pasta, 't1.jsonl'), linhaDe('SubagentStop', 'hook-subagent-stop.json', { agent_id: `a${i}` }) + '\n');
    await esperar(() => sinais.length === 3);
    assert.deepEqual(sinais.map((s) => s.tipo === 'fim' && s.agentId), ['a0', 'a1', 'a2']);
  } finally { obs.parar(); rmSync(pasta, { recursive: true, force: true }); }
});

test('fila apagada e recriada MAIOR entre duas varreduras também é lida do começo', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    writeFileSync(arq, linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    rmSync(arq);
    writeFileSync(arq, linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\n' + linhaDe('SessionEnd', 'hook-session-end.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio', 'fim', 'sessao-fim']);
  } finally { m.limpar(); }
});

test('callback que lança não perde linhas nem derruba a varredura', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'fila-'));
  const vistos: string[] = [];
  const obs = new ObservadorFila({
    pasta,
    aoSinal: (s) => { vistos.push(s.tipo); throw new Error('falha do consumidor'); },
    aoDescartar: () => { throw new Error('falha ao descartar'); },
    intervaloMs: 20,
  });
  try {
    obs.iniciar();
    appendFileSync(join(pasta, 't1.jsonl'), '{quebrado\n' + linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n' + linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\n');
    appendFileSync(join(pasta, 't2.jsonl'), linhaDe('SessionEnd', 'hook-session-end.json') + '\n');
    obs.varrerAgora();
    obs.varrerAgora();
    assert.deepEqual(vistos, ['inicio', 'fim', 'sessao-fim']);
  } finally { obs.parar(); rmSync(pasta, { recursive: true, force: true }); }
});

test('uma fila ilegível não impede a leitura das outras', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    mkdirSync(join(m.pasta, 'dir.jsonl')); // diretório com nome de fila: abrir/ler falha
    writeFileSync(join(m.pasta, 't2.jsonl'), linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio']);
  } finally { m.limpar(); }
});

test('linha grande completa de uma vez (com \\n) é descartada e a seguinte passa', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    appendFileSync(join(m.pasta, 't1.jsonl'), 'z'.repeat(70 * 1024) + '\n' + linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['inicio']);
    assert.deepEqual(m.descartes, ['linha-grande']);
  } finally { m.limpar(); }
});

test('linha com \\r\\n e linhas vazias são toleradas', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    appendFileSync(join(m.pasta, 't1.jsonl'), '\r\n\n' + linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\r\n');
    m.obs.varrerAgora();
    assert.deepEqual(m.sinais.map((s) => s.tipo), ['fim']);
    assert.equal(m.obs.descartados, 0);
  } finally { m.limpar(); }
});

test('parar libera tudo: nada é entregue depois, e iniciar de novo funciona', async () => {
  const m = montar();
  try {
    m.obs.iniciar();
    m.obs.parar();
    appendFileSync(join(m.pasta, 't1.jsonl'), linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(m.sinais.length, 0, 'sem timer nem watcher depois de parar');
    m.obs.parar(); // idempotente
    m.obs.iniciar(); // órfãs são apagadas de novo
    assert.equal(m.obs.ativo, true);
    assert.equal(existsSync(join(m.pasta, 't1.jsonl')), false);
  } finally { m.limpar(); }
});

test('esquecerTerminal permite que o mesmo terminal repita um sinal depois', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    writeFileSync(arq, linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    m.obs.esquecerTerminal('t1');
    writeFileSync(arq, linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    assert.equal(m.sinais.length, 2);
    m.obs.esquecerTerminal('../x'); // id inválido não toca em nada
  } finally { m.limpar(); }
});

// ---- Rodada de correção 1: parar e esquecer de dentro do callback, sobra que não apaga ----

const tresLinhas = () => linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n'
  + linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\n' + linhaDe('SessionEnd', 'hook-session-end.json') + '\n';

test('parar() dentro de aoSinal: nada mais chega, nem do mesmo bloco nem de outras filas', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'fila-'));
  const tipos: string[] = [];
  const obs: ObservadorFila = new ObservadorFila({ pasta, aoSinal: (s) => { tipos.push(`${s.terminalId}:${s.tipo}`); obs.parar(); }, intervaloMs: 20 });
  try {
    obs.iniciar();
    writeFileSync(join(pasta, 'a1.jsonl'), tresLinhas());
    writeFileSync(join(pasta, 'b1.jsonl'), tresLinhas());
    obs.varrerAgora();
    assert.equal(tipos.length, 1);
    assert.equal(obs.ativo, false);
  } finally { obs.parar(); rmSync(pasta, { recursive: true, force: true }); }
});

test('esquecerTerminal() dentro de aoSinal: o resto do bloco é descartado, as outras filas seguem', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'fila-'));
  const tipos: string[] = [];
  const obs: ObservadorFila = new ObservadorFila({ pasta, aoSinal: (s) => { tipos.push(`${s.terminalId}:${s.tipo}`); if (s.terminalId === 'a1') obs.esquecerTerminal('a1'); }, intervaloMs: 20 });
  try {
    obs.iniciar();
    writeFileSync(join(pasta, 'a1.jsonl'), tresLinhas());
    writeFileSync(join(pasta, 'b1.jsonl'), tresLinhas());
    obs.varrerAgora();
    assert.deepEqual(tipos, ['a1:inicio', 'b1:inicio', 'b1:fim', 'b1:sessao-fim']);
    assert.equal(existsSync(join(pasta, 'a1.jsonl')), false);
    obs.varrerAgora();
    assert.equal(tipos.length, 4, 'sem estado órfão que reentregue');
    // o mesmo id, criado de novo, começa limpo
    writeFileSync(join(pasta, 'a1.jsonl'), tresLinhas());
    obs.varrerAgora();
    assert.equal(tipos.length, 5);
    assert.equal(tipos[4], 'a1:inicio');
  } finally { obs.parar(); rmSync(pasta, { recursive: true, force: true }); }
});

test('sobra que não pode ser apagada: iniciar não lança, segue ativo e não reentrega o conteúdo velho', () => {
  const m = montar();
  try {
    mkdirSync(join(m.pasta, 'pasta.jsonl')); // rmSync lança (diretório sem recursive)
    writeFileSync(join(m.pasta, 'velho.jsonl'), linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    // Simula antivírus: o arquivo fica aberto para leitura; no Windows rmSync falha com EBUSY/EPERM.
    const fd = openSync(join(m.pasta, 'velho.jsonl'), 'r');
    try {
      assert.doesNotThrow(() => m.obs.iniciar());
      assert.equal(m.obs.ativo, true);
      m.obs.varrerAgora();
      assert.deepEqual(m.sinais, [], 'conteúdo velho não vira sinal');
      if (existsSync(join(m.pasta, 'velho.jsonl'))) {
        appendFileSync(join(m.pasta, 'velho.jsonl'), linhaDe('SubagentStop', 'hook-subagent-stop.json') + '\n');
        m.obs.varrerAgora();
        assert.deepEqual((m.sinais as SinalSubagente[]).map((s) => s.tipo), ['fim'], 'só o que veio depois vale');
      }
    } finally { closeSync(fd); }
  } finally { m.limpar(); }
});

test('esquecerTerminal que não consegue apagar não lança e não reentrega o velho', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const arq = join(m.pasta, 't1.jsonl');
    writeFileSync(arq, linhaDe('SubagentStart', 'hook-subagent-start.json') + '\n');
    m.obs.varrerAgora();
    const fd = openSync(arq, 'r');
    try {
      assert.doesNotThrow(() => m.obs.esquecerTerminal('t1'));
      m.obs.varrerAgora();
      assert.equal(m.sinais.length, 1);
    } finally { closeSync(fd); }
  } finally { m.limpar(); }
});

test('uma fila com mais de 8 MB é lida em ciclos, sem perder nem repetir linhas', () => {
  const m = montar();
  try {
    m.obs.iniciar();
    const un = linhaDe('SubagentStop', 'hook-subagent-stop.json', { last_assistant_message: 'x'.repeat(2000) });
    const linhas: string[] = [];
    for (let i = 0; i < 5000; i++) linhas.push(un.replace(/"agent_id":"[^"]*"/, `"agent_id":"ag${i}"`));
    writeFileSync(join(m.pasta, 't1.jsonl'), linhas.join('\n') + '\n'); // ~10 MB
    m.obs.varrerAgora();
    assert.ok(m.sinais.length > 0 && m.sinais.length < 5000, `primeira varredura parcial (${m.sinais.length})`);
    m.obs.varrerAgora();
    assert.equal(m.sinais.length, 5000);
    assert.equal(new Set(m.sinais.map((s) => s.tipo === 'fim' && s.agentId)).size, 5000);
  } finally { m.limpar(); }
});

test('evento desconhecido é classificado antes de exigir session_id', () => {
  assert.deepEqual(interpretarLinhaFila(JSON.stringify({ evento: 'Outro', ts: 1 }), 't1'), { tipo: 'invalido', motivo: 'evento' });
});
