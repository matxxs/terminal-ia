// Os casos difíceis do git do painel Commit (rodada de correção 1), com o git de verdade em repositórios temporários
// (test/apoio/git-real.ts): conflito de binário, de apagado de um lado e de submódulo; linhas estranhas no status; fora de
// um ramo; ramo com o mesmo nome de uma etiqueta; marcas de conflito que já foram para o índice; servidor sem "origin";
// nomes que começam com "-" e repositório sem commit.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { criarRodarGit, type RodarGit } from '../src/main/git/executor.ts';
import { montarPedidoDeResolucao } from '../src/main/git/pedidos-ia.ts';
import { criarServicoGit } from '../src/main/git/servico.ts';
import type { DepsServicoGit } from '../src/main/git/servico.ts';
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
function montar(t: TestContext, extra: Partial<DepsServicoGit> = {}) {
  const r = montarRepos(t);
  const pastas = new Map<number, string>([[1, r.pasta]]);
  const deps = { rodar: () => r.rodar, pastaDoProjeto: (id: number) => pastas.get(id) ?? null, ...extra };
  const s = criarServicoGit(deps);
  /** O app fechado e aberto de novo: nada do que o serviço lembrava. */
  const reaberto = () => criarServicoGit(deps);
  const cabeca = (): string => r.git(r.pasta, 'log', '-1', '--format=%s').trim();
  const bytes = (rel: string): string => [...readFileSync(path.join(r.pasta, ...rel.split('/')))].join(',');
  return { ...r, s, pastas, reaberto, cabeca, bytes };
}
/** O mesmo arquivo binário mudado nos dois ramos, e um arquivo mudado de um lado e apagado do outro, nos dois sentidos. */
function conflitosSemMarcas(c: ReturnType<typeof montar>): void {
  writeFileSync(path.join(c.pasta, 'img.bin'), Buffer.from([0, 1, 2, 3, 0, 9]));
  writeFileSync(path.join(c.pasta, 'logo.bin'), Buffer.from([0, 1, 1, 1, 0, 9]));
  c.git(c.pasta, 'add', 'img.bin', 'logo.bin');
  c.git(c.pasta, 'commit', '-qm', 'binários');
  c.git(c.pasta, 'switch', '-qc', 'feat');
  writeFileSync(path.join(c.pasta, 'img.bin'), Buffer.from([0, 7, 7, 7, 0, 9]));
  writeFileSync(path.join(c.pasta, 'logo.bin'), Buffer.from([0, 8, 8, 8, 0, 9]));
  c.git(c.pasta, 'rm', '-q', 'src/a.ts');
  c.escrever(c.pasta, 'src/b.ts', 'b do feat\n');
  c.git(c.pasta, 'commit', '-qam', 'feat');
  c.git(c.pasta, 'switch', '-q', 'main');
  writeFileSync(path.join(c.pasta, 'img.bin'), Buffer.from([0, 5, 5, 5, 0, 9]));
  writeFileSync(path.join(c.pasta, 'logo.bin'), Buffer.from([0, 6, 6, 6, 0, 9]));
  c.escrever(c.pasta, 'src/a.ts', 'a do main\n');
  c.git(c.pasta, 'rm', '-q', 'src/b.ts');
  c.git(c.pasta, 'commit', '-qam', 'main');
}

