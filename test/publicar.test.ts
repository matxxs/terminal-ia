// scripts/publicar.ps1, sempre com -Simular: repositórios git temporários (origin/main falso, feito com update-ref) e
// pacotes falsos. Nenhum teste usa rede nem credencial: o ambiente vai sem GH_TOKEN/GITHUB_TOKEN, e o -Simular sai antes
// de qualquer chamada ao GitHub. A parte com rede só é conferida no texto (último teste).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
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

// git isolado da configuração de quem roda (hooks, assinatura, autocrlf), e nenhuma credencial no ambiente.
const configGit = path.join(temp, 'gitconfig');
writeFileSync(configGit, '[user]\n\tname = Teste\n\temail = teste@exemplo.invalid\n[core]\n\tautocrlf = false\n');
const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: configGit };
for (const k of Object.keys(env)) if (/^(gh|github)_token$/i.test(k)) delete env[k];

const git = (dir: string, ...args: string[]): string => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8' }).trim();
const sha512 = (b: Buffer): string => createHash('sha512').update(b).digest('base64');
const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const latestYml = (versao: string, nome: string, b: Buffer, o: { sha?: string; tamanho?: number } = {}): string => {
  const sha = o.sha ?? sha512(b);
  const tamanho = o.tamanho ?? b.length;
  return `version: ${versao}\nfiles:\n  - url: ${nome}\n    sha512: ${sha}\n    size: ${tamanho}\npath: ${nome}\nsha512: ${sha}\nreleaseDate: '2026-12-11T15:36:10.359Z'\n`;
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
function publicar(c: Cenario): Saida {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
    '[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; '
    + '& $env:PUBLICAR_SCRIPT -Simular -Raiz $env:PUBLICAR_RAIZ -Pacote $env:PUBLICAR_PACOTE; exit $LASTEXITCODE'], {
    env: { ...env, PUBLICAR_SCRIPT: SCRIPT, PUBLICAR_RAIZ: c.repo, PUBLICAR_PACOTE: c.pacote },
    encoding: 'utf8', windowsHide: true, timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { codigo: r.status, saida: r.stdout, erro: r.stderr };
}
function recusa(r: Saida, motivo: string): void {
  assert.equal(r.codigo, 1, `${r.saida}\n${r.erro}`);
  assert.equal(r.erro.trim(), `Não publicado: ${motivo}`);
  assert.equal(r.saida, '', 'nada do plano aparece');
}

test('tudo certo: mostra o plano (versão, tag, commit, repositório, os 4 arquivos com tamanho e sha256) e não envia nada', () => {
  const c = cenario();
  const r = publicar(c);
  assert.equal(r.codigo, 0, r.erro);
  assert.equal(r.erro, '');
  const commit = git(c.repo, 'rev-parse', 'HEAD').slice(0, 7);
  const linhas = r.saida.trim().split(/\r?\n/);
  assert.equal(linhas[0], `Terminal IA 0.2.0 (tag v0.2.0) no commit ${commit}, para github.com/matxxs/terminal-ia`);
  assert.deepEqual(c.arquivos, ['TerminalIA-0.2.0-x64.exe', 'TerminalIA-0.2.0-portable.exe', 'TerminalIA-0.2.0-x64.exe.blockmap', 'latest.yml']);
  c.arquivos.forEach((nome, i) => {
    const b = c.conteudo.get(nome)!;
    assert.equal(linhas[i + 1], `  ${nome}  ${b.length} bytes  sha256 ${sha256(b)}`);
  });
  assert.equal(linhas[5], 'Notas: notas-da-versao\\0.2.0.md (2 linhas)');
  assert.equal(linhas.at(-1), 'Simulação: as conferências locais passaram. Nada foi enviado.');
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
});

test('mudança não commitada: arquivo alterado ou novo', () => {
  const c = cenario();
  appendFileSync(path.join(c.repo, 'notas-da-versao', '0.2.0.md'), '- Mais uma.\n');
  recusa(publicar(c), 'há mudanças não commitadas (git status): M notas-da-versao/0.2.0.md.');
  git(c.repo, 'checkout', '--', '.');
  writeFileSync(path.join(c.repo, 'esquecido.txt'), 'x');
  recusa(publicar(c), 'há mudanças não commitadas (git status): ?? esquecido.txt.');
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
  assert.match(r.saida, /^Terminal IA 0\.2\.1 \(tag v0\.2\.1\)/);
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
  // O fluxo do publish-0.1.8.ps1, na ordem.
  const ordem = [
    /if \(\$release -and -not \$release\.draft\) \{ Recusar "a tag \$tag já tem release publicada/,
    /tag_name = \$tag; target_commitish = \$commit; name = "Terminal IA \$versao"; body = \$notas; draft = \$true; prerelease = \$false/,
    /"https:\/\/uploads\.github\.com\/repos\/\$repositorio\/releases\/\$\(\$release\.id\)\/assets\?name=\$\(\[uri\]::EscapeDataString\(\$nome\)\)"/,
    /\$asset\.size -ne \$arquivo\.Length -or \$asset\.digest -ne "sha256:\$\(\$sha256\[\$nome\]\)"/,
    /-Method Patch -Uri "\$api\/releases\/\$\(\$release\.id\)"[^\n]*-Body '\{"draft":false,"make_latest":"true"\}'/,
    /Invoke-RestMethod -Uri "\$api\/releases\/latest"/,
    /if \(\$ultima\.tag_name -ne \$tag -or \$ultima\.draft\)/,
  ].map((re) => { const m = s.match(re); assert.ok(m, String(re)); return m.index!; });
  assert.ok(ordem[0]! > simular);
  assert.deepEqual(ordem, [...ordem].sort((a, b) => a - b), 'na ordem do 0.1');
  // Toda chamada de rede vem depois do -Simular.
  for (const m of s.matchAll(/Invoke-RestMethod|Invoke-WebRequest|Net\.WebClient|curl/g)) assert.ok(m.index! > simular);
});
