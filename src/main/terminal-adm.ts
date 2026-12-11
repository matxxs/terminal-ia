// Terminal de administrador: o PowerShell ou o Prompt de Comando abertos pelo Windows, elevados, numa janela própria. O app só
// pede (ProcessStartInfo com o verbo "runas", o mesmo ShellExecuteEx do Start-Process, que mostra a confirmação do Windows) e depois não lê nem escreve nessa janela.
// A pasta vem do banco, nunca da tela, e chega ao shell como literal: aspas simples dobradas no PowerShell, e no Prompt de
// Comando só dentro de aspas e sem os caracteres que ele expande mesmo assim.
import { execFile } from 'node:child_process';
import path from 'node:path';
import type { Resp } from '../shared/api.ts';
import type { Projeto } from './db.ts';
import { verificarPastaProjeto } from './pasta-projeto.ts';

export type ShellAdm = 'powershell' | 'cmd';
export const SHELLS_ADM: readonly ShellAdm[] = ['powershell', 'cmd'];

/** O que o main devolve à tela: `pastaAplicada` false é o Prompt de Comando que abriu sem `cd` (a pasta tem % ou !). */
export interface RespostaAdm { pastaAplicada: boolean; /** A pasta está numa unidade de rede mapeada, que a janela elevada normalmente não enxerga. */ unidadeDeRede: boolean }

/** Resultado de rodar um programa: o código de saída, ou null se nem chegou a rodar. */
export interface SaidaLancador { codigo: number | null; /** O tempo acabou: a confirmação do Windows pode ter ficado aberta. */ expirou?: boolean }
/** Roda `arquivo` com `args`, sem shell. Nos testes é um falso: nenhuma confirmação real do Windows. */
export type Lancador = (arquivo: string, args: string[]) => Promise<SaidaLancador>;

/** Código do Windows (ERROR_CANCELLED) quando a pessoa recusa a confirmação; o roteiro o devolve como código de saída. */
export const CODIGO_CANCELADO = 1223;
export const ERRO_CANCELADO = 'Cancelado no Windows';
export const ERRO_EXPIROU = 'A confirmação do Windows ficou aberta; se aprovar, a janela ainda abre.';
export const ERRO_FALHA = 'Não foi possível abrir o terminal de administrador.';

