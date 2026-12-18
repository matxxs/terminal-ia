// A página do desinstalador (build/installer.nsh), conferida no texto: o NSIS só compila no npm run dist, e a página só
// roda no Windows de verdade. O que não pode acontecer: apagar dados numa atualização, ou apagar a pasta errada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const ler = (p: string): string => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const nsh = ler('build/installer.nsh');
/** Sem os comentários (";" até o fim da linha, fora de aspas não há ";" neste arquivo). */
const codigo = nsh.split(/\r?\n/).map((l) => l.replace(/^\s*;.*$/, '').replace(/\s;\s.*$/, '')).join('\n');
const funcao = (nome: string): string => {
  const m = codigo.match(new RegExp(`Function ${nome.replace('.', '\\.')}\\n([\\s\\S]*?)\\nFunctionEnd`));
  assert.ok(m, `Function ${nome}`);
  return m[1]!;
};
const pacote = JSON.parse(ler('package.json')) as { build: { directories: { buildResources: string }; nsis: Record<string, unknown>; publish: { owner: string; repo: string } } };

test('o electron-builder inclui o arquivo sozinho (build/installer.nsh), e o inetc é declarado antes do primeiro uso', () => {
  assert.equal(pacote.build.directories.buildResources, 'build');
  assert.equal(pacote.build.nsis.include, undefined);
  for (const inc of ['LogicLib.nsh', 'nsDialogs.nsh', 'FileFunc.nsh']) assert.match(codigo, new RegExp(`!include "${inc}"`));
  // Sem esta linha o npm run dist pode falhar ("Plugin not found, cannot call inetc::get"): o electron-builder declara a
  // pasta de plugins dele em paralelo com o include deste arquivo.
  const declara = codigo.indexOf('!addplugindir /x86-unicode "${BUILD_RESOURCES_DIR}\\x86-unicode"');
  assert.ok(declara >= 0 && declara < codigo.indexOf('inetc::get'));
  assert.ok(statSync(new URL('../build/x86-unicode/INetC.dll', import.meta.url)).size > 100_000);
});

test('só o desinstalador muda: tudo dentro de !ifdef BUILD_UNINSTALLER, e a página entra no lugar das boas-vindas', () => {
  const inicio = codigo.indexOf('!ifdef BUILD_UNINSTALLER');
  assert.ok(inicio > 0);
  assert.ok(codigo.trimEnd().endsWith('!endif'), 'termina fechando o guarda');
  for (const m of codigo.matchAll(/^(Function|Var|!macro) /gm)) assert.ok(m.index! > inicio, `${m[0]} fora do guarda`);
  assert.match(codigo, /!macro customUnWelcomePage\n\s+UninstPage custom un\.CriarPaginaEscolha un\.SairPaginaEscolha\n!macroend/);
});

