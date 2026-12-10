import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { LeitorProcessos } from '../src/main/cpu/leitor-processos.ts';
import { ServicoCpu } from '../src/main/cpu/servico.ts';
import type { MedidaCpu } from '../src/shared/api.ts';

// Teste real, só no Windows: um node (a "raiz do terminal") abre outro node que queima um núcleo por alguns segundos.
// Mede com o auxiliar PowerShell de verdade. Tudo é encerrado por pid no fim e por prazos próprios se o teste morrer.
const QUEIMA_S = 8;
const FONTE_RAIZ = `
const { spawn } = require('node:child_process');
const fonte = 'const f = Date.now() + ${QUEIMA_S * 1000}; while (Date.now() < f) {}';
const c = spawn(process.execPath, ['-e', fonte], { stdio: 'ignore' });
console.log('FILHO ' + c.pid);
setTimeout(() => process.exit(0), 40000);
`;
const vivo = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const matar = (pid: number | undefined) => { if (pid) { try { process.kill(pid); } catch { /* já saiu */ } } };
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function ate(cond: () => boolean, ms: number): Promise<boolean> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (cond()) return true; await dormir(100); }
  return cond();
}

test('CPU real: o filho que queima um núcleo conta na raiz e some quando termina', { skip: process.platform !== 'win32', timeout: 60_000 }, async () => {
  const nucleos = os.availableParallelism();
  const esperado = 100 / nucleos;
  let raiz: ChildProcess | null = null;
  let filhoPid = 0;
  const servico: { s: ServicoCpu | null } = { s: null };
  const timerDuro = setTimeout(() => { matar(raiz?.pid); matar(filhoPid); }, 55_000);
  try {
    raiz = spawn(process.execPath, ['-e', FONTE_RAIZ], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    let saida = '';
    raiz.stdout?.setEncoding('utf8');
    raiz.stdout?.on('data', (d: string) => { saida += d; });
    assert.ok(await ate(() => /FILHO \d+/.test(saida), 10_000), 'a raiz de teste não abriu o filho');
    filhoPid = Number(/FILHO (\d+)/.exec(saida)![1]);
    const rootPid = raiz.pid!;

    // O auxiliar vê o filho ligado à raiz.
    const l = new LeitorProcessos();
    try {
      const snap = await l.ler();
      const f = snap.processos.find((p) => p.pid === filhoPid);
      assert.ok(f, 'filho ausente da leitura');
      assert.equal(f.ppid, rootPid);
    } finally { l.parar(); }

    const medidas: Array<{ t: number; v: number }> = [];
    const indisponivel: MedidaCpu[] = [];
    servico.s = new ServicoCpu({
      criarLeitor: () => new LeitorProcessos(),
      terminais: () => [{ id: 'a', pid: rootPid }],
      janelaVisivel: () => true,
      aoMedir: (m) => { if (m.disponivel) medidas.push({ t: Date.now(), v: m.porTerminal.a ?? NaN }); else indisponivel.push(m); },
      nucleos,
      agendar: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
      intervaloMs: 700,
    });
    servico.s.ligar(true);

    // Enquanto queima: pelo menos 3 valores, a mediana perto de 100 / núcleos (faixa larga: máquina ocupada).
    assert.ok(await ate(() => medidas.length >= 4 || indisponivel.length > 0, 20_000), `sem medidas: ${JSON.stringify(medidas)} ${JSON.stringify(indisponivel)}`);
    assert.equal(indisponivel.length, 0, 'auxiliar indisponível');
    const queimando = medidas.map((m) => m.v).sort((a, b) => a - b);
    const mediana = queimando[Math.floor(queimando.length / 2)]!;
    assert.ok(mediana >= esperado * 0.2 && mediana <= esperado * 2.2, `mediana ${mediana} fora de ${esperado} (${nucleos} núcleos): ${JSON.stringify(medidas)}`);
    for (const m of medidas) assert.ok(Number.isFinite(m.v) && m.v >= 0 && m.v <= 100);

    // Depois que o filho termina, volta a ~0.
    assert.ok(await ate(() => !vivo(filhoPid), QUEIMA_S * 1000 + 15_000), 'o filho não terminou');
    const morreuEm = Date.now();
    assert.ok(await ate(() => medidas.filter((m) => m.t > morreuEm + 1500).length >= 3, 15_000), 'sem medidas depois do fim');
    for (const m of medidas.filter((x) => x.t > morreuEm + 1500)) assert.ok(m.v <= esperado * 0.25, `depois do fim: ${m.v}`);
    assert.ok(vivo(rootPid), 'a raiz continua viva, ociosa');
  } finally {
    clearTimeout(timerDuro);
    servico.s?.parar();
    matar(filhoPid);
    matar(raiz?.pid);
  }
});
