import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, rmdirSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AVISO_ABANDONADO, AVISO_SEM_TRANSCRIPT, AVISO_TRUNCADO, LeitorTranscript } from '../src/main/subagentes/leitor-transcript.ts';
import { caminhoRealDentroDaRaiz } from '../src/main/subagentes/raiz.ts';
import { criarFormatadorTranscript } from '../src/main/subagentes/transcript.ts';

const linhasFx = readFileSync(new URL('./fixtures/subagente/transcript-agente.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean);
const esperar = async (cond: () => boolean, ms = 3000) => {
  const fim = Date.now() + ms;
  while (!cond()) { if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((r) => setTimeout(r, 10)); }
};
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msg = (t: string) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } });
function montar(extra: Partial<ConstructorParameters<typeof LeitorTranscript>[0]> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const arquivo = join(dir, 'agent-a1.jsonl');
  const partes: string[] = [];
  const leitor = new LeitorTranscript({ arquivo, raiz: dir, aoTexto: (t) => partes.push(t), intervaloMs: 20, ...extra });
  return { dir, arquivo, partes, leitor, texto: () => partes.join(''), limpar: () => { leitor.parar(); rmSync(dir, { recursive: true, force: true }); } };
}
const soltar = (p: string) => { try { rmdirSync(p); } catch { try { unlinkSync(p); } catch { /* não é link */ } } };
// Temporizadores de intervalo ainda armados (o do leitor é unref, então getActiveResourcesInfo não o mostra).
const armados = new Set<unknown>();
const setOriginal = globalThis.setInterval;
const clearOriginal = globalThis.clearInterval;
globalThis.setInterval = ((...a: Parameters<typeof setInterval>) => { const t = setOriginal(...a); armados.add(t); return t; }) as typeof setInterval;
globalThis.clearInterval = ((t: Parameters<typeof clearInterval>[0]) => { armados.delete(t); clearOriginal(t); }) as typeof clearInterval;
const temporizadores = () => armados.size;

test('lê aos poucos, sem repetir, e finalizar entrega o resto na hora', async () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, linhasFx.slice(0, 2).join('\n') + '\n');
    m.leitor.iniciar();
    await esperar(() => m.texto().includes('Tarefa'));
    appendFileSync(m.arquivo, linhasFx.slice(2).join('\n') + '\n');
    m.leitor.finalizar();
    const f = criarFormatadorTranscript();
    const esperado = linhasFx.map((l) => f(l)).join('');
    assert.equal(m.texto(), esperado);
    assert.equal(m.texto().split('Tarefa').length, 2, 'Tarefa aparece uma vez');
  } finally { m.limpar(); }
});

test('linha cortada no meio só sai quando completa; finalizar aproveita a última sem \\n', async () => {
  const m = montar();
  try {
    const l = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'olá, mundo' }] } });
    writeFileSync(m.arquivo, l.slice(0, 30));
    m.leitor.iniciar();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(m.texto(), '');
    appendFileSync(m.arquivo, l.slice(30));
    m.leitor.finalizar();
    assert.equal(m.texto(), 'olá, mundo\r\n');
  } finally { m.limpar(); }
});

test('arquivo que demora a aparecer: avisa uma vez e depois lê', async () => {
  const m = montar({ esperaArquivoMs: 50 });
  try {
    m.leitor.iniciar();
    await esperar(() => m.texto().includes(AVISO_SEM_TRANSCRIPT));
    await new Promise((r) => setTimeout(r, 80));
    writeFileSync(m.arquivo, linhasFx[0] + '\n');
    await esperar(() => m.texto().includes('Tarefa'));
    assert.equal(m.texto().split(AVISO_SEM_TRANSCRIPT).length, 2);
  } finally { m.limpar(); }
});

test('passou do limite: avisa uma vez e para de entregar', () => {
  const m = montar({ limiteBytes: 100 });
  try {
    const l = (t: string) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } });
    writeFileSync(m.arquivo, [l('a'.repeat(60)), l('b'.repeat(60)), l('c'.repeat(10))].join('\n') + '\n');
    m.leitor.iniciar();
    m.leitor.finalizar();
    assert.ok(m.texto().startsWith('a'.repeat(60)));
    assert.ok(m.texto().endsWith(AVISO_TRUNCADO));
    assert.equal(m.texto().includes('c'.repeat(10)), false);
    assert.equal(m.texto().split(AVISO_TRUNCADO).length, 2);
  } finally { m.limpar(); }
});

