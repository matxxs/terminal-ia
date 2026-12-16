import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarServicoSubagentes, type OpcoesServico } from '../src/main/subagentes/servico.ts';
import { ObservadorFila } from '../src/main/subagentes/fila.ts';
import { formatarLinhaTranscript } from '../src/main/subagentes/transcript.ts';
import type { DadosSubagente, Evento } from '../src/shared/eventos.ts';

const FONTE = fileURLToPath(new URL('../src/main/subagentes/hook.cjs', import.meta.url));
const ini = JSON.parse(readFileSync(new URL('./fixtures/subagente/hook-subagent-start.json', import.meta.url), 'utf8'));
const LINHAS = readFileSync(new URL('./fixtures/subagente/transcript-agente.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean);
const TEXTO_TODO = LINHAS.map(formatarLinhaTranscript).join('');
const WIN = process.platform === 'win32';
const esperar = async (cond: () => boolean, ms = 10000) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 10)); }
};
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
function montar(extra: Partial<OpcoesServico> = {}, nomePasta = 'servico com espaco ') {
  const tmp = mkdtempSync(join(tmpdir(), nomePasta));
  const raiz = join(tmp, 'claude', 'projects');
  const eventos: Evento[] = [];
  const dados: DadosSubagente[] = [];
  const logs: string[] = [];
  const seq: string[] = [];
  const servico = criarServicoSubagentes({
    pastaUserData: join(tmp, 'dados'), fonteHook: FONTE, raizProjetos: raiz, nodeDisponivel: true,
    aoEvento: (e) => { eventos.push(e); if ('agentId' in e) seq.push(`${e.tipo}:${e.agentId}`); },
    aoDados: (d) => { dados.push(d); seq.push(`dados:${d.agentId}`); }, intervaloFilaMs: 20, intervaloLeitorMs: 20,
    log: (m) => logs.push(m), ...extra,
  });
  const fila = (id: string) => join(tmp, 'dados', 'hooks', 'fila', `${id}.jsonl`);
  return {
    tmp, raiz, eventos, dados, logs, seq, servico, fila,
    limpar: () => {
      servico.parar();
      try { rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* não esconde o erro do teste */ }
    },
  };
}
const projeto = (raiz: string, sid: string) => join(raiz, 'C--dev-projeto-demo', `${sid}.jsonl`);
const linhaFila = (evento: string, raiz: string, sid: string, agente: string, extra: object = {}) =>
  JSON.stringify({ evento, ts: Date.now(), session_id: sid, agent_id: agente, agent_type: 'general-purpose', transcript_path: projeto(raiz, sid), ...extra }) + '\n';
function transcriptDe(raiz: string, sid: string, agente: string, linhas: string[]): string {
  const pasta = join(raiz, 'C--dev-projeto-demo', sid, 'subagents');
  mkdirSync(pasta, { recursive: true });
  const arq = join(pasta, `agent-${agente}.jsonl`);
  writeFileSync(arq, linhas.length ? linhas.join('\n') + '\n' : '');
  return arq;
}
/** O Claude marca o fim no arquivo meta logo depois do SubagentStop. */
const marcarFim = (raiz: string, sid: string, agente: string) =>
  writeFileSync(join(raiz, 'C--dev-projeto-demo', sid, 'subagents', `agent-${agente}.meta.json`), '{"agentType":"general-purpose","finished":true}');
const doAgente = (m: ReturnType<typeof montar>, agente: string) =>
  m.eventos.filter((e) => 'agentId' in e && e.agentId === agente).map((e) => e.tipo);

test('extrasClaude passa --settings e o id do terminal no ambiente', () => {
  const m = montar();
  try {
    assert.deepEqual(m.servico.extrasClaude({ terminalId: 't1', comando: 'C:\\x\\claude.exe', cwd: m.tmp }), {
      args: ['--settings', join(m.tmp, 'dados', 'hooks', 'claude-settings.json')],
      env: { TERMINAL_IA_TERMINAL_ID: 't1' },
    });
    assert.deepEqual(m.servico.estado(), { disponivel: true, motivo: null, ativos: [] });
  } finally { m.limpar(); }
});

test('linha na fila abre o subagente; fim do terminal fecha com motivo terminal', async () => {
  const m = montar();
  try {
    appendFileSync(m.fila('t1'), JSON.stringify({ evento: 'SubagentStart', ts: 5, ...ini, transcript_path: projeto(m.raiz, ini.session_id) }) + '\n');
    await esperar(() => m.eventos.length > 0);
    assert.equal(m.eventos[0]!.tipo, 'subagente.iniciado');
    assert.equal(m.servico.estado().ativos.length, 1);
    m.servico.aoTerminalEncerrado('t1');
    const ultimo = m.eventos.at(-1)!;
    assert.equal(ultimo.tipo === 'subagente.encerrado' && ultimo.motivo, 'terminal');
    assert.equal(m.servico.estado().ativos.length, 0);
    assert.equal(existsSync(m.fila('t1')), false, 'a fila do terminal encerrado é apagada');
    // A fila pode reaparecer (hook atrasado antes do kill): o id encerrado é ignorado.
    const n = m.eventos.length;
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, ini.session_id, 'tardio1'));
    await pausa(150);
    assert.equal(m.eventos.length, n);
  } finally { m.limpar(); }
});