test('conflito de binário e de apagado de um lado: começam com C, com o tipo, e só ficam prontos depois da escolha', SEM_GIT, async (t) => {
  const c = montar(t);
  conflitosSemMarcas(c);
  const esperado = [
    { caminho: 'img.bin', pronto: false, tipo: 'binario' },
    { caminho: 'logo.bin', pronto: false, tipo: 'binario' },
    { caminho: 'src/a.ts', pronto: false, tipo: 'apagado', apagou: 'chega' },
    { caminho: 'src/b.ts', pronto: false, tipo: 'apagado', apagou: 'seu' },
  ];
  assert.deepEqual(repo(dados(await c.s.juntar(1, 'feat')).estado).juncao?.conflitos, esperado);
  // O app aberto de novo no meio da junção: continuam C (nada de "pronto" sem marcas).
  assert.deepEqual(repo(dados(await c.reaberto().estado(1))).juncao?.conflitos, esperado);
  assert.equal((await c.s.concluirJuncao(1)).ok, false, 'com C não conclui');
  // Escolhas que não cabem no tipo, ou arquivo que não está em conflito: recusadas, sem mexer em nada.
  for (const [caminho, escolha] of [['img.bin', 'apagar'], ['src/a.ts', 'seu'], ['leia-me.txt', 'seu'], ['../fora', 'manter'], ['img.bin', 'tudo']]) {
    assert.equal((await c.s.escolher(1, caminho, escolha)).ok, false, `${caminho} ${escolha}`);
  }
  // Cada um decidido, com o comando certo.
  let e = repo(dados(await c.s.escolher(1, 'img.bin', 'chega')).estado);
  assert.equal(c.bytes('img.bin'), '0,7,7,7,0,9', 'a versão do feat');
  assert.deepEqual(e.juncao?.conflitos[0], { caminho: 'img.bin', pronto: true, tipo: 'binario' });
  assert.equal((await c.s.concluirJuncao(1)).ok, false, 'ainda há C');
  dados(await c.s.escolher(1, 'logo.bin', 'seu'));
  assert.equal(c.bytes('logo.bin'), '0,6,6,6,0,9', 'a versão do main');
  dados(await c.s.escolher(1, 'src/a.ts', 'apagar'));
  assert.equal(existsSync(path.join(c.pasta, 'src', 'a.ts')), false);
  e = repo(dados(await c.s.escolher(1, 'src/b.ts', 'manter')).estado);
  assert.deepEqual(e.juncao?.conflitos.map((x) => x.pronto), [true, true, true, true]);
  e = repo(dados(await c.s.concluirJuncao(1)).estado);
  assert.equal(e.juncao, null);
  assert.equal(c.cabeca(), "Merge branch 'feat'");
  assert.deepEqual(c.git(c.pasta, 'ls-files', 'src').trim().split('\n'), ['src/b.ts']);
  assert.equal(c.git(c.pasta, 'show', 'HEAD:src/b.ts'), 'b do feat\n');
  assert.equal(c.git(c.pasta, 'status', '--porcelain'), '');
});

test('binário sem marcas: "manter como está na pasta" vale, e o git add feito fora do app também tira o C', SEM_GIT, async (t) => {
  const c = montar(t);
  conflitosSemMarcas(c);
  dados(await c.s.juntar(1, 'feat'));
  dados(await c.s.escolher(1, 'img.bin', 'manter'));
  assert.equal(c.bytes('img.bin'), '0,5,5,5,0,9', 'o que estava na pasta');
  c.git(c.pasta, 'add', 'logo.bin'); // pelo terminal
  const e = repo(dados(await c.s.estado(1)));
  assert.deepEqual(e.juncao?.conflitos.slice(0, 2).map((x) => x.pronto), [true, true]);
});

test('conflito de submódulo: C com o tipo até sair do conflito pelo terminal; o app não escolhe por ele', SEM_GIT, async (t) => {
  const c = montar(t);
  const sub = path.join(c.base, 'sub');
  mkdirSync(sub);
  c.git(sub, 'init', '-q', '-b', 'main');
  c.escrever(sub, 'x.txt', 'x\n');
  c.git(sub, 'add', '-A');
  c.git(sub, 'commit', '-qm', 's0');
  c.git(sub, 'switch', '-qc', 'um');
  c.escrever(sub, 'x.txt', 'um\n');
  c.git(sub, 'commit', '-qam', 's1');
  c.git(sub, 'switch', '-q', 'main');
  c.git(sub, 'switch', '-qc', 'dois');
  c.escrever(sub, 'x.txt', 'dois\n');
  c.git(sub, 'commit', '-qam', 's2');
  c.git(c.pasta, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'mod');
  const mod = path.join(c.pasta, 'mod');
  c.git(mod, 'checkout', '-q', 'main');
  c.git(c.pasta, 'add', 'mod');
  c.git(c.pasta, 'commit', '-qm', 'com submódulo');
  c.git(c.pasta, 'switch', '-qc', 'feat');
  c.git(mod, 'checkout', '-q', 'um');
  c.git(c.pasta, 'add', 'mod');
  c.git(c.pasta, 'commit', '-qm', 'mod um');
  c.git(c.pasta, 'switch', '-q', 'main');
  c.git(mod, 'checkout', '-q', 'dois');
  c.git(c.pasta, 'add', 'mod');
  c.git(c.pasta, 'commit', '-qm', 'mod dois');
  const e = repo(dados(await c.s.juntar(1, 'feat')).estado);
  assert.deepEqual(e.juncao?.conflitos, [{ caminho: 'mod', pronto: false, tipo: 'submodulo' }]);
  for (const escolha of ['seu', 'chega', 'manter', 'apagar']) assert.equal((await c.s.escolher(1, 'mod', escolha)).ok, false, escolha);
  assert.equal((await c.s.concluirJuncao(1)).ok, false);
  c.git(mod, 'checkout', '-q', 'um'); // pelo terminal
  c.git(c.pasta, 'add', 'mod');
  assert.deepEqual(repo(dados(await c.s.estado(1))).juncao?.conflitos, [{ caminho: 'mod', pronto: true, tipo: 'submodulo' }]);
  dados(await c.s.concluirJuncao(1));
});

