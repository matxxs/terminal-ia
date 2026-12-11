// Terminal de administrador (src/main/terminal-adm.ts). O iniciador é falso: nenhum teste pede a elevação nem abre a
// confirmação do Windows. O powershell.exe real só é usado para ANALISAR (Parser.ParseInput, que não executa nada), e o
// cmd.exe real só para um `cd` comum, sem elevação, numa pasta criada aqui.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Projeto } from '../src/main/db.ts';
import {
  caminhoCmd, caminhoPowerShell, CATCH_ADM, CODIGO_CANCELADO, ERRO_CANCELADO, ERRO_EXPIROU, ERRO_FALHA, literalPs, unidadeDeRedeReal, montarPedidoAdm, pastaLiteralNoCmd,
  raizDoWindows, registrarIpcAdm, tratarTerminalAdm, type Lancador,
} from '../src/main/terminal-adm.ts';

const RAIZ = 'C:\\Windows';
const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const CMD = 'C:\\Windows\\System32\\cmd.exe';
const decodificar = (b64: string): string => Buffer.from(b64, 'base64').toString('utf16le');

const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'terminal-adm ')));
after(() => { rmSync(temp, { recursive: true, force: true }); });
const criar = (...partes: string[]): string => { const p = path.join(temp, ...partes); mkdirSync(p, { recursive: true }); return p; };

// Nomes de pasta que não podem virar comando nem perder um caractere. Cada um existe de verdade (o main confere).
const NOMES: [string, string][] = [
  ['aspas simples', "it's o'k"], ['aspas curvas', 'a\u2018b\u2019c\u201Ad\u201Be'], ['espaços', 'duas  palavras e mais'], ['cifrão', 'a$b $(calc) $env'],
  ['percentual', '%TEMP%x'], ['e comercial', 'a&b&&c'], ['circunflexo', 'a^b^^c'], ['exclamação', 'a!b!'], ['ponto e vírgula', 'a;b;c'],
  ['crase', 'a`b`n'], ['acentos', 'Ação ç ñ ü é 日本'], ['parênteses e colchetes', '(a) [b] {c}'], ['colchetes', '[b]'], ['colchete aberto', 'x[y'], ['maior e pipe', 'a,b=c@d#e+f~g'],
];
const pastas = new Map<string, string>();
criar('b'); // vizinha de "[b]": o Start-Process do 5.1 trataria "[b]" como curinga e iria a ela
for (const [rotulo, nome] of NOMES) pastas.set(rotulo, criar(nome));
// Caminho longo: muitos níveis, abaixo do limite de 260 caracteres do Windows.
const longa = (() => { let p = temp; while (p.length < 235) p = path.join(p, 'nivel-muito-comprido-de-pasta'); mkdirSync(p, { recursive: true }); return p; })();
pastas.set('caminho longo', longa);
assert.ok(longa.length > 200);

/** O PowerShell de verdade só analisa o texto (nada roda): devolve, de cada roteiro, os erros, os comandos, os parâmetros e as constantes. */
function analisar(roteiros: string[]): { erros: number; comandos: string[]; parametros: string[]; constantes: string[] }[] {
  const programa = [
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    '$lista = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:ADM_ROTEIROS)) | ConvertFrom-Json',
    '$saida = foreach ($t in @($lista)) {',
    '  $tok = $null; $err = $null',
    '  $ast = [System.Management.Automation.Language.Parser]::ParseInput($t, [ref]$tok, [ref]$err)',
    '  $cmds = @($ast.FindAll({ param($a) $a -is [System.Management.Automation.Language.CommandAst] }, $true))',
    '  $pars = @($ast.FindAll({ param($a) $a -is [System.Management.Automation.Language.CommandParameterAst] }, $true))',
    '  $cons = @($ast.FindAll({ param($a) $a -is [System.Management.Automation.Language.StringConstantExpressionAst] }, $true))',
    '  [pscustomobject]@{ erros = @($err).Count; comandos = @($cmds | ForEach-Object { $_.GetCommandName() }); parametros = @($pars | ForEach-Object { $_.ParameterName }); constantes = @($cons | ForEach-Object { $_.Value }) }',
    '}',
    '[Console]::Out.Write((ConvertTo-Json -InputObject @($saida) -Depth 5 -Compress))',
  ].join('\n');
  const env = { ...process.env, ADM_ROTEIROS: Buffer.from(JSON.stringify(roteiros), 'utf8').toString('base64') };
  const texto = execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(programa, 'utf16le').toString('base64')],
    { env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  return JSON.parse(texto) as ReturnType<typeof analisar>;
}
const ehWindows = process.platform === 'win32';

