import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { analisarResposta, caminhoPowerShell, criarCoordenador, LeitorProcessos } from '../src/main/cpu/leitor-processos.ts';
import { SCRIPT_LEITOR } from '../src/main/cpu/script-leitor.ts';

// Auxiliar de mentira: um node que fala o mesmo protocolo. O modo vem no último argumento.
const FALSO = `
const modo = process.argv[process.argv.length - 1];
const out = (t) => process.stdout.write(t + '\\n');
if (modo === 'sem-pronto') { setInterval(() => {}, 1000); }
else if (modo === 'erro-inicio') { out('ERRO compilacao'); process.exit(1); }
else if (modo === 'lixo-inicio') { out('banner qualquer'); setInterval(() => {}, 1000); }
else {
  out('PRONTO');
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\\n')) >= 0) {
      const l = buf.slice(0, i); buf = buf.slice(i + 1);
      const n = l.slice(1);
      if (modo === 'bom') out('R' + n + ' 5000000 1700000000000000 4:0:1:10 100:4:1699999999000000:2500');
      else if (modo === 'lixo') out('isto nao e uma resposta');
      else if (modo === 'numero-errado') out('R999 1 2 3:4:5:6');
      else if (modo === 'campo-ruim') out('R' + n + ' 5000000 1700000000000000 4:0:abc:10');
      else if (modo === 'morre') process.exit(3);
      else if (modo === 'mudo') { /* nunca responde */ }
      else if (modo === 'grande') out('R' + n + ' ' + 'x'.repeat(9 * 1024 * 1024));
    }
  });
  process.stdin.on('end', () => process.exit(0));
}
`;

const leitor = (modo: string, extra: object = {}) => new LeitorProcessos({
  executavel: process.execPath, argumentos: ['-e', FALSO, modo], script: '', tempoInicioMs: 1500, tempoLeituraMs: 1500, gracaMs: 300, ...extra,
});

test('resposta boa vira snapshot, e o mesmo auxiliar atende várias leituras', async () => {
  const l = leitor('bom');
  try {
    const a = await l.ler();
    const pid = l.pid;
    const b = await l.ler();
    assert.equal(l.pid, pid);
    assert.deepEqual(a.processos, [{ pid: 4, ppid: 0, criacao: 1, cpu: 10 }, { pid: 100, ppid: 4, criacao: 1699999999000000, cpu: 2500 }]);
    assert.equal(a.instante, 5000000);
    assert.equal(b.relogio, 1700000000000000);
  } finally { l.parar(); }
});

for (const modo of ['lixo', 'numero-errado', 'campo-ruim', 'morre', 'mudo', 'grande']) {
  test(`auxiliar com defeito (${modo}): a leitura rejeita e o auxiliar é encerrado`, async () => {
    const l = leitor(modo);
    await assert.rejects(l.ler());
    assert.equal(l.pid, null);
    l.parar();
  });
}

for (const modo of ['sem-pronto', 'erro-inicio', 'lixo-inicio']) {
  test(`auxiliar que não fica pronto (${modo}): rejeita sem pendurar`, async () => {
    const l = leitor(modo, { tempoInicioMs: 600 });
    await assert.rejects(l.ler());
    assert.equal(l.pid, null);
    l.parar();
  });
}

test('executável que não existe rejeita', async () => {
  const l = leitor('bom', { executavel: 'C:\\nao\\existe\\auxiliar.exe', tempoInicioMs: 3000 });
  await assert.rejects(l.ler());
  l.parar();
});

test('depois de uma falha, a leitura seguinte inicia outro auxiliar', async () => {
  let n = 0;
  const l = new LeitorProcessos({ executavel: process.execPath, script: '', tempoInicioMs: 1500, tempoLeituraMs: 600, gracaMs: 300,
    argumentos: ['-e', FALSO, 'bom'],
    spawn: ((exe: string, args: string[], op: object) => {
      n++;
      const modo = n === 1 ? 'morre' : 'bom';
      return spawn(exe, [...args.slice(0, -1), modo], op);
    }) as typeof spawn });
  try {
    await assert.rejects(l.ler());
    assert.ok((await l.ler()).processos.length > 0);
  } finally { l.parar(); }
});

test('parar() fecha a entrada e o auxiliar sai; ler() depois de parar rejeita', async () => {
  // Confere pela saída do próprio filho (o objeto que o teste segura), nunca por um número de processo guardado.
  let filho: ChildProcess | null = null;
  const l = leitor('bom', { spawn: ((...a: Parameters<typeof spawn>) => { filho = spawn(...a); return filho; }) as typeof spawn });
  await l.ler();
  const f = filho as ChildProcess | null;
  assert.ok(f);
  const saiu = new Promise<boolean>((r) => {
    if (f.exitCode !== null || f.signalCode !== null) r(true); else f.once('exit', () => r(true));
    setTimeout(() => r(false), 3000).unref();
  });
  l.parar();
  assert.ok(await saiu);
  await assert.rejects(l.ler());
});

test('leituras sobrepostas são recusadas', async () => {
  const l = leitor('bom');
  try {
    const a = l.ler();
    await assert.rejects(l.ler());
    await a;
  } finally { l.parar(); }
});