test('opção desligada: o Claude recebe só o gancho da conversa (claude-sessao.json), sem painéis, e isso não é um aviso de falha', () => {
  const m = montar({ ligado: () => false });
  try {
    const x = m.servico.extrasClaude({ terminalId: 't-1', comando: 'C:\\bin\\claude.exe', cwd: m.tmp });
    assert.deepEqual(x, { args: ['--settings', join(m.tmp, 'dados', 'hooks', 'claude-sessao.json')], env: { TERMINAL_IA_TERMINAL_ID: 't-1' } });
    assert.deepEqual(Object.keys((JSON.parse(readFileSync(x!.args[1]!, 'utf8')) as { hooks: object }).hooks), ['SessionStart']);
    assert.deepEqual(m.servico.estado(), { disponivel: true, motivo: null, ativos: [] });
    assert.deepEqual(m.logs, []);
  } finally { m.limpar(); }
  const semNode = montar({ ligado: () => false, nodeDisponivel: false });
  try {
    assert.equal(semNode.servico.extrasClaude({ terminalId: 't-1', comando: 'C:\\bin\\claude.exe', cwd: semNode.tmp }), null, 'sem node, nem a conversa');
    assert.equal(semNode.servico.estado().motivo, null, 'desligada, a falta do node não interessa');
  } finally { semNode.limpar(); }
});

test('opção lida a cada Claude: vale para os próximos, e o que já está aberto continua com os painéis', async () => {
  let ligado = false;
  const m = montar({ ligado: () => ligado });
  try {
    const abrir = (terminalId: string) => m.servico.extrasClaude({ terminalId, comando: 'C:\\bin\\claude.exe', cwd: m.tmp });
    assert.match(abrir('t-1')?.args[1] ?? '', /claude-sessao\.json$/);
    ligado = true;
    assert.match(abrir('t-2')?.args[1] ?? '', /claude-settings\.json$/);
    ligado = false;
    assert.match(abrir('t-3')?.args[1] ?? '', /claude-sessao\.json$/);
    transcriptDe(m.raiz, 's1', 'a1', []);
    appendFileSync(m.fila('t-2'), linhaFila('SubagentStart', m.raiz, 's1', 'a1'));
    await esperar(() => doAgente(m, 'a1').length === 1);
    assert.deepEqual(m.servico.estado().ativos.map((a) => a.agentId), ['a1']);
    m.servico.aoTerminalEncerrado('t-2');
    assert.deepEqual(doAgente(m, 'a1'), ['subagente.iniciado', 'subagente.encerrado']);
  } finally { m.limpar(); }
});

test('opção que não pode ser lida vale ligada', () => {
  const m = montar({ ligado: () => { throw new Error('banco'); } });
  try { assert.equal(m.servico.extrasClaude({ terminalId: 't-1', comando: 'C:\\bin\\claude.exe', cwd: m.tmp })?.args[0], '--settings'); } finally { m.limpar(); }
});

