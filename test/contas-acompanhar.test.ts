// Dois Claudes juntos, um em cada conta: o leitor de sessões e o painel de subagentes de cada terminal só acompanham a pasta da conta
// dele. Leitores de verdade, pastas temporárias e spawn de mentira.
import { after, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IPty } from '@lydell/node-pty';
import { Banco } from '../src/main/db.ts';
import { criarServicoContas } from '../src/main/contas/servico.ts';
import { GerenciadorPty } from '../src/main/pty-manager.ts';
import { criarServicoSubagentes } from '../src/main/subagentes/servico.ts';
import { pastaProjetoClaude, raizProjetosClaude } from '../src/main/subagentes/transcript.ts';
import type { Evento } from '../src/shared/eventos.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'contas acompanhar '));
for (const k of Object.keys(process.env)) if (k.toUpperCase() === 'CLAUDE_CONFIG_DIR') delete process.env[k];
process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'principal'); // a Principal deste teste: nunca a ~/.claude de quem roda
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const FONTE = fileURLToPath(new URL('../src/main/subagentes/hook.cjs', import.meta.url));
const edicao = (arquivo: string): string => `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'i', name: 'Edit', input: { file_path: arquivo } }] } })}\n`;
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ate(cond: () => boolean, contexto: () => string): Promise<void> {
  const fim = Date.now() + 10_000;
  while (!cond()) { assert.ok(Date.now() < fim, `tempo esgotado: ${contexto()}`); await pausa(20); }
}
const raizDe = (pasta: string | null): string => raizProjetosClaude(process.env, path.join(dir, 'sem-casa'), pasta);

function montar(t: TestContext) {
  const b = new Banco(':memory:');
  const dados = mkdtempSync(path.join(dir, 'dados '));
  const projeto = mkdtempSync(path.join(dir, 'projeto '));
  const p = b.adicionarProjeto(projeto, 1).id;
  const contas = criarServicoContas(b, dados);
  const nova = (nome: string): string => b.contas.criar({ id: randomUUID(), ia: 'claude', nome }).id;
  /** Uma aba do Claude na conta, e a pasta dela (null: a Principal). */
  const aba = (id: string, conta: string | null): string | null => {
    b.criarTerminal({ id, projetoId: p, tipo: 'claude', titulo: id, conta });
    const l = contas.lancamento('claude', conta);
    assert.ok(l.ok);
    return l.dados.pasta;
  };
  t.after(() => b.fechar());
  return { b, p, dados, projeto, contas, nova, aba };
}

