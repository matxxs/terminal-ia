/**
 * Script do auxiliar de leitura de processos (Windows PowerShell 5.1), enviado pela entrada padrão: o app não grava script nenhum em
 * disco. O Add-Type, porém, faz o .NET gravar arquivos temporários na pasta TEMP ao compilar o C#.
 *
 * Somente leitura. Uma única chamada NtQuerySystemInformation(SystemProcessInformation) traz todos os processos, sem abrir
 * handle de nenhum deles. Só são lidos pid, pid do pai, criação, tempo de CPU (núcleo + usuário) e a memória privada em uso
 * (WorkingSetPrivateSize, a coluna "Memória" do Gerenciador de Tarefas): o nome da imagem e a linha de comando nunca são lidos
 * nem enviados. Os deslocamentos são os da SYSTEM_PROCESS_INFORMATION do Windows de 64 bits (em 32 bits o auxiliar recusa).
 *
 * Protocolo (uma linha por mensagem):
 *   auxiliar -> "PRONTO" quando o código compilou; "ERRO ..." e saída se não deu.
 *   app      -> "L<n>"                    pede uma leitura (n = número do pedido)
 *   auxiliar -> "R<n> <instante> <relogio> <pid>:<ppid>:<criacao>:<cpu>:<ram> ..."
 *     instante: relógio monotônico do auxiliar; relogio: hora do sistema; criacao: hora do sistema da criação.
 *     Tempos em microssegundos (hora do sistema desde 1970, para caber em um número exato do JavaScript); ram em bytes.
 * O PowerShell lido pela entrada padrão (-Command -) só executa instruções completas em uma linha: por isso o código C# é
 * colapsado em uma linha e o laço e o try/catch ficam em uma linha cada.
 * A linha do laço é a última e termina em "; exit 0": o que viesse depois dela poderia ficar na entrada padrão, e o laço o leria
 * como um pedido (test/cpu-leitor.test.ts guarda esse formato).
 * Quando a entrada padrão fecha (inclusive se o app cair), o laço termina e o PowerShell sai sozinho.
 */
const CSHARP = `using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Diagnostics;
public static class LeitorCpu {
  [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int classe, IntPtr buf, int tam, out int ret);
  static IntPtr buffer = IntPtr.Zero;
  static int tamanho = 0;
  static readonly Stopwatch rel = Stopwatch.StartNew();
  const long EPOCA = 116444736000000000L;
  static void Garantir(int n) {
    if (n <= tamanho) return;
    if (buffer != IntPtr.Zero) { Marshal.FreeHGlobal(buffer); buffer = IntPtr.Zero; tamanho = 0; }
    buffer = Marshal.AllocHGlobal(n);
    tamanho = n;
  }
  public static string Ler() {
    if (IntPtr.Size != 8) throw new InvalidOperationException("x64");
    if (tamanho == 0) Garantir(1 << 20);
    int ret = 0;
    int st = NtQuerySystemInformation(5, buffer, tamanho, out ret);
    for (int i = 0; st == unchecked((int)0xC0000004) && i < 8; i++) {
      Garantir(Math.Max(ret + 65536, tamanho * 2));
      st = NtQuerySystemInformation(5, buffer, tamanho, out ret);
    }
    if (st < 0) throw new InvalidOperationException("nt");
    long instante = rel.ElapsedTicks * 1000000L / Stopwatch.Frequency;
    long relogio = (DateTime.UtcNow.ToFileTimeUtc() - EPOCA) / 10;
    var sb = new StringBuilder(32768);
    sb.Append(instante).Append(" ").Append(relogio);
    long pos = 0;
    while (true) {
      IntPtr p = new IntPtr(buffer.ToInt64() + pos);
      int prox = Marshal.ReadInt32(p, 0);
      long cria = Marshal.ReadInt64(p, 32);
      long usu = Marshal.ReadInt64(p, 40);
      long nuc = Marshal.ReadInt64(p, 48);
      long pid = Marshal.ReadInt64(p, 80);
      long ppid = Marshal.ReadInt64(p, 88);
      long priv = Marshal.ReadInt64(p, 8);
      long criacaoUs = cria == 0 ? 0 : (cria - EPOCA) / 10;
      sb.Append(" ").Append(pid).Append(":").Append(ppid).Append(":").Append(criacaoUs).Append(":").Append((usu + nuc) / 10)
        .Append(":").Append(priv < 0 ? 0 : priv);
      if (prox == 0) break;
      pos += prox;
    }
    return sb.ToString();
  }
}
`;

export const SCRIPT_LEITOR = [
  "$ErrorActionPreference = 'Stop'",
  "try { Add-Type -TypeDefinition '" + CSHARP.replace(/\s*\n\s*/g, ' ').trim() + "' } catch { [Console]::Out.WriteLine('ERRO compilacao'); exit 1 }",
  // PRONTO sai na mesma linha do laço: só depois de o PowerShell ter lido o script inteiro o app manda o primeiro pedido, e o
  // pedido não pode cair no que o PowerShell já lê adiantado da entrada padrão.
  "[Console]::Out.WriteLine('PRONTO'); while ($true) { $linha = [Console]::In.ReadLine(); if ($null -eq $linha) { break }; "
    + "if ($linha -match '^L([0-9]{1,9})$') { try { $r = [LeitorCpu]::Ler(); [Console]::Out.WriteLine('R' + $Matches[1] + ' ' + $r) } "
    + "catch { [Console]::Out.WriteLine('ERRO leitura') } } else { [Console]::Out.WriteLine('ERRO entrada') } }; exit 0",
  '',
].join('\n');