test('fila que um hook atrasado deixou ao sair some no próximo início, também com a opção desligada ou sem node', () => {
  for (const extra of [{}, { ligado: () => false }, { nodeDisponivel: false }, { raizProjetos: 'relativa' }] satisfies Partial<OpcoesServico>[]) {
    const tmp = mkdtempSync(join(tmpdir(), 'servico sobra '));
    const pasta = join(tmp, 'hooks', 'fila');
    mkdirSync(pasta, { recursive: true });
    writeFileSync(join(pasta, 'velha.jsonl'), '{}\n');
    writeFileSync(join(pasta, 'anotacao.txt'), 'não é do app');
    const m = montar({ ...extra, pastaUserData: tmp });
    try {
      assert.deepEqual(readdirSync(pasta), ['anotacao.txt'], JSON.stringify(Object.keys(extra)));
    } finally { m.limpar(); rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  }
});

test('dispensar chega à central: o registro para de ser lido e o fim ainda sai', async () => {
  const m = montar();
  try {
    const arq = transcriptDe(m.raiz, 's1', 'a1', LINHAS.slice(0, 2));
    appendFileSync(m.fila('t-1'), linhaFila('SubagentStart', m.raiz, 's1', 'a1'));
    await esperar(() => m.dados.length > 0);
    m.servico.dispensar('t-1', 'a1');
    const antes = m.dados.length;
    appendFileSync(arq, LINHAS.slice(2).join('\n') + '\n');
    await pausa(100);
    appendFileSync(m.fila('t-1'), linhaFila('SubagentStop', m.raiz, 's1', 'a1'));
    await esperar(() => doAgente(m, 'a1').length === 2);
    assert.equal(m.dados.length, antes);
    m.servico.parar();
    m.servico.dispensar('t-1', 'a1'); // depois de parar não lança
  } finally { m.limpar(); }
});

test('a captura das conversas que não começa, ou que não vale para um Claude, deixa uma linha [retomada] no log com o motivo', () => {
  const casos: { extra: Partial<OpcoesServico>; comando?: string; linha: RegExp }[] = [
    { extra: { nodeDisponivel: false }, linha: /^as conversas do Claude não ficam guardadas - Node\.js não encontrado no PATH\.$/ },
    { extra: { nodeDisponivel: false, ligado: () => false }, linha: /^as conversas do Claude não ficam guardadas - Node\.js/ },
    // Só a Principal: as contas extras têm a pasta delas, e guardam.
    { extra: { raizProjetos: 'relativa' }, linha: /^as conversas do Claude na conta Principal não ficam guardadas - A pasta de projetos/ },
    { extra: { fonteHook: join(tmpdir(), 'nao-existe-hook-xyz.cjs') }, linha: /^as conversas do Claude não ficam guardadas - Não foi possível preparar os hooks/ },
    { extra: { shimAceitaArgumentos: false }, comando: 'C:\\x\\claude.cmd', linha: /^a conversa deste Claude não fica guardada - .*não aceita argumentos/ },
  ];
  for (const c of casos) {
    const retomada: string[] = [];
    const m = montar({ ...c.extra, logRetomada: (l) => retomada.push(l) });
    try {
      if (c.comando) m.servico.extrasClaude({ terminalId: 't1', comando: c.comando, cwd: m.tmp });
      assert.equal(retomada.length, 1, `${JSON.stringify(c.extra)}: ${retomada.join('\n')}`);
      assert.match(retomada[0]!, c.linha);
      assert.ok(!retomada[0]!.includes(m.tmp), 'sem o caminho da pessoa');
    } finally { m.limpar(); }
  }
  // Funcionando (com os painéis ou só a conversa), nada.
  for (const ligado of [true, false]) {
    const retomada: string[] = [];
    const m = montar({ ligado: () => ligado, logRetomada: (l) => retomada.push(l) });
    try {
      assert.notEqual(m.servico.extrasClaude({ terminalId: 't1', comando: 'C:\\x\\claude.exe', cwd: m.tmp }), null);
      assert.deepEqual(retomada, []);
    } finally { m.limpar(); }
  }
});

test('sem node no PATH: indisponível com motivo e o Claude abre sem extras', () => {
  const m = montar({ nodeDisponivel: false });
  try {
    const e = m.servico.estado();
    assert.equal(e.disponivel, false);
    assert.match(e.motivo ?? '', /Node\.js/);
    assert.equal(m.servico.extrasClaude({ terminalId: 't1', comando: 'claude.exe', cwd: m.tmp }), null);
  } finally { m.limpar(); }
});

test('shim que não repassa argumentos: .cmd fica sem extras e indisponível; .exe funciona', () => {
  const m = montar({ shimAceitaArgumentos: false });
  try {
    assert.notEqual(m.servico.extrasClaude({ terminalId: 't1', comando: 'C:\\x\\claude.exe', cwd: m.tmp }), null);
    assert.equal(m.servico.extrasClaude({ terminalId: 't2', comando: 'C:\\x\\claude.cmd', cwd: m.tmp }), null);
    assert.equal(m.servico.estado().disponivel, false);
    assert.match(m.servico.estado().motivo ?? '', /\.cmd/);
    assert.ok(m.logs.some((l) => /neste lançamento - .*não aceita argumentos/.test(l)), m.logs.join('\n'));
  } finally { m.limpar(); }
});

test('shim .cmd com "!" no caminho: o gerenciador recusaria, então fica indisponível e sem extras', { skip: !WIN }, () => {
  const m = montar({}, 'servico!aviso ');
  try {
    assert.equal(m.servico.estado().disponivel, true, 'o "!" passa por prepararHooks');
    assert.equal(m.servico.extrasClaude({ terminalId: 't1', comando: 'C:\\x\\claude.cmd', cwd: m.tmp }), null);
    const e = m.servico.estado();
    assert.equal(e.disponivel, false);
    assert.match(e.motivo ?? '', /!/);
    // .exe não passa pelo cmd.exe: os extras valem e o estado volta a ficar disponível.
    assert.notEqual(m.servico.extrasClaude({ terminalId: 't2', comando: 'C:\\x\\claude.exe', cwd: m.tmp }), null);
    assert.equal(m.servico.estado().disponivel, true);
  } finally { m.limpar(); }
});

test('falhas na preparação: indisponível com motivo, extrasClaude devolve null e nada lança', () => {
  const casos: { nome: string; extra: Partial<OpcoesServico>; motivo: RegExp; nomePasta?: string }[] = [
    { nome: 'fonte do hook inexistente', extra: { fonteHook: join(tmpdir(), 'nao-existe-hook-xyz.cjs') }, motivo: /hooks/ },
    { nome: 'caractere proibido no caminho', extra: {}, motivo: /caractere/, nomePasta: 'servico%x ' },
  ];
  for (const c of casos) {
    const m = montar(c.extra, c.nomePasta);
    try {
      const e = m.servico.estado();
      assert.equal(e.disponivel, false, c.nome);
      assert.match(e.motivo ?? '', c.motivo, c.nome);
      assert.equal(m.servico.extrasClaude({ terminalId: 't1', comando: 'claude.exe', cwd: m.tmp }), null, c.nome);
      assert.doesNotThrow(() => m.servico.aoTerminalEncerrado('t1'));
      assert.doesNotThrow(() => m.servico.parar());
    } finally { m.limpar(); }
  }
});

test('pasta de dados que não pode ser criada: indisponível com motivo, sem lançar', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'servico arquivo '));
  try {
    writeFileSync(join(tmp, 'arquivo'), 'x'); // "dados" fica dentro de um arquivo: mkdir falha
    const logs: string[] = [];
    const s = criarServicoSubagentes({
      pastaUserData: join(tmp, 'arquivo', 'dados'), fonteHook: FONTE, raizProjetos: join(tmp, 'p'), nodeDisponivel: true,
      aoEvento: () => {}, aoDados: () => {}, log: (l) => logs.push(l),
    });
    assert.equal(s.estado().disponivel, false);
    assert.ok(s.estado().motivo);
    assert.equal(s.extrasClaude({ terminalId: 't1', comando: 'claude.exe', cwd: tmp }), null);
    s.parar();
    s.parar();
    assert.ok(logs.length >= 1);
    assert.ok(logs.every((l) => !l.includes(tmp)), 'o log não traz o caminho da pessoa');
  } finally { rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('id de terminal inválido: sem extras (a fila ignoraria o arquivo)', () => {
  const m = montar();
  try {
    assert.equal(m.servico.extrasClaude({ terminalId: '../x', comando: 'claude.exe', cwd: m.tmp }), null);
    assert.equal(m.servico.estado().disponivel, true);
  } finally { m.limpar(); }
});

test('dois terminais ao mesmo tempo, subagentes intercalados: cada um tem iniciado, seu texto e encerrado, nessa ordem', async () => {
  const m = montar();
  try {
    const sid1 = 'sessao-um';
    const sid2 = 'sessao-dois';
    transcriptDe(m.raiz, sid1, 'agenteA', LINHAS.slice(0, 8));
    transcriptDe(m.raiz, sid2, 'agenteB', LINHAS.slice(0, 8));
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, sid1, 'agenteA'));
    appendFileSync(m.fila('t2'), linhaFila('SubagentStart', m.raiz, sid2, 'agenteB'));
    await esperar(() => m.servico.estado().ativos.length === 2);
    // Cada um termina com o resto do transcript chegando junto do sinal de fim.
    for (const [t, sid, ag] of [['t2', sid2, 'agenteB'], ['t1', sid1, 'agenteA']] as const) {
      appendFileSync(join(m.raiz, 'C--dev-projeto-demo', sid, 'subagents', `agent-${ag}.jsonl`), LINHAS.slice(8).join('\n') + '\n');
      appendFileSync(m.fila(t), linhaFila('SubagentStop', m.raiz, sid, ag));
      marcarFim(m.raiz, sid, ag);
      await esperar(() => doAgente(m, ag).includes('subagente.encerrado'));
    }
    for (const ag of ['agenteA', 'agenteB']) {
      assert.deepEqual(doAgente(m, ag), ['subagente.iniciado', 'subagente.encerrado']);
      assert.equal(m.dados.filter((d) => d.agentId === ag).map((d) => d.texto).join(''), TEXTO_TODO, ag);
    }
    for (const ag of ['agenteA', 'agenteB']) {
      const meu = m.seq.filter((x) => x.endsWith(`:${ag}`));
      assert.equal(meu[0], `subagente.iniciado:${ag}`);
      assert.equal(meu.at(-1), `subagente.encerrado:${ag}`);
      assert.ok(meu.slice(1, -1).length > 0 && meu.slice(1, -1).every((x) => x === `dados:${ag}`), meu.join(','));
    }
    assert.equal(m.servico.estado().ativos.length, 0);
  } finally { m.limpar(); }
});

