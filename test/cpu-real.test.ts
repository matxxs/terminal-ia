import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { criarCoordenador, LeitorProcessos } from '../src/main/cpu/leitor-processos.ts';
import { ServicoCpu } from '../src/main/cpu/servico.ts';
import type { MedidaCpu } from '../src/shared/api.ts';

// Teste real, só no Windows: um node (a "raiz do terminal") abre outro node que queima um núcleo por alguns segundos.
// Mede com o auxiliar PowerShell de verdade. Tudo é encerrado por pid no fim e por prazos próprios se o teste morrer.
// O queimador vive 50 s (e é parado pela raiz de teste, que o abriu, por uma linha na entrada dela): os auxiliares podem levar de 3 a 8 s para iniciar numa máquina ocupada.
const QUEIMA_S = 50;
const FONTE_RAIZ = `
const { spawn } = require('node:child_process');
const fonte = 'const f = Date.now() + ${QUEIMA_S * 1000}; while (Date.now() < f) {}';
const c = spawn(process.execPath, ['-e', fonte], { stdio: 'ignore' });
console.log('FILHO ' + c.pid);
// A raiz é dona do queimador: para o filho (pelo objeto, não por pid) quando recebe uma linha ou quando a entrada fecha.
const parar = () => { try { c.kill(); } catch {} };
process.stdin.on('data', parar);
process.stdin.on('end', () => { parar(); process.exit(0); });
setTimeout(() => process.exit(0), 80000);
`;
const vivo = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
// Só mata o que o teste mesmo iniciou e ainda não terminou (um pid antigo pode já ser de outro programa).
const rodando = (c: ChildProcess | null | undefined): c is ChildProcess => !!c && c.exitCode === null && c.signalCode === null;
const matar = (c: ChildProcess | null | undefined) => { if (rodando(c)) { try { c.kill(); } catch { /* já saiu */ } } };
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function ate(cond: () => boolean, ms: number): Promise<boolean> {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (cond()) return true; await dormir(100); }
  return cond();
}

test('CPU real: o filho que queima um núcleo conta na raiz e some quando termina', { skip: process.platform !== 'win32', timeout: 110_000 }, async () => {
  const nucleos = os.availableParallelism();
  const esperado = 100 / nucleos;
  let raiz: ChildProcess | null = null;
  let filhoPid = 0;
  const servico: { s: ServicoCpu | null } = { s: null };
  const timerDuro = setTimeout(() => { matar(raiz); }, 100_000);
  try {
    raiz = spawn(process.execPath, ['-e', FONTE_RAIZ], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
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
    assert.ok(mediana > 0 && mediana <= esperado * 2.2, `mediana ${mediana} fora de ${esperado} (${nucleos} núcleos): ${JSON.stringify(medidas)}`);
    for (const m of medidas) assert.ok(Number.isFinite(m.v) && m.v >= 0 && m.v <= 100);
    raiz.stdin?.write('PARAR\n'); // já medido: a raiz de teste para o queimador que ela abriu

    // Depois que o filho termina, volta a ~0.
    assert.ok(await ate(() => !vivo(filhoPid), 15_000), 'o filho não terminou');
    const morreuEm = Date.now();
    assert.ok(await ate(() => medidas.filter((m) => m.t > morreuEm + 1500).length >= 3, 15_000), 'sem medidas depois do fim');
    for (const m of medidas.filter((x) => x.t > morreuEm + 1500)) assert.ok(m.v <= esperado * 0.25, `depois do fim: ${m.v}`);
    assert.ok(vivo(rootPid), 'a raiz continua viva, ociosa');
  } finally {
    clearTimeout(timerDuro);
    servico.s?.parar();
    try { raiz?.stdin?.end(); } catch { /* ignora */ }
    matar(raiz);
  }
});

test('auxiliar real: ligar e desligar a cada 100 ms, 12 vezes, nunca deixa dois vivos (conta só os que o teste iniciou)', { skip: process.platform !== 'win32', timeout: 90_000 }, async () => {
  const filhos: ChildProcess[] = [];
  const iniciar = ((...a: Parameters<typeof spawn>) => { const c = spawn(...a); filhos.push(c); return c; }) as typeof spawn;
  const coordenador = criarCoordenador();
  let maximo = 0;
  const amostrar = setInterval(() => { maximo = Math.max(maximo, filhos.filter(rodando).length); }, 15);
  const leituras: Array<Promise<unknown>> = [];
  const leitores: LeitorProcessos[] = [];
  try {
    for (let i = 0; i < 12; i++) {
      const l = new LeitorProcessos({ spawn: iniciar, coordenador });
      leitores.push(l);
      leituras.push(l.ler().catch(() => null));
      await dormir(100);
      l.parar();
    }
    await Promise.all(leituras);
    assert.ok(await ate(() => filhos.filter(rodando).length === 0, 15_000), 'sobrou auxiliar vivo');
    assert.ok(maximo <= 1, `auxiliares vivos ao mesmo tempo: ${maximo}`);
    assert.ok(filhos.length >= 1);
  } finally {
    clearInterval(amostrar);
    for (const l of leitores) l.parar();
    for (const c of filhos) matar(c);
  }
});