test('analisarResposta recusa linhas fora do formato', () => {
  assert.equal(analisarResposta('R1 1 2', 1), null);
  assert.equal(analisarResposta('R2 1 2 3:4:5:6', 1), null);
  assert.equal(analisarResposta('R1 1 2 3:4:5', 1), null);
  assert.equal(analisarResposta('R1 1 2 3:4:5:-6', 1), null);
  assert.equal(analisarResposta('R1 1 2 3:4:5:6:7:8', 1), null);
  assert.equal(analisarResposta('R1 1 2 3:4:5:6:-7', 1), null);
  assert.equal(analisarResposta('R1 1 2 3:4:5:6:', 1), null);
  assert.equal(analisarResposta('R1 -1 2 3:4:5:6', 1), null);
  assert.equal(analisarResposta('R1 1.5 2 3:4:5:6', 1), null);
  assert.deepEqual(analisarResposta('R1 1 2 3:4:5:6', 1)?.processos, [{ pid: 3, ppid: 4, criacao: 5, cpu: 6 }]);
  // Quinto campo: a memória privada em uso, em bytes (o auxiliar de hoje sempre manda; sem ele, a RAM não foi medida).
  assert.deepEqual(analisarResposta('R1 1 2 3:4:5:6:7 8:3:9:1:2048', 1)?.processos, [{ pid: 3, ppid: 4, criacao: 5, cpu: 6, ram: 7 }, { pid: 8, ppid: 3, criacao: 9, cpu: 1, ram: 2048 }]);
});

test('caminho do PowerShell é absoluto, na pasta do sistema, nunca pelo PATH', () => {
  assert.equal(caminhoPowerShell({ SystemRoot: 'D:\\Win' }), 'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.equal(caminhoPowerShell({ SystemRoot: 'relativo' }), 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.equal(caminhoPowerShell({}), 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
});

// ---- Auxiliar falso (sem processo): um objeto que parece um ChildProcess e só sai quando o teste manda ou o kill chega.
interface FilhoFalso extends EventEmitter {
  pid: number; stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; exitCode: number | null; signalCode: null;
  kill(): boolean; sair(): void; escritas: string[];
}
function montarFalsos(opcoes: { saiAoFecharEntradaMs?: number; ignoraKill?: boolean; semPronto?: boolean } = {}) {
  const criados: Array<{ f: FilhoFalso; exe: string; args: string[]; op: object }> = [];
  let vivos = 0;
  let maxVivos = 0;
  const spawnFalso = ((exe: string, args: string[], op: object) => {
    const f = new EventEmitter() as FilhoFalso;
    f.pid = 1000 + criados.length;
    f.stdin = new PassThrough(); f.stdout = new PassThrough(); f.stderr = new PassThrough();
    f.exitCode = null; f.signalCode = null; f.escritas = [];
    f.sair = () => { if (f.exitCode === null) { f.exitCode = 0; vivos--; f.emit('exit', 0); } };
    f.kill = () => { if (!opcoes.ignoraKill) f.sair(); return true; };
    f.stdin.on('data', (d: Buffer) => {
      for (const l of String(d).split('\n')) {
        f.escritas.push(l);
        const m = /^L(\d+)$/.exec(l);
        if (m) f.stdout.write(`R${m[1]} 1000 1000 4:0:0:0\n`);
      }
    });
    f.stdin.on('end', () => { if (opcoes.saiAoFecharEntradaMs !== undefined) setTimeout(() => f.sair(), opcoes.saiAoFecharEntradaMs); });
    vivos++; maxVivos = Math.max(maxVivos, vivos);
    criados.push({ f, exe, args, op });
    if (!opcoes.semPronto) setImmediate(() => f.stdout.write('PRONTO\n'));
    return f;
  }) as unknown as typeof spawn;
  return { spawnFalso, criados, maxVivos: () => maxVivos, vivos: () => vivos };
}
const base = { script: '', tempoInicioMs: 1000, tempoLeituraMs: 1000, gracaMs: 40, esperaSaidaMs: 600 };

test('o script mantém o formato: 3 linhas, a do laço por último e terminando em "; exit 0"', () => {
  const linhas = SCRIPT_LEITOR.split('\n');
  assert.equal(linhas.pop(), '', 'termina com uma quebra de linha');
  assert.equal(linhas.length, 3);
  assert.ok(linhas[2]!.startsWith("[Console]::Out.WriteLine('PRONTO'); while ($true) {"));
  assert.ok(linhas[2]!.endsWith('; exit 0'));
  assert.equal(linhas.filter((l) => l.includes('exit 0')).length, 1);
  assert.ok(!SCRIPT_LEITOR.includes('\r'));
});

test('o auxiliar lê, da mesma entrada de cada processo, a memória privada em uso (deslocamento 8 no Windows de 64 bits)', () => {
  // SYSTEM_PROCESS_INFORMATION (x64): 0x08 WorkingSetPrivateSize, 0x20 CreateTime, 0x28 UserTime, 0x30 KernelTime,
  // 0x50 UniqueProcessId, 0x58 InheritedFromUniqueProcessId. Só roda em processo de 64 bits.
  const linha = SCRIPT_LEITOR.split('\n')[1]!;
  for (const d of [8, 32, 40, 48, 80, 88]) assert.ok(linha.includes(`Marshal.ReadInt64(p, ${d})`), `deslocamento ${d}`);
  assert.ok(linha.includes('IntPtr.Size != 8'));
  assert.equal((linha.match(/NtQuerySystemInformation\(5,/g) ?? []).length, 2, 'uma chamada (e a repetição com buffer maior), nada por processo');
  assert.ok(!/OpenProcess|GetProcessMemoryInfo|Get-Process|Win32_|ImageName/.test(linha), 'nenhum handle de processo, WMI ou nome de imagem');
});

test('PowerShell é iniciado com os argumentos exatos, sem política de execução nem EncodedCommand, e recebe o script pela entrada', async () => {
  const { spawnFalso, criados } = montarFalsos();
  const l = new LeitorProcessos({ spawn: spawnFalso, coordenador: criarCoordenador(), tempoInicioMs: 1000, tempoLeituraMs: 1000, gracaMs: 40 });
  try {
    await l.ler();
    const c = criados[0]!;
    assert.equal(c.exe, caminhoPowerShell());
    assert.deepEqual(c.args, ['-NoProfile', '-NonInteractive', '-Command', '-']);
    assert.ok(!c.args.some((a) => /executionpolicy|encodedcommand|bypass/i.test(a)));
    assert.deepEqual(c.op, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    assert.ok(c.f.escritas.join('\n').startsWith(SCRIPT_LEITOR.split('\n')[0]!));
  } finally { l.parar(); }
});

test('parar() fecha a entrada do auxiliar e, se ele não sair, o mata pelo pid depois da graça', async () => {
  const { spawnFalso, criados } = montarFalsos();
  const l = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador: criarCoordenador() });
  await l.ler();
  const f = criados[0]!.f;
  l.parar();
  assert.equal(f.stdin.writableEnded, true);
  assert.equal(f.exitCode, null);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(f.exitCode, 0, 'morto depois da graça');
});

test('um auxiliar novo só inicia depois que o anterior saiu de verdade', async () => {
  const { spawnFalso, criados, maxVivos } = montarFalsos();
  const coordenador = criarCoordenador();
  const a = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador });
  await a.ler();
  a.parar(); // o auxiliar falso ignora a entrada fechada: só sai no kill, 40 ms depois
  const b = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador });
  const leitura = b.ler();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(criados.length, 1, 'o segundo ainda espera');
  await leitura;
  assert.equal(criados.length, 2);
  assert.equal(maxVivos(), 1);
  b.parar();
});