test('sinal de fim e última linha do transcript chegando juntos: iniciado, todo o texto, encerrado', async () => {
  const m = montar();
  try {
    const sid = 'sessao-junto';
    transcriptDe(m.raiz, sid, 'agenteJ', LINHAS);
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, sid, 'agenteJ') + linhaFila('SubagentStop', m.raiz, sid, 'agenteJ'));
    marcarFim(m.raiz, sid, 'agenteJ');
    await esperar(() => doAgente(m, 'agenteJ').includes('subagente.encerrado'));
    assert.deepEqual(doAgente(m, 'agenteJ'), ['subagente.iniciado', 'subagente.encerrado']);
    assert.equal(m.dados.map((d) => d.texto).join(''), TEXTO_TODO);
    assert.equal(m.seq[0], 'subagente.iniciado:agenteJ');
    assert.equal(m.seq.at(-1), 'subagente.encerrado:agenteJ');
    const fim = m.eventos.at(-1)!;
    assert.equal(fim.tipo === 'subagente.encerrado' && fim.motivo, 'fim');
  } finally { m.limpar(); }
});

test('terminal fechado com subagentes ativos: todos encerram com motivo terminal e nada mais chega depois', async () => {
  const m = montar();
  try {
    const sid = 'sessao-fecha';
    const arq = transcriptDe(m.raiz, sid, 'agenteX', LINHAS.slice(0, 4));
    transcriptDe(m.raiz, sid, 'agenteY', LINHAS.slice(0, 4));
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, sid, 'agenteX') + linhaFila('SubagentStart', m.raiz, sid, 'agenteY'));
    await esperar(() => m.servico.estado().ativos.length === 2);
    m.servico.aoTerminalEncerrado('t1');
    assert.equal(m.servico.estado().ativos.length, 0);
    for (const ag of ['agenteX', 'agenteY']) assert.deepEqual(doAgente(m, ag), ['subagente.iniciado', 'subagente.encerrado']);
    assert.ok(m.eventos.filter((e) => e.tipo === 'subagente.encerrado').every((e) => e.tipo === 'subagente.encerrado' && e.motivo === 'terminal'));
    const nEventos = m.eventos.length;
    const nDados = m.dados.length;
    appendFileSync(arq, LINHAS.slice(4).join('\n') + '\n');
    appendFileSync(m.fila('t1'), linhaFila('SubagentStop', m.raiz, sid, 'agenteX'));
    await pausa(200);
    assert.equal(m.eventos.length, nEventos);
    assert.equal(m.dados.length, nDados);
    // Chamar de novo, ou com id desconhecido, não faz nada.
    m.servico.aoTerminalEncerrado('t1');
    m.servico.aoTerminalEncerrado('nunca-visto');
    assert.equal(m.eventos.length, nEventos);
  } finally { m.limpar(); }
});