test('caminhos absolutos do powershell.exe e do cmd.exe, feitos de %SystemRoot%', () => {
  assert.equal(caminhoPowerShell(RAIZ), POWERSHELL);
  assert.equal(caminhoCmd(RAIZ), CMD);
  assert.equal(caminhoCmd('D:\\Win'), 'D:\\Win\\System32\\cmd.exe');
  assert.equal(raizDoWindows({ SystemRoot: 'E:\\WINNT\\' }), 'E:\\WINNT');
  for (const ruim of [undefined, '', 'relativo', '\\\\servidor\\x', 'C:\\a"b']) assert.equal(raizDoWindows({ SystemRoot: ruim }), 'C:\\Windows', String(ruim));
});

test('literalPs dobra as aspas simples, inclusive as curvas que o PowerShell trata como aspas simples', () => {
  assert.equal(literalPs("a'b"), "'a''b'");
  assert.equal(literalPs('a\u2018b\u2019c\u201Ad\u201Be'), "'a\u2018\u2018b\u2019\u2019c\u201A\u201Ad\u201B\u201Be'");
  assert.equal(literalPs('sem aspas $x `y'), "'sem aspas $x `y'");
});

const CATCH_ESPERADO = [
  '} catch {',
  '  $codigo = 0',
  '  $e = $_.Exception',
  '  while ($e) {',
  '    if ($e -is [System.ComponentModel.Win32Exception]) { $codigo = $e.NativeErrorCode; break }',
  '    $e = $e.InnerException',
  '  }',
  '  if ($codigo -eq 1223 -or $_.Exception.Message.Contains((New-Object System.ComponentModel.Win32Exception 1223).Message)) { exit 1223 }',
  '  [Console]::Error.WriteLine("win32=$codigo")',
  '  exit 1',
  '}',
];
const ABRE = ["$ErrorActionPreference = 'Stop'", 'try {', '  $psi = New-Object System.Diagnostics.ProcessStartInfo'];

