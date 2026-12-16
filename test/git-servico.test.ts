// O git do painel Commit e do menu do ramo com o git de verdade, em repositórios temporários (test/apoio/git-real.ts).
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { criarServicoGit } from '../src/main/git/servico.ts';
import type { DepsServicoGit } from '../src/main/git/servico.ts';
import type { RespostaGit } from '../src/main/git/executor.ts';
import type { Resp } from '../src/shared/api.ts';
import type { EstadoGit, EstadoRepo } from '../src/shared/git.ts';
import { GIT, montarRepos } from './apoio/git-real.ts';

const SEM_GIT = { skip: GIT ? false : 'sem git no PATH', timeout: 120_000 };

function dados<T>(r: Resp<T>): T {
  assert.ok(r.ok, r.ok ? '' : `${r.erro}\n${'detalhe' in r ? String(r.detalhe) : ''}`);
  return r.dados;
}
function repo(e: EstadoRepo): EstadoGit {
  assert.ok(e.repositorio, 'não é repositório');
  return e;
}
const marcas = (e: EstadoRepo): string[] => repo(e).mudancas.map((m) => `${m.marca} ${m.caminho}`).sort();

function montar(t: TestContext, extra: Partial<DepsServicoGit> = {}) {
  const r = montarRepos(t);
  const pastas = new Map<number, string>([[1, r.pasta], [2, path.join(r.pasta, 'src')]]);
  const mudou: number[] = [];
  const s = criarServicoGit({ rodar: () => r.rodar, pastaDoProjeto: (id) => pastas.get(id) ?? null, aoMudar: (id) => { mudou.push(id); }, ...extra });
  const cabeca = (cwd = r.pasta): string => r.git(cwd, 'log', '-1', '--format=%s').trim();
  return { ...r, s, pastas, mudou, cabeca };
}

test('estado: ramo, servidor, contas e as mudanças M, A e D a partir da pasta do projeto', SEM_GIT, async (t) => {
  const c = montar(t);
  let e = repo(dados(await c.s.estado(1)));
  assert.equal(e.ramo, 'main');
  assert.equal(e.servidor, 'origin/main');
  assert.equal(e.temRemoto, true);
  assert.deepEqual([e.puxar, e.enviar, e.mudancas.length, e.juncao], [0, 0, 0, null]);
  c.escrever(c.pasta, 'src/a.ts', 'export const a = 10;\n');
  c.escrever(c.pasta, 'src/novo/[x].ts', 'novo\n');
  c.escrever(c.pasta, 'raiz.txt', 'raiz\n');
  c.git(c.pasta, 'rm', '-q', 'src/b.ts');
  e = repo(dados(await c.s.estado(1)));
  assert.deepEqual(marcas(e), ['A raiz.txt', 'A src/novo/[x].ts', 'D src/b.ts', 'M src/a.ts']);
  // O projeto numa subpasta do repositório: só o que está dentro dela, a partir dela.
  assert.deepEqual(marcas(dados(await c.s.estado(2))), ['A novo/[x].ts', 'D b.ts', 'M a.ts']);
});

test('estado: sem git no computador, nenhuma pasta é repositório (o botão Commit não aparece), e as ações dizem o que falta', async () => {
  const s = criarServicoGit({ rodar: () => null, pastaDoProjeto: () => process.cwd() });
  assert.deepEqual(await s.estado(1), { ok: true, dados: { repositorio: false } });
  const b = await s.buscar(1);
  assert.ok(!b.ok && /^O git não foi encontrado neste computador/.test(b.erro));
});

test('estado: pasta que não é repositório', SEM_GIT, async (t) => {
  const c = montar(t);
  const fora = path.join(c.base, 'sem-git');
  mkdirSync(fora);
  c.pastas.set(3, fora);
  assert.deepEqual(dados(await c.s.estado(3)), { repositorio: false });
  assert.equal((await c.s.estado(99)).ok, false);
});