test('parar libera tudo, pode ser chamado duas vezes e nada é emitido depois', async () => {
  const m = montar();
  try {
    const sid = 'sessao-para';
    const arq = transcriptDe(m.raiz, sid, 'agenteP', LINHAS.slice(0, 4));
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, sid, 'agenteP'));
    await esperar(() => m.servico.estado().ativos.length === 1);
    m.servico.parar();
    assert.doesNotThrow(() => m.servico.parar());
    const nEventos = m.eventos.length;
    const nDados = m.dados.length;
    appendFileSync(arq, LINHAS.slice(4).join('\n') + '\n');
    appendFileSync(m.fila('t1'), linhaFila('SubagentStop', m.raiz, sid, 'agenteP') + linhaFila('SubagentStart', m.raiz, sid, 'agenteQ'));
    await pausa(200);
    assert.equal(m.eventos.length, nEventos);
    assert.equal(m.dados.length, nDados);
    assert.equal(m.servico.extrasClaude({ terminalId: 't9', comando: 'claude.exe', cwd: m.tmp }), null);
    assert.doesNotThrow(() => m.servico.aoTerminalEncerrado('t1'));
    assert.equal(m.eventos.length, nEventos);
  } finally { m.limpar(); }
});

test('callback que lança não derruba o serviço; o log não traz texto do transcript nem caminho', async () => {
  const m = montar({ aoEvento: () => { throw new Error('falha em C:\\Users\\Pessoa\\segredo'); } });
  try {
    const sid = 'sessao-lanca';
    transcriptDe(m.raiz, sid, 'agenteL', LINHAS.slice(0, 4));
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, sid, 'agenteL'));
    await esperar(() => m.logs.some((l) => /aoEvento/.test(l)));
    assert.ok(m.logs.every((l) => !/Pessoa|segredo/.test(l) && !l.includes(m.tmp)), m.logs.join('\n'));
    assert.doesNotThrow(() => m.servico.aoTerminalEncerrado('t1'));
  } finally { m.limpar(); }
});