test('o limite conta bytes, não caracteres', () => {
  const m = montar({ limiteBytes: 100 });
  try {
    writeFileSync(m.arquivo, [msg('é'.repeat(40)), msg('ã'.repeat(40))].join('\n') + '\n');
    m.leitor.iniciar();
    m.leitor.finalizar();
    assert.ok(m.texto().includes('é'.repeat(40)));
    assert.equal(m.texto().includes('ã'), false);
    assert.ok(m.texto().endsWith(AVISO_TRUNCADO));
  } finally { m.limpar(); }
});

test('linha bruta maior que o limite é pulada e a seguinte sai', () => {
  const m = montar({ maxLinhaBruta: 1000 });
  try {
    const grande = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'z'.repeat(5000) }] } });
    const ok = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'depois' }] } });
    writeFileSync(m.arquivo, grande + '\n' + ok + '\n');
    m.leitor.iniciar();
    m.leitor.finalizar();
    assert.equal(m.texto(), 'depois\r\n');
  } finally { m.limpar(); }
});

test('linha grande que chega aos pedaços é descartada inteira e a seguinte sai', async () => {
  const m = montar({ maxLinhaBruta: 1000 });
  try {
    const grande = msg('z'.repeat(5000));
    writeFileSync(m.arquivo, grande.slice(0, 2500));
    m.leitor.iniciar();
    await pausa(80);
    appendFileSync(m.arquivo, grande.slice(2500) + '\n' + msg('depois') + '\n');
    m.leitor.finalizar();
    assert.equal(m.texto(), 'depois\r\n');
  } finally { m.limpar(); }
});

test('parar não lê mais nada', async () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, '');
    m.leitor.iniciar();
    m.leitor.parar();
    appendFileSync(m.arquivo, linhasFx[0] + '\n');
    await new Promise((r) => setTimeout(r, 80));
    m.leitor.finalizar();
    assert.equal(m.texto(), '');
  } finally { m.limpar(); }
});

test('caractere de vários bytes cortado entre duas escritas sai inteiro, em qualquer ponto de corte', async () => {
  const m = montar();
  try {
    const linha = Buffer.from(msg('ação 😀 útil') + '\n', 'utf8');
    writeFileSync(m.arquivo, '');
    m.leitor.iniciar();
    for (let i = 0; i < linha.length; i++) {
      appendFileSync(m.arquivo, linha.subarray(i, i + 1));
      if (i % 7 === 0) await pausa(25); // deixa o temporizador ler no meio da linha
    }
    m.leitor.finalizar();
    assert.equal(m.texto(), 'ação 😀 útil\r\n');
  } finally { m.limpar(); }
});

test('byte a byte, sem repetir nem perder, o resultado é o mesmo do arquivo inteiro', async () => {
  const m = montar();
  try {
    const bytes = Buffer.from(linhasFx.slice(0, 4).join('\n') + '\n', 'utf8');
    writeFileSync(m.arquivo, '');
    m.leitor.iniciar();
    for (let i = 0; i < bytes.length; i += 997) { appendFileSync(m.arquivo, bytes.subarray(i, i + 997)); await pausa(3); }
    m.leitor.finalizar();
    const f = criarFormatadorTranscript();
    assert.equal(m.texto(), linhasFx.slice(0, 4).map((l) => f(l)).join(''));
  } finally { m.limpar(); }
});

test('linhas ruins e de tipo desconhecido são puladas sem parar a leitura', () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, ['{quebrado', '', '\x00\x01', JSON.stringify({ type: 'coisa-nova' }), msg('ok')].join('\n') + '\n');
    m.leitor.iniciar();
    m.leitor.finalizar();
    assert.equal(m.texto(), 'ok\r\n');
  } finally { m.limpar(); }
});

test('arquivo substituído ou encolhido: não repete o que já saiu', async () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, msg('primeiro') + '\n' + msg('segundo') + '\n');
    m.leitor.iniciar();
    await esperar(() => m.texto().includes('segundo'));
    rmSync(m.arquivo);
    writeFileSync(m.arquivo, msg('novo') + '\n' + msg('x'.repeat(200)) + '\n'); // maior que o antigo
    await pausa(100);
    m.leitor.finalizar();
    assert.equal(m.texto(), 'primeiro\r\nsegundo\r\n' + AVISO_ABANDONADO);
  } finally { m.limpar(); }
});