test('se o auxiliar anterior não sai no prazo, a leitura falha e nenhum segundo é iniciado', async () => {
  const { spawnFalso, criados } = montarFalsos({ ignoraKill: true });
  const coordenador = criarCoordenador();
  const a = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador });
  await a.ler();
  a.parar();
  const b = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador, esperaSaidaMs: 150 });
  await assert.rejects(b.ler(), /anterior/);
  assert.equal(criados.length, 1);
  criados[0]!.f.sair();
});

test('parar() enquanto espera o anterior sair cancela: nada é iniciado', async () => {
  const { spawnFalso, criados } = montarFalsos({ ignoraKill: true });
  const coordenador = criarCoordenador();
  const a = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador });
  await a.ler();
  a.parar();
  const b = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador });
  const leitura = b.ler();
  b.parar();
  criados[0]!.f.sair();
  await assert.rejects(leitura);
  assert.equal(criados.length, 1);
});

test('dois leitores esperando o mesmo auxiliar não iniciam os dois ao mesmo tempo', async () => {
  const { spawnFalso, maxVivos, vivos } = montarFalsos({ saiAoFecharEntradaMs: 30 });
  const coordenador = criarCoordenador();
  const a = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador });
  await a.ler();
  a.parar();
  const b = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador });
  const c = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador });
  const [rb, rc] = await Promise.allSettled([b.ler(), c.ler()]);
  assert.ok(maxVivos() <= 1, `máximo de auxiliares vivos: ${maxVivos()}`);
  // o segundo só inicia depois que o primeiro sair; como o primeiro segue vivo, o outro falha ou espera, nunca sobrepõe
  assert.ok(rb.status === 'fulfilled' || rc.status === 'fulfilled');
  b.parar(); c.parar();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(vivos(), 0);
});

test('liga e desliga a cada 100 ms, 12 vezes: nunca dois auxiliares vivos', async () => {
  const { spawnFalso, maxVivos, vivos } = montarFalsos({ saiAoFecharEntradaMs: 25 });
  const coordenador = criarCoordenador();
  const leituras: Array<Promise<unknown>> = [];
  for (let i = 0; i < 12; i++) {
    const l = new LeitorProcessos({ ...base, spawn: spawnFalso, coordenador });
    leituras.push(l.ler().catch(() => null));
    await new Promise((r) => setTimeout(r, 100));
    l.parar();
  }
  await Promise.all(leituras);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(maxVivos(), 1);
  assert.equal(vivos(), 0);
});