test('sinais descartados em enxurrada: o log recebe poucas linhas, sem o conteúdo da fila', async () => {
  const m = montar();
  try {
    let lote = '';
    for (let i = 0; i < 200; i++) lote += JSON.stringify({ evento: 'SubagentStart', ts: i, session_id: 's', agent_id: `a${i}`, agent_type: 'general-purpose', transcript_path: `C:\\Users\\Pessoa\\fora${i}\\s.jsonl` }) + '\n';
    appendFileSync(m.fila('t1'), lote + 'lixo que não é json SEGREDO\n');
    await esperar(() => m.logs.length > 0);
    await pausa(150);
    assert.ok(m.logs.length <= 12, `log com ${m.logs.length} linhas`);
    assert.ok(m.logs.every((l) => !/SEGREDO|Pessoa/.test(l)), m.logs.join('\n'));
    assert.equal(m.eventos.length, 0);
  } finally { m.limpar(); }
});

test('SessionEnd na fila fecha só os agentes daquela sessão, com motivo sessao', async () => {
  const m = montar();
  try {
    transcriptDe(m.raiz, 'sessao-e', 'agenteE', LINHAS.slice(0, 3));
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, 'sessao-e', 'agenteE'));
    await esperar(() => m.servico.estado().ativos.length === 1);
    appendFileSync(m.fila('t1'), JSON.stringify({ evento: 'SessionEnd', ts: 9, session_id: 'sessao-e' }) + '\n');
    await esperar(() => doAgente(m, 'agenteE').includes('subagente.encerrado'));
    const fim = m.eventos.at(-1)!;
    assert.equal(fim.tipo === 'subagente.encerrado' && fim.motivo, 'sessao');
    assert.equal(existsSync(m.fila('t1')), true);
  } finally { m.limpar(); }
});

test('SubagentStop e fim do terminal no mesmo instante: encerra com motivo fim, não terminal', async () => {
  const m = montar();
  try {
    const sid = 'sessao-mesmo';
    transcriptDe(m.raiz, sid, 'agenteM', LINHAS);
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, sid, 'agenteM'));
    await esperar(() => m.servico.estado().ativos.length === 1);
    appendFileSync(m.fila('t1'), linhaFila('SubagentStop', m.raiz, sid, 'agenteM'));
    m.servico.aoTerminalEncerrado('t1'); // sem esperar a varredura periódica
    const fim = m.eventos.at(-1)!;
    assert.equal(fim.tipo === 'subagente.encerrado' && fim.motivo, 'fim');
    assert.equal(m.dados.map((d) => d.texto).join(''), TEXTO_TODO);
  } finally { m.limpar(); }
});

test('arquivos apagados com o app aberto: cada lançamento os refaz, e só regrava o que mudou', async () => {
  const m = montar();
  try {
    const ctx = { terminalId: 't1', comando: 'C:\\x\\claude.exe', cwd: m.tmp };
    const settings = join(m.tmp, 'dados', 'hooks', 'claude-settings.json');
    const hook = join(m.tmp, 'dados', 'hooks', 'hook.cjs');
    assert.notEqual(m.servico.extrasClaude(ctx), null);
    const antes = statSync(settings).mtimeMs;
    await pausa(30);
    assert.notEqual(m.servico.extrasClaude({ ...ctx, terminalId: 't2' }), null);
    assert.equal(statSync(settings).mtimeMs, antes, 'arquivo igual não é regravado');
    rmSync(settings);
    rmSync(hook);
    const extras = m.servico.extrasClaude({ ...ctx, terminalId: 't3' });
    assert.deepEqual(extras?.args, ['--settings', settings]);
    assert.equal(existsSync(settings), true);
    assert.equal(readFileSync(hook, 'utf8'), readFileSync(FONTE, 'utf8'));
  } finally { m.limpar(); }
});

