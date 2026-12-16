// "Puxar" em duas partes (baixar, que dá para cancelar, e juntar, que não dá) tem de deixar tudo como o `git pull` inteiro, que era
// como o app puxava até a 0.2.4. Cada caso roda dos dois jeitos, a partir da mesma cópia, no mesmo caminho e com as mesmas datas:
// resposta da tela, commits (os mesmos hashes), arquivos, índice, ramos, histórico dos ramos (reflog), junção parada e ganchos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { GIT as COMANDOS } from '../src/main/git/comandos.ts';
import { resumirErro } from '../src/main/git/erros.ts';
import { TEMPO_ESCRITA_MS, criarRodarGit, type RodarGit } from '../src/main/git/executor.ts';
import { criarServicoGit } from '../src/main/git/servico.ts';
import type { Resp } from '../src/shared/api.ts';
import type { EstadoRepo, Puxado } from '../src/shared/git.ts';
import { GIT, montarRepos } from './apoio/git-real.ts';

const DATA = '2026-01-02T03:04:05Z';
const FICA = { recursive: true, force: true, maxRetries: 20, retryDelay: 100 } as const;

interface Mundo {
  /** O servidor (recebe commits direto nele), a cópia da pessoa e um repositório para submódulo. */
  s: string;
  p: string;
  lib: string;
  git(cwd: string, ...args: string[]): string;
  /** git que pode falhar. */
  tenta(cwd: string, ...args: string[]): void;
  escrever(onde: string, arquivo: string, texto: string): void;
  /** Um commit no servidor; um commit da pessoa. */
  deLa(arquivo: string, texto: string): void;
  daqui(arquivo: string, texto: string): void;
  config(...args: string[]): void;
  /** Um gancho que anota o nome, os argumentos, a pasta e as variáveis do git que recebeu. */
  gancho(nome: string, fim?: string): void;
}
interface Caso {
  nome: string;
  preparar(m: Mundo): void;
  /** Os jeitos de puxar: só avançar, juntar os dois lados, ou os dois (sem mudança sem commit, que o app recusa antes). */
  jeitos?: ('avançar' | 'juntar')[];
  /** Vale o git pull inteiro: não dá para cancelar. */
  inteiro?: boolean;
  /** A pasta do projeto dentro do repositório. */
  dentro?: string;
  /** Comandos na cópia da pessoa durante a busca (a primeira: os de um git pull que busca de novo já não mudam nada). */
  naBusca?: string;
  /** Logo depois da busca, outro git reescreve o FETCH_HEAD: não muda o que é junto. */
  depoisDaBusca?: (m: Mundo) => void;
  /** O app recusa com o texto dele, e não com o do git pull. */
  texto?: string;
}

const OS_DOIS = ['avançar', 'juntar'] as const;
const divergir = (m: Mundo): void => { m.deLa('b.txt', 'de lá\n'); m.daqui('a.txt', 'daqui\n'); };
const ganchos = (m: Mundo): void => { for (const g of ['post-merge', 'pre-merge-commit', 'prepare-commit-msg', 'commit-msg', 'pre-commit', 'post-commit', 'post-checkout']) m.gancho(g); };
const submodulo = (m: Mundo): void => {
  m.git(path.dirname(m.s), 'init', '-q', 'lib');
  m.escrever(m.lib, 'x.txt', '1\n');
  m.git(m.lib, 'add', '-A');
  m.git(m.lib, 'commit', '-q', '-m', 'lib um');
  m.git(m.s, 'submodule', 'add', '-q', '../lib', 'lib');
  m.git(m.s, 'commit', '-q', '-m', 'Com a lib');
  m.git(m.p, 'pull', '-q');
  m.git(m.p, 'submodule', 'update', '-q', '--init');
  m.escrever(m.lib, 'x.txt', '2\n');
  m.git(m.lib, 'commit', '-q', '-am', 'lib dois');
  m.git(path.join(m.s, 'lib'), 'pull', '-q', 'origin', 'main');
  m.git(m.s, 'commit', '-q', '-am', 'Lib nova');
};