test('servidores que o git não conseguiu ler são um erro, e não "sem servidor"; só a lista vazia de verdade diz que não há', SEM_GIT, async (t) => {
  const c = montar(t);
  let remotos: RespostaGit | null = null;
  const usados: string[] = [];
  const s = criarServicoGit({
    pastaDoProjeto: (id) => c.pastas.get(id) ?? null,
    rodar: () => async (args, pasta, o) => { usados.push(args[0]!); return args[0] === 'remote' && remotos ? remotos : c.rodar(args, pasta, o); },
  });
  c.git(c.pasta, 'switch', '-q', '-c', 'novo');
  const nada = { ok: false, saida: '', demorou: false };
  const casos: [RespostaGit, object][] = [
    [{ ...nada, codigo: 128, erro: 'fatal: bad config line 9\n' }, { ok: false, erro: 'Não deu para ler o git deste projeto.', detalhe: 'fatal: bad config line 9' }],
    [{ ...nada, codigo: null, erro: '', demorou: true }, { ok: false, erro: 'O git demorou demais e foi parado. Tente de novo.' }],
    [{ ...nada, codigo: null, erro: '' }, { ok: false, erro: 'Não deu para rodar o git. Confira se ele está instalado.' }],
  ];
  for (const [falha, erro] of casos) {
    remotos = falha;
    assert.deepEqual([await s.estado(1), await s.publicar(1, 'origin')], [erro, erro]);
  }
  assert.equal(usados.includes('push'), false);
  remotos = null;
  assert.equal(dados(await s.publicar(1, 'origin')).aviso, 'Ramo novo publicado em origin.');
  // sem servidor de verdade
  c.git(c.pasta, 'remote', 'remove', 'origin');
  const e = repo(dados(await s.estado(1)));
  assert.deepEqual([e.temRemoto, e.remotos, await s.publicar(1, 'origin')], [false, [], { ok: false, erro: 'O projeto não tem servidor configurado.' }]);
});

test('gravando: só enquanto roda um comando que muda o repositório, dê certo ou não; buscar do servidor, que pode esperar minutos, não conta', SEM_GIT, async (t) => {
  const c = montar(t);
  const rodando: string[] = [];
  const s = criarServicoGit({
    pastaDoProjeto: (id) => c.pastas.get(id) ?? null,
    rodar: () => (args, pasta, o) => { if (s.gravando()) rodando.push(args[0]!); return c.rodar(args, pasta, o); },
  });
  c.escrever(c.pasta, 'src/a.ts', 'export const a = 10;\n');
  dados(await s.estado(1));
  dados(await s.ramos(1));
  assert.deepEqual(rodando, [], 'ler não conta');
  dados(await s.commit(1, 'Ajusta', ['src/a.ts']));
  assert.deepEqual([rodando, s.gravando()], [['commit'], false]);
  dados(await s.buscar(1));
  assert.deepEqual([rodando, s.gravando()], [['commit'], false], 'buscar não conta');
  dados(await s.enviar(1));
  dados(await s.puxar(1, false));
  dados(await s.criarRamo(1, 'novo'));
  dados(await s.trocar(1, 'main'));
  assert.deepEqual([rodando, s.gravando()], [['commit', 'push', 'fetch', 'merge', 'switch', 'switch'], false], 'o puxar conta inteiro');
  c.git(c.pasta, 'remote', 'set-url', 'origin', path.join(c.base, 'nao-existe'));
  assert.equal((await s.puxar(1, false)).ok, false);
  assert.equal(s.gravando(), false);
});

