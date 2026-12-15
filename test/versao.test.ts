// Versão para distribuir: identidade do app instalado e o formato da configuração do electron-builder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ID_DO_APP, identidade } from '../src/main/identidade.ts';
import { esvaziar } from '../scripts/build.mjs';

const raiz = new URL('../', import.meta.url);
const ler = (p: string): string => readFileSync(new URL(p, raiz), 'utf8');
const pacote = JSON.parse(ler('package.json')) as {
  version: string; description: string; author: string; scripts: Record<string, string>; dependencies: Record<string, string>;
  devDependencies: Record<string, string>; build: Record<string, any>;
};
const b = pacote.build;

test('identidade: no app instalado, o appId e o nome do Windows, com o ícone do exe; no npm start, os de desenvolvimento', () => {
  assert.equal(ID_DO_APP, 'com.altis.terminalia');
  assert.equal(b.appId, ID_DO_APP);
  // Sem ícone, o Electron usa o .ico do exe, com o desenho de 16 px feito à mão.
  const instalado = 'C:\\qualquer\\resources\\app.asar\\dist\\main';
  assert.deepEqual(identidade(true, instalado, {}), { idModelo: ID_DO_APP, nome: b.productName, atualizacao: 'instalado' });
  const pastaMain = path.join(fileURLToPath(raiz), 'dist', 'main');
  const dev = identidade(false, pastaMain, {});
  assert.deepEqual(dev, { idModelo: 'terminal-ia-v2', nome: 'Terminal IA', icone: path.join(fileURLToPath(raiz), 'build', 'icon.ico'), atualizacao: 'desenvolvimento' });
  assert.ok(existsSync(dev.icone!), dev.icone);
});

test('identidade: o portátil (o electron-builder põe PORTABLE_EXECUTABLE_DIR) não se atualiza sozinho; o npm start também não', () => {
  const portatil = { PORTABLE_EXECUTABLE_DIR: 'C:\\Users\\x\\Downloads' };
  assert.equal(identidade(true, 'C:\\tmp\\app.asar\\dist\\main', portatil).atualizacao, 'portatil');
  assert.equal(identidade(true, 'C:\\tmp\\app.asar\\dist\\main', { PORTABLE_EXECUTABLE_DIR: '' }).atualizacao, 'instalado');
  assert.equal(identidade(false, 'C:\\x\\dist\\main', portatil).atualizacao, 'desenvolvimento');
});

