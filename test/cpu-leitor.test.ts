import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { analisarResposta, caminhoPowerShell, LeitorProcessos } from '../src/main/cpu/leitor-processos.ts';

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
const vivo = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const esperarMorrer = async (pid: number) => { for (let i = 0; i < 60 && vivo(pid); i++) await new Promise((r) => setTimeout(r, 50)); return !vivo(pid); };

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
  const l = leitor('bom');
  await l.ler();
  const pid = l.pid!;
  l.parar();
  assert.ok(await esperarMorrer(pid));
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
  assert.equal(analisarResposta('R1 1 2 3:4:5:6:7', 1), null);
  assert.equal(analisarResposta('R1 -1 2 3:4:5:6', 1), null);
  assert.equal(analisarResposta('R1 1.5 2 3:4:5:6', 1), null);
  assert.deepEqual(analisarResposta('R1 1 2 3:4:5:6', 1)?.processos, [{ pid: 3, ppid: 4, criacao: 5, cpu: 6 }]);
});

test('caminho do PowerShell é absoluto, na pasta do sistema, nunca pelo PATH', () => {
  assert.equal(caminhoPowerShell({ SystemRoot: 'D:\\Win' }), 'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.equal(caminhoPowerShell({ SystemRoot: 'relativo' }), 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.equal(caminhoPowerShell({}), 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
});