test('hook-fonte que some depois do início: lançamento sem extras e motivo claro, e volta ao normal', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'servico fonte '));
  try {
    const fonte = join(tmp, 'hook-fonte.cjs');
    writeFileSync(fonte, readFileSync(FONTE));
    const s = criarServicoSubagentes({
      pastaUserData: join(tmp, 'dados'), fonteHook: fonte, raizProjetos: join(tmp, 'p'), nodeDisponivel: true,
      aoEvento: () => {}, aoDados: () => {},
    });
    try {
      rmSync(fonte);
      rmSync(join(tmp, 'dados', 'hooks', 'hook.cjs'));
      assert.equal(s.extrasClaude({ terminalId: 't1', comando: 'claude.exe', cwd: tmp }), null);
      const e = s.estado();
      assert.equal(e.disponivel, false);
      assert.match(e.motivo ?? '', /^Não foi possível preparar os hooks \(código ENOENT\)\.$/);
      writeFileSync(fonte, readFileSync(FONTE));
      assert.notEqual(s.extrasClaude({ terminalId: 't2', comando: 'claude.exe', cwd: tmp }), null);
      assert.equal(s.estado().disponivel, true);
    } finally { s.parar(); }
  } finally { rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('motivos em português, sem mensagem do sistema nem caminho, e o log diz por que está desligado', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'servico motivo '));
  try {
    writeFileSync(join(tmp, 'arquivo'), 'x');
    const logs: string[] = [];
    const s = criarServicoSubagentes({
      pastaUserData: join(tmp, 'arquivo', 'dados'), fonteHook: FONTE, raizProjetos: join(tmp, 'p'), nodeDisponivel: true,
      aoEvento: () => {}, aoDados: () => {}, log: (l) => logs.push(l),
    });
    const motivo = s.estado().motivo ?? '';
    assert.match(motivo, /^Não foi possível preparar os hooks( \(código [A-Z]+\))?\.$/);
    assert.ok(!motivo.includes(tmp) && !/no such|not a directory/i.test(motivo), motivo);
    assert.ok(logs.some((l) => l.includes('Não foi possível preparar os hooks')), logs.join('\n'));
    assert.ok(logs.every((l) => !l.includes(tmp)));
    s.parar();
  } finally { rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('pasta de projetos relativa ou de rede: indisponível com motivo (todo sinal seria descartado)', () => {
  for (const raiz of ['relativa/projects', '\\\\servidor\\share\\projects']) {
    const m = montar({ raizProjetos: raiz });
    try {
      assert.equal(m.servico.estado().disponivel, false, raiz);
      assert.match(m.servico.estado().motivo ?? '', /pasta de projetos/);
      assert.equal(m.servico.extrasClaude({ terminalId: 't1', comando: 'claude.exe', cwd: m.tmp }), null);
      assert.ok(m.logs.some((l) => /pasta de projetos/.test(l)));
    } finally { m.limpar(); }
  }
});

// Contas: cada terminal responde pela pasta da conta dele, e o estado é o do último Claude aberto (a tela o lê ao criar a aba).
const NA_REDE = '\\\\servidor\\dados\\projects';
const CONVERSA = '11111111-1111-4111-8111-111111111111';
/** Um Claude que abre pelo app, guarda a conversa e começa um subagente. Devolve o arquivo de --settings, ou null. */
async function abrirClaude(m: ReturnType<typeof montar>, conversas: string[], id: string, raiz: string): Promise<string | null> {
  const e = m.servico.extrasClaude({ terminalId: id, comando: 'claude.exe', cwd: m.tmp });
  if (!e) return null;
  appendFileSync(m.fila(id), JSON.stringify({ evento: 'SessionStart', ts: Date.now(), session_id: CONVERSA, transcript_path: projeto(raiz, CONVERSA) }) + '\n');
  appendFileSync(m.fila(id), linhaFila('SubagentStart', raiz, 's1', `a-${id}`));
  await esperar(() => conversas.includes(id));
  return basename(e.args[1]!);
}

test('Principal na rede, conta extra no disco: a extra tem a conversa guardada e o painel; a Principal continua sem eles, com o motivo', async () => {
  const conversas: string[] = [];
  const extra = mkdtempSync(join(tmpdir(), 'conta extra '));
  const raizExtra = join(extra, 'projects');
  const m = montar({ raizProjetos: NA_REDE, raizDoTerminal: (id) => (id === 't-extra' ? raizExtra : NA_REDE), aoConversa: (id) => { conversas.push(id); } });
  try {
    transcriptDe(raizExtra, 's1', 'a-t-extra', []);
    assert.match(m.servico.estado().motivo ?? '', /pasta de projetos/);
    assert.equal(await abrirClaude(m, conversas, 't-extra', raizExtra), 'claude-settings.json');
    assert.deepEqual([m.servico.estado().disponivel, m.servico.estado().motivo], [true, null]);
    await esperar(() => doAgente(m, 'a-t-extra').length > 0);
    assert.equal(await abrirClaude(m, conversas, 't-principal', NA_REDE), null);
    assert.match(m.servico.estado().motivo ?? '', /pasta de projetos/);
    assert.deepEqual(conversas, ['t-extra']);
  } finally { m.limpar(); rmSync(extra, { recursive: true, force: true }); }
});

test('conta extra na rede, ou que não dá para saber qual é: sem painel e com o motivo, mas com a conversa guardada; a Principal não muda', async () => {
  const semSaber = (): string => { throw new Error('conta que não vale'); };
  for (const raizDaExtra of [() => NA_REDE, semSaber]) {
    const conversas: string[] = [];
    const retomada: string[] = [];
    const m = montar({ aoConversa: (id) => { conversas.push(id); }, logRetomada: (l) => { retomada.push(l); }, raizDoTerminal: (id) => (id === 't-extra' ? raizDaExtra() : m.raiz) });
    try {
      assert.equal(m.servico.estado().disponivel, true);
      assert.equal(await abrirClaude(m, conversas, 't-extra', NA_REDE), 'claude-sessao.json');
      assert.equal(m.servico.estado().disponivel, false);
      assert.match(m.servico.estado().motivo ?? '', /pasta de projetos/);
      assert.ok(m.logs.some((l) => /neste lançamento - A pasta de projetos/.test(l)), m.logs.join('\n'));
      assert.equal(await abrirClaude(m, conversas, 't-principal', m.raiz), 'claude-settings.json');
      assert.equal(m.servico.estado().disponivel, true);
      assert.deepEqual([conversas, retomada, doAgente(m, 'a-t-extra')], [['t-extra', 't-principal'], [], []]);
    } finally { m.limpar(); }
  }
});

test('pasta de projetos que nem é texto: criar o serviço não lança e o estado diz que está indisponível', () => {
  const m = montar({ raizProjetos: undefined as never });
  try {
    assert.equal(m.servico.estado().disponivel, false);
    assert.match(m.servico.estado().motivo ?? '', /código ERR_INVALID_ARG_TYPE/);
    assert.equal(m.servico.extrasClaude({ terminalId: 't1', comando: 'claude.exe', cwd: m.tmp }), null);
    assert.doesNotThrow(() => m.servico.aoTerminalEncerrado('t1'));
  } finally { m.limpar(); }
});

test('falha passageira ao iniciar a fila: o próximo lançamento tenta de novo e passa a funcionar', () => {
  const falha = mock.method(ObservadorFila.prototype, 'iniciar', () => { throw Object.assign(new Error('C:\\Users\\Pessoa\\x bloqueado'), { code: 'EPERM' }); });
  const m = montar();
  try {
    assert.equal(m.servico.estado().disponivel, false);
    assert.equal(m.servico.estado().motivo, 'Não foi possível observar a fila de hooks (código EPERM).');
    assert.ok(m.logs.some((l) => l.includes('EPERM')) && m.logs.every((l) => !l.includes('Pessoa')), m.logs.join('\n'));
    assert.equal(m.servico.extrasClaude({ terminalId: 't1', comando: 'claude.exe', cwd: m.tmp }), null);
    falha.mock.restore();
    assert.notEqual(m.servico.extrasClaude({ terminalId: 't2', comando: 'claude.exe', cwd: m.tmp }), null);
    assert.deepEqual(m.servico.estado(), { disponivel: true, motivo: null, ativos: [] });
  } finally { falha.mock.restore(); m.limpar(); }
});

test('parar para o observador uma vez só, mesmo chamado duas vezes', () => {
  const parar = mock.method(ObservadorFila.prototype, 'parar');
  const m = montar();
  try {
    m.servico.parar();
    m.servico.parar();
    assert.equal(parar.mock.callCount(), 1);
  } finally { parar.mock.restore(); m.limpar(); }
});

test('segunda limpeza da fila de um terminal fechado apaga o que um hook tardio recriou', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const m = montar();
  try {
    m.servico.aoTerminalEncerrado('t1');
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, 'sessao-tardia', 'agenteT'));
    assert.equal(existsSync(m.fila('t1')), true);
    mock.timers.tick(5000);
    assert.equal(existsSync(m.fila('t1')), false);
  } finally { m.limpar(); mock.timers.reset(); }
});