test('arquivo truncado no mesmo lugar: não repete', async () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, msg('primeiro') + '\n' + msg('segundo') + '\n');
    m.leitor.iniciar();
    await esperar(() => m.texto().includes('segundo'));
    writeFileSync(m.arquivo, msg('a') + '\n');
    await pausa(100);
    m.leitor.finalizar();
    assert.equal(m.texto(), 'primeiro\r\nsegundo\r\n' + AVISO_ABANDONADO);
  } finally { m.limpar(); }
});

test('um diretório no lugar do arquivo não derruba nem entrega nada', async () => {
  const m = montar();
  try {
    mkdirSync(m.arquivo);
    m.leitor.iniciar();
    await pausa(80);
    m.leitor.finalizar();
    assert.equal(m.texto(), '');
  } finally { m.limpar(); }
});

test('finalizar e parar chamados duas vezes, em qualquer ordem, não repetem nem quebram', () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, msg('um') + '\n');
    m.leitor.iniciar();
    m.leitor.iniciar();
    m.leitor.finalizar();
    m.leitor.finalizar();
    m.leitor.parar();
    m.leitor.parar();
    m.leitor.finalizar();
    m.leitor.iniciar();
    assert.equal(m.texto(), 'um\r\n');
  } finally { m.limpar(); }
});

test('finalizar liberta o temporizador; nada é entregue depois', async () => {
  const antes = temporizadores();
  const m = montar();
  try {
    writeFileSync(m.arquivo, msg('um') + '\n');
    m.leitor.iniciar();
    assert.ok(temporizadores() > antes, 'iniciar cria o temporizador');
    m.leitor.finalizar();
    assert.equal(temporizadores(), antes, 'finalizar liberta');
    appendFileSync(m.arquivo, msg('dois') + '\n');
    await pausa(100);
    assert.equal(m.texto(), 'um\r\n');
  } finally { m.limpar(); }
});

test('parar liberta o temporizador mesmo sem arquivo', () => {
  const antes = temporizadores();
  const m = montar();
  try {
    m.leitor.iniciar();
    m.leitor.parar();
    assert.equal(temporizadores(), antes);
  } finally { m.limpar(); }
});

test('parar de dentro do aoTexto: o que estava na fila não é entregue', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const arquivo = join(dir, 'agent-a1.jsonl');
  const partes: string[] = [];
  // limite curto: a leitura enfileira o texto e depois o aviso de truncado (duas entregas pendentes)
  const leitor: LeitorTranscript = new LeitorTranscript({ arquivo, raiz: dir, intervaloMs: 20, limiteBytes: 100, aoTexto: (t) => { partes.push(t); leitor.parar(); } });
  try {
    writeFileSync(arquivo, [msg('a'.repeat(60)), msg('b'.repeat(60))].join('\n') + '\n');
    leitor.iniciar();
    leitor.finalizar();
    await pausa(80);
    assert.equal(partes.length, 1);
    assert.ok(partes[0]?.startsWith('a'.repeat(60)));
    assert.equal(partes.join('').includes(AVISO_TRUNCADO), false);
  } finally { leitor.parar(); rmSync(dir, { recursive: true, force: true }); }
});

test('finalizar de dentro do aoTexto: sem repetir, sem perder e sem reentrada', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const arquivo = join(dir, 'agent-a1.jsonl');
  const partes: string[] = [];
  let chamadas = 0;
  let aoVoltar = '';
  const leitor: LeitorTranscript = new LeitorTranscript({
    arquivo, raiz: dir, intervaloMs: 20,
    aoTexto: (t) => { partes.push(t); if (++chamadas === 1) { appendFileSync(arquivo, msg('tres') + '\n'); leitor.finalizar(); leitor.finalizar(); aoVoltar = partes.join(''); } },
  });
  try {
    writeFileSync(arquivo, msg('um') + '\n' + msg('dois') + '\n');
    leitor.iniciar();
    await esperar(() => partes.join('').includes('tres'));
    await pausa(80);
    assert.equal(aoVoltar, 'um\r\ndois\r\ntres\r\n', 'tudo entregue antes de finalizar voltar');
    assert.equal(partes.join(''), 'um\r\ndois\r\ntres\r\n');
    assert.equal(temporizadores(), 0, 'finalizar de dentro soltou o temporizador');
  } finally { leitor.parar(); rmSync(dir, { recursive: true, force: true }); }
});