test('concluir confere no índice: marca de conflito que já foi com git add recusa, com o nome do arquivo, mesmo com o app reaberto', SEM_GIT, async (t) => {
  const c = montar(t);
  c.git(c.pasta, 'switch', '-qc', 'outro');
  c.escrever(c.pasta, 'src/a.ts', 'outro\n');
  c.git(c.pasta, 'commit', '-qam', 'Outro');
  c.git(c.pasta, 'switch', '-q', 'main');
  c.escrever(c.pasta, 'src/a.ts', 'main\n');
  c.git(c.pasta, 'commit', '-qam', 'Main');
  dados(await c.s.juntar(1, 'outro'));
  c.git(c.pasta, 'add', 'src/a.ts'); // com as marcas, pelo terminal
  const r = await c.reaberto().concluirJuncao(1);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.erro.includes('src/a.ts') && /marcas de conflito/.test(r.erro), !r.ok ? r.erro : '');
  assert.ok(existsSync(path.join(c.pasta, '.git', 'MERGE_HEAD')), 'a junção continua');
});

test('concluir recusa uma linha "=======" de verdade (título sublinhado num arquivo que só o outro ramo tem): diz o arquivo, a linha e como concluir pelo terminal', SEM_GIT, async (t) => {
  const c = montar(t);
  c.git(c.pasta, 'switch', '-qc', 'outro');
  c.escrever(c.pasta, 'src/a.ts', 'outro\n');
  c.escrever(c.pasta, 'docs/leia.md', 'Intro\n\nTítulo\n=======\n\nTexto.\n\nOutro\n=======\n');
  c.git(c.pasta, 'add', '-A');
  c.git(c.pasta, 'commit', '-qm', 'Outro');
  c.git(c.pasta, 'switch', '-q', 'main');
  c.escrever(c.pasta, 'src/a.ts', 'main\n');
  c.git(c.pasta, 'commit', '-qam', 'Main');
  dados(await c.s.juntar(1, 'outro'));
  c.escrever(c.pasta, 'src/a.ts', 'resolvido\n'); // as marcas do conflito de verdade saíram
  assert.deepEqual(await c.s.concluirJuncao(1), {
    ok: false,
    erro: 'Ainda há marcas de conflito em docs/leia.md (linhas 4 e 9). Tire as marcas e conclua de novo. Se essa linha faz parte do arquivo '
      + '(por exemplo, um título sublinhado com =======), conclua pelo terminal com git commit.',
  });
  assert.ok(existsSync(path.join(c.pasta, '.git', 'MERGE_HEAD')), 'a junção continua');
  c.git(c.pasta, 'commit', '-q', '--no-edit'); // pelo terminal, como o aviso diz
  assert.equal(c.ler(c.pasta, 'docs/leia.md'), 'Intro\n\nTítulo\n=======\n\nTexto.\n\nOutro\n=======\n');
});

test('concluir confere o índice do repositório inteiro, mesmo com diff.relative=true e o projeto numa subpasta', SEM_GIT, async (t) => {
  const c = montar(t);
  c.git(c.pasta, 'config', 'diff.relative', 'true');
  c.pastas.set(2, path.join(c.pasta, 'src'));
  c.git(c.pasta, 'switch', '-qc', 'outro');
  c.escrever(c.pasta, 'leia-me.txt', 'outro\n');
  c.git(c.pasta, 'commit', '-qam', 'Outro');
  c.git(c.pasta, 'switch', '-q', 'main');
  c.escrever(c.pasta, 'leia-me.txt', 'main\n');
  c.git(c.pasta, 'commit', '-qam', 'Main');
  dados(await c.s.juntar(2, 'outro'));
  c.git(c.pasta, 'add', 'leia-me.txt'); // fora da pasta do projeto, com as marcas, pelo terminal
  const r = await c.s.concluirJuncao(2);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.erro.startsWith('Ainda há marcas de conflito em leia-me.txt (linha'), !r.ok ? r.erro : '');
  assert.ok(existsSync(path.join(c.pasta, '.git', 'MERGE_HEAD')), 'a junção continua');
});

