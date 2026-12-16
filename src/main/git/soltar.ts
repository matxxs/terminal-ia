// Cancelar o puxar e o enviar sem deixar travas. O git grava os ramos do servidor no fim da busca, com um arquivo .lock para cada um;
// encerrado nesse instante, ele os deixa para trás, e a busca seguinte falha até alguém os apagar (medido com 300 ramos mudados: 32 de
// 60 vezes). Por isso, primeiro encerra só o que o git abriu e que não é git (git-remote-https, ssh, a janela de login, o gancho do
// projeto): sem quem fale com o servidor, o próprio git desiste, apaga as travas dele e sai. Quem insiste é encerrado com a árvore.
import { spawn, type ChildProcess } from 'node:child_process';
import { doSistema, matarArvore } from '../chat/filho.ts';

/** Quanto o git tem para sair sozinho. Costuma levar de 1 a 2 s; com o computador sobrecarregado, o ajudante chegou a levar 15 s. */
export const PRAZO_SOLTAR_MS = 20_000;
/** O ajudante desiste sozinho: se nem a árvore encerra o git, ele não fica consultando os processos para sempre. */
const PRAZO_AJUDANTE_MS = 60_000;

/**
 * Enquanto o git (`pid`) está vivo: acha os descendentes dele e encerra os que não são git.exe, dos de cima para os de baixo (um gancho
 * que perde o teste que esperava poderia dizer que passou). Repete, porque o git pode abrir outro (o servidor seguinte, com fetch.all).
 * Se o git já saiu, passa uma vez só por quem ficou sem pai. Da janela de login (git-credential-*), encerra só ela: o que ela abriu
 * pode ser o navegador da pessoa, com todas as abas.
 * O Windows reaproveita números. O do git só foi dele entre `desde` (antes de abrir) e `agora` (ainda vivo): só valem ele e os filhos
 * dele dessa época. Daí para baixo, filho é só quem nasceu depois do pai; e só é encerrado quem ainda tem a hora de criação da lista.
 */
export const roteiro = (pid: number, desde: Date, agora: Date, prazoMs: number): string => [
  "$ErrorActionPreference = 'SilentlyContinue'",
  `$desde = [datetime]'${desde.toISOString()}'; $agora = [datetime]'${agora.toISOString()}'`,
  `$fim = (Get-Date).AddMilliseconds(${prazoMs})`,
  'while ((Get-Date) -lt $fim) {',
  '  $todos = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, CreationDate)',
  '  $daEpoca = @(foreach ($p in $todos) { if ($p.CreationDate -ge $desde -and $p.CreationDate -le $agora) { $p } })',
  `  $git = @(foreach ($p in $daEpoca) { if ($p.ProcessId -eq ${pid}) { $p } })`,
  `  $fila = $git; if ($git.Count -eq 0) { $fila = @(foreach ($p in $daEpoca) { if ($p.ParentProcessId -eq ${pid}) { $p } }) }`,
  '  for ($i = 0; $i -lt $fila.Count; $i++) {',
  '    $pai = $fila[$i]',
  "    if ($pai.Name -like 'git-credential-*') { continue }",
  '    foreach ($p in $todos) { if ($p.ParentProcessId -eq $pai.ProcessId -and $p.ProcessId -ne $pai.ProcessId -and $p.CreationDate -ge $pai.CreationDate) { $fila += $p } }',
  '  }',
  "  foreach ($p in $fila) { if ($p.Name -ne 'git.exe') {",
  '    $vivo = Get-Process -Id $p.ProcessId',
  '    if ($vivo -and $vivo.StartTime -lt $p.CreationDate.AddSeconds(1) -and $vivo.StartTime -gt $p.CreationDate.AddSeconds(-1)) { $vivo.Kill() }',
  '  } }',
  '  if ($git.Count -eq 0) { exit 0 }',
  '  Start-Sleep -Milliseconds 200',
  '}',
].join('\n');

const saiu = (f: ChildProcess): boolean => f.pid === undefined || f.exitCode !== null || f.signalCode !== null;

/** `desde`: um instante antes de o git ser aberto. Resolve quando ele saiu (sozinho, ou com a árvore, depois do prazo). */
export function soltarRede(filho: ChildProcess, desde: Date, prazoMs = PRAZO_SOLTAR_MS): Promise<void> {
  return new Promise<void>((pronto) => {
    if (saiu(filho)) { pronto(); return; }
    const fim = (): void => { clearTimeout(relogio); pronto(); };
    // Nos dois casos o ajudante continua: encerra quem sobrou e, sem o git, sai sozinho.
    const relogio = setTimeout(fim, prazoMs);
    filho.once('exit', fim);
    if (process.platform !== 'win32') { filho.kill('SIGTERM'); return; } // aqui o git apaga as travas ao receber o sinal
    // Sem o PowerShell, vai direto a árvore. Barrado no computador (permissão, política, antivírus), o spawn lança na hora.
    try {
      const ajudante = spawn(doSistema('WindowsPowerShell\\v1.0\\powershell.exe', process.env),
        ['-NoProfile', '-NonInteractive', '-Command', roteiro(filho.pid!, desde, new Date(), PRAZO_AJUDANTE_MS)], { stdio: 'ignore', windowsHide: true });
      ajudante.once('error', fim);
      ajudante.once('exit', fim);
    } catch { fim(); }
  }).then(() => matarArvore(filho));
}
