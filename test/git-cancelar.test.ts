// Cancelar "Puxar" e "Enviar" com o git de verdade e um servidor local que não responde (apoio/lento.mjs) ou uma conexão morta:
// o git e o que ele abriu são encerrados, o repositório fica como estava, sem trava, e a próxima tentativa funciona. Enquanto os
// arquivos da pasta são gravados, cancelar não faz nada.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarRodarGit, type RodarGit } from '../src/main/git/executor.ts';
import { criarServicoGit } from '../src/main/git/servico.ts';
import type { Resp } from '../src/shared/api.ts';
import type { EstadoGit, Feito } from '../src/shared/git.ts';
import { abrirCano } from './apoio/cano.ts';
import { GIT, montarRepos } from './apoio/git-real.ts';

const OPCOES = { skip: GIT ? false : 'sem git no PATH', timeout: 150_000 };
const apoio = (nome: string): string => fileURLToPath(new URL(`./apoio/${nome}`, import.meta.url)).replaceAll('\\', '/');
const NODE = process.execPath.replaceAll('\\', '/');

function dados<T>(r: Resp<T>): T {
  assert.ok(r.ok, r.ok ? '' : `${r.erro}\n${'detalhe' in r ? String(r.detalhe) : ''}`);
  return r.dados;
}
const contas = (f: Feito): number[] => { const e = f.estado as EstadoGit; return [e.puxar, e.enviar]; };

async function montar(t: TestContext, envolver: (rodar: RodarGit) => RodarGit = (r) => r) {
  const r = montarRepos(t);
  const c = await abrirCano(t);
  const avisos: (string | null)[] = [];
  const rodar = envolver(criarRodarGit(GIT!, { ...r.env, ...c.env }));
  const s = criarServicoGit({
    rodar: () => rodar, pastaDoProjeto: (id) => (id === 1 ? r.pasta : id === 2 ? path.join(r.pasta, 'src') : null),
    aoMudarRede: (id, operacao) => { assert.equal(id, 1); avisos.push(operacao); },
  });
  const outra = r.clonar('outra');
  return {
    ...r, c, s, avisos,
    /** Outra pessoa manda um commit ao servidor. */
    chega(arquivo: string, texto: string): void {
      r.escrever(outra, arquivo, texto);
      r.git(outra, 'add', '-A');
      r.git(outra, 'commit', '-q', '-m', 'Da outra');
      r.git(outra, 'push', '-q');
    },
    daqui(arquivo: string, texto: string): void {
      r.escrever(r.pasta, arquivo, texto);
      r.git(r.pasta, 'add', '-A');
      r.git(r.pasta, 'commit', '-q', '-m', 'Daqui');
    },
    cabeca: (cwd = r.pasta): string => r.git(cwd, 'log', '-1', '--format=%s').trim(),
    /** O servidor passa a ser o lento (ou volta a ser o de sempre). */
    lento(sim: boolean): void {
      for (const [chave, papel] of [['uploadpack', 'upload-pack'], ['receivepack', 'receive-pack']] as const) {
        if (sim) r.git(r.pasta, 'config', `remote.origin.${chave}`, `"${NODE}" "${apoio('lento.mjs')}" ${papel}`);
        else r.git(r.pasta, 'config', '--unset', `remote.origin.${chave}`);
      }
    },
    /** O que cancelar não pode mudar: o commit, os ramos, o índice, os arquivos e nenhuma trava na .git. */
    foto: () => ({
      cabeca: r.git(r.pasta, 'rev-parse', 'HEAD'),
      refs: r.git(r.pasta, 'for-each-ref'),
      indice: readFileSync(path.join(r.pasta, '.git', 'index')).toString('hex'),
      estado: r.git(r.pasta, '--no-optional-locks', 'status', '--porcelain=v2', '--branch'),
      arquivos: ['leia-me.txt', 'src/a.ts', 'src/b.ts'].map((f) => r.ler(r.pasta, f)),
      travas: readdirSync(path.join(r.pasta, '.git'), { recursive: true }).filter((f) => String(f).endsWith('.lock')),
      servidor: r.git(r.servidor, 'for-each-ref'),
    }),
  };
}

test('cancelar o puxar, com o servidor sem responder: "Puxar cancelado.", nada muda, e puxar de novo funciona', OPCOES, async (t) => {
  const m = await montar(t);
  m.chega('src/b.ts', 'da outra\n');
  m.escrever(m.pasta, 'leia-me.txt', 'sem commit\n');
  m.lento(true);
  const antes = m.foto();
  const p = m.s.puxar(1, false);
  await m.c.ligou('servidor');
  assert.deepEqual(m.avisos, ['puxar'], 'na rede: dá para cancelar');
  assert.deepEqual(await m.s.cancelar(2), { ok: true, dados: null }, 'outro projeto não cancela este');
  assert.ok(m.c.vivo('servidor'));
  assert.deepEqual(await m.s.cancelar(1), { ok: true, dados: null });
  assert.deepEqual(await p, { ok: false, erro: 'Puxar cancelado.', codigo: 'cancelado' });
  await m.c.saiu('servidor');
  assert.deepEqual(m.avisos, ['puxar', null]);
  assert.deepEqual(m.foto(), antes);
  // de novo, com o servidor respondendo
  const denovo = m.s.puxar(1, false);
  await m.c.ligou('servidor');
  m.c.seguir('servidor');
  assert.deepEqual(contas(dados(await denovo)), [0, 0]);
  assert.deepEqual([m.ler(m.pasta, 'src/b.ts'), m.ler(m.pasta, 'leia-me.txt')], ['da outra\n', 'sem commit\n']);
});

