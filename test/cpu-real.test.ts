import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { calcularComputador } from '../src/main/cpu/calculo.ts';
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
// A raiz é dona do queimador: para o filho (pelo objeto, não por pid) quando recebe uma linha ou quando a entrada fecha, e
// avisa quando ele terminou (o teste nunca consulta nem sinaliza um processo pelo número).
c.on('exit', () => console.log('FIM'));
const parar = () => { try { c.kill(); } catch {} };
process.stdin.on('data', parar);
process.stdin.on('end', () => { parar(); process.exit(0); });
setTimeout(() => process.exit(0), 80000);
`;
// Só mata o que o teste mesmo iniciou e ainda não terminou, pelo objeto do filho (um pid antigo pode já ser de outro programa).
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
    assert.ok(await ate(() => /^FIM$/m.test(saida), 15_000), 'o filho não terminou');
    const morreuEm = Date.now();
    assert.ok(await ate(() => medidas.filter((m) => m.t > morreuEm + 1500).length >= 3, 15_000), 'sem medidas depois do fim');
    for (const m of medidas.filter((x) => x.t > morreuEm + 1500)) assert.ok(m.v <= esperado * 0.25, `depois do fim: ${m.v}`);
    assert.ok(rodando(raiz), 'a raiz continua viva, ociosa');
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

// Valores conhecidos para conferir os deslocamentos lidos: um node ocupa 128 MB escritos (memória privada e em uso) quando o
// teste pede, e diz o próprio working set (process.memoryUsage().rss, que no Windows é o WorkingSetSize). A memória privada em
// uso nunca passa do working set, e cresce o que foi ocupado.
const MB = 1024 * 1024;
const OCUPAR = 128 * MB;
const FONTE_MEMORIA = `
let guardado = null;
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  if (d.includes('A') && !guardado) { guardado = Buffer.alloc(${OCUPAR}, 1); console.log('OCUPOU ' + process.memoryUsage().rss); }
});
process.stdin.on('end', () => process.exit(0));
console.log('PRONTO ' + process.memoryUsage().rss);
setTimeout(() => process.exit(0), 60000);
`;

test('memória real: o auxiliar lê a memória privada em uso de cada processo, e os 128 MB que um processo ocupa aparecem nela', { skip: process.platform !== 'win32', timeout: 60_000 }, async (t) => {
  let filho: ChildProcess | null = null;
  const l = new LeitorProcessos();
  try {
    filho = spawn(process.execPath, ['-e', FONTE_MEMORIA], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let saida = '';
    filho.stdout?.setEncoding('utf8');
    filho.stdout?.on('data', (d: string) => { saida += d; });
    assert.ok(await ate(() => /PRONTO \d+/.test(saida), 10_000), 'o processo de teste não ficou pronto');
    const pid = filho.pid!;
    const antes = (await l.ler()).processos.find((p) => p.pid === pid);
    const rssAntes = Number(/PRONTO (\d+)/.exec(saida)![1]);
    assert.ok(antes?.ram !== undefined, 'sem a memória do processo');
    filho.stdin?.write('A\n');
    assert.ok(await ate(() => /OCUPOU \d+/.test(saida), 10_000), 'não ocupou');
    const rssDepois = Number(/OCUPOU (\d+)/.exec(saida)![1]);
    const depois = (await l.ler()).processos.find((p) => p.pid === pid);
    assert.ok(depois?.ram !== undefined);
    const cresceu = depois.ram! - antes.ram!;
    const texto = `privada antes ${(antes.ram! / MB).toFixed(1)} MB (working set ${(rssAntes / MB).toFixed(1)} MB), depois ${(depois.ram! / MB).toFixed(1)} MB (working set ${(rssDepois / MB).toFixed(1)} MB)`;
    assert.ok(antes.ram! > 4 * MB && antes.ram! <= rssAntes + 16 * MB, texto);
    assert.ok(cresceu >= OCUPAR * 0.95 && cresceu <= OCUPAR + 32 * MB, `cresceu ${(cresceu / MB).toFixed(1)} MB; ${texto}`);
    assert.ok(depois.ram! <= rssDepois + 16 * MB, texto);
    t.diagnostic(texto);
  } finally {
    l.parar();
    try { filho?.stdin?.end(); } catch { /* ignora */ }
    const f = filho;
    if (f) setTimeout(() => matar(f), 2000).unref();
  }
});

test('CPU real do computador: o tempo parado do processo ocioso bate com o dos núcleos que o Node lê', { skip: process.platform !== 'win32', timeout: 60_000 }, async (t) => {
  const l = new LeitorProcessos();
  const tempos = () => os.cpus().reduce((a, c) => ({ parado: a.parado + c.times.idle, total: a.total + c.times.idle + c.times.user + c.times.sys + c.times.irq + c.times.nice }), { parado: 0, total: 0 });
  try {
    await l.ler(); // o auxiliar já compilado: a leitura seguinte sai na hora
    const n0 = tempos();
    const s0 = await l.ler();
    await dormir(2000);
    const n1 = tempos();
    const s1 = await l.ler();
    const nosso = calcularComputador(s0, s1, os.cpus().length);
    const doNode = 100 * (1 - (n1.parado - n0.parado) / (n1.total - n0.total));
    t.diagnostic(`processo ocioso ${nosso?.toFixed(1)}%, núcleos pelo Node ${doNode.toFixed(1)}%`);
    assert.ok(nosso !== undefined && nosso >= 0 && nosso <= 100, String(nosso));
    assert.ok(Math.abs(nosso - doNode) <= 15, `processo ocioso ${nosso.toFixed(1)}%, núcleos pelo Node ${doNode.toFixed(1)}%`);
  } finally { l.parar(); }
});