const ASPAS_SIMPLES = /['\u2018\u2019\u201A\u201B]/g;
/** Literal de aspas simples do PowerShell. Ele trata as aspas curvas como aspas simples: todas são dobradas. */
export const literalPs = (t: string): string => `'${t.replace(ASPAS_SIMPLES, (c) => c + c)}'`;
const codificar = (script: string): string => Buffer.from(script, 'utf16le').toString('base64');

/** O Prompt de Comando expande % (e ! com expansão atrasada) até dentro de aspas; nesses casos o `cd` não é passado. */
export const pastaLiteralNoCmd = (pasta: string): boolean => !/[%!]/.test(pasta);
/** Aspas, controle e nulo não existem em nome de pasta do Windows: se vierem, algo está errado. */
const pastaValida = (pasta: string): boolean => !/["\u0000-\u001f]/.test(pasta);

export function raizDoWindows(env: NodeJS.ProcessEnv = process.env): string {
  const r = env.SystemRoot ?? env.SYSTEMROOT ?? '';
  return /^[A-Za-z]:\\[^"]*$/.test(r) ? r.replace(/\\+$/, '') : 'C:\\Windows';
}
export const caminhoPowerShell = (raiz: string): string => path.win32.join(raiz, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
export const caminhoCmd = (raiz: string): string => path.win32.join(raiz, 'System32', 'cmd.exe');

export interface PedidoAdm { arquivo: string; args: string[]; pastaAplicada: boolean }
/** Só para teste: trocar o programa e o verbo deixa o roteiro de produção rodar sem pedir elevação. */
export interface TrocaDeTeste { exe?: string; verbo?: string }

/**
 * O que o catch do roteiro faz: 1223 (a pessoa recusou o Windows) sai com 1223; o resto, com 1. O Windows PowerShell 5.1 troca a
 * Win32Exception por uma InvalidOperationException só com a mensagem, e Process.Start a embrulha numa MethodInvocationException:
 * por isso procura a Win32Exception na cadeia e, se não achar, compara a mensagem (em qualquer idioma) com a do 1223.
 */
export const CATCH_ADM = [
  '  $codigo = 0',
  '  $e = $_.Exception',
  '  while ($e) {',
  '    if ($e -is [System.ComponentModel.Win32Exception]) { $codigo = $e.NativeErrorCode; break }',
  '    $e = $e.InnerException',
  '  }',
  `  if ($codigo -eq ${CODIGO_CANCELADO} -or $_.Exception.Message.Contains((New-Object System.ComponentModel.Win32Exception ${CODIGO_CANCELADO}).Message)) { exit ${CODIGO_CANCELADO} }`,
  '  [Console]::Error.WriteLine("win32=$codigo")',
  '  exit 1',
].join('\n');

/**
 * Os argumentos exatos do powershell.exe que pede a elevação. O roteiro de fora vai em -EncodedCommand; o de dentro, do
 * PowerShell elevado, também: nada é reinterpretado no caminho. O roteiro usa ProcessStartInfo (o mesmo ShellExecuteEx com
 * "runas" do Start-Process) porque o Start-Process trata -WorkingDirectory como curinga: uma pasta com [ ] quebra ou vai a outra.
 */
export function montarPedidoAdm(shell: ShellAdm, pasta: string, raiz: string, troca: TrocaDeTeste = {}): PedidoAdm {
  const exe = troca.exe ?? (shell === 'powershell' ? caminhoPowerShell(raiz) : caminhoCmd(raiz));
  let pastaAplicada = true;
  let argumentos: string | null = null;
  if (shell === 'powershell') {
    argumentos = `-NoExit -EncodedCommand ${codificar(`Set-Location -LiteralPath ${literalPs(pasta)}`)}`;
  } else if (pastaLiteralNoCmd(pasta)) {
    argumentos = `/k cd /d "${pasta}"`;
  } else {
    pastaAplicada = false; // só a pasta inicial do Windows, que ele pode ignorar ao elevar
  }
  const roteiro = [
    "$ErrorActionPreference = 'Stop'",
    'try {',
    '  $psi = New-Object System.Diagnostics.ProcessStartInfo',
    `  $psi.FileName = ${literalPs(exe)}`,
    ...(argumentos === null ? [] : [`  $psi.Arguments = ${literalPs(argumentos)}`]),
    `  $psi.WorkingDirectory = ${literalPs(pasta)}`,
    '  $psi.UseShellExecute = $true',
    `  $psi.Verb = ${literalPs(troca.verbo ?? 'runas')}`,
    '  [void][System.Diagnostics.Process]::Start($psi)',
    '} catch {',
    CATCH_ADM,
    '}',
  ].join('\n');
  return {
    arquivo: caminhoPowerShell(raiz),
    args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', codificar(roteiro)],
    pastaAplicada,
  };
}

/** O lançador de verdade: sem shell, sem janela do roteiro. A espera cobre o tempo de a pessoa responder ao Windows. */
export const lancadorReal: Lancador = (arquivo, args) => new Promise((resolver) => {
  execFile(arquivo, args, { windowsHide: true, shell: false, timeout: 300_000 }, (erro) => {
    if (!erro) { resolver({ codigo: 0 }); return; }
    const { code, killed } = erro as { code?: unknown; killed?: boolean };
    resolver({ codigo: typeof code === 'number' ? code : null, ...(killed ? { expirou: true } : {}) });
  });
});

/** Só o que se usa da janela do Electron: quem pede precisa ser a página dela. */
export interface JanelaAdm { isDestroyed(): boolean; webContents: unknown }

/** A unidade (C:, Z:…) é de rede? Só olha a letra; falha ao perguntar vale "não". */
export type TipoDaUnidade = (pasta: string) => Promise<boolean>;
export const unidadeDeRedeReal: TipoDaUnidade = (pasta) => new Promise((resolver) => {
  const letra = /^([A-Za-z]):[\\/]/.exec(pasta)?.[1];
  if (!letra) { resolver(false); return; }
  execFile(caminhoPowerShell(raizDoWindows()), ['-NoProfile', '-NonInteractive', '-Command', `(New-Object System.IO.DriveInfo '${letra}').DriveType`],
    { windowsHide: true, shell: false, timeout: 15_000 }, (erro, saida) => { resolver(!erro && saida.trim() === 'Network'); });
});

const falha = (erro: string): { ok: false; erro: string; codigo?: 'cancelado' } => ({ ok: false, erro });

export async function tratarTerminalAdm(
  projetos: () => Projeto[], janela: JanelaAdm | null, remetente: unknown, argumentos: unknown[],
  lancar: Lancador, raiz: string, emRede: TipoDaUnidade = unidadeDeRedeReal,
): Promise<Resp<RespostaAdm>> {
  if (!janela || janela.isDestroyed() || janela.webContents !== remetente) return falha('Janela inválida.');
  if (argumentos.length !== 2) return falha('Pedido inválido.');
  const [id, shell] = argumentos;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return falha('Projeto inválido.');
  if (typeof shell !== 'string' || !SHELLS_ADM.includes(shell as ShellAdm)) return falha('Terminal inválido.');
  const projeto = projetos().find((p) => p.id === id);
  if (!projeto) return falha('Projeto não encontrado.');
  const v = verificarPastaProjeto(projeto.caminho);
  if (!v.ok) return v;
  if (!pastaValida(v.caminho)) return falha('A pasta do projeto tem um nome que não pode ser aberto como administrador.');
  const pedido = montarPedidoAdm(shell as ShellAdm, v.caminho, raiz);
  let saida: SaidaLancador;
  try { saida = await lancar(pedido.arquivo, pedido.args); } catch { return falha(ERRO_FALHA); }
  if (saida.expirou) return falha(ERRO_EXPIROU);
  if (saida.codigo === CODIGO_CANCELADO) return { ok: false, erro: ERRO_CANCELADO, codigo: 'cancelado' };
  if (saida.codigo !== 0) return falha(ERRO_FALHA);
  let rede = false;
  try { rede = await emRede(v.caminho); } catch { rede = false; }
  return { ok: true, dados: { pastaAplicada: pedido.pastaAplicada, unidadeDeRede: rede } };
}

export interface ReceptorAdm { handle(canal: string, fn: (e: { sender: unknown }, ...args: unknown[]) => unknown): void }

export function registrarIpcAdm(
  ipc: ReceptorAdm, projetos: () => Projeto[], janela: () => JanelaAdm | null,
  lancar: Lancador = lancadorReal, raiz: () => string = () => raizDoWindows(), emRede: TipoDaUnidade = unidadeDeRedeReal,
): void {
  ipc.handle('terminal:abrirAdm', async (e, ...args) => {
    try { return await tratarTerminalAdm(projetos, janela(), e.sender, args, lancar, raiz(), emRede); } catch { return falha(ERRO_FALHA); }
  });
}