/** `origin` é o fork da pessoa, com um commit só dele e sem o último da main, e vem primeiro no FETCH_HEAD; main segue `oficial/main`. */
const doisRemotos = (m: Mundo): void => {
  const fork = path.join(path.dirname(m.s), 'fork');
  m.git(path.dirname(m.s), 'clone', '-q', 's', 'fork');
  m.escrever(fork, 'fork.txt', 'x\n');
  m.git(fork, 'add', '-A');
  m.git(fork, 'commit', '-q', '-m', 'Só no fork');
  m.deLa('a.txt', 'dois\n');
  m.git(m.p, 'pull', '-q');
  m.git(m.p, 'remote', 'add', 'oficial', m.s);
  m.git(m.p, 'fetch', '-q', 'oficial');
  m.git(m.p, 'branch', '-q', '--set-upstream-to=oficial/main');
  m.git(m.p, 'remote', 'set-url', 'origin', fork);
  m.config('fetch.all', 'true');
};
/** main atrás do servidor, e mais dois ramos: um parado num commit antigo, outro com um commit próprio. */
const comOutrosRamos = (m: Mundo): void => {
  m.git(m.p, 'branch', '-q', '--track', 'antigo', 'origin/main');
  m.git(m.p, 'switch', '-q', '-c', 'proprio', '--track', 'origin/main');
  m.daqui('p.txt', 'próprio\n');
  m.git(m.p, 'switch', '-q', 'main');
  m.deLa('a.txt', 'dois\n');
  m.git(m.p, 'pull', '-q');
  m.deLa('b.txt', 'de lá\n');
};
const experimento = (m: Mundo): void => { m.git(m.s, 'switch', '-q', '-c', 'experimento'); m.deLa('e.txt', 'e\n'); m.git(m.s, 'switch', '-q', 'main'); };
const MUDOU = 'O ramo mudou durante a busca. Nada foi juntado: confira o ramo e puxe de novo.';

