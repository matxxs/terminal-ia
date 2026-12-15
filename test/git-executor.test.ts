// O tempo limite do git: o que ele abriu (o gancho do projeto) é encerrado junto, e a resposta não fica presa. Processos de
// verdade, com o relógio do tempo limite na mão do teste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarExecutorGit } from '../src/main/arquivos/git-status.ts';
import { GIT as COMANDOS } from '../src/main/git/comandos.ts';
import { TEMPO_ESCRITA_MS, criarRodarGit } from '../src/main/git/executor.ts';
import { criarServicoGit } from '../src/main/git/servico.ts';
import { soltarRede } from '../src/main/git/soltar.ts';
import { abrirCano as cano } from './apoio/cano.ts';
import { GIT, montarRepos } from './apoio/git-real.ts';

const PRESO = fileURLToPath(new URL('./apoio/git-preso.mjs', import.meta.url));
const LIMITE = { timeout: 60_000 };

test('painel Commit, no tempo limite: o git e o gancho que ele abriu são encerrados, com o que o gancho já tinha dito', LIMITE, async (t) => {
  const c = await cano(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const rodar = criarRodarGit(process.execPath, { ...process.env, ...c.env }, [PRESO]);
  const r = rodar(COMANDOS.concluirJuncao(), tmpdir(), { tempoMs: TEMPO_ESCRITA_MS });
  await c.ligou('gancho');
  t.mock.timers.tick(TEMPO_ESCRITA_MS - 1);
  assert.ok(c.vivo('gancho'), 'antes do limite, o gancho tem o tempo dele');
  t.mock.timers.tick(1);
  assert.deepEqual(await r, { ok: false, codigo: null, saida: '', erro: 'checagens do projeto rodando\n', demorou: true });
  await c.saiu('gancho');
});

test('painel Arquivos, no tempo limite: o que o git abriu é encerrado junto', LIMITE, async (t) => {
  const c = await cano(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const r = criarExecutorGit(process.execPath, [PRESO], 5000, { ...process.env, ...c.env })(['status'], tmpdir(), 1000);
  await c.ligou('gancho');
  t.mock.timers.tick(5000);
  assert.equal(await r, 'demorou');
  await c.saiu('gancho');
});

test('no tempo limite, quem escapou da árvore e segura a saída não prende a resposta', LIMITE, async (t) => {
  const c = await cano(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const rodar = criarRodarGit(process.execPath, { ...process.env, ...c.env, GIT_PRESO_SOLTO: '1' }, [PRESO]);
  const r = rodar(COMANDOS.concluirJuncao(), tmpdir(), { tempoMs: TEMPO_ESCRITA_MS });
  await c.ligou('gancho');
  t.mock.timers.tick(TEMPO_ESCRITA_MS);
  assert.equal((await r).demorou, true);
});

test('cancelar: o que o git abriu é encerrado; quem não sai no prazo é encerrado com a árvore', LIMITE, async (t) => {
  const c = await cano(t);
  const parada = new AbortController();
  const rodar = criarRodarGit(process.execPath, { ...process.env, ...c.env }, [PRESO]);
  const r = rodar(COMANDOS.baixar(), tmpdir(), { sinal: parada.signal });
  await c.ligou('gancho');
  parada.abort();
  const { ok, demorou } = await r;
  assert.deepEqual({ ok, demorou }, { ok: false, demorou: false });
  await c.saiu('gancho');

  const d = await cano(t);
  const preso = spawn(process.execPath, [PRESO], { env: { ...process.env, ...d.env }, stdio: 'ignore' });
  await d.ligou('gancho');
  await soltarRede(preso, new Date(0), 1);
  await Promise.all([d.saiu('git'), d.saiu('gancho')]);
});

test('cancelar: o que ficou sem pai, porque só o git foi encerrado, é encerrado depois', LIMITE, async (t) => {
  const c = await cano(t);
  const desde = new Date();
  const preso = spawn(process.execPath, [PRESO], { env: { ...process.env, ...c.env }, stdio: 'ignore' });
  await c.ligou('gancho');
  const solto = soltarRede(preso, desde);
  preso.kill();
  await solto;
  await c.saiu('gancho');
});

test('git de verdade: o commit que passa do tempo num pre-commit para o gancho também, e o painel diz que demorou',
  { ...LIMITE, skip: GIT ? false : 'sem git no PATH' }, async (t) => {
    const c = await cano(t);
    const r = montarRepos(t);
    mkdirSync(path.join(r.pasta, '.git', 'hooks'), { recursive: true });
    const barras = (x: string): string => x.replaceAll('\\', '/');
    writeFileSync(path.join(r.pasta, '.git', 'hooks', 'pre-commit'), `#!/bin/sh\n"${barras(process.execPath)}" "${barras(PRESO)}" gancho\n`, { mode: 0o755 });
    r.escrever(r.pasta, 'src/a.ts', 'mudou\n');
    const rodar = criarRodarGit(GIT!, { ...r.env, ...c.env });
    const s = criarServicoGit({ rodar: () => rodar, pastaDoProjeto: () => r.pasta });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const feito = s.commit(1, 'Não chega a entrar', ['src/a.ts']);
    await c.ligou('gancho');
    t.mock.timers.tick(TEMPO_ESCRITA_MS);
    const resposta = await feito;
    assert.ok(!resposta.ok && /demorou demais e foi parado\..*index\.lock/.test(resposta.erro), JSON.stringify(resposta));
    assert.ok(resposta.detalhe?.includes('checagens do projeto rodando'));
    await c.saiu('gancho');
    assert.equal(r.git(r.pasta, 'log', '-1', '--format=%s').trim(), 'Primeiro');
  });

// A trava é posta aqui: o git parado quase sempre deixa a dele, mas às vezes o gancho morre antes, e o git ainda a apaga ao sair.
test('git de verdade: com a trava que um git parado deixou, o commit diz o que fazer, e o app não a apaga',
  { ...LIMITE, skip: GIT ? false : 'sem git no PATH' }, async (t) => {
    const r = montarRepos(t);
    const trava = path.join(r.pasta, '.git', 'index.lock');
    writeFileSync(trava, '');
    r.escrever(r.pasta, 'src/a.ts', 'mudou\n');
    const resposta = await criarServicoGit({ rodar: () => r.rodar, pastaDoProjeto: () => r.pasta }).commit(1, 'Não chega a entrar', ['src/a.ts']);
    assert.ok(!resposta.ok && /^O git deste projeto está travado.*apague o arquivo index\.lock/.test(resposta.erro), JSON.stringify(resposta));
    assert.ok(existsSync(trava));
  });