test('commit: só os arquivos marcados, com a mensagem como está; o resto continua mudado', SEM_GIT, async (t) => {
  const c = montar(t);
  c.escrever(c.pasta, 'src/a.ts', 'export const a = 10;\n');
  c.escrever(c.pasta, 'src/b.ts', 'export const b = 20;\n');
  c.escrever(c.pasta, 'src/util/c.ts', 'c\n');
  c.escrever(c.pasta, 'src/util/d.ts', 'd\n');
  c.escrever(c.pasta, 'leia-me.txt', 'mudou\n');
  c.git(c.pasta, 'add', 'leia-me.txt'); // algo já no índice, fora da escolha: não entra
  // Pasta src com parte marcada (só a.ts) e a pasta util inteira.
  const mensagem = 'Ajusta a soma\n\n# isto fica na mensagem\n';
  const f = dados(await c.s.commit(1, mensagem, ['src/a.ts', 'src/util/c.ts', 'src/util/d.ts']));
  assert.equal(c.git(c.pasta, 'log', '-1', '--format=%B'), `${mensagem}\n`);
  assert.deepEqual(c.git(c.pasta, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort(), ['src/a.ts', 'src/util/c.ts', 'src/util/d.ts']);
  assert.deepEqual(marcas(f.estado), ['M leia-me.txt', 'M src/b.ts']);
  assert.equal(repo(f.estado).enviar, 1);
  assert.ok(c.mudou.includes(1), 'avisa o painel Arquivos');
});

test('commit: apagado entra; caminho fora das mudanças, vazio ou estranho é recusado sem commit', SEM_GIT, async (t) => {
  const c = montar(t);
  c.git(c.pasta, 'rm', '-q', 'src/b.ts');
  c.escrever(c.pasta, 'src/a.ts', 'x\n');
  for (const caminhos of [[], ['src/nao-mudou.ts'], ['../fora.txt'], ['C:/Windows/win.ini'], ['src/a.ts', 'src/a.ts']]) {
    const r = await c.s.commit(1, 'x', caminhos);
    assert.equal(r.ok, false, JSON.stringify(caminhos));
  }
  assert.equal((await c.s.commit(1, '   \n', ['src/a.ts'])).ok, false, 'mensagem vazia');
  assert.equal(c.cabeca(), 'Primeiro');
  dados(await c.s.commit(1, 'Apaga b', ['src/b.ts']));
  assert.equal(c.cabeca(), 'Apaga b');
  assert.equal(c.git(c.pasta, 'ls-files', 'src/b.ts'), '');
  // Pela subpasta: caminhos a partir dela.
  dados(await c.s.commit(2, 'Muda a', ['a.ts']));
  assert.equal(c.cabeca(), 'Muda a');
});

test('commit: as checagens do projeto (pre-commit) que falham barram o commit e a mensagem do git aparece', SEM_GIT, async (t) => {
  const c = montar(t);
  mkdirSync(path.join(c.pasta, '.git', 'hooks'), { recursive: true });
  writeFileSync(path.join(c.pasta, '.git', 'hooks', 'pre-commit'),'#!/bin/sh\necho "lint falhou em src/a.ts" >&2\nexit 1\n');
  c.escrever(c.pasta, 'src/a.ts', 'x\n');
  const r = await c.s.commit(1, 'Não vai', ['src/a.ts']);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && /commit não foi feito/i.test(r.erro), !r.ok ? r.erro : '');
  assert.ok(!r.ok && r.detalhe?.includes('lint falhou em src/a.ts'), 'o texto do git, abaixo');
  assert.equal(c.cabeca(), 'Primeiro');
});

test('puxar: avança quando não precisa juntar', SEM_GIT, async (t) => {
  const c = montar(t);
  const outra = c.clonar('outra');
  c.escrever(outra, 'src/a.ts', 'da outra\n');
  c.git(outra, 'commit', '-q', '-am', 'Da outra');
  c.git(outra, 'push', '-q');
  const e = repo(dados(await c.s.buscar(1)));
  assert.deepEqual([e.puxar, e.enviar], [1, 0]);
  const p = dados(await c.s.puxar(1, false));
  assert.equal(p.divergiu, false);
  assert.equal(c.cabeca(), 'Da outra');
  assert.deepEqual([repo(p.estado).puxar, repo(p.estado).enviar], [0, 0]);
});