test('main.ts: uma só troca por app.isPackaged decide id, nome da janela, bandeja, notificação e caixa de erro, e ícone', () => {
  const main = ler('src/main/main.ts');
  assert.equal(main.match(/app\.isPackaged/g)?.length, 1);
  assert.match(main, /const marca = identidade\(app\.isPackaged, __dirname, process\.env\);/);
  assert.match(main, /app\.setAppUserModelId\(marca\.idModelo\);/);
  assert.match(main, /title: marca\.nome,/);
  assert.match(main, /\.\.\.\(marca\.icone \? \{ icon: marca\.icone \} : \{\}\)/);
  // O <title> da página (Terminal IA) não toma o lugar do nome da janela.
  assert.match(main, /w\.on\('page-title-updated', \(ev\) => ev\.preventDefault\(\)\);/);
  assert.match(main, /new Notification\(\{ title: marca\.nome,/);
  assert.match(main, /criarBandeja\(marca\.nome, /);
  assert.match(main, /dialog\.showErrorBox\(tituloFalhaInicio\(marca\.nome\), /);
  assert.doesNotMatch(main + ler('src/main/bandeja.ts') + ler('src/main/falha-inicio.ts'), /NOME_VISIVEL/);
  // A pasta de dados continua a do v2, também no app instalado: a do Terminal IA 0.1 (%APPDATA%\terminal-ia) fica intocada.
  assert.match(main, /app\.setPath\('userData', path\.join\(app\.getPath\('appData'\), 'terminal-ia-v2'\)\);/);
});

test('instalador: mesma identidade do Terminal IA 0.1, NSIS por usuário com escolha de pasta, e portátil, em x64', () => {
  assert.equal(b.productName, 'Terminal IA');
  assert.equal(pacote.author, 'Altis Sistemas, Matheus Santos'); // editor no "Aplicativos" do Windows
  // A description é a descrição do app, do instalador e do portátil (Gerenciador de Tarefas) e a dica dos atalhos.
  assert.equal(pacote.description, b.productName);
  assert.deepEqual(b.win.target, [{ target: 'nsis', arch: ['x64'] }, { target: 'portable', arch: ['x64'] }]);
  assert.equal(b.win.icon, 'build/icon.ico');
  assert.equal(b.win.artifactName, 'TerminalIA-${version}-${arch}.${ext}');
  assert.deepEqual(b.portable, { artifactName: 'TerminalIA-${version}-portable.exe' });
  assert.deepEqual(b.nsis, {
    oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: 'Terminal IA',
    installerIcon: 'build/icon.ico', uninstallerIcon: 'build/icon.ico',
  });
});

test('instalador: leva dist/ (sem os .map), assets/, o package.json e as dependências de produção, com o node-pty fora do asar', () => {
  assert.deepEqual(b.files, ['dist/**/*', 'assets/**/*', 'package.json', '!**/*.map']);
  assert.deepEqual(b.asarUnpack, ['**/node_modules/@lydell/**']);
  assert.equal(b.npmRebuild, false); // os binários do node-pty já vêm prontos (N-API): nada a recompilar nem a baixar
  // Só o electron-updater entra além do node-pty, numa versão fixa: é ele que troca o app instalado de todo mundo.
  assert.deepEqual(Object.keys(pacote.dependencies), ['@lydell/node-pty', 'electron-updater']);
  assert.match(pacote.dependencies['electron-updater']!, /^6\.\d+\.\d+$/);
  assert.match(pacote.devDependencies['electron-builder']!, /^\^25\./);
});

test('instalador: usa o Electron já instalado e sai numa pasta própria ignorada pelo git; o build nunca publica', () => {
  assert.equal(b.electronDist, 'node_modules/electron/dist');
  assert.equal(b.directories.buildResources, 'build');
  assert.equal(b.directories.output, 'pacote');
  assert.ok(ler('.gitignore').split(/\r?\n/).includes('pacote/'), '.gitignore');
  for (const s of ['dist', 'dist:portable']) assert.match(pacote.scripts[s]!, / --publish never$/, s);
  assert.match(pacote.version, /^\d+\.\d+\.\d+$/);
  assert.equal((JSON.parse(ler('package-lock.json')) as { version: string }).version, pacote.version);
});

test('atualização: o name é o do 0.1 (terminal-ia), o mesmo repositório das releases, e o main só carrega o electron-updater quando precisa', () => {
  const p = pacote as unknown as { name: string };
  assert.equal(p.name, 'terminal-ia');
  // Objeto, não lista: o app-update.yml de dentro do instalador aponta para estas releases.
  assert.deepEqual(b.publish, { provider: 'github', owner: 'matxxs', repo: 'terminal-ia', releaseType: 'release' });
  assert.equal(pacote.scripts.publicar, 'powershell -NoProfile -ExecutionPolicy Bypass -File scripts/publicar.ps1');
  const main = ler('src/main/main.ts');
  assert.equal(main.match(/electron-updater/g)?.length, 1);
  assert.match(main, /carregar: \(\) => require\('electron-updater'\)\.autoUpdater/);
  assert.doesNotMatch(main, /^import .*electron-updater/m);
  // Fora do pacote do main: ele vem de node_modules, dentro do app.asar.
  assert.match(ler('scripts/build.mjs'), /external: \['electron', '@lydell\/node-pty', 'electron-updater'\]/);
  // A pasta de dados não depende do name: continua %APPDATA%\terminal-ia-v2.
  assert.match(main, /app\.setName\('terminal-ia-v2'\);/);
});

test('scripts: dist esvazia dist/, monta o app e gera instalador e portátil; dist:portable só o portátil; icone refaz os ícones', () => {
  assert.equal(pacote.scripts.dist, 'node scripts/build.mjs --limpo && electron-builder --win --publish never');
  assert.equal(pacote.scripts['dist:portable'], 'node scripts/build.mjs --limpo && electron-builder --win portable --publish never');
  assert.equal(pacote.scripts.icone, 'node scripts/gerar-icone.mjs');
  assert.match(ler('scripts/build.mjs'), /await construir\(\{ limpo: process\.argv\.includes\('--limpo'\) \}\);/);
});

test('esvaziar: tira tudo o que um build antigo deixou na pasta; pasta que não existe não é erro', () => {
  const pasta = path.join(mkdtempSync(path.join(tmpdir(), 'tia-esvaziar-')), 'dist');
  mkdirSync(path.join(pasta, 'main', 'velho'), { recursive: true });
  writeFileSync(path.join(pasta, 'main', 'velho', 'sobra.cjs'), '');
  writeFileSync(path.join(pasta, 'main', 'main.cjs.map'), '');
  esvaziar(pasta);
  assert.equal(existsSync(pasta), false);
  esvaziar(pasta);
  esvaziar(path.dirname(pasta)); // a temporária do teste
});
