import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AVISO_SEM_TRANSCRIPT, AVISO_TRUNCADO, LeitorTranscript, caminhoRealDentroDaRaiz } from '../src/main/subagentes/leitor-transcript.ts';
import { formatarLinhaTranscript } from '../src/main/subagentes/transcript.ts';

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
  const leitor = new LeitorTranscript({ arquivo, aoTexto: (t) => partes.push(t), intervaloMs: 20, ...extra });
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
    const esperado = linhasFx.map(formatarLinhaTranscript).join('');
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
    assert.equal(m.texto(), linhasFx.slice(0, 4).map(formatarLinhaTranscript).join(''));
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
    assert.equal(m.texto(), 'primeiro\r\nsegundo\r\n');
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
    assert.equal(m.texto(), 'primeiro\r\nsegundo\r\n');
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

test('parar de dentro do aoTexto: nenhuma entrega depois dela', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const arquivo = join(dir, 'agent-a1.jsonl');
  const partes: string[] = [];
  const leitor: LeitorTranscript = new LeitorTranscript({ arquivo, intervaloMs: 20, limiteBytes: 1000, aoTexto: (t) => { partes.push(t); leitor.parar(); } });
  try {
    writeFileSync(arquivo, [msg('um'), msg('dois'), msg('tres')].join('\n') + '\n');
    leitor.iniciar();
    leitor.finalizar();
    await pausa(80);
    assert.equal(partes.length, 1);
    assert.equal(partes.join(''), 'um\r\ndois\r\ntres\r\n'.slice(0, partes.join('').length));
  } finally { leitor.parar(); rmSync(dir, { recursive: true, force: true }); }
});

test('finalizar de dentro do aoTexto: sem repetir, sem perder e sem reentrada', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const arquivo = join(dir, 'agent-a1.jsonl');
  const partes: string[] = [];
  let chamadas = 0;
  const leitor: LeitorTranscript = new LeitorTranscript({
    arquivo, intervaloMs: 20,
    aoTexto: (t) => { partes.push(t); if (++chamadas === 1) { appendFileSync(arquivo, msg('tres') + '\n'); leitor.finalizar(); leitor.finalizar(); } },
  });
  try {
    writeFileSync(arquivo, msg('um') + '\n' + msg('dois') + '\n');
    leitor.iniciar();
    await esperar(() => partes.join('').includes('tres'));
    await pausa(80);
    assert.equal(partes.join(''), 'um\r\ndois\r\ntres\r\n');
    assert.equal(temporizadores(), 0, 'finalizar de dentro soltou o temporizador');
  } finally { leitor.parar(); rmSync(dir, { recursive: true, force: true }); }
});

test('aoTexto que lança não impede as entregas seguintes nem derruba o temporizador', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'leitor-'));
  const arquivo = join(dir, 'agent-a1.jsonl');
  const partes: string[] = [];
  const leitor = new LeitorTranscript({ arquivo, intervaloMs: 20, aoTexto: (t) => { partes.push(t); if (partes.length === 1) throw new Error('consumidor'); } });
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