test('três opções, Reparar marcada de início; o texto de "apagar tudo" diz as duas pastas', () => {
  const pagina = funcao('un.CriarPaginaEscolha');
  const radios = [...pagina.matchAll(/\$\{NSD_CreateRadioButton\} [^"]+"([^"]+)"\n\s+Pop \$(\w+)/g)].map((m) => [m[2], m[1]]);
  assert.deepEqual(radios, [
    ['RadioReparar', 'Reparar: baixar a versão mais recente e instalar de novo'],
    ['RadioManterDados', 'Desinstalar e manter meus dados'],
    ['RadioApagarTudo', 'Desinstalar e apagar tudo, inclusive meus dados'],
  ]);
  assert.match(pagina, /\$\{NSD_SetState\} \$RadioReparar \$\{BST_CHECKED\}/);
  assert.equal([...pagina.matchAll(/NSD_SetState/g)].length, 1);
  assert.match(pagina, /"Apaga também as pastas de dados \$APPDATA\\terminal-ia-v2 e \$APPDATA\\terminal-ia \(a do Terminal IA 0\.1\)\. Não dá para desfazer\."/);
});

test('Reparar baixa a última release do mesmo repositório das atualizações e reinstala em silêncio na mesma pasta', () => {
  const { owner, repo } = pacote.build.publish;
  assert.match(codigo, new RegExp(`!define REPARAR_BASE_URL "https://github\\.com/${owner}/${repo}/releases/latest/download"`));
  const reparar = funcao('un.Reparar');
  assert.match(reparar, /inetc::get [^\n]*"\$\{REPARAR_BASE_URL\}\/latest\.yml"/);
  assert.match(reparar, /StrCpy \$R3 \$R2 6\n\s+\$\{If\} \$R3 == "path: "/);
  assert.match(reparar, /ExecWait '"\$PLUGINSDIR\\reparo-instalador\.exe" \/S \/D=\$INSTDIR' \$R0/);
  assert.doesNotMatch(reparar, /RMDir|Delete /);
});

test('apagar tudo: só as duas pastas por extenso, só depois de a pessoa escolher, e nunca em silêncio ou numa atualização', () => {
  // Nenhuma remoção fora de un.onUninstSuccess, e nenhuma pelo nome do app (a do 0.1 apagava $APPDATA\${APP_FILENAME}). A primeira, sem
  // /r, só tira os atalhos de dentro das pastas das contas (o teste de baixo).
  const remocoes = [...codigo.matchAll(/^\s*(RMDir|Delete)\b.*$/gm)].map((m) => m[0].trim());
  assert.deepEqual(remocoes, ['RMDir "$APPDATA\\terminal-ia-v2\\contas\\$R3\\$R5"', 'RMDir /r "$APPDATA\\terminal-ia-v2"', 'RMDir /r "$APPDATA\\terminal-ia"']);
  assert.doesNotMatch(codigo, /\$\{(APP_FILENAME|APP_PACKAGE_NAME|PRODUCT_NAME|APP_PRODUCT_FILENAME)\}/);
  const fim = funcao('un.onUninstSuccess');
  const pos = (re: RegExp): number => { const m = fim.match(re); assert.ok(m, String(re)); return m.index!; };
  const apagar = pos(/FindFirst|RMDir/); // o primeiro passo que mexe nas pastas
  const guardas = [
    pos(/\$\{If\} \$AcaoDesinstalar != "apagar"\n\s+Return/),
    pos(/\$\{If\} \$\{Silent\}\n\s+Return/),
    pos(/\$\{GetOptions\} \$R0 "--updated" \$R1\n\s+\$\{IfNot\} \$\{Errors\}\n\s+Return/),
    pos(/\$\{GetOptions\} \$R0 "\/KEEP_APP_DATA" \$R1\n\s+\$\{IfNot\} \$\{Errors\}\n\s+Return/),
  ];
  for (const g of guardas) assert.ok(g < apagar, 'a guarda vem antes de apagar');
  // $APPDATA vazio viraria "\terminal-ia", na raiz do disco: depois de escolher o contexto do usuário, confere e não apaga.
  assert.match(fim, /SetShellVarContext current\n\s+\$\{If\} \$APPDATA == ""\n\s+Return\n\s+\$\{EndIf\}\n\s+FindFirst \$R2 \$R3 "\$APPDATA\\terminal-ia-v2\\contas\\\*"/);
  // "apagar" só é escolhido pela página, que não roda em silêncio.
  assert.deepEqual([...codigo.matchAll(/StrCpy \$AcaoDesinstalar "(\w+)"/g)].map((m) => m[1]), ['apagar', 'manter', 'reparar']);
});

// O RMDir /r do NSIS entra nos atalhos de pasta (junções) e apaga o que está do outro lado, e a conta extra do Claude tem atalhos para a
// .claude da pessoa (src/main/contas/atalhos.ts). O RMDir sem /r tira só o atalho, e numa pasta de verdade com conteúdo falha sem estrago.
test('apagar tudo: antes do RMDir /r, cada subpasta de cada pasta de conta passa por um RMDir sem /r, que tira o atalho sem entrar nele', () => {
  const linhas = funcao('un.onUninstSuccess').split('\n').map((l) => l.trim()).filter((l) => l !== '');
  const inicio = linhas.indexOf('FindFirst $R2 $R3 "$APPDATA\\terminal-ia-v2\\contas\\*"');
  assert.ok(inicio > 0, 'percorre as pastas das contas');
  assert.deepEqual(linhas.slice(inicio), [
    'FindFirst $R2 $R3 "$APPDATA\\terminal-ia-v2\\contas\\*"',
    '${DoWhile} $R3 != ""',
    '${If} $R3 != "."',
    '${AndIf} $R3 != ".."',
    'FindFirst $R4 $R5 "$APPDATA\\terminal-ia-v2\\contas\\$R3\\*"',
    '${DoWhile} $R5 != ""',
    '${If} $R5 != "."',
    '${AndIf} $R5 != ".."',
    'RMDir "$APPDATA\\terminal-ia-v2\\contas\\$R3\\$R5"',
    '${EndIf}',
    'FindNext $R4 $R5',
    '${Loop}',
    'FindClose $R4',
    '${EndIf}',
    'FindNext $R2 $R3',
    '${Loop}',
    'FindClose $R2',
    'RMDir /r "$APPDATA\\terminal-ia-v2"',
    'RMDir /r "$APPDATA\\terminal-ia"',
  ]);
  // As pastas percorridas são as do app: <dados>\contas\<ia>-<id>, com os atalhos logo dentro (pasta.ts e atalhos.ts).
  assert.match(ler('src/main/contas/pasta.ts'), /path\.join\(raiz, 'contas', `\$\{conta\.ia\}-\$\{conta\.id\}`\)/);
  assert.match(ler('src/main/contas/atalhos.ts'), /const lugar = path\.join\(pastaConta, item\);/);
});

test('o electron-builder não apaga dados sozinho: deleteAppDataOnUninstall nunca ligado', () => {
  // Ligado, ele apagaria $APPDATA\${APP_PACKAGE_NAME}, que agora é terminal-ia (a pasta do 0.1), e não a terminal-ia-v2.
  assert.notEqual(pacote.build.nsis.deleteAppDataOnUninstall, true);
  assert.equal(JSON.parse(ler('package.json')).name, 'terminal-ia');
});

test('as pastas que o desinstalador apaga são as que o app usa: a de dados do v2 (main.ts) e a do 0.1 (importação)', () => {
  const main = ler('src/main/main.ts');
  assert.match(main, /app\.setPath\('userData', path\.join\(app\.getPath\('appData'\), 'terminal-ia-v2'\)\);/);
  assert.match(main, /path\.join\(app\.getPath\('appData'\), 'terminal-ia', 'terminal-ia\.db'\)/);
});