test('parar cancela a segunda limpeza pendente', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const m = montar();
  try {
    m.servico.aoTerminalEncerrado('t1');
    m.servico.parar();
    appendFileSync(m.fila('t1'), 'x\n');
    mock.timers.tick(10000);
    assert.equal(existsSync(m.fila('t1')), true, 'nada roda depois de parar');
  } finally { m.limpar(); mock.timers.reset(); }
});

test('parar de dentro do aviso "encerrado" não deixa a segunda limpeza marcada', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const tipos: string[] = [];
  let parar = (): void => {};
  const m = montar({ aoEvento: (e) => { tipos.push(e.tipo); if (e.tipo === 'subagente.encerrado') parar(); } });
  parar = () => m.servico.parar();
  try {
    appendFileSync(m.fila('t1'), linhaFila('SubagentStart', m.raiz, 'sessao-dentro', 'agenteD'));
    m.servico.aoTerminalEncerrado('t1'); // lê a fila, abre o agente e o encerra: tudo nesta chamada
    assert.deepEqual(tipos, ['subagente.iniciado', 'subagente.encerrado']);
    appendFileSync(m.fila('t1'), 'x\n');
    mock.timers.tick(10000);
    assert.equal(existsSync(m.fila('t1')), true, 'nada roda depois de parar');
  } finally { m.limpar(); mock.timers.reset(); }
});
