// scripts/publicar.ps1, sempre com -Simular: repositórios git temporários (origin/main falso, feito com update-ref) e
// pacotes falsos. Nenhum teste usa rede nem credencial: o ambiente vai sem GH_TOKEN/GITHUB_TOKEN, e o -Simular sai antes
// de qualquer chamada ao GitHub. A parte com rede só é conferida no texto (último teste).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = path.join(RAIZ, 'scripts', 'publicar.ps1');
const pacoteReal = JSON.parse(readFileSync(path.join(RAIZ, 'package.json'), 'utf8')) as {
  build: unknown; scripts: Record<string, string>;
};
const temp = mkdtempSync(path.join(tmpdir(), 'publicar '));
after(() => { rmSync(temp, { recursive: true, force: true }); });

// git isolado da configuração de quem roda (hooks, assinatura, autocrlf), e nenhuma credencial no ambiente. Os commits
// têm data fixa (1º/1/2026): o pacote, escrito agora, é sempre mais novo que eles, menos onde o teste muda isso. O npm
// do teste do npm run publicar não procura versão nova nem fala com o registro.
const configGit = path.join(temp, 'gitconfig');
writeFileSync(configGit, '[user]\n\tname = Teste\n\temail = teste@exemplo.invalid\n[core]\n\tautocrlf = false\n');
const DATA_COMMITS = '2026-01-01T00:00:00Z';
const env: NodeJS.ProcessEnv = {
  ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: configGit, GIT_AUTHOR_DATE: DATA_COMMITS, GIT_COMMITTER_DATE: DATA_COMMITS,
  npm_config_update_notifier: 'false', npm_config_offline: 'true',
};
for (const k of Object.keys(env)) if (/^(gh|github)_token$/i.test(k)) delete env[k];

const git = (dir: string, ...args: string[]): string => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' }).trim();
/** O mesmo, com outra data no commit. */
const gitEm = (data: string, dir: string, ...args: string[]): string =>
  execFileSync('git', ['-C', dir, ...args], { env: { ...env, GIT_AUTHOR_DATE: data, GIT_COMMITTER_DATE: data }, encoding: 'utf8' }).trim();
const LEMBRETE = 'Fez o ensaio da atualização (README)? Publicar envia a versão para todos em até 4 horas.';
const sha512 = (b: Buffer): string => createHash('sha512').update(b).digest('base64');
const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const latestYml = (versao: string, nome: string, b: Buffer, o: { sha?: string; tamanho?: number | null; url?: string } = {}): string => {
  const sha = o.sha ?? sha512(b);
  const tamanho = o.tamanho === null ? '' : `    size: ${o.tamanho ?? b.length}\n`;
  return `version: ${versao}\nfiles:\n  - url: ${o.url ?? nome}\n    sha512: ${sha}\n${tamanho}path: ${nome}\nsha512: ${sha}\nreleaseDate: '2026-12-11T15:36:10.359Z'\n`;
};