test('PowerShell: o argv é exato (só o necessário) e os dois roteiros, decodificados, são os esperados', () => {
  const pasta = 'C:\\projetos\\meu app';
  const p = montarPedidoAdm('powershell', pasta, RAIZ);
  assert.equal(p.arquivo, POWERSHELL);
  assert.equal(p.pastaAplicada, true);
  assert.equal(p.args.length, 4);
  assert.deepEqual(p.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-EncodedCommand']);
  assert.match(p.args[3]!, /^[A-Za-z0-9+/]+=*$/);
  const interno = Buffer.from(`Set-Location -LiteralPath 'C:\\projetos\\meu app'`, 'utf16le').toString('base64');
  assert.equal(decodificar(p.args[3]!), [
    ...ABRE,
    `  $psi.FileName = '${POWERSHELL}'`,
    `  $psi.Arguments = '-NoExit -EncodedCommand ${interno}'`,
    "  $psi.WorkingDirectory = 'C:\\projetos\\meu app'",
    '  $psi.UseShellExecute = $true',
    "  $psi.Verb = 'runas'",
    '  [void][System.Diagnostics.Process]::Start($psi)',
    ...CATCH_ESPERADO,
  ].join('\n'));
  assert.equal(CATCH_ESPERADO.slice(1, -1).join('\n'), CATCH_ADM);
});

test('Prompt de Comando: o argv é exato e o roteiro eleva o cmd.exe com /k cd /d "pasta"', () => {
  const p = montarPedidoAdm('cmd', 'C:\\projetos\\meu app', RAIZ);
  assert.equal(p.arquivo, POWERSHELL);
  assert.equal(p.pastaAplicada, true);
  assert.deepEqual(p.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-EncodedCommand']);
  assert.equal(p.args.length, 4);
  assert.equal(decodificar(p.args[3]!), [
    ...ABRE,
    `  $psi.FileName = '${CMD}'`,
    `  $psi.Arguments = '/k cd /d "C:\\projetos\\meu app"'`,
    "  $psi.WorkingDirectory = 'C:\\projetos\\meu app'",
    '  $psi.UseShellExecute = $true',
    "  $psi.Verb = 'runas'",
    '  [void][System.Diagnostics.Process]::Start($psi)',
    ...CATCH_ESPERADO,
  ].join('\n'));
});

test('PowerShell: a pasta chega como um só literal, nos dois roteiros, e nada vira comando (análise do PowerShell real, sem executar)', { skip: !ehWindows }, () => {
  const casos = [...pastas.entries()];
  const roteiros: string[] = [];
  for (const [, pasta] of casos) {
    const p = montarPedidoAdm('powershell', pasta, RAIZ);
    const externo = decodificar(p.args[3]!);
    roteiros.push(externo, decodificar(/-NoExit -EncodedCommand ([A-Za-z0-9+/=]+)'/.exec(externo)![1]!));
  }
  const r = analisar(roteiros);
  assert.equal(r.length, roteiros.length);
  casos.forEach(([rotulo, pasta], i) => {
    const [fora, dentro] = [r[2 * i]!, r[2 * i + 1]!];
    assert.equal(fora.erros, 0, rotulo);
    assert.ok(fora.comandos.every((c) => c === 'New-Object'), `${rotulo}: ${fora.comandos}`); // nenhum Start-Process, e a pasta nunca é comando
    assert.deepEqual(fora.constantes.filter((c) => c === pasta), [pasta], `${rotulo}: WorkingDirectory`);
    assert.ok(fora.constantes.some((c) => c.startsWith('-NoExit -EncodedCommand ')), rotulo);
    assert.equal(dentro.erros, 0, rotulo);
    assert.deepEqual(dentro.comandos, ['Set-Location'], rotulo);
    assert.deepEqual(dentro.parametros, ['LiteralPath'], rotulo);
    assert.deepEqual(dentro.constantes.filter((c) => c !== 'Set-Location'), [pasta], `${rotulo}: Set-Location`);
    assert.ok(dentro.constantes.includes(pasta), rotulo);
  });
});

test('Prompt de Comando: a pasta é um só literal no roteiro e o argumento é /k cd /d "pasta"; com % ou ! não há cd', { skip: !ehWindows }, () => {
  const casos = [...pastas.entries()];
  const r = analisar(casos.map(([, pasta]) => decodificar(montarPedidoAdm('cmd', pasta, RAIZ).args[3]!)));
  casos.forEach(([rotulo, pasta], i) => {
    const sem = !pastaLiteralNoCmd(pasta);
    assert.equal(r[i]!.erros, 0, rotulo);
    assert.ok(r[i]!.comandos.every((c) => c === 'New-Object'), rotulo);
    assert.deepEqual(r[i]!.constantes.filter((c) => c === pasta), [pasta], `${rotulo}: WorkingDirectory`);
    assert.equal(r[i]!.constantes.includes(`/k cd /d "${pasta}"`), !sem, rotulo);
    assert.equal(montarPedidoAdm('cmd', pasta, RAIZ).pastaAplicada, !sem, rotulo);
  });
  assert.deepEqual(casos.filter(([, p]) => !pastaLiteralNoCmd(p)).map(([r]) => r), ['percentual', 'exclamação']);
});

// O roteiro de produção, de verdade, no powershell.exe real, trocando só o programa (um que não existe) e o verbo (nenhum): o
// Windows não eleva nem pergunta nada, e a única coisa que falha é achar o programa.
const rodar = (args: string[]) => spawnSync(POWERSHELL, args, { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
test('o roteiro de produção roda no PowerShell real: toda pasta chega ao WorkingDirectory sem erro de curinga; só falta o programa (win32=2, saída 1)', { skip: !ehWindows }, () => {
  const inexistente = path.join(temp, 'nao-existe', 'programa.exe');
  for (const [rotulo, pasta] of pastas) {
    for (const shell of ['powershell', 'cmd'] as const) {
      const r = rodar(montarPedidoAdm(shell, pasta, RAIZ, { exe: inexistente, verbo: '' }).args);
      assert.equal(r.status, 1, `${rotulo}/${shell}: ${r.stderr}`);
      assert.match(r.stderr, /^(#< CLIXML\r?\n)?win32=2\r?\n/, `${rotulo}/${shell}`);
    }
  }
});

test('o catch do roteiro: 1223 (solta, embrulhada como no 5.1, ou só na mensagem) sai com 1223; arquivo não achado, com 1', { skip: !ehWindows }, () => {
  const com = (lancar: string): { status: number | null; stderr: string } => {
    const roteiro = ["$ErrorActionPreference = 'Stop'", 'try {', `  ${lancar}`, '} catch {', CATCH_ADM, '}'].join('\n');
    return rodar(['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(roteiro, 'utf16le').toString('base64')]);
  };
  const w = (n: number) => `(New-Object System.ComponentModel.Win32Exception ${n})`;
  const embrulhos: [string, string][] = [
    ['solta', `throw ${w(1223)}`],
    ['dentro de MethodInvocationException (Process.Start)', `throw (New-Object System.Management.Automation.MethodInvocationException 'x', ${w(1223)})`],
    ['InvalidOperationException sem interna, só a mensagem (Start-Process 5.1)', `throw (New-Object System.InvalidOperationException ('This command cannot be run due to the error: ' + ${w(1223)}.Message))`],
  ];
  for (const [nome, l] of embrulhos) assert.equal(com(l).status, 1223, nome);
  const nao = com(`throw (New-Object System.Management.Automation.MethodInvocationException 'x', ${w(2)})`);
  assert.equal(nao.status, 1);
  assert.match(nao.stderr, /win32=2/);
  assert.equal(com("throw 'qualquer outra coisa'").status, 1);
  // E de ponta a ponta: o Process.Start de verdade, sem verbo, num programa que não existe.
  assert.equal(com("$psi = New-Object System.Diagnostics.ProcessStartInfo; $psi.FileName = 'C:\\nao\\existe.exe'; $psi.UseShellExecute = $true; [void][System.Diagnostics.Process]::Start($psi)").status, 1);
});

test('o verbo de produção é "runas" e nada no pedido o troca sozinho', () => {
  assert.ok(decodificar(montarPedidoAdm('cmd', 'C:\\a', RAIZ).args[3]!).includes("$psi.Verb = 'runas'"));
});

test('o cmd.exe de verdade (sem elevar) entende o cd /d "pasta" de cada nome em que o app o passa', { skip: !ehWindows }, () => {
  for (const [rotulo, pasta] of pastas) {
    if (!pastaLiteralNoCmd(pasta)) continue;
    // Um shell só para o cd, igual ao que o /k faz: a linha é a mesma, com um "cd" a mais depois para escrever onde ficou.
    const r = spawnSync(CMD, ['/d', '/c', `cd /d "${pasta}" && cd`], { encoding: 'utf8', windowsVerbatimArguments: true, windowsHide: true });
    assert.equal(r.status, 0, rotulo);
    const lido = r.stdout.replace(/\r?\n$/, '');
    // O console do cmd escreve na página de código ativa: só os nomes só com ASCII voltam byte a byte; os outros voltam sem erro.
    if (/^[\x20-\x7e]*$/.test(pasta)) assert.equal(lido, pasta, rotulo);
    else assert.ok(lido.length > 0, rotulo);
  }
});

test('só os caracteres que o cmd expande dentro de aspas (% e !) tiram o cd', () => {
  assert.equal(pastaLiteralNoCmd('C:\\a&b^c;d$e\'f`g (h)'), true);
  assert.equal(pastaLiteralNoCmd('C:\\a%b'), false);
  assert.equal(pastaLiteralNoCmd('C:\\a!b'), false);
});

// --- o canal -----------------------------------------------------------------------------------------------------------
type Chamada = [string, string[]];
function montar(caminho = pastas.get('espaços')!, resposta: () => Promise<{ codigo: number | null; expirou?: boolean }> = async () => ({ codigo: 0 }), rede = false) {
  const chamadas: Chamada[] = [];
  const lancar: Lancador = async (a, args) => { chamadas.push([a, args]); return resposta(); };
  const pagina = {};
  let janela: { isDestroyed(): boolean; webContents: unknown } | null = { isDestroyed: () => false, webContents: pagina };
  const projetos = (): Projeto[] => [{ id: 7, nome: 'x', caminho } as Projeto];
  const pedir = (...a: unknown[]) => tratarTerminalAdm(projetos, janela, pagina, a, lancar, RAIZ, async () => rede);
  return { chamadas, pagina, pedir, tirarJanela: () => { janela = null; }, destruir: () => { janela = { isDestroyed: () => true, webContents: pagina }; },
    comoOutra: (...a: unknown[]) => tratarTerminalAdm(projetos, janela, {}, a, lancar, RAIZ, async () => rede) };
}

test('canal: abre o PowerShell e o Prompt de Comando com o argv do pedido, e a pasta vem do banco', async () => {
  const t = montar();
  assert.deepEqual(await t.pedir(7, 'powershell'), { ok: true, dados: { pastaAplicada: true, unidadeDeRede: false } });
  assert.deepEqual(await t.pedir(7, 'cmd'), { ok: true, dados: { pastaAplicada: true, unidadeDeRede: false } });
  const pasta = pastas.get('espaços')!;
  assert.deepEqual(t.chamadas, [
    [POWERSHELL, montarPedidoAdm('powershell', pasta, RAIZ).args],
    [POWERSHELL, montarPedidoAdm('cmd', pasta, RAIZ).args],
  ]);
  assert.ok(decodificar(t.chamadas[0]![1][3]!).includes(`$psi.WorkingDirectory = ${literalPs(pasta)}`));
});

test('canal: pasta com % no Prompt de Comando abre, avisa que a pasta pode ser outra e não passa cd', async () => {
  const t = montar(pastas.get('percentual'));
  assert.deepEqual(await t.pedir(7, 'cmd'), { ok: true, dados: { pastaAplicada: false, unidadeDeRede: false } });
  assert.ok(!decodificar(t.chamadas[0]![1][3]!).includes('-ArgumentList'));
  assert.deepEqual(await t.pedir(7, 'powershell'), { ok: true, dados: { pastaAplicada: true, unidadeDeRede: false } });
});

test('canal: pasta numa unidade de rede abre e avisa que a janela elevada pode não enxergá-la', async () => {
  assert.deepEqual(await montar(undefined, undefined, true).pedir(7, 'cmd'), { ok: true, dados: { pastaAplicada: true, unidadeDeRede: true } });
  assert.equal(await unidadeDeRedeReal('relativo'), false);
  assert.equal(await unidadeDeRedeReal('C:\\Windows'), false); // só pergunta o tipo da unidade; nada é aberto
});

test('canal: o tempo acabou com a confirmação aberta: mensagem própria', async () => {
  assert.deepEqual(await montar(undefined, async () => ({ codigo: null, expirou: true })).pedir(7, 'cmd'), { ok: false, erro: ERRO_EXPIROU });
  assert.equal(ERRO_EXPIROU, 'A confirmação do Windows ficou aberta; se aprovar, a janela ainda abre.');
});

test('canal: recusar a confirmação do Windows (1223) vira "Cancelado no Windows"; outras falhas, a mensagem curta', async () => {
  for (const [codigo, esperado] of [[CODIGO_CANCELADO, { ok: false, erro: ERRO_CANCELADO, codigo: 'cancelado' }], [1, { ok: false, erro: ERRO_FALHA }],
    [null, { ok: false, erro: ERRO_FALHA }], [3, { ok: false, erro: ERRO_FALHA }]] as const) {
    assert.deepEqual(await montar(undefined, async () => ({ codigo })).pedir(7, 'cmd'), esperado, String(codigo));
  }
  assert.equal(ERRO_CANCELADO, 'Cancelado no Windows');
  assert.deepEqual(await montar(undefined, async () => { throw new Error('ENOENT'); }).pedir(7, 'cmd'), { ok: false, erro: ERRO_FALHA });
});

test('canal: pedido inválido, outra página, janela inexistente, projeto ou pasta que não existem: nada é lançado', async () => {
  const t = montar();
  for (const id of [undefined, null, '7', 7.5, 0, -1, Number.NaN, Infinity, {}, [7], 'C:\\Windows']) {
    assert.deepEqual(await t.pedir(id, 'cmd'), { ok: false, erro: 'Projeto inválido.' }, String(id));
  }
  for (const s of [undefined, null, 1, 'bash', 'PowerShell', 'cmd.exe', 'powershell -x', '', {}]) {
    assert.deepEqual(await t.pedir(7, s), { ok: false, erro: 'Terminal inválido.' }, String(s));
  }
  assert.deepEqual(await t.pedir(), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await t.pedir(7), { ok: false, erro: 'Pedido inválido.' });
  assert.deepEqual(await t.pedir(7, 'cmd', 'C:\\outra'), { ok: false, erro: 'Pedido inválido.' }, 'um caminho vindo da tela nunca é aceito');
  assert.deepEqual(await t.pedir(8, 'cmd'), { ok: false, erro: 'Projeto não encontrado.' });
  assert.deepEqual(await t.comoOutra(7, 'cmd'), { ok: false, erro: 'Janela inválida.' });
  t.destruir();
  assert.deepEqual(await t.pedir(7, 'cmd'), { ok: false, erro: 'Janela inválida.' });
  t.tirarJanela();
  assert.deepEqual(await t.pedir(7, 'cmd'), { ok: false, erro: 'Janela inválida.' });
  const sumida = montar(path.join(temp, 'não existe'));
  assert.deepEqual(await sumida.pedir(7, 'cmd'), { ok: false, erro: 'A pasta escolhida não existe ou não é uma pasta.', codigo: 'inexistente' });
  assert.deepEqual(await montar('relativo').pedir(7, 'cmd'), { ok: false, erro: 'Caminho inválido.' });
  assert.deepEqual([...t.chamadas, ...sumida.chamadas], []);
});

test('canal: registrarIpcAdm responde em terminal:abrirAdm e nunca deixa uma exceção sair', async () => {
  const canais = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
  const pagina = {};
  const chamadas: Chamada[] = [];
  registrarIpcAdm({ handle: (c, f) => { canais.set(c, f); } }, () => [{ id: 7, nome: 'x', caminho: pastas.get('acentos')! } as Projeto],
    () => ({ isDestroyed: () => false, webContents: pagina }), async (a, args) => { chamadas.push([a, args]); return { codigo: 0 }; }, () => RAIZ);
  assert.deepEqual([...canais.keys()], ['terminal:abrirAdm']);
  assert.deepEqual(await canais.get('terminal:abrirAdm')!({ sender: pagina }, 7, 'powershell'), { ok: true, dados: { pastaAplicada: true, unidadeDeRede: false } });
  assert.equal(chamadas.length, 1);
  registrarIpcAdm({ handle: (c, f) => { canais.set(c, f); } }, () => { throw new Error('banco'); }, () => ({ isDestroyed: () => false, webContents: pagina }));
  assert.deepEqual(await canais.get('terminal:abrirAdm')!({ sender: pagina }, 7, 'cmd'), { ok: false, erro: ERRO_FALHA });
});