test('aoTexto que lança não impede as entregas seguintes nem derruba o temporizador', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const arquivo = join(dir, 'agent-a1.jsonl');
  const partes: string[] = [];
  const leitor = new LeitorTranscript({ arquivo, raiz: dir, intervaloMs: 20, aoTexto: (t) => { partes.push(t); if (partes.length === 1) throw new Error('consumidor'); } });
  try {
    writeFileSync(arquivo, msg('um') + '\n');
    leitor.iniciar();
    await esperar(() => partes.length === 1);
    appendFileSync(arquivo, msg('dois') + '\n');
    await esperar(() => partes.length === 2);
    assert.equal(partes.join(''), 'um\r\ndois\r\n');
  } finally { leitor.parar(); rmSync(dir, { recursive: true, force: true }); }
});

test('o relógio injetado decide quando avisar que o arquivo não apareceu', () => {
  let agora = 1000;
  const m = montar({ esperaArquivoMs: 5000, agora: () => agora });
  try {
    m.leitor.iniciar();
    assert.equal(m.texto(), '');
    agora += 6000;
    m.leitor.finalizar();
    assert.equal(m.texto(), AVISO_SEM_TRANSCRIPT);
  } finally { m.limpar(); }
});

test('texto do transcript com escape chega limpo ao aoTexto', () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, msg('oi \x1b[2J\x1b]0;x\x07 fim') + '\n');
    m.leitor.iniciar();
    m.leitor.finalizar();
    assert.equal(m.texto(), 'oi  fim\r\n');
  } finally { m.limpar(); }
});

test('caminhoRealDentroDaRaiz: aceita arquivo que ainda não existe, recusa link que sai da raiz', () => {
  const base = mkdtempSync(join(tmpdir(), 'raiz-'));
  const raiz = join(base, 'projects');
  const fora = join(base, 'fora');
  mkdirSync(join(raiz, 'proj', 'sess'), { recursive: true });
  mkdirSync(join(fora, 'subagents'), { recursive: true });
  writeFileSync(join(fora, 'subagents', 'agent-a1.jsonl'), msg('segredo') + '\n');
  try {
    const bom = join(raiz, 'proj', 'sess', 'subagents', 'agent-a1.jsonl');
    assert.ok(caminhoRealDentroDaRaiz(bom, raiz), 'pasta subagents ainda não existe');
    writeFileSync(join(raiz, 'proj', 'sess', 'x.jsonl'), '');
    assert.ok(caminhoRealDentroDaRaiz(join(raiz, 'proj', 'sess', 'x.jsonl'), raiz), 'arquivo existente');
    assert.equal(caminhoRealDentroDaRaiz(join(base, 'fora', 'subagents', 'agent-a1.jsonl'), raiz), null, 'fora da raiz');
    // junção (não exige privilégio no Windows) no lugar da pasta subagents
    symlinkSync(fora, join(raiz, 'proj', 'sess', 'subagents'), 'junction');
    assert.equal(caminhoRealDentroDaRaiz(bom, raiz), null, 'junção que sai da raiz');
    soltar(join(raiz, 'proj', 'sess', 'subagents'));
    // junção na pasta do projeto, e arquivo ainda inexistente por baixo dela
    rmSync(join(raiz, 'proj', 'sess'), { recursive: true });
    symlinkSync(fora, join(raiz, 'proj', 'sess'), 'junction');
    assert.equal(caminhoRealDentroDaRaiz(bom, raiz), null, 'junção no meio do caminho');
    assert.equal(caminhoRealDentroDaRaiz(join(raiz, 'proj', 'sess', 'subagents', 'nao-existe.jsonl'), raiz), null, 'inexistente sob junção');
    // link de arquivo
    soltar(join(raiz, 'proj', 'sess'));
    mkdirSync(join(raiz, 'proj', 'sess', 'subagents'), { recursive: true });
    try {
      symlinkSync(join(fora, 'subagents', 'agent-a1.jsonl'), bom, 'file');
      assert.equal(caminhoRealDentroDaRaiz(bom, raiz), null, 'link de arquivo que sai da raiz');
    } catch { /* sem privilégio para link de arquivo: a junção acima já cobre */ }
    assert.equal(caminhoRealDentroDaRaiz(bom, join(base, 'inexistente')), null, 'raiz inexistente');
  } finally {
    for (const l of [join(raiz, 'proj', 'sess', 'subagents'), join(raiz, 'proj', 'sess')]) { soltar(l); }
    rmSync(join(raiz, 'proj', 'sess', 'subagents', 'agent-a1.jsonl'), { force: true });
    rmSync(base, { recursive: true, force: true });
  }
});