interface Cenario { repo: string; pacote: string; inst: string; arquivos: string[]; conteudo: Map<string, Buffer> }
let n = 0;
/** Repositório commitado, com origin/main no HEAD, e o pacote da versão: tudo certo para publicar. */
function cenario(o: { versao?: string; comoNpm?: boolean } = {}): Cenario {
  const versao = o.versao ?? '0.2.0';
  const dir = path.join(temp, `c${++n}`);
  const repo = path.join(dir, 'repositório');
  const pacote = o.comoNpm ? path.join(repo, 'pacote') : path.join(dir, 'pacote');
  mkdirSync(path.join(repo, 'notas-da-versao'), { recursive: true });
  mkdirSync(pacote, { recursive: true });
  const pkg = { name: 'terminal-ia', version: versao, ...(o.comoNpm ? { scripts: { publicar: pacoteReal.scripts.publicar } } : {}), build: pacoteReal.build };
  writeFileSync(path.join(repo, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  if (o.comoNpm) { mkdirSync(path.join(repo, 'scripts')); copyFileSync(SCRIPT, path.join(repo, 'scripts', 'publicar.ps1')); }
  mkdirSync(path.join(repo, 'src'));
  writeFileSync(path.join(repo, 'src', 'main.ts'), 'export {};\n');
  writeFileSync(path.join(repo, 'notas-da-versao', `${versao}.md`), '## Novidades\n- Tela nova, com acentuação.\n');
  writeFileSync(path.join(repo, '.gitignore'), 'pacote/\n');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', `versão ${versao}`);
  git(repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const inst = `TerminalIA-${versao}-x64.exe`;
  const conteudo = new Map<string, Buffer>([
    [inst, Buffer.from(`instalador ${n} `.repeat(1000))],
    [`TerminalIA-${versao}-portable.exe`, Buffer.from(`portátil ${n}`)],
    [`${inst}.blockmap`, Buffer.from(`blockmap ${n}`)],
  ]);
  conteudo.set('latest.yml', Buffer.from(latestYml(versao, inst, conteudo.get(inst)!)));
  for (const [nome, b] of conteudo) writeFileSync(path.join(pacote, nome), b);
  return { repo, pacote, inst, arquivos: [...conteudo.keys()], conteudo };
}

interface Saida { codigo: number | null; saida: string; erro: string }
/**
 * Roda o script com -Simular via -Command, com o console em UTF-8 (num console escondido: o do teste fica como está),
 * para ler os acentos. Caminhos vão por variável de ambiente, sem aspas para escapar.
 */
/**
 * Com `digitar` (texto, ou null para nada na entrada), a variável que só os testes definem faz o -Simular pedir a
 * confirmação que a publicação de verdade pede, e o texto vai pela entrada padrão.
 */
function publicar(c: Cenario, o: { digitar?: string | null } = {}): Saida {
  const confirmar = o.digitar !== undefined;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
    '[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; '
    + '& $env:PUBLICAR_SCRIPT -Simular -Raiz $env:PUBLICAR_RAIZ -Pacote $env:PUBLICAR_PACOTE; exit $LASTEXITCODE'], {
    env: { ...env, PUBLICAR_SCRIPT: SCRIPT, PUBLICAR_RAIZ: c.repo, PUBLICAR_PACOTE: c.pacote, ...(confirmar ? { TERMINAL_IA_TESTE_CONFIRMAR: '1' } : {}) },
    encoding: 'utf8', windowsHide: true, timeout: 30_000,
    ...(typeof o.digitar === 'string' ? { input: `${o.digitar}\r\n` } : { stdio: ['ignore', 'pipe', 'pipe'] as const }),
  });
  return { codigo: r.status, saida: r.stdout, erro: r.stderr };
}
/** Recusa antes do plano: só o lembrete saiu. */
function recusa(r: Saida, motivo: string): void {
  assert.equal(r.codigo, 1, `${r.saida}\n${r.erro}`);
  assert.equal(r.erro.trim(), `Não publicado: ${motivo}`);
  assert.equal(r.saida.trim(), LEMBRETE, 'nada do plano aparece');
}

test('tudo certo: mostra o plano (versão, tag, commit, repositório, os 4 arquivos com tamanho e sha256) e não envia nada', () => {
  const c = cenario();
  const r = publicar(c);
  assert.equal(r.codigo, 0, r.erro);
  assert.equal(r.erro, '');
  const commit = git(c.repo, 'rev-parse', 'HEAD').slice(0, 7);
  const linhas = r.saida.trim().split(/\r?\n/);
  assert.equal(linhas[0], LEMBRETE, 'o lembrete do ensaio vem primeiro');
  assert.equal(linhas[1], `Terminal IA 0.2.0 (tag v0.2.0) no commit ${commit}, para github.com/matxxs/terminal-ia`);
  assert.deepEqual(c.arquivos, ['TerminalIA-0.2.0-x64.exe', 'TerminalIA-0.2.0-portable.exe', 'TerminalIA-0.2.0-x64.exe.blockmap', 'latest.yml']);
  c.arquivos.forEach((nome, i) => {
    const b = c.conteudo.get(nome)!;
    assert.equal(linhas[i + 2], `  ${nome}  ${b.length} bytes  sha256 ${sha256(b)}`);
  });
  assert.equal(linhas[6], 'Notas: notas-da-versao\\0.2.0.md (2 linhas)');
  assert.equal(linhas.at(-1), 'Simulação: as conferências locais passaram. Nada foi enviado.');
  assert.doesNotMatch(r.saida, /digite a versão/, 'no -Simular, só o lembrete: não pede a versão');
});

test('publicar de verdade pede a versão digitada; errada ou nada digitado recusa antes da rede (simulado pela variável dos testes)', () => {
  const c = cenario();
  const pergunta = 'Para publicar, digite a versão (0.2.0): ';
  const certo = publicar(c, { digitar: '0.2.0' });
  assert.equal(certo.codigo, 0, certo.erro);
  assert.ok(certo.saida.includes(pergunta), certo.saida);
  assert.match(certo.saida, /Nada foi enviado\.\r?\n$/);
  for (const [digitar, motivo] of [['0.2.1', 'a versão digitada (0.2.1) não é a 0.2.0.'], ['', 'a versão não foi digitada.'],
    [null, 'a versão não foi digitada.'], ['sim', 'a versão digitada (sim) não é a 0.2.0.']] as const) {
    const r = publicar(c, { digitar });
    assert.equal(r.codigo, 1, `${String(digitar)}: ${r.saida}\n${r.erro}`);
    assert.equal(r.erro.trim(), `Não publicado: ${motivo}`, String(digitar));
    assert.ok(r.saida.startsWith(LEMBRETE) && r.saida.includes(pergunta), r.saida);
    assert.doesNotMatch(r.saida, /Simulação/);
  }
});

test('pacote mais antigo que o código recusa; commit só das notas depois do npm run dist passa', () => {
  const c = cenario();
  const inst = path.join(c.pacote, c.inst);
  const quando = (iso: string): void => { const d = new Date(iso); utimesSync(inst, d, d); };
  const velho = 'O pacote é mais antigo que o código. Rode npm run dist de novo.';
  quando('2025-12-31T23:59:00Z'); // o código é de 1º/1/2026
  recusa(publicar(c), velho);
  quando('2026-01-01T12:00:00Z');
  assert.equal(publicar(c).codigo, 0, 'gerado depois do último commit');
  const enviar = (msg: string): void => {
    gitEm('2026-01-02T00:00:00Z', c.repo, 'commit', '-q', '-am', msg);
    git(c.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  };
  writeFileSync(path.join(c.repo, 'notas-da-versao', '0.2.0.md'), '## Novidades\n- Notas escritas depois do dist.\n');
  enviar('notas');
  assert.equal(publicar(c).codigo, 0, 'as notas não entram no pacote');
  writeFileSync(path.join(c.repo, 'src', 'main.ts'), 'export const mudou = 1;\n');
  enviar('código depois do dist');
  recusa(publicar(c), velho);
});

test('npm run publicar -- -Simular, sem -Raiz nem -Pacote: acha o repositório pelo lugar do script e usa pacote/', () => {
  // O script copiado para scripts/ do repositório temporário, como no de verdade (-File, Windows PowerShell).
  const c = cenario({ comoNpm: true });
  const npm = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const r = spawnSync(process.execPath, [npm, 'run', 'publicar', '--', '-Simular'], {
    cwd: c.repo, env, encoding: 'utf8', windowsHide: true, timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /powershell -NoProfile -ExecutionPolicy Bypass -File scripts\/publicar\.ps1 -Simular/);
  const commit = git(c.repo, 'rev-parse', 'HEAD').slice(0, 7);
  assert.match(r.stdout, new RegExp(`Terminal IA 0\\.2\\.0 \\(tag v0\\.2\\.0\\) no commit ${commit}, para github\\.com/matxxs/terminal-ia`));
  const inst = c.conteudo.get(c.inst)!;
  assert.match(r.stdout, new RegExp(`  TerminalIA-0\\.2\\.0-x64\\.exe  ${inst.length} bytes  sha256 ${sha256(inst)}`));
  assert.match(r.stdout, /Nada foi enviado\./);
});

test('falta um dos 4 arquivos no pacote', () => {
  const c = cenario();
  for (const nome of c.arquivos) {
    unlinkSync(path.join(c.pacote, nome));
    recusa(publicar(c), `falta ${nome} em ${c.pacote}. Rode npm run dist.`);
    writeFileSync(path.join(c.pacote, nome), c.conteudo.get(nome)!);
  }
  assert.equal(publicar(c).codigo, 0);
});

test('latest.yml de outra versão (como o da 0.1.9 que subiu na 0.1.8)', () => {
  const c = cenario();
  writeFileSync(path.join(c.pacote, 'latest.yml'), latestYml('0.1.9', c.inst, c.conteudo.get(c.inst)!));
  recusa(publicar(c), 'o latest.yml é da versão 0.1.9, não da 0.2.0. Rode npm run dist de novo.');
});

test('latest.yml que não bate com o instalador: sha512, nome ou tamanho', () => {
  const c = cenario();
  const b = c.conteudo.get(c.inst)!;
  appendFileSync(path.join(c.pacote, c.inst), 'x'); // instalador gerado de novo depois do latest.yml
  recusa(publicar(c), `o sha512 do latest.yml não é o do ${c.inst}. Rode npm run dist de novo.`);
  writeFileSync(path.join(c.pacote, c.inst), b);
  writeFileSync(path.join(c.pacote, 'latest.yml'), latestYml('0.2.0', 'TerminalIA-0.2.0-ia32.exe', b));
  recusa(publicar(c), `o latest.yml aponta para TerminalIA-0.2.0-ia32.exe, não para ${c.inst}.`);
  writeFileSync(path.join(c.pacote, 'latest.yml'), latestYml('0.2.0', c.inst, b, { tamanho: b.length + 1 }));
  recusa(publicar(c), `o tamanho no latest.yml não é o do ${c.inst}.`);
  writeFileSync(path.join(c.pacote, 'latest.yml'), latestYml('0.2.0', c.inst, b, { sha: sha512(Buffer.from('outro')) }));
  recusa(publicar(c), `o sha512 do latest.yml não é o do ${c.inst}. Rode npm run dist de novo.`);
  // files[].url é o que o electron-updater baixa: tem de ser o instalador, como o path.
  writeFileSync(path.join(c.pacote, 'latest.yml'), latestYml('0.2.0', c.inst, b, { url: 'TerminalIA-0.1.9-x64.exe' }));
  recusa(publicar(c), `o latest.yml aponta para TerminalIA-0.1.9-x64.exe, não para ${c.inst}.`);
  writeFileSync(path.join(c.pacote, 'latest.yml'), latestYml('0.2.0', c.inst, b, { tamanho: null }));
  recusa(publicar(c), 'o latest.yml não diz o tamanho do instalador. Rode npm run dist de novo.');
});

test('mudança não commitada: qualquer arquivo acompanhado, ou novo no que entra no pacote; os arquivos da pessoa fora disso não atrapalham', () => {
  const c = cenario();
  // Como no checkout de verdade: pastas e arquivos que são da pessoa, fora do git e fora do pacote.
  for (const p of ['.claude/settings.local.json', 'dist-0.1/publish-0.1.8.ps1', 'aprendizado/diario/x.md', 'mapa/a.json', '.assets/a.png']) {
    mkdirSync(path.join(c.repo, path.dirname(p)), { recursive: true });
    writeFileSync(path.join(c.repo, p), 'x');
  }
  writeFileSync(path.join(c.repo, 'CLAUDE.md'), '# x\n');
  assert.equal(publicar(c).codigo, 0, 'arquivos da pessoa fora do pacote passam');

  const novo = (p: string, motivo: string): void => {
    mkdirSync(path.join(c.repo, path.dirname(p)), { recursive: true });
    writeFileSync(path.join(c.repo, p), 'x');
    recusa(publicar(c), `há mudanças não commitadas (git status): ${motivo}.`);
    rmSync(path.join(c.repo, p.split('/')[0]!), { recursive: true, force: true });
    git(c.repo, 'checkout', '--', '.');
  };
  novo('src/x.ts', '?? src/x.ts');
  novo('src/novo/y.ts', '?? src/novo/');
  novo('assets/z.png', '?? assets/');
  novo('build/a.nsh', '?? build/');
  novo('scripts/b.mjs', '?? scripts/');
  novo('tsconfig.json', '?? tsconfig.json');
  novo('electron-builder.yml', '?? electron-builder.yml');
  writeFileSync(path.join(c.repo, 'notas-da-versao', '0.2.1.md'), 'x');
  recusa(publicar(c), 'há mudanças não commitadas (git status): ?? notas-da-versao/0.2.1.md.');
  rmSync(path.join(c.repo, 'notas-da-versao', '0.2.1.md'));

  appendFileSync(path.join(c.repo, 'notas-da-versao', '0.2.0.md'), '- Mais uma.\n');
  recusa(publicar(c), 'há mudanças não commitadas (git status): M notas-da-versao/0.2.0.md.');
  git(c.repo, 'add', '-A', 'notas-da-versao');
  recusa(publicar(c), 'há mudanças não commitadas (git status): M  notas-da-versao/0.2.0.md.');
  git(c.repo, 'reset', '-q', '--hard');
  writeFileSync(path.join(c.repo, '.gitignore'), 'pacote/\nmudou/\n');
  recusa(publicar(c), 'há mudanças não commitadas (git status): M .gitignore.');
  git(c.repo, 'checkout', '--', '.');
  assert.equal(publicar(c).codigo, 0);
});

test('HEAD fora do main do GitHub: commit ainda não enviado, ou sem origin/main', () => {
  const c = cenario();
  writeFileSync(path.join(c.repo, 'novo.txt'), 'x');
  git(c.repo, 'add', '-A');
  git(c.repo, 'commit', '-q', '-m', 'ainda não enviado');
  recusa(publicar(c), 'Envie o main para o GitHub antes de publicar.');
  git(c.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(publicar(c).codigo, 0, 'enviado, passa');
  git(c.repo, 'update-ref', '-d', 'refs/remotes/origin/main');
  recusa(publicar(c), 'Envie o main para o GitHub antes de publicar.');
});

test('a tag da versão: no HEAD ou só com as notas depois dela (o fluxo do README) passa; com código depois, ou fora do HEAD, recusa', () => {
  const c = cenario();
  const enviar = (msg: string): string => {
    git(c.repo, 'add', '-A');
    git(c.repo, 'commit', '-q', '-m', msg);
    git(c.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    return git(c.repo, 'rev-parse', 'HEAD');
  };
  const mover = 'Mova a tag para o HEAD: git tag -f -a v0.2.0 -m v0.2.0 (e envie a tag de novo).';
  // npm version: commit e tag da versão; depois, o commit das notas.
  const daVersao = git(c.repo, 'rev-parse', 'HEAD');
  git(c.repo, 'tag', '-a', 'v0.2.0', '-m', 'v0.2.0');
  writeFileSync(path.join(c.repo, 'notas-da-versao', '0.2.0.md'), '## Novidades\n- Escritas depois da tag.\n');
  enviar('notas');
  assert.equal(publicar(c).codigo, 0, 'só as notas mudaram depois da tag');
  writeFileSync(path.join(c.repo, 'novo.txt'), 'x');
  enviar('correção depois da tag');
  recusa(publicar(c), `depois da tag v0.2.0 (${daVersao.slice(0, 7)}) mudou mais que as notas: novo.txt. ${mover}`);
  git(c.repo, 'tag', '-f', '-a', 'v0.2.0', '-m', 'v0.2.0');
  assert.equal(publicar(c).codigo, 0, 'tag no HEAD');
  // Tag num commit que não está no HEAD (outro ramo).
  git(c.repo, 'checkout', '-q', '-b', 'outro', daVersao);
  writeFileSync(path.join(c.repo, 'outro.txt'), 'x');
  git(c.repo, 'add', '-A');
  git(c.repo, 'commit', '-q', '-m', 'outro ramo');
  const fora = git(c.repo, 'rev-parse', 'HEAD');
  git(c.repo, 'tag', '-f', '-a', 'v0.2.0', '-m', 'v0.2.0');
  git(c.repo, 'checkout', '-q', 'main');
  recusa(publicar(c), `a tag v0.2.0 está num commit (${fora.slice(0, 7)}) fora do HEAD. ${mover}`);
});

test('notas da versão: obrigatórias e não vazias', () => {
  const c = cenario();
  const notas = path.join(c.repo, 'notas-da-versao', '0.2.0.md');
  writeFileSync(notas, ' \n\n');
  git(c.repo, 'commit', '-q', '-am', 'notas vazias');
  git(c.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  recusa(publicar(c), 'as notas da versão (notas-da-versao\\0.2.0.md) estão vazias.');
  git(c.repo, 'rm', '-q', notas);
  git(c.repo, 'commit', '-q', '-m', 'sem notas');
  git(c.repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  recusa(publicar(c), 'faltam as notas da versão: escreva notas-da-versao\\0.2.0.md.');
});

test('versão e nomes saem do package.json: outra versão, outros arquivos; versão fora do padrão recusa', () => {
  const c = cenario({ versao: '0.2.1' });
  const r = publicar(c);
  assert.equal(r.codigo, 0, r.erro);
  assert.match(r.saida, /^Fez o ensaio[^\n]*\n\s*Terminal IA 0\.2\.1 \(tag v0\.2\.1\)/);
  for (const nome of ['TerminalIA-0.2.1-x64.exe', 'TerminalIA-0.2.1-portable.exe', 'TerminalIA-0.2.1-x64.exe.blockmap']) {
    assert.match(r.saida, new RegExp(`  ${nome.replace(/\./g, '\\.')}  `));
  }
  const pkg = path.join(c.repo, 'package.json');
  writeFileSync(pkg, readFileSync(pkg, 'utf8').replace('"version": "0.2.1"', '"version": "0.2.1-beta"'));
  git(c.repo, 'commit', '-q', '-am', 'beta');
  recusa(publicar(c), 'a versão do package.json (0.2.1-beta) não é do tipo 1.2.3.');
});

test('a parte com rede, no texto: credencial só depois do -Simular e nunca mostrada; o fluxo do 0.1, com o repositório do package.json', () => {
  const bruto = readFileSync(SCRIPT);
  assert.deepEqual([...bruto.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 com BOM: o Windows PowerShell lê os acentos');
  // Sem os comentários (o cabeçalho cita o publish-0.1.8.ps1).
  const s = bruto.toString('utf8').replace(/^﻿/, '').replace(/<#[\s\S]*?#>/, '')
    .split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.equal(pacoteReal.scripts.publicar, 'powershell -NoProfile -ExecutionPolicy Bypass -File scripts/publicar.ps1');
  assert.match(s, /if \(-not \$Raiz\) \{ \$Raiz = Split-Path -Parent \$PSScriptRoot \}/); // fora do param()
  assert.doesNotMatch(s, /function git\b/i); // "& git" chamaria a função
  assert.doesNotMatch(s, /function \w+[^\n]*\n?[^\n]*& \$?git\b(?!\.exe)/i);
  const simular = s.indexOf('if ($Simular) {');
  assert.ok(simular > 0);
  // A credencial: lida uma vez, depois do -Simular, e usada só no cabeçalho.
  const usos = [...s.matchAll(/\$env:(GH_TOKEN|GITHUB_TOKEN)/g)];
  assert.equal(usos.length, 3);
  for (const u of usos) assert.ok(u.index! > simular);
  assert.deepEqual([...s.matchAll(/\$credencial\b/g)].length, 3); // atribuição, conferência e cabeçalho
  assert.match(s, /\$cabecalhos = @\{ Authorization = "Bearer \$credencial"; 'User-Agent' = 'TerminalIA-release'; Accept = 'application\/vnd\.github\+json' \}/);
  assert.doesNotMatch(s, /Write-(Output|Host|Verbose|Debug)[^\n]*\$(credencial|cabecalhos)/);
  assert.doesNotMatch(s, /Start-Transcript|Set-Content|Out-File/);
  // Sem nada fixo: repositório e tag vêm do package.json.
  assert.doesNotMatch(s, /matxxs|terminal-ia['"/]|0\.1\.|0\.2\./);
  assert.match(s, /\$api = "https:\/\/api\.github\.com\/repos\/\$repositorio"/);
  // A ordem: confirmação digitada, fim do -Simular, e só então o GitHub, no fluxo do publish-0.1.8.ps1 com as conferências
  // novas (versão mais nova antes do rascunho e de novo antes do make_latest; tag do GitHub no commit publicado).
  const um = (trecho: string): number => {
    const i = s.indexOf(trecho);
    assert.ok(i >= 0, trecho);
    assert.equal(s.indexOf(trecho, i + 1), -1, `uma vez só: ${trecho}`);
    return i;
  };
  const ordem = [
    'Recusar "a versão digitada', 'if ($Simular) {', 'Recusar "a tag $tag já tem release publicada', 'ConferirMaisNova $situacao',
    'GitHub Get "$api/git/ref/tags/$tag"', 'target_commitish = $alvo; name = "Terminal IA $versao"; body = $notas; draft = $true',
    'EnviarArquivo $nome', 'ConferirMaisNova $rascunho', `GitHub Patch "$api/releases/$($release.id)" '{"draft":false,"make_latest":"true"}'`,
    'if ($ultima.tag_name -ne $tag -or $ultima.draft)',
  ].map(um);
  assert.deepEqual(ordem, [...ordem].sort((a, b) => a - b), 'na ordem');
  // Toda chamada de rede vem depois do -Simular e da confirmação: só pela função GitHub, que é definida depois dele.
  for (const m of s.matchAll(/Invoke-RestMethod|Invoke-WebRequest|Net\.WebClient|curl|GitHub (Get|Post|Patch|Delete)\b/g)) {
    assert.ok(m.index! > simular, m[0]);
  }
  assert.equal([...s.matchAll(/Invoke-RestMethod/g)].length, 1);
  // Versão mais nova que a publicada (404: nenhuma ainda); tag anotada do GitHub lida até o commit.
  assert.match(s, /catch \{ if \(NaoExiste \$_\) \{ return \}; Recusar/);
  assert.match(s, /if \(\[version\]\$versao -le \[version\]\$publicada\) \{ Recusar "a versão \$versao não é mais nova que a publicada/);
  assert.match(s, /if \(\$ref\.object\.type -eq 'tag'\) \{ \$doGitHub = \[string\]\(GitHub Get "\$api\/git\/tags\/\$doGitHub"\)\.object\.sha \}/);
  assert.match(s, /if \(\$doGitHub -ne \$alvo\) \{ Recusar "a tag \$tag no GitHub está no commit/);
  // Envio: o que está no rascunho igual fica; diferente ou pela metade é apagado e enviado de novo; duas tentativas.
  assert.match(s, /\$esperado = "sha256:\$\(\$sha256\[\$nome\]\)"/);
  assert.match(s, /"https:\/\/uploads\.github\.com\/repos\/\$repositorio\/releases\/\$\(\$release\.id\)\/assets\?name=\$\(\[uri\]::EscapeDataString\(\$nome\)\)"/);
  assert.match(s, /if \(\$asset -and \$asset\.state -eq 'uploaded' -and \$asset\.size -eq \$arquivo\.Length -and \$asset\.digest -eq \$esperado\) \{ return \}/);
  assert.match(s, /if \(\$asset\) \{ GitHub Delete "\$api\/releases\/assets\/\$\(\$asset\.id\)" \| Out-Null \}/);
  assert.match(s, /for \(\$tentativa = 1; \$tentativa -le 2; \$tentativa\+\+\)/);
  assert.match(s, /\$rascunho Se o erro voltar, apague o arquivo \$nome do rascunho da release \$tag no GitHub/);
  // O que acontece com a release quando a rede falha no meio, em português.
  assert.match(s, /\$rascunho = 'A versão ficou como rascunho no GitHub, invisível para os apps\. Rode npm run publicar de novo para continuar\.'/);
  assert.match(s, /catch \{ Recusar "não foi possível publicar a release \(\$\(\$_\.Exception\.Message\)\)\. \$rascunho" \}/);
  assert.match(s, /catch \{ Recusar "não foi possível criar a release \(\$\(\$_\.Exception\.Message\)\)\. \$nada" \}/);
});