test('cancelar a busca ao juntar os dois lados: nada muda, e juntar de novo funciona', OPCOES, async (t) => {
  const m = await montar(t);
  m.chega('src/b.ts', 'da outra\n');
  m.daqui('src/a.ts', 'daqui\n');
  m.lento(true);
  const antes = m.foto();
  const p = m.s.puxar(1, true);
  await m.c.ligou('servidor');
  await m.s.cancelar(1);
  assert.deepEqual(await p, { ok: false, erro: 'Puxar cancelado.', codigo: 'cancelado' });
  await m.c.saiu('servidor');
  assert.deepEqual(m.foto(), antes);
  const denovo = m.s.puxar(1, true);
  await m.c.ligou('servidor');
  m.c.seguir('servidor');
  assert.deepEqual(contas(dados(await denovo)), [0, 2]);
  assert.deepEqual([m.ler(m.pasta, 'src/b.ts'), m.ler(m.pasta, 'src/a.ts')], ['da outra\n', 'daqui\n']);
});

test('cancelar no instante em que a busca grava os ramos do servidor não deixa trava: puxar de novo funciona', OPCOES, async (t) => {
  const m = await montar(t);
  m.chega('src/b.ts', 'da outra\n');
  // o gancho roda com as travas dos ramos já criadas (refs/remotes/origin/main.lock) e antes de elas virarem os ramos
  const gancho = path.join(m.pasta, '.git', 'hooks', 'reference-transaction');
  writeFileSync(gancho, `#!/bin/sh\n[ "$1" = prepared ] && "${NODE}" "${apoio('git-preso.mjs')}" gancho\nexit 0\n`, { mode: 0o755 });
  const antes = m.foto();
  const p = m.s.puxar(1, false);
  await m.c.ligou('gancho');
  assert.deepEqual(m.foto().travas.map((f) => path.basename(String(f))), ['main.lock'], 'no meio da gravação');
  await m.s.cancelar(1);
  assert.deepEqual(await p, { ok: false, erro: 'Puxar cancelado.', codigo: 'cancelado' });
  rmSync(gancho);
  assert.deepEqual(m.foto().travas, []);
  assert.equal(m.foto().cabeca, antes.cabeca);
  dados(await m.s.puxar(1, false));
  assert.equal(m.cabeca(), 'Da outra');
});

test('cancelar com a busca acabando de terminar: nada é juntado', OPCOES, async (t) => {
  let cancelar = (): void => {};
  const m = await montar(t, (rodar) => async (args, pasta, o) => { const r = await rodar(args, pasta, o); if (args[0] === 'fetch') cancelar(); return r; });
  cancelar = () => { void m.s.cancelar(1); };
  m.chega('src/b.ts', 'da outra\n');
  assert.deepEqual(await m.s.puxar(1, false), { ok: false, erro: 'Puxar cancelado.', codigo: 'cancelado' });
  assert.deepEqual([m.cabeca(), m.ler(m.pasta, 'src/b.ts')], ['Primeiro', 'export const b = 2;\n']);
  cancelar = () => {};
  dados(await m.s.puxar(1, false));
  assert.equal(m.cabeca(), 'Da outra');
});

test('enquanto o puxar grava os arquivos não há o que cancelar: ele termina inteiro', OPCOES, async (t) => {
  for (const juntar of [false, true]) {
    const m = await montar(t);
    writeFileSync(path.join(m.pasta, '.git', 'info', 'attributes'), '*.dat filter=lento\n');
    m.git(m.pasta, 'config', 'filter.lento.smudge', `"${NODE}" "${apoio('lento.mjs')}" filtro`);
    m.chega('src/z.dat', 'da outra\n');
    if (juntar) m.daqui('src/a.ts', 'daqui\n');
    const p = m.s.puxar(1, juntar);
    await m.c.ligou('filtro');
    assert.deepEqual(m.avisos, ['puxar', null], 'fora da rede');
    assert.ok(readdirSync(path.join(m.pasta, '.git')).includes('index.lock'), 'no meio da gravação');
    await m.s.cancelar(1);
    await new Promise((f) => { setTimeout(f, 300); });
    assert.ok(m.c.vivo('filtro'), 'o git continua');
    m.c.seguir('filtro');
    assert.deepEqual(contas(dados(await p)), [0, juntar ? 2 : 0]);
    assert.equal(m.ler(m.pasta, 'src/z.dat'), 'da outra\n');
    assert.deepEqual(m.foto().travas, []);
  }
});

