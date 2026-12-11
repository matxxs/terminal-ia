// Versão para distribuir: identidade do app instalado e o formato da configuração do electron-builder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ID_DO_APP, idModeloUsuario } from '../src/main/identidade.ts';

const raiz = new URL('../', import.meta.url);
const ler = (p: string): string => readFileSync(new URL(p, raiz), 'utf8');
const pacote = JSON.parse(ler('package.json')) as {
  version: string; description: string; author: string; scripts: Record<string, string>; dependencies: Record<string, string>;
  devDependencies: Record<string, string>; build: Record<string, any>;
};
const b = pacote.build;

test('AppUserModelID: no app instalado é o appId, o mesmo dos atalhos; no npm start fica o de antes', () => {
  assert.equal(ID_DO_APP, 'com.altis.terminalia');
  assert.equal(idModeloUsuario(true), 'com.altis.terminalia');
  assert.equal(idModeloUsuario(false), 'terminal-ia-v2');
  assert.equal(b.appId, ID_DO_APP);
  const main = ler('src/main/main.ts');
  assert.match(main, /app\.setAppUserModelId\(idModeloUsuario\(app\.isPackaged\)\);/);
  // A pasta de dados continua a do v2, também no app instalado: a do Terminal IA 0.1 (%APPDATA%\Terminal IA) fica intocada.
  assert.match(main, /app\.setPath\('userData', path\.join\(app\.getPath\('appData'\), 'terminal-ia-v2'\)\);/);
});

test('instalador: mesma identidade do Terminal IA 0.1, NSIS por usuário com escolha de pasta, e portátil, em x64', () => {
  assert.equal(b.productName, 'Terminal IA');
  assert.equal(pacote.author, 'Altis Sistemas'); // editor no "Aplicativos" do Windows, como o do atual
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

test('instalador: leva dist/, assets/, o package.json e as dependências de produção, com o node-pty fora do asar', () => {
  assert.deepEqual(b.files, ['dist/**/*', 'assets/**/*', 'package.json']);
  assert.deepEqual(b.asarUnpack, ['**/node_modules/@lydell/**']);
  assert.equal(b.npmRebuild, false); // os binários do node-pty já vêm prontos (N-API): nada a recompilar nem a baixar
  assert.deepEqual(Object.keys(pacote.dependencies), ['@lydell/node-pty']); // nenhuma dependência nova dentro do app
  assert.match(pacote.devDependencies['electron-builder']!, /^\^25\./);
});

test('instalador: usa o Electron já instalado, sai numa pasta própria ignorada pelo git e não publica nada', () => {
  assert.equal(b.electronDist, 'node_modules/electron/dist');
  assert.equal(b.directories.buildResources, 'build');
  assert.equal(b.directories.output, 'pacote');
  assert.ok(ler('.gitignore').split(/\r?\n/).includes('pacote/'), '.gitignore');
  assert.equal(b.publish, null);
  for (const s of ['dist', 'dist:portable']) assert.doesNotMatch(pacote.scripts[s]!, /--publish|\s-p\s/, s);
  assert.equal(/electron-updater|autoUpdater/.test(ler('package.json') + ler('src/main/main.ts')), false);
  assert.equal(pacote.version, '0.2.0');
});

test('scripts: dist monta o app e gera instalador e portátil; dist:portable só o portátil; icone refaz os ícones', () => {
  assert.equal(pacote.scripts.dist, 'node scripts/build.mjs && electron-builder --win');
  assert.equal(pacote.scripts['dist:portable'], 'node scripts/build.mjs && electron-builder --win portable');
  assert.equal(pacote.scripts.icone, 'node scripts/gerar-icone.mjs');
});