const CASOS: Caso[] = [
  { nome: 'dois remotos com fetch.all, e o do ramo não é o primeiro: avanço simples', preparar: (m) => { doisRemotos(m); m.deLa('b.txt', 'de lá\n'); } },
  { nome: 'dois remotos com fetch.all, e o do ramo não é o primeiro: os dois mudaram', preparar: (m) => { doisRemotos(m); divergir(m); } },
  { nome: 'dois remotos com fetch.all, e o do ramo não é o primeiro: já em dia', preparar: doisRemotos },
  { nome: 'outro git reescreve o FETCH_HEAD depois da busca: avanço simples', preparar: (m) => { experimento(m); m.deLa('b.txt', 'de lá\n'); }, depoisDaBusca: (m) => { m.git(m.p, 'fetch', '-q', 'origin', 'experimento'); } },
  { nome: 'outro git reescreve o FETCH_HEAD depois da busca: os dois mudaram', preparar: (m) => { experimento(m); divergir(m); }, depoisDaBusca: (m) => { m.git(m.p, 'fetch', '-q', 'origin', 'experimento'); } },
  { nome: 'trocar de ramo durante a busca, para um parado num commit antigo', preparar: comOutrosRamos, naBusca: 'git switch -q antigo', texto: MUDOU },
  { nome: 'trocar de ramo durante a busca, para um com commit próprio', preparar: comOutrosRamos, naBusca: 'git switch -q proprio', texto: MUDOU },
  { nome: 'trocar de ramo durante a busca, no caminho do git pull inteiro', preparar: (m) => { comOutrosRamos(m); m.git(m.s, 'switch', '-q', '-c', 'x'); m.git(m.s, 'branch', '-q', '-D', 'main'); }, naBusca: 'git switch -q antigo', texto: MUDOU },
  { nome: 'commit no mesmo ramo durante a busca', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); }, naBusca: 'echo meu > a.txt && git commit -q -a -m Meu', texto: MUDOU },
  { nome: 'commit com arquivo novo durante a busca', preparar: divergir, naBusca: 'echo meu > n.txt && git add n.txt && git commit -q -m Meu', texto: MUDOU },
  { nome: 'reset do último commit durante a busca', preparar: divergir, naBusca: 'git reset -q --hard HEAD~1', texto: MUDOU },
  { nome: 'commit vazio durante a busca', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); }, naBusca: 'git commit -q --allow-empty -m Vazio' },
  { nome: 'mensagem do último commit trocada durante a busca', preparar: divergir, naBusca: 'git commit -q --amend -m Outra' },
  { nome: 'num ramo que não é o principal, os dois mudaram', preparar: (m) => {
    m.git(m.s, 'switch', '-q', '-c', 'versao');
    m.git(m.p, 'fetch', '-q');
    m.git(m.p, 'switch', '-q', '-c', 'minha', '--track', 'origin/versao');
    divergir(m);
  }, jeitos: ['juntar'] },
  { nome: 'o servidor do ramo é outro ramo daqui', preparar: (m) => {
    m.git(m.p, 'switch', '-q', '-c', 'minha', '--track', 'main');
    m.daqui('a.txt', 'daqui\n');
    m.git(m.p, 'switch', '-q', 'main');
    m.daqui('b.txt', 'na main\n');
    m.git(m.p, 'switch', '-q', 'minha');
  } },
  { nome: 'merge.log, que muda a mensagem da junção', preparar: (m) => { divergir(m); m.config('merge.log', 'true'); }, jeitos: ['juntar'], inteiro: true },
  { nome: 'merge.log não muda o avanço', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); m.config('merge.log', 'true'); }, jeitos: ['avançar'] },
  { nome: 'branch.main.mergeOptions, que pode mudar a mensagem da junção', preparar: (m) => { divergir(m); m.config('branch.main.mergeOptions', '--log'); }, jeitos: ['juntar'], inteiro: true },
  { nome: 'dois ramos para juntar, depois do sim', preparar: (m) => { m.git(m.s, 'switch', '-q', '-c', 'x'); m.deLa('x.txt', 'x\n'); m.git(m.s, 'switch', '-q', 'main'); divergir(m); m.config('--add', 'branch.main.merge', 'refs/heads/x'); }, jeitos: ['juntar'], inteiro: true },
  { nome: 'já em dia', preparar: (m) => { m.daqui('a.txt', 'daqui\n'); } },
  { nome: 'avanço simples, com ganchos e o projeto numa subpasta', preparar: (m) => { m.deLa('novo/n.txt', 'n\n'); m.deLa('b.txt', 'de lá\n'); ganchos(m); }, dentro: 'src' },
  { nome: 'os dois mudaram, com ganchos e o projeto numa subpasta', preparar: (m) => { divergir(m); ganchos(m); }, dentro: 'src' },
  { nome: 'conflito', preparar: (m) => { m.deLa('a.txt', 'de lá\n'); m.daqui('a.txt', 'daqui\n'); } },
  { nome: 'mudança sem commit num arquivo que chega', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); m.escrever(m.p, 'b.txt', 'sem commit\n'); }, jeitos: ['avançar'] },
  { nome: 'mudança sem commit em outro arquivo', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); m.escrever(m.p, 'a.txt', 'sem commit\n'); m.git(m.p, 'add', 'a.txt'); }, jeitos: ['avançar'] },
  { nome: 'arquivo novo da pessoa com o nome de um que chega', preparar: (m) => { m.deLa('n.txt', 'de lá\n'); m.escrever(m.p, 'n.txt', 'meu\n'); }, jeitos: ['avançar'] },
  { nome: 'pull.rebase, branch.main.rebase e rebase.autoStash da pessoa', preparar: (m) => { divergir(m); m.config('pull.rebase', 'true'); m.config('branch.main.rebase', 'true'); m.config('rebase.autoStash', 'true'); } },
  { nome: 'pull.ff=only', preparar: (m) => { divergir(m); m.config('pull.ff', 'only'); } },
  { nome: 'pull.ff=false e merge.ff=false', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); m.config('pull.ff', 'false'); m.config('merge.ff', 'false'); } },
  { nome: 'merge.autoStash, com mudança sem commit num arquivo que chega', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); m.escrever(m.p, 'b.txt', 'sem commit\n'); m.config('merge.autoStash', 'true'); }, jeitos: ['avançar'] },
  { nome: 'pull.autoStash, que só o git pull lê', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); m.escrever(m.p, 'b.txt', 'sem commit\n'); m.config('pull.autoStash', 'true'); }, jeitos: ['avançar'], inteiro: true },
  { nome: 'gancho que recusa a junção', preparar: (m) => { divergir(m); m.gancho('pre-merge-commit', 'echo recusado >&2; exit 1'); }, jeitos: ['juntar'] },
  { nome: 'submódulo', preparar: submodulo, jeitos: ['avançar'] },
  { nome: 'submódulo com submodule.recurse', preparar: (m) => { submodulo(m); m.config('submodule.recurse', 'true'); }, jeitos: ['avançar'], inteiro: true },
  { nome: 'ramo apagado no servidor', preparar: (m) => { m.git(m.s, 'switch', '-q', '-c', 'x'); m.git(m.s, 'branch', '-q', '-D', 'main'); }, inteiro: true },
  { nome: 'servidor fora do ar', preparar: (m) => { renameSync(m.s, `${m.s}-longe`); } },
  { nome: 'ramo do servidor gravado direto no daqui', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); m.config('--replace-all', 'remote.origin.fetch', '+refs/heads/*:refs/heads/*'); }, jeitos: ['avançar'], inteiro: true },
  { nome: 'cherry-pick em andamento', preparar: (m) => { divergir(m); writeFileSync(path.join(m.p, '.git', 'CHERRY_PICK_HEAD'), m.git(m.p, 'rev-parse', 'HEAD')); } },
  { nome: 'índice com conflito de um stash pop', preparar: (m) => {
    m.deLa('b.txt', 'de lá\n');
    m.escrever(m.p, 'a.txt', 'guardado\n');
    m.git(m.p, 'stash', '-q');
    m.daqui('a.txt', 'daqui\n');
    m.tenta(m.p, 'stash', 'pop');
  }, jeitos: ['avançar'], inteiro: true },
  { nome: 'dois ramos para juntar', preparar: (m) => { m.git(m.s, 'switch', '-q', '-c', 'x'); m.deLa('x.txt', 'x\n'); m.git(m.s, 'switch', '-q', 'main'); m.deLa('b.txt', 'de lá\n'); m.config('--add', 'branch.main.merge', 'refs/heads/x'); }, jeitos: ['avançar'], inteiro: true },
  { nome: 'trava de outro git', preparar: (m) => { m.deLa('b.txt', 'de lá\n'); writeFileSync(path.join(m.p, '.git', 'index.lock'), ''); }, jeitos: ['avançar'] },
];

