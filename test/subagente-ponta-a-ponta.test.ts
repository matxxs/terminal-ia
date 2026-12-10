import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GerenciadorPty } from '../src/main/pty-manager.ts';
import { criarServicoSubagentes } from '../src/main/subagentes/servico.ts';
import { formatarLinhaTranscript } from '../src/main/subagentes/transcript.ts';
import type { Evento } from '../src/shared/eventos.ts';

// Caminho completo no Windows: PTY real → shim claude.cmd → --settings → hooks → fila → central → leitor.
// Usa pastas temporárias para os dados do app e para a raiz de projetos; o ~/.claude real não é tocado.
const FX = fileURLToPath(new URL('./fixtures/subagente/', import.meta.url));
// O prazo é folgado (máquina ocupada) e SEMPRE menor que o do teste, para a falha vir daqui, com a saída do terminal,
// e o `finally` limpar tudo antes de o runner desistir.
const PRAZO_MS = 60000;
const PRAZO_TESTE_MS = 90000;
const esperar = async (cond: () => boolean, ms: number, contexto: () => string) => {
  const fim = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > fim) throw new Error(`tempo esgotado: ${contexto()}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};

for (const semFim of [false, true]) test(semFim ? 'o Claude sai sem SubagentStop nem SessionEnd: o fim do terminal fecha o painel' : 'subagente do Claude abre, mostra o transcript e fecha sozinho', { skip: process.platform !== 'win32', timeout: PRAZO_TESTE_MS }, async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ponta a ponta '));
  const raiz = join(tmp, 'claude', 'projects');
  const bin = join(tmp, 'bin com espaco');
  mkdirSync(bin, { recursive: true });
  const shim = join(bin, 'claude.cmd');
  writeFileSync(shim, `@echo off\r\nnode "${join(FX, 'claude-falso.cjs')}" %*\r\n`);
  const eventos: Evento[] = [];
  const ordem: string[] = [];
  const logs: string[] = [];
  let texto = '';
  const saida: string[] = [];
  const painelAberto = join(tmp, 'painel-aberto'); // o Claude falso espera este arquivo antes de terminar o subagente
  const servico = criarServicoSubagentes({
    pastaUserData: join(tmp, 'dados'), fonteHook: fileURLToPath(new URL('../src/main/subagentes/hook.cjs', import.meta.url)),
    raizProjetos: raiz, nodeDisponivel: true, intervaloFilaMs: 50, intervaloLeitorMs: 60000, log: (m) => logs.push(m),
    aoEvento: (e) => {
      eventos.push(e);
      if (e.tipo.startsWith('subagente.')) ordem.push(e.tipo);
      if (e.tipo === 'subagente.iniciado') writeFileSync(painelAberto, '');
    },
    aoDados: (d) => { ordem.push('dados'); texto += d.texto; },
  });
  const g = new GerenciadorPty(
    (e) => { eventos.push(e); if (e.tipo === 'terminal.estado' && e.estado === 'encerrado') ordem.push('terminal.encerrado'); },
    (_id, d) => saida.push(d),
    { resolverComando: () => shim, extrasClaude: servico.extrasClaude, aoTerminalEncerrado: servico.aoTerminalEncerrado },
  );
  const antes = process.env.FAKE_RAIZ_PROJETOS;
  process.env.FAKE_RAIZ_PROJETOS = raiz;
  process.env.FAKE_PAINEL_ABERTO = painelAberto;
  if (semFim) process.env.FAKE_SEM_FIM = '1';
  const contexto = () => `saída=${JSON.stringify(saida.join(''))} estado=${JSON.stringify(servico.estado())} log=${JSON.stringify(logs)}`;
  try {
    g.criar({ id: 't-e2e', tipo: 'claude', cwd: tmp, cols: 120, rows: 30 });
    await esperar(() => eventos.some((e) => e.tipo === 'terminal.estado' && (e.estado === 'encerrado' || e.estado === 'indisponivel')), PRAZO_MS, contexto);
    assert.ok(eventos.some((e) => e.tipo === 'terminal.estado' && e.estado === 'encerrado'), `o terminal não chegou a abrir: ${contexto()}`);
    const sub = eventos.filter((e) => e.tipo === 'subagente.iniciado' || e.tipo === 'subagente.encerrado');
    assert.deepEqual(sub.map((e) => e.tipo), ['subagente.iniciado', 'subagente.encerrado'], contexto());
    const fim = sub[1]!;
    assert.equal(fim.tipo === 'subagente.encerrado' && fim.motivo, semFim ? 'terminal' : 'fim');
    assert.equal(ordem[0], 'subagente.iniciado');
    assert.equal(ordem.at(-2), 'subagente.encerrado');
    assert.equal(ordem.at(-1), 'terminal.encerrado', 'o aviso de fim do terminal vem antes do estado "encerrado"');
    const esperado = readFileSync(join(FX, 'transcript-agente.jsonl'), 'utf8').split('\n').map(formatarLinhaTranscript).join('');
    // O painel abre enquanto o Claude ainda trabalha (o leitor só relê a cada 60 s: o resto vem da leitura final).
    assert.match(saida.join(''), /painel aberto antes do fim: sim/, 'o painel abriu tarde');
    if (!semFim) assert.equal(texto, esperado);
    assert.doesNotMatch(texto, /system-reminder/);
    assert.match(saida.join(''), /hook SubagentStart: 0/);
    assert.deepEqual(servico.estado().ativos, []);
  } finally {
    g.encerrarTodos();
    servico.parar();
    if (antes === undefined) delete process.env.FAKE_RAIZ_PROJETOS; else process.env.FAKE_RAIZ_PROJETOS = antes;
    delete process.env.FAKE_PAINEL_ABERTO;
    delete process.env.FAKE_SEM_FIM;
    await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); // não esconde o erro do teste
  }
});