// ---- rodada de correção 1 ----

const comJuncao = () => {
  const base = mkdtempSync(join(tmpdir(), 'raiz-'));
  const raiz = join(base, 'projects');
  const fora = join(base, 'fora');
  mkdirSync(join(raiz, 'proj', 'sess'), { recursive: true });
  mkdirSync(fora, { recursive: true });
  writeFileSync(join(fora, 'agent-a1.jsonl'), msg('segredo de fora') + '\n');
  const alvo = join(raiz, 'proj', 'sess', 'subagents');
  return { base, raiz, fora, alvo, arquivo: join(alvo, 'agent-a1.jsonl'), limpar: () => { soltar(alvo); rmSync(base, { recursive: true, force: true }); } };
};

test('pasta subagents que vira junção para fora da raiz depois do início: nada de fora é entregue', async () => {
  const c = comJuncao();
  const partes: string[] = [];
  const leitor = new LeitorTranscript({ arquivo: c.arquivo, raiz: c.raiz, aoTexto: (t) => partes.push(t), intervaloMs: 20 });
  try {
    leitor.iniciar();                                   // subagents ainda não existe
    symlinkSync(c.fora, c.alvo, 'junction');
    await esperar(() => partes.join('').includes(AVISO_ABANDONADO));
    leitor.finalizar();
    assert.equal(partes.join('').includes('segredo'), false);
    assert.equal(partes.join(''), AVISO_ABANDONADO);
  } finally { leitor.parar(); c.limpar(); }
});

test('finalizar também recusa a junção para fora da raiz', () => {
  const c = comJuncao();
  const partes: string[] = [];
  const leitor = new LeitorTranscript({ arquivo: c.arquivo, raiz: c.raiz, aoTexto: (t) => partes.push(t), intervaloMs: 20 });
  try {
    leitor.iniciar();
    symlinkSync(c.fora, c.alvo, 'junction');
    leitor.finalizar();
    assert.equal(partes.join(''), AVISO_ABANDONADO);
  } finally { leitor.parar(); c.limpar(); }
});

test('raiz que ainda não existe não é erro; arquivo sob a raiz (ou sob raiz que é junção) é lido', async () => {
  const base = mkdtempSync(join(tmpdir(), 'raiz-'));
  const real = join(base, 'real');
  const raiz = join(base, 'projects');
  mkdirSync(real);
  const partes: string[] = [];
  const arquivo = join(raiz, 'p', 'agent-a1.jsonl');
  const leitor = new LeitorTranscript({ arquivo, raiz, aoTexto: (t) => partes.push(t), intervaloMs: 20 });
  try {
    leitor.iniciar();
    await pausa(60);
    assert.equal(partes.length, 0, 'sem raiz nem arquivo: nada, e sem abandonar');
    symlinkSync(real, raiz, 'junction');                // a própria raiz é uma junção
    mkdirSync(join(real, 'p'));
    writeFileSync(arquivo, msg('lido') + '\n');
    await esperar(() => partes.join('').includes('lido'));
    assert.equal(partes.join(''), 'lido\r\n');
  } finally { leitor.parar(); soltar(raiz); rmSync(base, { recursive: true, force: true }); }
});

test('linha que faz o formatador lançar é pulada, no polling e no finalizar', async () => {
  const ruim = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: [{ type: 'text', text: { toString: 0, valueOf: 0 } }] }] } });
  const fundo = '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"x","input":' + '['.repeat(20000) + ']'.repeat(20000) + '}]}}';
  const m = montar();
  try {
    writeFileSync(m.arquivo, [msg('antes'), ruim, fundo, msg('depois')].join('\n') + '\n');
    m.leitor.iniciar();
    await esperar(() => m.texto().includes('depois'));
    assert.equal(m.texto(), 'antes\r\ndepois\r\n');
    appendFileSync(m.arquivo, [ruim, msg('no fim')].join('\n'));      // última linha sem \n, depois de uma ruim
    m.leitor.finalizar();
    assert.equal(m.texto(), 'antes\r\ndepois\r\nno fim\r\n');
  } finally { m.limpar(); }
  const n = montar();
  try {
    writeFileSync(n.arquivo, msg('um') + '\n' + ruim);                 // a ruim é a última, sem \n
    n.leitor.iniciar();
    n.leitor.finalizar();
    assert.equal(n.texto(), 'um\r\n');
  } finally { n.limpar(); }
});