for (const [parte, partes] of [[0, 2], [1, 2]] as const) {
  test(`puxar em duas partes deixa tudo como o git pull inteiro (${parte + 1} de ${partes})`, { skip: GIT ? false : 'sem git no PATH', timeout: 600_000 }, async (t) => {
    const r = montarRepos(t);
    const env = { ...r.env, GIT_AUTHOR_DATE: DATA, GIT_COMMITTER_DATE: DATA, REGISTRO: path.join(r.base, 'mundo', 'ganchos.txt').replaceAll('\\', '/') };
    writeFileSync(r.env.GIT_CONFIG_GLOBAL!, `${readFileSync(r.env.GIT_CONFIG_GLOBAL!, 'utf8')}[protocol "file"]\n\tallow = always\n`);
    const mundo = path.join(r.base, 'mundo');
    const [s, p, lib] = ['s', 'p', 'lib'].map((x) => path.join(mundo, x)) as [string, string, string];
    const m: Mundo = {
      s, p, lib, git: r.git,
      tenta: (cwd, ...a) => { try { r.git(cwd, ...a); } catch { /* falhou, como se esperava */ } },
      escrever: r.escrever,
      deLa: (arquivo, texto) => { r.escrever(s, arquivo, texto); r.git(s, 'add', '-A'); r.git(s, 'commit', '-q', '-m', `De lá: ${arquivo}`); },
      daqui: (arquivo, texto) => { r.escrever(p, arquivo, texto); r.git(p, 'add', '-A'); r.git(p, 'commit', '-q', '-m', `Daqui: ${arquivo}`); },
      config: (...a) => { r.git(p, 'config', ...a); },
      gancho: (nome, fim = 'exit 0') => {
        writeFileSync(path.join(p, '.git', 'hooks', nome), `#!/bin/sh\n{ echo "${nome} [$*] $(pwd)"; env | grep '^GIT_' | grep -v '^GIT_EXEC_PATH' | sort; } >> "$REGISTRO"\n${fim}\n`, { mode: 0o755 });
      },
    };
    const base = path.join(r.base, 'base');
    mkdirSync(mundo);
    r.git(mundo, 'init', '-q', 's');
    for (const [f, texto] of [['a.txt', '1\n'], ['b.txt', '2\n'], ['src/c.txt', '3\n']] as const) r.escrever(s, f, texto);
    r.git(s, 'add', '-A');
    r.git(s, 'commit', '-q', '-m', 'Primeiro');
    r.git(mundo, 'clone', '-q', 's', 'p');
    renameSync(mundo, base);

    const usados: string[] = [];
    const doApp = criarRodarGit(GIT!, env);
    let depoisDaBusca = (): void => {};
    const rodar: RodarGit = async (args, pasta, o) => {
      // o app já leu o que chegou, e ainda não juntou
      const agora = (): void => { if (usados.at(-1) === 'fetch') { depoisDaBusca(); depoisDaBusca = () => {}; } };
      if (args[0] === 'merge') agora();
      if (['pull', 'fetch', 'merge'].includes(args[0]!)) usados.push(args[0]!);
      const x = await doApp(args, pasta, o);
      if (['log', 'fmt-merge-msg'].includes(args[0]!)) agora();
      return x;
    };
    const ler = (f: string): string | null => (existsSync(path.join(p, '.git', f)) ? readFileSync(path.join(p, '.git', f), 'utf8') : null);
    const diz = (...a: string[]): string => { try { return r.git(p, ...a); } catch { return 'falhou'; } };
    const daPasta = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((x) => {
      const f = path.join(d, x.name);
      return x.name === '.git' ? [] : x.isDirectory() ? daPasta(f) : [`${path.relative(p, f)}: ${readFileSync(f, 'utf8')}`];
    });
    const foto = () => ({
      cabeca: diz('log', '-1', '--format=%H %T %P%n%B'), ramo: diz('symbolic-ref', 'HEAD'), estado: diz('--no-optional-locks', 'status', '--porcelain=v2', '--branch'), indice: diz('ls-files', '-s'),
      ramos: diz('for-each-ref'), historico: diz('reflog', 'show', '--format=%H %gs', 'HEAD'), doServidor: diz('reflog', 'show', '--format=%H %gs', 'origin/main'), guardados: diz('stash', 'list'),
      chegou: ler('FETCH_HEAD'), juntando: ler('MERGE_HEAD'), mensagem: ler('MERGE_MSG'), antes: ler('ORIG_HEAD'), travas: readdirSync(path.join(p, '.git')).filter((f) => f.endsWith('.lock')),
      arquivos: daPasta(p), ganchos: existsSync(env.REGISTRO) ? readFileSync(env.REGISTRO, 'utf8') : '', lib: existsSync(path.join(p, 'lib', '.git')) ? r.git(path.join(p, 'lib'), 'log', '-1', '--format=%s') : '',
    });

    /** Como o app puxava até a 0.2.4: o git pull inteiro, e o que a tela recebia. */
    const inteiro = async (pasta: string, juntar: boolean, estado: () => Promise<Resp<EstadoRepo>>): Promise<Resp<Puxado>> => {
      const x = await doApp(juntar ? COMANDOS.puxarJuntando() : COMANDOS.puxar(), pasta, { tempoMs: TEMPO_ESCRITA_MS });
      const e = async (): Promise<EstadoRepo> => { const l = await estado(); assert.ok(l.ok); return l.dados; };
      if (x.ok) {
        const aviso = /Already up.to.date/i.test(x.saida) ? 'Já está em dia com o servidor.' : juntar ? 'O servidor foi juntado ao seu ramo.' : 'Puxado do servidor.';
        return { ok: true, dados: { estado: await e(), aviso, divergiu: false } };
      }
      if (!juntar && /Not possible to fast-forward|Diverging branches/i.test(x.erro)) return { ok: true, dados: { estado: await e(), aviso: null, divergiu: true } };
      if (juntar && ler('MERGE_HEAD') !== null) return { ok: true, dados: { estado: await e(), aviso: null, divergiu: false } };
      return resumirErro('puxar', x);
    };

    for (const caso of CASOS.filter((_x, i) => i % partes === parte)) {
      rmSync(mundo, FICA);
      cpSync(base, mundo, { recursive: true });
      caso.preparar(m);
      if (caso.naBusca) {
        const aqui = (x: string): string => path.join(p, '.git', x).replaceAll('\\', '/');
        writeFileSync(aqui('meio.sh'), `#!/bin/sh\n[ -f "${aqui('meio')}" ] || { : > "${aqui('meio')}"; cd "${p.replaceAll('\\', '/')}" && { ${caso.naBusca}; } >&2; }\nexec git upload-pack "$@"\n`);
        m.config('remote.origin.uploadpack', `sh "${aqui('meio.sh')}"`);
      }
      const pronto = path.join(r.base, 'pronto');
      rmSync(pronto, FICA);
      renameSync(mundo, pronto);
      for (const jeito of caso.jeitos ?? OS_DOIS) {
        await t.test(`${caso.nome} (${jeito})`, async () => {
          const lados = [];
          for (const dividido of [false, true]) {
            rmSync(mundo, FICA);
            cpSync(pronto, mundo, { recursive: true });
            usados.length = 0;
            const pasta = path.join(p, caso.dentro ?? '');
            depoisDaBusca = () => { caso.depoisDaBusca?.(m); };
            const servico = criarServicoGit({ rodar: () => rodar, pastaDoProjeto: () => pasta });
            const resposta = dividido ? await servico.puxar(1, jeito === 'juntar') : await inteiro(pasta, jeito === 'juntar', () => servico.estado(1));
            if (!dividido) caso.depoisDaBusca?.(m); // no git pull, o mesmo, depois de tudo: só o FETCH_HEAD fica igual
            if (caso.texto === undefined) lados.push({ resposta, ...foto() });
            else {
              assert.equal(resposta.ok, false, `dividido: ${dividido}`);
              if (dividido) assert.deepEqual(resposta, { ok: false, erro: caso.texto });
              lados.push(foto());
            }
          }
          assert.equal(usados.includes('pull'), caso.inteiro === true, `o app rodou: ${usados.join(', ')}`);
          assert.deepEqual(lados[1], lados[0]);
        });
      }
    }
  });
}
