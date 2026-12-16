// Encerrar o que uma IA deixou rodando depois de responder e acabar. Com ela morta, o Windows não diz mais de quem aquele programa é: pelo
// atalho .cmd, quem o abriu também já acabou. O que prova que é dela é a pasta de trabalho, que ele herda: cada IA abre numa só dela.
import { spawn } from 'node:child_process';
import { doSistema } from '../chat/filho.ts';

/** O ajudante leva uns 0,6 s; com o computador sobrecarregado, bem mais. */
const PRAZO_AJUDANTE_MS = 20_000;

/** Quem está com uma pasta aberta, como o Windows informa (FileProcessIdsUsingFileInformation). Não abre nem lê nenhum processo. */
const CSHARP = `using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class QuemUsa {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern SafeFileHandle CreateFile(string nome, uint acesso, uint divide, IntPtr s, uint modo, uint opcoes, IntPtr m);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationFile(SafeFileHandle h, IntPtr[] io, IntPtr b, int tam, int classe);
  public static int[] Pasta(string p) {
    using (SafeFileHandle h = CreateFile(p, 0x80, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero)) {
      IntPtr b = Marshal.AllocHGlobal(65536);
      if (h.IsInvalid || NtQueryInformationFile(h, new IntPtr[2], b, 65536, 47) != 0) return new int[0];
      int[] pids = new int[Marshal.ReadInt32(b)];
      for (int i = 0; i < pids.Length; i++) pids[i] = (int)Marshal.ReadInt64(b, 8 + 8 * i);
      return pids;
    }
  }
}`;

/**
 * Só vale quem nasceu depois de `desde` e antes da lista: quem já estava com a pasta aberta (o Explorador da pessoa) fica, e o número que o
 * Windows deu a outro programa nesse meio tempo também. Com o Handle aberto, o número não muda de dono até o Kill.
 */
export const roteiro = (desde: number): string => [
  `Add-Type -TypeDefinition '${CSHARP}'`,
  `$desde = [DateTimeOffset]::FromUnixTimeMilliseconds(${desde}).UtcDateTime; $agora = [DateTime]::UtcNow`,
  'foreach ($n in [QuemUsa]::Pasta($env:TERMINAL_IA_PASTA)) { if ($n -ne $PID) { try {',
  '  $p = [Diagnostics.Process]::GetProcessById($n); [void]$p.Handle; $nasceu = $p.StartTime.ToUniversalTime()',
  '  if ($nasceu -ge $desde -and $nasceu -le $agora) { $p.Kill() }',
  '} catch { } } }',
].join('\n');

/** `pasta`: a de trabalho, usada só por aquela IA. `desde`: o instante antes de ela abrir. Resolve quando acabou, e nunca lança. */
export function encerrarSobras(pasta: string, desde: number): Promise<void> {
  return new Promise((pronto) => {
    if (process.platform !== 'win32') { pronto(); return; }
    try {
      const ajudante = spawn(doSistema('WindowsPowerShell\\v1.0\\powershell.exe', process.env), ['-NoProfile', '-NonInteractive', '-Command', roteiro(desde)],
        { stdio: 'ignore', windowsHide: true, timeout: PRAZO_AJUDANTE_MS, env: { ...process.env, TERMINAL_IA_PASTA: pasta } });
      ajudante.once('error', () => { pronto(); });
      ajudante.once('exit', () => { pronto(); });
    } catch {
      pronto(); // sem o PowerShell (política, antivírus), o programa fica, como antes
    }
  });
}