test('puxar: com os dois lados mudados, pergunta antes; só junta depois do sim', SEM_GIT, async (t) => {
  const c = montar(t);
  const outra = c.clonar('outra');
  c.escrever(outra, 'src/b.ts', 'da outra\n');
  c.git(outra, 'commit', '-q', '-am', 'Da outra');
  c.git(outra, 'push', '-q');
  c.escrever(c.pasta, 'src/a.ts', 'daqui\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'Daqui');
  const p = dados(await c.s.puxar(1, false));
  assert.equal(p.divergiu, true);
  assert.equal(c.cabeca(), 'Daqui', 'nada mudou sem a resposta');
  // Com mudança sem commit, não junta.
  c.escrever(c.pasta, 'leia-me.txt', 'sujo\n');
  const sujo = await c.s.puxar(1, true);
  assert.equal(sujo.ok, false);
  c.git(c.pasta, 'checkout', '--', 'leia-me.txt');
  const j = dados(await c.s.puxar(1, true));
  assert.equal(j.divergiu, false);
  assert.match(c.cabeca(), /^Merge/);
  assert.equal(c.ler(c.pasta, 'src/b.ts'), 'da outra\n');
  assert.deepEqual([repo(j.estado).puxar, repo(j.estado).enviar], [0, 2]);
  assert.equal(c.git(c.pasta, 'log', '--merges', '--format=%s').trim().split('\n').length, 1, 'junção normal, nunca rebase');
});

test('enviar: manda os commits ao servidor; ramo novo é publicado', SEM_GIT, async (t) => {
  const c = montar(t);
  c.escrever(c.pasta, 'src/a.ts', 'novo\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'Para enviar');
  const f = dados(await c.s.enviar(1));
  assert.equal(c.git(c.servidor, 'log', '-1', '--format=%s', 'main').trim(), 'Para enviar');
  assert.equal(repo(f.estado).enviar, 0);
  // Ramo sem par no servidor: enviar recusa, publicar cria lá.
  dados(await c.s.criarRamo(1, 'feature/desconto'));
  let e = repo(dados(await c.s.estado(1)));
  assert.deepEqual([e.ramo, e.servidor], ['feature/desconto', null]);
  assert.equal((await c.s.enviar(1)).ok, false);
  e = repo(dados(await c.s.publicar(1, 'origin')).estado);
  assert.equal(e.servidor, 'origin/feature/desconto');
  assert.ok(c.git(c.servidor, 'branch', '--list', 'feature/desconto').includes('feature/desconto'));
  assert.equal((await c.s.publicar(1, 'origin')).ok, false, 'já publicado');
});

test('enviar recusado pelo servidor: resumo em português e o texto do git abaixo', SEM_GIT, async (t) => {
  const c = montar(t);
  const outra = c.clonar('outra');
  c.escrever(outra, 'src/b.ts', 'da outra\n');
  c.git(outra, 'commit', '-q', '-am', 'Da outra');
  c.git(outra, 'push', '-q');
  c.escrever(c.pasta, 'src/a.ts', 'daqui\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'Daqui');
  const r = await c.s.enviar(1);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && /Puxe antes de enviar/.test(r.erro), !r.ok ? r.erro : '');
  assert.ok(!r.ok && /rejected/.test(r.detalhe ?? ''));
});

test('puxar: se o ramo mudou durante a busca, nada é junto, e a tela é avisada para reler o ramo', SEM_GIT, async (t) => {
  const c = montar(t);
  const avisados: number[] = [];
  let naBusca = (): void => {};
  const s = criarServicoGit({
    pastaDoProjeto: (id) => c.pastas.get(id) ?? null, aoMudar: (id) => { avisados.push(id); },
    rodar: () => async (args, pasta, o) => { const r = await c.rodar(args, pasta, o); if (args[0] === 'fetch') naBusca(); return r; },
  });
  const deFora = c.clonar('outra');
  c.escrever(deFora, 'src/b.ts', 'da outra\n');
  c.git(deFora, 'commit', '-q', '-am', 'Da outra');
  c.git(deFora, 'push', '-q');
  c.git(c.pasta, 'branch', '-q', 'versao-1.0');
  naBusca = () => { c.git(c.pasta, 'switch', '-q', 'versao-1.0'); };
  assert.deepEqual(await s.puxar(1, false), { ok: false, erro: 'O ramo ou o último commit mudou durante a busca. Nada foi juntado: puxe de novo.' });
  assert.deepEqual([avisados, c.git(c.pasta, 'log', '-1', '--format=%s', 'versao-1.0').trim(), c.ler(c.pasta, 'src/b.ts')], [[1], 'Primeiro', 'export const b = 2;\n']);
  // de volta ao ramo, puxa normalmente
  naBusca = () => {};
  c.git(c.pasta, 'switch', '-q', 'main');
  assert.equal(dados(await s.puxar(1, false)).aviso, 'Puxado do servidor.');
});

test('puxar: commit que só apaga, git rm --cached ou reset --soft durante a busca: recusa, e o ramo e os arquivos ficam como a pessoa deixou', { ...SEM_GIT, timeout: 300_000 }, async (t) => {
  // Diferença de propósito: ao juntar, o git pull seguia nos três e refazia os arquivos. Com --cached, apagava do disco o da pessoa.
  const c = montar(t);
  let naBusca = (): void => {};
  const s = criarServicoGit({
    pastaDoProjeto: (id) => c.pastas.get(id) ?? null,
    rodar: () => async (args, pasta, o) => { const r = await c.rodar(args, pasta, o); if (args[0] === 'fetch') naBusca(); return r; },
  });
  c.escrever(c.pasta, 'leia-me.txt', 'segundo\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'Segundo');
  c.git(c.pasta, 'push', '-q');
  const acoes: { nome: string; noDisco: boolean; acao(p: string): void }[] = [
    { nome: 'só apaga', noDisco: false, acao: (p) => { c.git(p, 'rm', '-q', 'src/a.ts'); c.git(p, 'commit', '-q', '-m', 'Sem a'); } },
    { nome: 'fora do git', noDisco: true, acao: (p) => { c.git(p, 'rm', '-q', '--cached', 'src/a.ts'); c.git(p, 'commit', '-q', '-m', 'Sem a'); } },
    { nome: 'reset --soft', noDisco: true, acao: (p) => { c.git(p, 'reset', '-q', '--soft', 'HEAD~1'); } },
  ];
  const casos = acoes.flatMap((a, i) => [false, true].map((juntar) => ({ ...a, juntar, pasta: c.clonar(`copia-${i}-${juntar}`) })));
  c.escrever(c.pasta, 'src/b.ts', 'de lá\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'De lá');
  c.git(c.pasta, 'push', '-q');
  for (const { nome, noDisco, acao, juntar, pasta } of casos) {
    c.pastas.set(3, pasta);
    const foto = () => [c.git(pasta, 'log', '-1', '--format=%H %s'), c.git(pasta, 'status', '--porcelain'), existsSync(path.join(pasta, 'src', 'a.ts')), c.ler(pasta, 'src/b.ts')];
    let deixou: unknown = null;
    naBusca = () => { acao(pasta); deixou = foto(); };
    const qual = `${nome}, juntar: ${juntar}`;
    assert.deepEqual(await s.puxar(3, juntar), { ok: false, erro: 'O ramo ou o último commit mudou durante a busca. Nada foi juntado: puxe de novo.' }, qual);
    assert.deepEqual(foto(), deixou, qual);
    assert.equal(existsSync(path.join(pasta, 'src', 'a.ts')), noDisco, qual);
  }
});

test('tempo limite: buscar tem 3 min; puxar (a rede e o que grava os arquivos), enviar e publicar, 10 min', SEM_GIT, async (t) => {
  const limites: string[] = [];
  const c = montar(t);
  const s = criarServicoGit({
    pastaDoProjeto: (id) => c.pastas.get(id) ?? null,
    rodar: () => (args, pasta, o) => {
      if (['fetch', 'pull', 'merge', 'push'].includes(args[0]!)) limites.push(`${args[0]!}${args.includes('--ff-only') ? ' --ff-only' : ''} ${o?.tempoMs}`);
      return c.rodar(args, pasta, o);
    },
  });
  const deFora = c.clonar('outra');
  const chega = (texto: string): void => {
    c.escrever(deFora, 'src/b.ts', texto);
    c.git(deFora, 'commit', '-q', '-am', 'Da outra');
    c.git(deFora, 'push', '-q');
  };
  const daqui = (): void => { c.escrever(c.pasta, 'src/a.ts', 'daqui\n'); c.git(c.pasta, 'commit', '-q', '-am', 'Daqui'); };
  chega('um\n');
  dados(await s.buscar(1));
  dados(await s.puxar(1, false));
  chega('dois\n');
  daqui();
  dados(await s.puxar(1, true));
  dados(await s.enviar(1));
  c.git(c.pasta, 'switch', '-q', '-c', 'feature/x');
  dados(await s.publicar(1, 'origin'));
  // A junção grava os arquivos: parada no meio, deixaria a pasta pela metade e a trava do git.
  assert.deepEqual(limites, ['fetch 180000', 'fetch 600000', 'merge --ff-only 600000', 'fetch 600000', 'merge 600000', 'push 600000', 'push 600000']);
});

test('ramos: trocar recusa com mudanças sem commit; criar confere o nome', SEM_GIT, async (t) => {
  const c = montar(t);
  dados(await c.s.criarRamo(1, 'feature/x'));
  assert.equal(repo(dados(await c.s.estado(1))).ramo, 'feature/x');
  const l = dados(await c.s.ramos(1));
  assert.deepEqual([l.atual, l.locais], ['feature/x', ['feature/x', 'main']]);
  assert.deepEqual(l.remotos, ['origin/main']);
  c.escrever(c.pasta, 'src/a.ts', 'sem commit\n');
  const r = await c.s.trocar(1, 'main');
  assert.equal(r.ok, false);
  assert.ok(!r.ok && /mudanças sem commit/i.test(r.erro), !r.ok ? r.erro : '');
  assert.equal(repo(dados(await c.s.estado(1))).ramo, 'feature/x', 'não trocou');
  c.git(c.pasta, 'checkout', '--', 'src/a.ts');
  dados(await c.s.trocar(1, 'main'));
  assert.equal(repo(dados(await c.s.estado(1))).ramo, 'main');
  for (const nome of ['a..b', 'com espaço', '-x', 'main', '']) assert.equal((await c.s.criarRamo(1, nome)).ok, false, nome);
  assert.equal((await c.s.trocar(1, 'nao-existe')).ok, false);
  // Ramo só no servidor: trocar cria o daqui, ligado a ele.
  const outra = c.clonar('outra');
  c.git(outra, 'switch', '-q', '-c', 'so-la');
  c.git(outra, 'push', '-q', '-u', 'origin', 'so-la');
  dados(await c.s.buscar(1));
  assert.ok(dados(await c.s.ramos(1)).remotos.includes('origin/so-la'));
  const e = repo(dados(await c.s.trocar(1, 'origin/so-la')).estado);
  assert.deepEqual([e.ramo, e.servidor], ['so-la', 'origin/so-la']);
});

test('junção com conflito: C e pronto, desfazer, e concluir só sem C', SEM_GIT, async (t) => {
  const c = montar(t);
  c.git(c.pasta, 'switch', '-q', '-c', 'feature/desconto');
  c.escrever(c.pasta, 'src/a.ts', 'export const a = 2; // feature\n');
  c.escrever(c.pasta, 'src/b.ts', 'export const b = 3; // feature\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'Desconto');
  c.git(c.pasta, 'switch', '-q', 'main');
  c.escrever(c.pasta, 'src/a.ts', 'export const a = 5; // main\n');
  c.escrever(c.pasta, 'src/b.ts', 'export const b = 6; // main\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'Main');
  // Com mudança sem commit, não começa.
  c.escrever(c.pasta, 'leia-me.txt', 'sujo\n');
  assert.equal((await c.s.juntar(1, 'feature/desconto')).ok, false);
  c.git(c.pasta, 'checkout', '--', 'leia-me.txt');

  let e = repo(dados(await c.s.juntar(1, 'feature/desconto')).estado);
  assert.deepEqual(e.juncao, { chega: 'feature/desconto', conflitos: [{ caminho: 'src/a.ts', pronto: false }, { caminho: 'src/b.ts', pronto: false }] });
  assert.equal((await c.s.concluirJuncao(1)).ok, false, 'com C não conclui');
  assert.equal((await c.s.commit(1, 'x', ['src/a.ts'])).ok, false, 'commit comum não, no meio da junção');
  // Desfazer: volta a como estava.
  e = repo(dados(await c.s.desfazerJuncao(1)).estado);
  assert.equal(e.juncao, null);
  assert.equal(c.ler(c.pasta, 'src/a.ts'), 'export const a = 5; // main\n');
  assert.equal(c.cabeca(), 'Main');

  dados(await c.s.juntar(1, 'feature/desconto'));
  c.escrever(c.pasta, 'src/a.ts', 'export const a = 7; // os dois\n'); // resolvido, sem git add
  e = repo(dados(await c.s.estado(1)));
  assert.deepEqual(e.juncao?.conflitos, [{ caminho: 'src/a.ts', pronto: true }, { caminho: 'src/b.ts', pronto: false }]);
  assert.equal((await c.s.concluirJuncao(1)).ok, false);
  // Na subpasta, os mesmos, a partir dela.
  assert.deepEqual(repo(dados(await c.s.estado(2))).juncao?.conflitos, [{ caminho: 'a.ts', pronto: true }, { caminho: 'b.ts', pronto: false }]);
  c.escrever(c.pasta, 'src/b.ts', 'export const b = 9; // os dois\n');
  c.git(c.pasta, 'add', 'src/b.ts'); // a IA pode ter marcado como resolvido: continua na lista, pronto
  e = repo(dados(await c.s.estado(1)));
  assert.deepEqual(e.juncao?.conflitos, [{ caminho: 'src/a.ts', pronto: true }, { caminho: 'src/b.ts', pronto: true }]);
  e = repo(dados(await c.s.concluirJuncao(1)).estado);
  assert.equal(e.juncao, null);
  assert.equal(c.cabeca(), "Merge branch 'feature/desconto'");
  assert.equal(c.git(c.pasta, 'status', '--porcelain'), '');
});

test('junção: arquivo que volta a ter marca de conflito depois do git add volta a C', SEM_GIT, async (t) => {
  const c = montar(t);
  c.git(c.pasta, 'switch', '-q', '-c', 'outro');
  c.escrever(c.pasta, 'src/a.ts', 'outro\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'Outro');
  c.git(c.pasta, 'switch', '-q', 'main');
  c.escrever(c.pasta, 'src/a.ts', 'main\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'Main');
  dados(await c.s.juntar(1, 'outro'));
  c.git(c.pasta, 'add', 'src/a.ts'); // com as marcas
  const e = repo(dados(await c.s.estado(1)));
  assert.deepEqual(e.juncao?.conflitos, [{ caminho: 'src/a.ts', pronto: false }]);
  assert.equal((await c.s.concluirJuncao(1)).ok, false);
  assert.ok(existsSync(path.join(c.pasta, '.git', 'MERGE_HEAD')));
});

test('pedido para a IA resolver: os arquivos, os dois ramos e sem commit', SEM_GIT, async (t) => {
  const c = montar(t);
  assert.equal((await c.s.pedidoDeResolucao(1)).ok, false, 'sem junção, sem pedido');
  c.git(c.pasta, 'switch', '-q', '-c', 'feature/desconto');
  c.escrever(c.pasta, 'src/a.ts', 'f\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'F');
  c.git(c.pasta, 'switch', '-q', 'main');
  c.escrever(c.pasta, 'src/a.ts', 'm\n');
  c.git(c.pasta, 'commit', '-q', '-am', 'M');
  dados(await c.s.juntar(1, 'feature/desconto'));
  const p = dados(await c.s.pedidoDeResolucao(1));
  assert.match(p, /feature\/desconto/);
  assert.match(p, /main/);
  assert.match(p, /src\/a\.ts/);
  assert.match(p, /Não faça commit/);
  assert.doesNotMatch(p, /["%!\r\n]/, 'vai como argumento de um .cmd');
});

test('uma operação por vez em cada projeto', SEM_GIT, async (t) => {
  const c = montar(t);
  const ordem: string[] = [];
  let ativos = 0;
  let maximo = 0;
  const s = criarServicoGit({
    pastaDoProjeto: (id) => c.pastas.get(id) ?? null,
    rodar: () => async (args, pasta, o) => {
      ativos++;
      maximo = Math.max(maximo, ativos);
      await new Promise((r) => setTimeout(r, 5));
      ordem.push(args[0]!);
      try { return await c.rodar(args, pasta, o); } finally { ativos--; }
    },
  });
  await Promise.all([s.estado(1), s.ramos(1), s.estado(1)]);
  assert.equal(maximo, 1);
  assert.ok(ordem.length > 3);
});