test('finalizar lê além de 1 MB', () => {
  const m = montar({ limiteBytes: 50 * 1024 * 1024 });
  try {
    const linhas = Array.from({ length: 16000 }, (_, i) => msg(`linha ${String(i).padStart(5, '0')} ${'x'.repeat(100)}`));
    writeFileSync(m.arquivo, linhas.join('\n') + '\n');
    assert.ok(readFileSync(m.arquivo).length > 1.5 * 1024 * 1024);
    m.leitor.finalizar();
    assert.ok(m.texto().endsWith(`linha 15999 ${'x'.repeat(100)}\r\n`));
    assert.equal(m.texto().split('\r\n').length - 1, 16000);
  } finally { m.limpar(); }
});

test('limite padrão de 200 KB', () => {
  const m = montar();
  try {
    writeFileSync(m.arquivo, Array.from({ length: 400 }, () => msg('k'.repeat(1000))).join('\n') + '\n');
    m.leitor.iniciar();
    m.leitor.finalizar();
    const sem = m.texto().replace(AVISO_TRUNCADO, '');
    assert.ok(m.texto().endsWith(AVISO_TRUNCADO));
    assert.ok(Buffer.byteLength(sem) <= 200 * 1024 && Buffer.byteLength(sem) > 199 * 1024 - 1100, String(Buffer.byteLength(sem)));
  } finally { m.limpar(); }
});

test('limite exato: cabe tudo no limite; um byte a menos trunca', () => {
  const dois = msg('um') + '\n' + msg('dois') + '\n';
  const bytes = Buffer.byteLength('um\r\ndois\r\n');
  const a = montar({ limiteBytes: bytes });
  try {
    writeFileSync(a.arquivo, dois);
    a.leitor.finalizar();
    assert.equal(a.texto(), 'um\r\ndois\r\n');
  } finally { a.limpar(); }
  const b = montar({ limiteBytes: bytes - 1 });
  try {
    writeFileSync(b.arquivo, dois);
    b.leitor.finalizar();
    assert.equal(b.texto(), 'um\r\n' + AVISO_TRUNCADO);
  } finally { b.limpar(); }
});

test('arquivo trocado cujo tamanho antigo cai no começo de uma linha do novo: não entrega o novo', async () => {
  const m = montar();
  try {
    const antigo = msg('primeiro') + '\n' + msg('segundo') + '\n';
    writeFileSync(m.arquivo, antigo);
    m.leitor.iniciar();
    await esperar(() => m.texto().includes('segundo'));
    const tam = Buffer.byteLength(antigo);
    const enchimento = msg('Z'.repeat(tam - 1 - msg('').length));
    assert.equal(Buffer.byteLength(enchimento) + 1, tam);
    writeFileSync(join(m.dir, 'novo.tmp'), enchimento + '\n' + msg('do arquivo novo') + '\n');
    renameSync(m.arquivo, join(m.dir, 'velho.tmp'));           // sem apagar e recriar: o NTFS devolveria a data de criação
    renameSync(join(m.dir, 'novo.tmp'), m.arquivo);
    await esperar(() => m.texto().includes(AVISO_ABANDONADO));
    m.leitor.finalizar();
    assert.equal(m.texto().includes('do arquivo novo'), false);
    assert.equal(m.texto().includes('ZZZ'), false);
  } finally { m.limpar(); }
});

test('arquivo que encolhe e volta a crescer além do offset antigo: não entrega o que veio depois', async () => {
  const m = montar();
  try {
    const antigo = msg('primeiro') + '\n' + msg('segundo') + '\n';
    writeFileSync(m.arquivo, antigo);
    m.leitor.iniciar();
    await esperar(() => m.texto().includes('segundo'));
    truncateSync(m.arquivo, 0);                                // mesmo arquivo (mesmo ino), só encolheu
    await esperar(() => m.texto().includes(AVISO_ABANDONADO));
    const tam = Buffer.byteLength(antigo);
    appendFileSync(m.arquivo, msg('Z'.repeat(tam - 1 - msg('').length)) + '\n' + msg('depois de crescer') + '\n');
    m.leitor.finalizar();
    assert.equal(m.texto().includes('depois de crescer'), false);
  } finally { m.limpar(); }
});

