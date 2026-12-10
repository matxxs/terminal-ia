import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IPty } from '@lydell/node-pty';
import { Banco } from '../src/main/db.ts';
import { NomesDoClaude } from '../src/main/nome-claude.ts';
import { GerenciadorPty } from '../src/main/pty-manager.ts';
import { criarServicoSubagentes } from '../src/main/subagentes/servico.ts';

// Saída do app com subagentes em andamento, com banco, serviço e gerenciador ligados como no main.ts (só o PTY é falso).
// O will-quit do main.ts chama, nesta ordem: encerrarTodos(), parar() e fechar() do banco.
function montar() {
  const tmp = mkdtempSync(join(tmpdir(), 'saida do app '));
  const raiz = join(tmp, 'claude', 'projects');
  const fila = join(tmp, 'dados', 'hooks', 'fila');
  const banco = new Banco(':memory:');
  const projeto = banco.adicionarProjeto(tmp);
  const servico = criarServicoSubagentes({
    pastaUserData: join(tmp, 'dados'), fonteHook: fileURLToPath(new URL('../src/main/subagentes/hook.cjs', import.meta.url)),
    raizProjetos: raiz, nodeDisponivel: true, intervaloFilaMs: 20, aoEvento: (e) => banco.gravarEvento(e), aoDados: () => {},
  });
  const ptys: { dados(d: string): void }[] = [];
  const g = new GerenciadorPty(() => {}, () => {}, {
    nomes: new NomesDoClaude({ gravar: (id, nome) => { banco.renomearTerminal(id, nome); }, avisar: () => {} }),
    extrasClaude: servico.extrasClaude, aoTerminalEncerrado: servico.aoTerminalEncerrado,
    resolverComando: () => 'claude.exe',
    spawn: (() => {
      let aoDados = (_d: string): void => {};
      let aoSair = (): void => {};
      ptys.push({ dados: (d) => aoDados(d) });
      return {
        onData(cb: typeof aoDados) { aoDados = cb; return { dispose() {} }; },
        onExit(cb: typeof aoSair) { aoSair = cb; return { dispose() {} }; },
        write() {}, resize() {}, kill() { setImmediate(() => aoSair()); }, // a saída chega depois, com o banco já fechado
      } as unknown as IPty;
    }) as never,
  });
  const abrir = (id: string): void => {
    banco.criarTerminal({ id, projetoId: projeto.id, tipo: 'claude', titulo: '1 · Claude Code' });
    g.criar({ id, tipo: 'claude', cwd: tmp, cols: 80, rows: 24 });
    ptys.at(-1)!.dados(`\x1b]0;✳ Conversa ${id}\x07`);
    appendFileSync(join(fila, `${id}.jsonl`), JSON.stringify({
      evento: 'SubagentStart', ts: 5, session_id: `sessao-${id}`, agent_id: `agente-${id}`, agent_type: 'general-purpose',
      transcript_path: join(raiz, 'C--dev-projeto-demo', `sessao-${id}.jsonl`),
    }) + '\n');
  };
  return { tmp, fila, banco, projeto, servico, g, abrir };
}

test('sair do app com subagentes em andamento: o banco recebe "encerrado", os nomes ficam e nenhuma fila sobra', async () => {
  const m = montar();
  try {
    m.abrir('t1');
    m.abrir('t2');
    const limite = Date.now() + 10000;
    while (m.servico.estado().ativos.length < 2) {
      assert.ok(Date.now() < limite, 'os subagentes não abriram');
      await new Promise((r) => setTimeout(r, 10));
    }
    assert.equal(readdirSync(m.fila).length, 2);
    m.g.encerrarTodos();
    m.servico.parar();
    for (const id of ['t1', 't2']) {
      const eventos = m.banco.listarEventos(id);
      assert.deepEqual(eventos.map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado'], id);
      const fim = eventos[1]!;
      assert.equal(fim.tipo === 'subagente.encerrado' && fim.motivo, 'terminal', id);
    }
    assert.deepEqual(readdirSync(m.fila), []);
    assert.deepEqual(m.banco.listarTerminais(m.projeto.id).map((t) => t.nome).sort(), ['Conversa t1', 'Conversa t2']);
    m.banco.fechar();
    await new Promise((r) => setTimeout(r, 50)); // a saída dos processos, depois do banco fechado, não pode lançar
  } finally {
    m.g.encerrarTodos();
    m.servico.parar();
    try { m.banco.fechar(); } catch { /* já fechado pelo teste */ }
    rmSync(m.tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