test('linhas estranhas no status: repositório dentro da pasta, arquivo tirado do git e nome que o app não aceita; o resto vai no commit', SEM_GIT, async (t) => {
  const c = montar(t);
  // Um repositório dentro da pasta (como uma worktree em .claude/worktrees/x) e outro só criado com git init.
  c.git(c.pasta, 'worktree', 'add', '-q', '-b', 'wt', path.join(c.pasta, '.claude', 'worktrees', 'x'));
  const sub = path.join(c.pasta, 'vendor', 'lib');
  mkdirSync(sub, { recursive: true });
  c.git(sub, 'init', '-q');
  writeFileSync(path.join(sub, 'x.txt'), 'x');
  // Tirado do git (git rm --cached): no índice como apagado e na pasta como novo.
  c.git(c.pasta, 'rm', '-q', '--cached', 'src/a.ts');
  // O que vai: um alterado e um novo.
  c.escrever(c.pasta, 'src/b.ts', 'b mudou\n');
  c.escrever(c.pasta, 'novo.txt', 'novo\n');
  const e = repo(dados(await c.s.estado(1)));
  const porCaminho = new Map(e.mudancas.map((m) => [m.caminho, m]));
  assert.equal(e.mudancas.filter((m) => m.caminho === 'src/a.ts').length, 1, 'sem repetir o caminho');
  assert.deepEqual(porCaminho.get('src/a.ts'), { caminho: 'src/a.ts', marca: 'D', fixo: 'tirado' });
  assert.deepEqual(porCaminho.get('.claude/worktrees/x'), { caminho: '.claude/worktrees/x', marca: 'A', fixo: 'repositorio' });
  assert.deepEqual(porCaminho.get('vendor/lib'), { caminho: 'vendor/lib', marca: 'A', fixo: 'repositorio' });
  assert.ok(e.mudancas.every((m) => !m.caminho.endsWith('/')));
  assert.equal(e.recusados, 0);
  // "Commit de tudo": tudo o que não é fixo.
  const tudo = e.mudancas.filter((m) => !m.fixo).map((m) => m.caminho).sort();
  assert.deepEqual(tudo, ['novo.txt', 'src/b.ts']);
  dados(await c.s.commit(1, 'Tudo', tudo));
  assert.deepEqual(c.git(c.pasta, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort(), ['novo.txt', 'src/b.ts']);
  // Os fixos não vão por aqui.
  for (const caminho of ['src/a.ts', '.claude/worktrees/x', 'vendor/lib']) assert.equal((await c.s.commit(1, 'x', [caminho])).ok, false, caminho);
});

/** Sem a proteção do Windows: só assim um nome que ele não aceita entra no índice (como num commit feito no Linux). */
const SEM_PROTECAO = ['-c', 'core.protectNTFS=false'];
const RECUSA_NOME_INVALIDO = 'Há 1 arquivo com nome que o Windows não aceita neste repositório; um commit pelo painel o apagaria. '
  + 'Faça este commit pelo terminal (git add e git commit, sem nomes de arquivo).';
/** Põe no HEAD um arquivo com `nome` (o conteúdo do leia-me), pelo índice: na pasta ele não pode existir. */
function nomeInvalidoNoHead(c: ReturnType<typeof montar>, nome: string, foraDoStatus: boolean): void {
  c.git(c.pasta, ...SEM_PROTECAO, 'update-index', '--add', '--cacheinfo', `100644,${c.git(c.pasta, 'rev-parse', 'HEAD:leia-me.txt').trim()},${nome}`);
  c.git(c.pasta, ...SEM_PROTECAO, 'commit', '-qm', 'nome que o Windows não aceita');
  // skip-worktree: o status não mostra a falta dele na pasta; só o HEAD sabe que ele existe.
  if (foraDoStatus) c.git(c.pasta, ...SEM_PROTECAO, 'update-index', '--skip-worktree', '--', nome);
}

for (const nome of ['aux.txt', 'tab\tnome.txt']) {
  for (const foraDoStatus of [false, true]) {
    test(`nome que o Windows não aceita no repositório (${JSON.stringify(nome)}${foraDoStatus ? ', só no HEAD' : ''}): o commit pelo painel é recusado, porque o apagaria; nada muda`, SEM_GIT, async (t) => {
      const c = montar(t);
      nomeInvalidoNoHead(c, nome, foraDoStatus);
      c.escrever(c.pasta, 'src/b.ts', 'b mudou\n');
      c.pastas.set(2, path.join(c.pasta, 'src')); // o projeto numa subpasta: o arquivo está fora dela, e o commit o apagaria do mesmo jeito
      const antes = c.git(c.pasta, 'rev-parse', 'HEAD').trim();
      for (const [id, b] of [[1, 'src/b.ts'], [2, 'b.ts']] as const) {
        const e = repo(dados(await c.s.estado(id)));
        assert.deepEqual([e.mudancas, e.recusados], [[{ caminho: b, marca: 'M' }], 1], `projeto ${id}`);
        assert.deepEqual(await c.s.commit(id, 'Só o b', [b]), { ok: false, erro: RECUSA_NOME_INVALIDO }, `projeto ${id}`);
      }
      assert.equal(c.git(c.pasta, 'rev-parse', 'HEAD').trim(), antes, 'nenhum commit novo');
      assert.ok(c.git(c.pasta, 'ls-tree', '-z', '--name-only', 'HEAD').split('\0').includes(nome), 'o arquivo continua no HEAD');
      assert.match(c.git(c.pasta, 'status', '--porcelain'), /src\/b\.ts/, 'a mudança continua na pasta');
    });
  }
}

test('sem nome que o Windows não aceita, o commit pelo painel vai: tirado o nome pelo terminal, volta a valer', SEM_GIT, async (t) => {
  const c = montar(t);
  nomeInvalidoNoHead(c, 'aux.txt', true);
  c.escrever(c.pasta, 'src/b.ts', 'b mudou\n');
  assert.deepEqual(await c.s.commit(1, 'Só o b', ['src/b.ts']), { ok: false, erro: RECUSA_NOME_INVALIDO });
  // pelo terminal: tira o skip-worktree (senão o rm recusa, como fora do sparse-checkout) e o nome do índice
  c.git(c.pasta, ...SEM_PROTECAO, 'update-index', '--no-skip-worktree', '--', 'aux.txt');
  c.git(c.pasta, ...SEM_PROTECAO, 'rm', '-q', '--cached', '--', 'aux.txt');
  c.git(c.pasta, ...SEM_PROTECAO, 'commit', '-qm', 'Sem o aux');
  assert.equal(repo(dados(await c.s.estado(1))).recusados, 0);
  dados(await c.s.commit(1, 'Só o b', ['src/b.ts']));
  assert.equal(c.cabeca(), 'Só o b');
  assert.equal(c.git(c.pasta, 'show', '--name-only', '--format=', 'HEAD').trim(), 'src/b.ts');
});

test('arquivo com parte já no índice: marcado como parcial (o commit leva o arquivo inteiro, como está na pasta)', SEM_GIT, async (t) => {
  const c = montar(t);
  c.escrever(c.pasta, 'src/a.ts', 'export const a = 1;\n// no índice\n');
  c.git(c.pasta, 'add', 'src/a.ts');
  c.escrever(c.pasta, 'src/a.ts', 'export const a = 1;\n// no índice\n// só na pasta\n');
  c.escrever(c.pasta, 'src/b.ts', 'b\n');
  const e = repo(dados(await c.s.estado(1)));
  assert.deepEqual(e.mudancas.find((m) => m.caminho === 'src/a.ts'), { caminho: 'src/a.ts', marca: 'M', parcial: true });
  assert.deepEqual(e.mudancas.find((m) => m.caminho === 'src/b.ts'), { caminho: 'src/b.ts', marca: 'M' });
  dados(await c.s.commit(1, 'Inteiro', ['src/a.ts']));
  assert.equal(c.git(c.pasta, 'show', 'HEAD:src/a.ts'), 'export const a = 1;\n// no índice\n// só na pasta\n');
});

test('fora de um ramo: o commit é recusado (crie um ramo antes); criar ramo funciona; trocar avisa do commit que ficou para trás', SEM_GIT, async (t) => {
  const c = montar(t);
  c.git(c.pasta, 'switch', '-q', '--detach', 'HEAD');
  c.escrever(c.pasta, 'src/a.ts', 'fora de um ramo\n');
  const r = await c.s.commit(1, 'Solto', ['src/a.ts']);
  assert.deepEqual(r, { ok: false, erro: 'Você não está em nenhum ramo. Crie um ramo antes (Criar ramo…).' });
  assert.equal(c.cabeca(), 'Primeiro');
  // Um commit feito fora de um ramo, pelo terminal: trocar de ramo avisa que ele ficou para trás.
  c.git(c.pasta, 'commit', '-qam', 'Solto pelo terminal');
  const solto = c.git(c.pasta, 'rev-parse', '--short', 'HEAD').trim();
  const f = dados(await c.s.trocar(1, 'main'));
  assert.equal(repo(f.estado).ramo, 'main');
  assert.equal(f.atencao, true);
  assert.match(f.aviso ?? '', /^Agora no ramo main\. Atenção: 1 commit feito fora de um ramo ficou para trás/);
  assert.ok(f.aviso?.includes(solto), f.aviso ?? '');
  // Criar ramo a partir de fora de um ramo continua valendo.
  c.git(c.pasta, 'switch', '-q', '--detach', 'HEAD');
  dados(await c.s.criarRamo(1, 'resgate'));
  assert.equal(repo(dados(await c.s.estado(1))).ramo, 'resgate');
  // Trocar sem nada para trás: sem atenção.
  const g = dados(await c.s.trocar(1, 'main'));
  assert.equal(g.atencao, undefined);
  assert.equal(g.aviso, 'Agora no ramo main.');
});

test('juntar pelo nome: o ramo, nunca uma etiqueta com o mesmo nome; nomes que o git leria como outra coisa são recusados', SEM_GIT, async (t) => {
  const c = montar(t);
  c.git(c.pasta, 'switch', '-qc', 'feat');
  c.escrever(c.pasta, 'src/a.ts', 'feat 1\n');
  c.git(c.pasta, 'commit', '-qam', 'feat 1');
  c.git(c.pasta, 'tag', 'feat', 'main'); // etiqueta com o nome do ramo, em outro commit
  c.escrever(c.pasta, 'src/b.ts', 'feat 2\n');
  c.git(c.pasta, 'commit', '-qam', 'feat 2');
  c.git(c.pasta, 'switch', '-q', 'main');
  c.escrever(c.pasta, 'leia-me.txt', 'main andou\n');
  c.git(c.pasta, 'commit', '-qam', 'main andou');
  const antes = c.git(c.pasta, 'rev-parse', 'HEAD').trim();
  for (const nome of ['HEAD~1', 'main@{1}', 'feat:x', '--upload-pack=calc', 'origin/main..feat', '@{-1}', 'refs/tags/feat']) {
    assert.equal((await c.s.juntar(1, nome)).ok, false, `juntar ${nome}`);
    assert.equal((await c.s.trocar(1, nome)).ok, false, `trocar ${nome}`);
  }
  assert.equal(c.git(c.pasta, 'rev-parse', 'HEAD').trim(), antes, 'nada mudou');
  dados(await c.s.juntar(1, 'feat'));
  assert.equal(c.cabeca(), "Merge branch 'feat'");
  assert.equal(c.ler(c.pasta, 'src/b.ts'), 'feat 2\n', 'veio o ramo, não a etiqueta');
  // Ramo do servidor: pelo nome completo dele, com a mensagem de sempre.
  const outra = c.clonar('outra');
  c.escrever(outra, 'src/c.ts', 'c\n');
  c.git(outra, 'add', '-A');
  c.git(outra, 'commit', '-qm', 'Da outra');
  c.git(outra, 'push', '-q');
  dados(await c.s.buscar(1));
  dados(await c.s.juntar(1, 'origin/main'));
  assert.equal(c.cabeca(), "Merge remote-tracking branch 'origin/main'");
  // Num ramo que não é o principal, a mensagem diz onde juntou.
  dados(await c.s.criarRamo(1, 'trabalho'));
  c.escrever(c.pasta, 'src/d.ts', 'd\n');
  c.git(c.pasta, 'add', '-A');
  c.git(c.pasta, 'commit', '-qm', 'trabalho');
  c.git(c.pasta, 'switch', '-q', 'feat');
  c.escrever(c.pasta, 'src/e.ts', 'e\n');
  c.git(c.pasta, 'add', '-A');
  c.git(c.pasta, 'commit', '-qm', 'feat 3');
  c.git(c.pasta, 'switch', '-q', 'trabalho');
  dados(await c.s.juntar(1, 'feat'));
  assert.equal(c.cabeca(), "Merge branch 'feat' into trabalho");
});

test('enviar manda o ramo pelo nome; publicar sem "origin" usa o servidor escolhido, só se ele existe', SEM_GIT, async (t) => {
  const c = montar(t);
  c.git(c.pasta, 'remote', 'rename', 'origin', 'servidor');
  const backup = path.join(c.base, 'backup.git');
  c.git(c.base, 'init', '-q', '--bare', '-b', 'main', backup);
  c.git(c.pasta, 'remote', 'add', 'backup', backup);
  let e = repo(dados(await c.s.estado(1)));
  assert.deepEqual(e.remotos, ['backup', 'servidor']);
  dados(await c.s.criarRamo(1, 'novo'));
  for (const remoto of ['origin', '-x', '', 'nao-existe']) assert.equal((await c.s.publicar(1, remoto)).ok, false, remoto);
  e = repo(dados(await c.s.publicar(1, 'backup')).estado);
  assert.equal(e.servidor, 'backup/novo');
  assert.ok(c.git(backup, 'branch', '--list', 'novo').includes('novo'));
  assert.equal(c.git(c.servidor, 'branch', '--list', 'novo'), '', 'só no escolhido');
  // Enviar: o ramo daqui, pelo nome (não o HEAD).
  c.escrever(c.pasta, 'src/a.ts', 'enviar\n');
  c.git(c.pasta, 'commit', '-qam', 'Para enviar');
  dados(await c.s.enviar(1));
  assert.equal(c.git(backup, 'log', '-1', '--format=%s', 'novo').trim(), 'Para enviar');
});

test('GIT_DIR e companhia no ambiente da pessoa não levam o app a outro repositório', SEM_GIT, async (t) => {
  const c = montar(t);
  const outro = c.clonar('outro');
  c.escrever(outro, 'leia-me.txt', 'do outro\n');
  c.escrever(c.pasta, 'src/a.ts', 'mudou\n');
  const rodar = criarRodarGit(GIT!, { ...c.env, GIT_DIR: path.join(outro, '.git'), GIT_WORK_TREE: outro, GIT_INDEX_FILE: path.join(outro, '.git', 'index') });
  const s = criarServicoGit({ rodar: () => rodar, pastaDoProjeto: () => c.pasta });
  assert.deepEqual(repo(dados(await s.estado(1))).mudancas, [{ caminho: 'src/a.ts', marca: 'M' }]);
});

test('nomes que começam com "-": a mensagem vai como está e o arquivo vai no commit', SEM_GIT, async (t) => {
  const c = montar(t);
  c.escrever(c.pasta, '-rf.txt', 'x\n');
  c.escrever(c.pasta, '--amend', 'y\n');
  dados(await c.s.commit(1, '--amend\n-n', ['-rf.txt', '--amend']));
  assert.equal(c.git(c.pasta, 'log', '-1', '--format=%B'), '--amend\n-n\n\n');
  assert.deepEqual(c.git(c.pasta, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort(), ['--amend', '-rf.txt']);
  assert.equal(c.git(c.pasta, 'rev-list', '--count', 'HEAD').trim(), '2', 'um commit novo, sem emendar o anterior');
});

test('repositório sem nenhum commit: o estado e o primeiro commit', SEM_GIT, async (t) => {
  const c = montar(t);
  const novo = path.join(c.base, 'vazio');
  mkdirSync(novo);
  c.git(novo, 'init', '-q', '-b', 'main');
  c.escrever(novo, 'a.txt', 'a\n');
  c.pastas.set(5, novo);
  const e = repo(dados(await c.s.estado(5)));
  assert.deepEqual([e.ramo, e.servidor, e.temRemoto, e.mudancas], ['main', null, false, [{ caminho: 'a.txt', marca: 'A' }]]);
  dados(await c.s.commit(5, 'Primeiro de todos', ['a.txt']));
  assert.equal(c.git(novo, 'log', '-1', '--format=%s').trim(), 'Primeiro de todos');
});

test('pedido para a IA resolver: lista os de texto, diz o tipo dos outros e proíbe o que desfaz ou escolhe um lado', () => {
  const p = montarPedidoDeResolucao('feature/desconto', 'main', [
    { caminho: 'src/a.ts', pronto: false },
    { caminho: 'img.bin', pronto: false, tipo: 'binario' },
    { caminho: 'src/b.ts', pronto: false, tipo: 'apagado', apagou: 'seu' },
    { caminho: 'mod', pronto: false, tipo: 'submodulo' },
    { caminho: 'src/c.ts', pronto: true },
  ]);
  assert.match(p, /Arquivos com conflito: src\/a\.ts\./);
  assert.match(p, /img\.bin \(binário\)/);
  assert.match(p, /src\/b\.ts \(apagado de um lado\)/);
  assert.match(p, /mod \(submódulo\)/);
  for (const proibido of ['Não faça commit', 'merge --abort', 'git reset', 'checkout --ours ou --theirs', 'git stash']) assert.ok(p.includes(proibido), proibido);
  assert.doesNotMatch(p, /src\/c\.ts/, 'o pronto não vai');
  assert.doesNotMatch(p, /["%!\r\n]/, 'vai como argumento de um .cmd');
});

const RECUSA_NAO_CONFERIDO = 'Não deu para conferir os nomes dos arquivos deste repositório; faça este commit pelo terminal.';
/** O git de verdade, menos o ls-tree: ele falha (clone parcial, tempo esgotado), e o resto segue normal. */
function semArvore(r: { rodar: RodarGit }): Partial<DepsServicoGit> & { falhas: { n: number } } {
  const falhas = { n: 0 };
  return {
    falhas,
    rodar: () => async (args: readonly string[], pasta: string, o?: Parameters<RodarGit>[2]) => {
      if (args.includes('ls-tree') && falhas.n >= 0) { falhas.n++; return { ok: false, codigo: 128, saida: '', erro: 'fatal: unable to read tree', demorou: false }; }
      return r.rodar(args, pasta, o);
    },
  };
}

test('ls-tree falha: o painel ainda mostra o estado, com os nomes "não conferidos", e o commit pelo painel é recusado', SEM_GIT, async (t) => {
  const r = montarRepos(t);
  const pastas = new Map<number, string>([[1, r.pasta]]);
  const extra = semArvore(r);
  const s = criarServicoGit({ rodar: extra.rodar!, pastaDoProjeto: (id) => pastas.get(id) ?? null });
  r.escrever(r.pasta, 'src/b.ts', 'b mudou\n');
  const antes = r.git(r.pasta, 'rev-parse', 'HEAD').trim();
  const e = repo(dados(await s.estado(1)));
  assert.deepEqual(e.mudancas, [{ caminho: 'src/b.ts', marca: 'M' }]);
  assert.equal(e.ramo, 'main');
  assert.equal(e.recusados, 0);
  assert.equal(e.nomesNaoConferidos, true);
  assert.deepEqual(await s.commit(1, 'Só o b', ['src/b.ts']), { ok: false, erro: RECUSA_NAO_CONFERIDO });
  assert.equal(r.git(r.pasta, 'rev-parse', 'HEAD').trim(), antes, 'nenhum commit novo');
  // desconhecido não é "sem nomes inválidos": a falha não fica guardada, e quando o git volta a conferir o commit vai
  extra.falhas.n = -1;
  const e2 = repo(dados(await s.estado(1)));
  assert.equal(e2.nomesNaoConferidos, undefined);
  dados(await s.commit(1, 'Só o b', ['src/b.ts']));
  assert.equal(r.git(r.pasta, 'log', '-1', '--format=%s').trim(), 'Só o b');
});

test('ls-tree falha e há nome inválido no índice: a recusa dos nomes conhecidos vale; o estado conta os dois', SEM_GIT, async (t) => {
  const r = montarRepos(t);
  const pastas = new Map<number, string>([[1, r.pasta]]);
  const extra = semArvore(r);
  const s = criarServicoGit({ rodar: extra.rodar!, pastaDoProjeto: (id) => pastas.get(id) ?? null });
  r.git(r.pasta, ...SEM_PROTECAO, 'update-index', '--add', '--cacheinfo', `100644,${r.git(r.pasta, 'rev-parse', 'HEAD:leia-me.txt').trim()},aux.txt`);
  r.escrever(r.pasta, 'src/b.ts', 'b mudou\n');
  const e = repo(dados(await s.estado(1)));
  assert.equal(e.nomesNaoConferidos, true);
  assert.equal((await s.commit(1, 'Só o b', ['src/b.ts'])).ok, false);
});