test('todo arquivo aberto é fechado: leitura normal, truncada, abandonada, diretório, finalizar e parar', async () => {
  const abertos = new Set<number>();
  let total = 0;
  const abrir = fs.openSync, fechar = fs.closeSync;
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const alvo = (p: unknown) => typeof p === 'string' && p.startsWith(dir);
  fs.openSync = ((p: never, ...r: never[]) => { const fd = (abrir as (...a: unknown[]) => number)(p, ...r); if (alvo(p)) { abertos.add(fd); total++; } return fd; }) as typeof fs.openSync;
  fs.closeSync = ((fd: number) => { abertos.delete(fd); return fechar(fd); }) as typeof fs.closeSync;
  syncBuiltinESMExports();
  try {
    const cenas: Array<[string, (a: string) => void, Partial<ConstructorParameters<typeof LeitorTranscript>[0]>]> = [
      ['normal', (a) => writeFileSync(a, msg('x') + '\n'), {}],
      ['truncada', (a) => writeFileSync(a, msg('y'.repeat(50)) + '\n'), { limiteBytes: 10 }],
      ['diretório', (a) => mkdirSync(a), {}],
      ['fora da raiz', (a) => writeFileSync(a, msg('z') + '\n'), { raiz: join(dir, 'outra-raiz') }],
    ];
    for (const [nome, preparar, extra] of cenas) {
      const arquivo = join(dir, `agent-${nome.replace(/\W/g, '')}.jsonl`);
      preparar(arquivo);
      const l = new LeitorTranscript({ arquivo, raiz: dir, aoTexto: () => {}, intervaloMs: 10, ...extra });
      l.iniciar();
      await pausa(40);
      l.finalizar();
      l.parar();
      assert.equal(abertos.size, 0, `aberto sobrando: ${nome}`);
    }
    assert.ok(total >= 4, 'o espião viu as aberturas: ' + total);
  } finally {
    fs.openSync = abrir; fs.closeSync = fechar; syncBuiltinESMExports();
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- rodada de correção 2 ----

test('finalizar de dentro do aoTexto entrega também o aviso de truncado antes de voltar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const arquivo = join(dir, 'agent-a1.jsonl');
  const partes: string[] = [];
  let aoVoltar = '';
  const leitor: LeitorTranscript = new LeitorTranscript({
    arquivo, raiz: dir, intervaloMs: 20, limiteBytes: 100,
    aoTexto: (t) => { partes.push(t); if (partes.length === 1) { leitor.finalizar(); aoVoltar = partes.join(''); } },
  });
  try {
    writeFileSync(arquivo, [msg('a'.repeat(60)), msg('b'.repeat(60))].join('\n') + '\n');
    leitor.iniciar();
    assert.ok(aoVoltar.endsWith(AVISO_TRUNCADO), 'aviso entregue antes de finalizar voltar');
    assert.equal(partes.length, 2);
  } finally { leitor.parar(); rmSync(dir, { recursive: true, force: true }); }
});

test('duas linhas de usuário seguidas: Tarefa e depois Mensagem', () => {
  const m = montar();
  try {
    const u = (t: string) => JSON.stringify({ type: 'user', message: { content: t } });
    writeFileSync(m.arquivo, u('primeiro pedido') + '\n' + u('segundo pedido') + '\n');
    m.leitor.iniciar();
    m.leitor.finalizar();
    assert.equal(m.texto(), '\x1b[1mTarefa\x1b[22m\r\nprimeiro pedido\r\n\r\n\x1b[1mMensagem\x1b[22m\r\nsegundo pedido\r\n\r\n');
  } finally { m.limpar(); }
});

test('caminhoRealDentroDaRaiz recusa pasta que só difere por um caractere que vira "k" em minúsculas', () => {
  const base = mkdtempSync(join(tmpdir(), 'raiz-'));
  try {
    mkdirSync(join(base, 'proj-k'));
    const parecida = join(base, 'proj-\u212A');
    if (existsSync(parecida)) return; // o sistema de arquivos trata as duas como a mesma pasta: nada a recusar
    assert.equal(caminhoRealDentroDaRaiz(join(parecida, 'x.jsonl'), join(base, 'proj-k')), null);
    assert.ok(caminhoRealDentroDaRaiz(join(base, 'proj-k', 'x.jsonl'), join(base, 'proj-k')));
  } finally { rmSync(base, { recursive: true, force: true }); }
});