test('leitor de sessões: na mesma pasta de projeto, a Principal e duas contas extras, cada terminal só vê as conversas da conta dele', async (t) => {
  const m = montar(t);
  const eventos: Evento[] = [];
  const g = new GerenciadorPty((e) => { eventos.push(e); }, () => {}, {
    resolverComando: () => 'claude.exe',
    spawn: (() => ({ pid: 0, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as IPty) as never,
  });
  t.after(() => g.encerrarTodos());
  const abas = [['t-principal', null], ['t-trabalho', m.nova('Trabalho')], ['t-pessoal', m.nova('Pessoal')]] as const;
  const sessoes = abas.map(([id, conta]) => {
    const pastaConta = m.aba(id, conta);
    const pasta = pastaProjetoClaude(raizDe(pastaConta), m.projeto);
    mkdirSync(pasta, { recursive: true });
    writeFileSync(path.join(pasta, 's.jsonl'), edicao('velho.ts'));
    g.criar({ id, tipo: 'claude', cwd: m.projeto, cols: 80, rows: 24, pastaConta });
    return { id, arquivo: path.join(pasta, 's.jsonl') };
  });
  const vistos = (): string[] => eventos.flatMap((e) => (e.tipo === 'arquivo.alterado' ? [`${e.terminalId} ${e.caminho}`] : [])).sort();
  await pausa(500); // a vigia das pastas começa
  for (const s of sessoes) appendFileSync(s.arquivo, edicao(`${s.id}.ts`));
  await ate(() => vistos().length >= 3, () => JSON.stringify(vistos()));
  await pausa(300);
  assert.deepEqual(vistos(), ['t-pessoal t-pessoal.ts', 't-principal t-principal.ts', 't-trabalho t-trabalho.ts']);
});

test('aba do login: não acompanha as conversas da conta, que são das outras abas', async (t) => {
  const m = montar(t);
  const eventos: Evento[] = [];
  const g = new GerenciadorPty((e) => { eventos.push(e); }, () => {}, {
    resolverComando: () => 'claude.exe',
    spawn: (() => ({ pid: 0, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, kill() {} }) as unknown as IPty) as never,
  });
  t.after(() => g.encerrarTodos());
  const trabalho = m.nova('Trabalho');
  const pastas = (['t-login', 't-conversa'] as const).map((id) => m.aba(id, trabalho));
  const pasta = pastaProjetoClaude(raizDe(pastas[0]!), m.projeto);
  mkdirSync(pasta, { recursive: true });
  const arquivo = path.join(pasta, 's.jsonl');
  writeFileSync(arquivo, edicao('velho.ts'));
  g.criar({ id: 't-login', tipo: 'claude', cwd: m.projeto, cols: 80, rows: 24, pastaConta: pastas[0]!, entrar: true });
  g.criar({ id: 't-conversa', tipo: 'claude', cwd: m.projeto, cols: 80, rows: 24, pastaConta: pastas[1]! });
  const vistos = (): string[] => eventos.flatMap((e) => (e.tipo === 'arquivo.alterado' ? [`${e.terminalId} ${e.caminho}`] : []));
  await pausa(500); // a vigia das pastas começa
  appendFileSync(arquivo, edicao('novo.ts'));
  await ate(() => vistos().length > 0, () => JSON.stringify(vistos()));
  await pausa(300);
  assert.deepEqual(vistos(), ['t-conversa novo.ts']);
});

function comPainel(t: TestContext) {
  const m = montar(t);
  const eventos: Evento[] = [];
  const textos: string[] = [];
  const logs: string[] = [];
  const sub = criarServicoSubagentes({
    pastaUserData: m.dados, fonteHook: FONTE, nodeDisponivel: true,
    raizProjetos: raizDe(null), raizDoTerminal: (id) => raizDe(m.contas.pastaDoTerminal(id)),
    aoEvento: (e) => { eventos.push(e); }, aoDados: (d) => { textos.push(`${d.terminalId} ${d.agentId}`); },
    intervaloFilaMs: 20, intervaloLeitorMs: 20, log: (x) => { logs.push(x); },
  });
  t.after(() => sub.parar());
  let ts = Date.now();
  /** O gancho do terminal avisa um subagente cujo registro está na pasta desta conta (null: a Principal). */
  const avisar = (terminal: string, pastaConta: string | null, agente: string): void => {
    const sessao = `s-${agente}`;
    const pasta = path.join(raizDe(pastaConta), 'C--dev-x');
    mkdirSync(path.join(pasta, sessao, 'subagents'), { recursive: true });
    writeFileSync(path.join(pasta, sessao, 'subagents', `agent-${agente}.jsonl`), `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'olá' } })}\n`);
    appendFileSync(path.join(m.dados, 'hooks', 'fila', `${terminal}.jsonl`), `${JSON.stringify({
      evento: 'SubagentStart', ts: ts++, session_id: sessao, agent_id: agente, agent_type: 'Explore', transcript_path: path.join(pasta, `${sessao}.jsonl`),
    })}\n`);
  };
  const iniciados = (): string[] => eventos.flatMap((e) => (e.tipo === 'subagente.iniciado' ? [`${e.terminalId} ${e.agentId}`] : [])).sort();
  return { ...m, textos, logs, avisar, iniciados };
}
const FORA = 'transcript fora da pasta de projetos do Claude';

test('painel de subagentes: vale o registro na pasta da conta daquele terminal; o de outra conta, e o da Principal, são recusados', async (t) => {
  const m = comPainel(t);
  const abas = [['t-principal', m.aba('t-principal', null)], ['t-trabalho', m.aba('t-trabalho', m.nova('Trabalho'))], ['t-pessoal', m.aba('t-pessoal', m.nova('Pessoal'))]] as const;
  let n = 0;
  for (const [terminal] of abas) for (const [dono, pasta] of abas) if (dono !== terminal) m.avisar(terminal, pasta, `errado${n++}`);
  for (const [terminal, pasta] of abas) m.avisar(terminal, pasta, `certo-${terminal}`);
  const certos = abas.map(([id]) => `${id} certo-${id}`).sort();
  await ate(() => m.iniciados().length >= 3 && new Set(m.textos).size >= 3, () => JSON.stringify([m.iniciados(), m.textos, m.logs]));
  await pausa(200);
  assert.deepEqual(m.iniciados(), certos);
  assert.deepEqual([...new Set(m.textos)].sort(), certos, 'o texto também: a pasta é conferida de novo ao abrir o arquivo');
  assert.ok(m.logs.includes(FORA), JSON.stringify(m.logs));
});

test('painel de subagentes: sem saber a conta do terminal, nada é aceito, nem da Principal', async (t) => {
  const m = comPainel(t);
  m.b.criarTerminal({ id: 't1', projetoId: m.p, tipo: 'claude', titulo: 't1', conta: '../fora' });
  m.avisar('t1', null, 'a1');
  await ate(() => m.logs.length > 0, () => JSON.stringify(m.iniciados()));
  assert.deepEqual([m.iniciados(), m.textos, m.logs], [[], [], [FORA]]);
});
