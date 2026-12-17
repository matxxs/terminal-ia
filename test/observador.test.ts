import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ObservadorSessoes } from '../src/main/leitores/observador.ts';
import { pastaProjetoClaude, raizProjetosClaude } from '../src/main/subagentes/transcript.ts';
import type { Evento } from '../src/shared/eventos.ts';

const CWD = 'C:\\proj\\x';
const edit = (f: string) =>
  JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'i', name: 'Edit', input: { file_path: f } }] } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function esperar(cond: () => boolean, ms = 3000): Promise<void> {
  const fim = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > fim) throw new Error('timeout esperando condição');
    await sleep(25);
  }
}
const caminhos = (ev: Evento[]) => ev.flatMap((e) => (e.tipo === 'arquivo.alterado' ? [e.caminho] : []));

async function cenario(fn: (c: { home: string; pasta: string; ev: Evento[]; mk: (extra?: (e: Evento) => void) => ObservadorSessoes }) => Promise<void>) {
  const home = mkdtempSync(join(tmpdir(), 'obs-'));
  const raiz = raizProjetosClaude({}, home);
  const pasta = pastaProjetoClaude(raiz, CWD);
  const ev: Evento[] = [];
  const obs: ObservadorSessoes[] = [];
  const mk = (extra?: (e: Evento) => void) => {
    const o = new ObservadorSessoes({ terminalId: 't', cwd: CWD, raiz, intervaloMs: 100, aoEvento: (e) => { extra?.(e); ev.push(e); } });
    obs.push(o);
    return o;
  };
  try { await fn({ home, pasta, ev, mk }); }
  finally {
    for (const o of obs) await o.parar();
    rmSync(home, { recursive: true, force: true });
  }
}

test('histórico é ignorado, linha nova é emitida', () => cenario(async ({ pasta, ev, mk }) => {
  mkdirSync(pasta, { recursive: true });
  const f = join(pasta, 's.jsonl');
  writeFileSync(f, edit('velho') + '\n');
  mk().iniciar();
  await sleep(500);
  appendFileSync(f, edit('novo') + '\n');
  await esperar(() => caminhos(ev).includes('novo'));
  assert.deepEqual(caminhos(ev), ['novo']);
}));

test('linha partida em duas escritas sai uma vez, completa', () => cenario(async ({ pasta, ev, mk }) => {
  mkdirSync(pasta, { recursive: true });
  const f = join(pasta, 's.jsonl');
  writeFileSync(f, '');
  mk().iniciar();
  await sleep(500);
  const l = edit('inteira');
  appendFileSync(f, l.slice(0, 30));
  await sleep(300);
  assert.equal(ev.length, 0);
  appendFileSync(f, l.slice(30) + '\n');
  await esperar(() => ev.length > 0);
  await sleep(200);
  assert.deepEqual(caminhos(ev), ['inteira']);
}));

test('caractere UTF-8 partido entre escritas chega intacto', () => cenario(async ({ pasta, ev, mk }) => {
  mkdirSync(pasta, { recursive: true });
  const f = join(pasta, 's.jsonl');
  writeFileSync(f, '');
  mk().iniciar();
  await sleep(500);
  const b = Buffer.from(edit('ação') + '\n', 'utf8');
  const i = b.indexOf(0xc3) + 1; // entre 0xC3 e 0xA3 do 'ã'
  appendFileSync(f, b.subarray(0, i));
  await sleep(300);
  appendFileSync(f, b.subarray(i));
  await esperar(() => ev.length > 0);
  assert.deepEqual(caminhos(ev), ['ação']);
}));

test('aoEvento lançando não impede eventos seguintes', () => cenario(async ({ pasta, ev, mk }) => {
  mkdirSync(pasta, { recursive: true });
  const f = join(pasta, 's.jsonl');
  writeFileSync(f, '');
  let n = 0;
  mk(() => { if (n++ === 0) throw new Error('Object has been destroyed'); }).iniciar();
  await sleep(500);
  appendFileSync(f, edit('um') + '\n');
  await esperar(() => n >= 1);
  appendFileSync(f, edit('dois') + '\n');
  await esperar(() => caminhos(ev).includes('dois'));
}));

test('pasta criada depois: primeiras linhas do primeiro arquivo são emitidas', () => cenario(async ({ pasta, ev, mk }) => {
  mk().iniciar();
  await sleep(300);
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, 'n.jsonl'), edit('a') + '\n' + edit('b') + '\n');
  await esperar(() => caminhos(ev).length >= 2);
  assert.deepEqual(caminhos(ev), ['a', 'b']);
}));

test('iniciar duas vezes não duplica eventos', () => cenario(async ({ pasta, ev, mk }) => {
  mkdirSync(pasta, { recursive: true });
  const f = join(pasta, 's.jsonl');
  writeFileSync(f, '');
  const o = mk();
  o.iniciar();
  o.iniciar();
  await sleep(500);
  appendFileSync(f, edit('x') + '\n');
  await esperar(() => ev.length > 0);
  await sleep(300);
  assert.deepEqual(caminhos(ev), ['x']);
}));

test('falha ao começar a observar, dentro do timer, não derruba o processo e tenta de novo', () => cenario(async ({ pasta, mk }) => {
  const o = mk();
  let tentativas = 0;
  (o as unknown as { observar: () => void }).observar = () => { tentativas++; throw new Error('watch falhou'); };
  o.iniciar(); // pasta ainda não existe: entra no timer
  mkdirSync(pasta, { recursive: true });
  await esperar(() => tentativas >= 2);
}));