test('cancelar o envio, com o servidor sem responder ou no gancho pre-push: "Envio cancelado.", nada muda, e enviar de novo funciona', OPCOES, async (t) => {
  const m = await montar(t);
  m.daqui('src/a.ts', 'daqui\n');
  m.lento(true);
  const antes = m.foto();
  const p = m.s.enviar(1);
  await m.c.ligou('servidor');
  assert.deepEqual(m.avisos, ['enviar']);
  await m.s.cancelar(1);
  assert.deepEqual(await p, { ok: false, erro: 'Envio cancelado.', codigo: 'cancelado' });
  await m.c.saiu('servidor');
  assert.deepEqual(m.avisos, ['enviar', null]);
  assert.deepEqual(m.foto(), antes);
  // o gancho do projeto (testes antes do envio) é encerrado junto
  m.lento(false);
  const gancho = path.join(m.pasta, '.git', 'hooks', 'pre-push');
  writeFileSync(gancho, `#!/bin/sh\n"${NODE}" "${apoio('git-preso.mjs')}" gancho\n`, { mode: 0o755 });
  const g = m.s.enviar(1);
  await m.c.ligou('gancho');
  await m.s.cancelar(1);
  assert.deepEqual(await g, { ok: false, erro: 'Envio cancelado.', codigo: 'cancelado' });
  await m.c.saiu('gancho');
  assert.deepEqual(m.foto(), antes);
  // de novo, com o servidor respondendo
  writeFileSync(gancho, '#!/bin/sh\nexit 0\n');
  m.lento(true);
  const denovo = m.s.enviar(1);
  await m.c.ligou('servidor');
  m.c.seguir('servidor');
  assert.deepEqual(contas(dados(await denovo)), [0, 0]);
  assert.equal(m.cabeca(m.servidor), 'Daqui');
  // o ramo novo, publicado pelo mesmo botão
  dados(await m.s.criarRamo(1, 'feature/x'));
  const u = m.s.publicar(1, 'origin');
  await m.c.ligou('servidor');
  await m.s.cancelar(1);
  assert.deepEqual(await u, { ok: false, erro: 'Envio cancelado.', codigo: 'cancelado' });
  m.lento(false);
  assert.equal((dados(await m.s.publicar(1, 'origin')).estado as EstadoGit).servidor, 'origin/feature/x');
});

test('cancelar o envio que acabou de chegar ao servidor: vale o que aconteceu', OPCOES, async (t) => {
  let cancelar = (): void => {};
  const m = await montar(t, (rodar) => async (args, pasta, o) => { const r = await rodar(args, pasta, o); if (args[0] === 'push') cancelar(); return r; });
  cancelar = () => { void m.s.cancelar(1); };
  m.daqui('src/a.ts', 'daqui\n');
  const f = dados(await m.s.enviar(1));
  assert.deepEqual([contas(f), f.aviso, m.cabeca(m.servidor)], [[0, 0], '1 commit para origin/main.', 'Daqui']);
});

test('conexão morta (o servidor aceita e não diz nada): cancelar encerra também o processo que fala com ele', OPCOES, async (t) => {
  const ligacoes: Socket[] = [];
  const servidor = createServer((s) => { ligacoes.push(s); s.on('error', () => {}); s.resume(); servidor.emit('ligou'); });
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  t.after(() => { for (const s of ligacoes) s.destroy(); servidor.close(); });
  const m = await montar(t);
  m.daqui('src/a.ts', 'daqui\n');
  m.git(m.pasta, 'config', 'http.proxy', '');
  m.git(m.pasta, 'remote', 'set-url', 'origin', `http://127.0.0.1:${(servidor.address() as { port: number }).port}/x.git`);
  const antes = m.foto();
  for (const [pedir, erro] of [[() => m.s.puxar(1, false), 'Puxar cancelado.'], [() => m.s.enviar(1), 'Envio cancelado.']] as const) {
    const ligou = once(servidor, 'ligou');
    const p = pedir();
    await ligou;
    const ligacao = ligacoes.at(-1)!;
    assert.equal(ligacao.closed, false);
    await m.s.cancelar(1);
    assert.deepEqual(await p, { ok: false, erro, codigo: 'cancelado' });
    if (!ligacao.closed) await once(ligacao, 'close');
    assert.deepEqual(m.foto(), antes);
  }
});

test('sem nada na rede, cancelar não faz nada; e buscar, que também roda sozinho, não se cancela', OPCOES, async (t) => {
  const m = await montar(t);
  assert.deepEqual(await m.s.cancelar(1), { ok: true, dados: null });
  m.lento(true);
  const b = m.s.buscar(1);
  await m.c.ligou('servidor');
  await m.s.cancelar(1);
  m.c.seguir('servidor');
  dados(await b);
  assert.deepEqual(m.avisos, []);
});
