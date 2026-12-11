// edicoes.ts (a edição guardada de cada arquivo) com um main falso que confere a versão como gravarNoLugar: salvar duas vezes
// ao mesmo tempo, a geração que diz que uma leitura ficou velha, o formato mandado ao main, o erro do "Salvar sozinho", a
// mesma versão lida de outro jeito, o "mudou" sem nada mudado e o pedido de sair que chega de novo enquanto a página libera.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Codificacao, LeituraArquivo } from '../src/shared/arquivos.ts';

type Texto = Extract<LeituraArquivo, { tipo: 'texto' }>;
const h = (t: string): string => createHash('sha256').update(t).digest('hex');
const MUDOU = { erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' };
let disco = '';
/** Como o main lê o disco agora. */
let codDisco: Codificacao = 'UTF-8';
let recusa: { erro: string; codigo?: string } | null = null;
/** Recusa só o próximo gravar. */
let recusaUnica: { erro: string; codigo?: string } | null = null;
let tentativas = 0;
const gravados: { texto: string; versao: string; formato: unknown }[] = [];
const avisados: string[] = [];
let pedidoDeSair: (() => void) | null = null;
let podeSairChamadas = 0;
let aoPodeSair = (): void => {};
const g = globalThis as unknown as Record<string, unknown>;
g.document = {
  getElementById: (id: string) => (id === 'avisos' ? { append: (x: { textContent: string }) => { avisados.push(x.textContent); } } : null),
  createElement: () => ({ setAttribute() {}, remove() {}, className: '', textContent: '' }),
};
g.window = { api: { arquivos: {
  naoSalvos: async () => ({ ok: true, dados: null }),
  gravar: async (_p: number, _c: string, texto: string, versao: string, formato: unknown) => {
    tentativas++;
    await new Promise((r) => setTimeout(r, 20)); // um disco devagar
    const r1 = recusaUnica;
    recusaUnica = null;
    if (r1) return { ok: false, ...r1 };
    if (recusa) return { ok: false, ...recusa };
    if (h(disco) !== versao) return { ok: false, ...MUDOU };
    disco = texto;
    gravados.push({ texto, versao, formato });
    return { ok: true, dados: { versao: h(texto), codificacao: 'Windows-1252' } };
  },
  ler: async () => ({ ok: true, dados: leitura(disco, codDisco) }),
  podeSair: async () => { podeSairChamadas++; aoPodeSair(); return { ok: true, dados: null }; },
  aoPedirParaSair: (cb: () => void) => { pedidoDeSair = cb; return () => {}; },
} } };
const m = await import('../src/renderer/arquivos/edicoes.ts');

function leitura(texto: string, codificacao: Codificacao, versao = h(texto)): Texto {
  return { tipo: 'texto', texto, codificacao, cortado: null, marca: null, trechos: null, git: 'sim', demais: false, versao, quebra: 'LF', bloqueio: null };
}
let n = 0;
function nova(texto: string, codificacao: 'UTF-8' | 'ASCII' | 'Windows-1252' = 'UTF-8') {
  disco = texto;
  codDisco = codificacao;
  recusa = null;
  recusaUnica = null;
  tentativas = 0;
  gravados.length = 0;
  avisados.length = 0;
  return m.comecarEdicao(1, `x${++n}.txt`, leitura(texto, codificacao));
}
const ate = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(cond());
};

test('dois salvar ao mesmo tempo (Ctrl+S durante o "Salvar sozinho"): o segundo espera o primeiro e usa a versão nova', async () => {
  const e = nova('a\n');
  e.texto = 'a\nb\n';
  const [p1, p2] = [m.salvar(e), m.salvar(e)];
  assert.deepEqual([await p1, await p2, e.mudouNoDisco, gravados.length], ['salvo', 'salvo', false, 1]);
  // digitou mais enquanto o primeiro gravava: o segundo grava o texto novo, por cima da versão que o primeiro deixou
  e.texto = 'a\nb\nc\n';
  const q1 = m.salvar(e);
  e.texto = 'a\nb\nc\nd\n';
  const q2 = m.salvar(e);
  assert.deepEqual([await q1, await q2, e.mudouNoDisco, disco], ['salvo', 'salvo', false, 'a\nb\nc\nd\n']);
  assert.equal(gravados.at(-1)!.versao, h('a\nb\nc\n'));
});

test('a geração muda a cada salvar que gravou, descartar e ficar com a do disco; o que não gravou não muda', async () => {
  const e = nova('a\n');
  const g0 = e.geracao;
  e.texto = 'b\n';
  assert.equal(await m.salvar(e), 'salvo');
  assert.equal(e.geracao, g0 + 1);
  assert.equal(await m.salvar(e), 'salvo', 'nada novo: não grava');
  assert.equal(e.geracao, g0 + 1);
  e.texto = 'c\n';
  disco = 'outro programa\n';
  assert.equal(await m.salvar(e), 'mudou');
  assert.equal(e.geracao, g0 + 1);
  m.descartar(e);
  assert.equal(e.geracao, g0 + 2);
});

test('salvar manda ao main como o texto foi lido e a codificação escolhida; o main diz em que formato o arquivo ficou', async () => {
  const e = nova('unit u;\n', 'ASCII');
  e.texto = 'unit u; // ação\n';
  assert.equal(await m.salvar(e), 'salvo');
  assert.deepEqual(gravados[0]!.formato, { lida: 'ASCII', escolha: null });
  assert.equal(e.codificacao, 'Windows-1252', 'o rodapé passa a dizer o formato novo');
  const f = nova('notas\n', 'ASCII');
  m.definirEscolha(f, 'UTF-8');
  f.texto = 'notas ç\n';
  await m.salvar(f);
  assert.deepEqual(gravados[0]!.formato, { lida: 'ASCII', escolha: 'UTF-8' });
});

test('calado ("Salvar sozinho"): o erro fica na edição, sem aviso a cada pausa, e só volta a tentar com outro texto', async () => {
  const e = nova('ação\n', 'Windows-1252');
  e.texto = 'ação 中\n';
  assert.equal(await m.salvar(e, { calado: true }), 'erro');
  assert.deepEqual(e.problema, { texto: 'ação 中\n', erro: 'O caractere “中” (linha 1) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.', escolher: false });
  assert.deepEqual([avisados, gravados.length], [[], 0]);
  assert.equal(await m.salvar(e, { calado: true }), 'erro', 'o mesmo texto: nem tenta');
  // o erro que vem do main (a escolha da codificação)
  const f = nova('notas\n', 'ASCII');
  f.texto = 'notas ç\n';
  recusa = { erro: 'Escolha a codificação para salvar notas.txt.', codigo: 'codificacao' };
  assert.equal(await m.salvar(f, { calado: true }), 'escolher');
  assert.deepEqual([f.problema?.escolher, avisados], [true, []]);
  recusa = null;
  f.texto = 'notas çç\n';
  m.definirEscolha(f, 'Windows-1252');
  assert.equal(await m.salvar(f, { calado: true }), 'salvo');
  assert.equal(f.problema, null);
});

test('a mesma versão lida de outro jeito (o main passou a ler os bytes como Windows-1252): sem mudanças, fica a do disco; com elas, conflito à vista', () => {
  const e = nova('Aé\n');
  assert.equal(m.aoLerDoDisco(e, leitura('AÃ©\n', 'Windows-1252', e.base.versao)), 'trocou');
  assert.deepEqual([e.texto, e.base.texto, e.codificacao, e.mudouNoDisco], ['AÃ©\n', 'AÃ©\n', 'Windows-1252', false]);
  const f = nova('Aé\n');
  f.texto = 'Aé mais\n';
  assert.equal(m.aoLerDoDisco(f, leitura('AÃ©\n', 'Windows-1252', f.base.versao)), 'conflito');
  assert.deepEqual([f.texto, f.codificacao, f.mudouNoDisco], ['Aé mais\n', 'UTF-8', true]);
  // a mesma versão, lida do mesmo jeito: nada a fazer
  const k = nova('Aé\n');
  k.texto = 'Aé mais\n';
  assert.deepEqual([m.aoLerDoDisco(k, leitura('Aé\n', 'UTF-8')), k.mudouNoDisco], ['igual', false]);
});

test('"mudou" com o disco igual ao que a aba leu, lido do mesmo jeito: salva de novo, uma vez; se o main recusa outra vez, diz, e não volta em silêncio', async () => {
  const e = nova('a\n');
  e.texto = 'a\nb\n';
  recusaUnica = MUDOU; // o arquivo mudou e voltou entre o pedido e a gravação (ou o main tinha esquecido como leu)
  assert.equal(await m.salvarResolvendo(e), true);
  assert.deepEqual([tentativas, disco, e.mudouNoDisco, avisados], [2, 'a\nb\n', false, []]);
  // recusado sempre: duas tentativas, e um aviso de erro
  const f = nova('a\n');
  f.texto = 'a\nc\n';
  recusa = MUDOU;
  assert.equal(await m.salvarResolvendo(f), false);
  assert.equal(tentativas, 2);
  assert.deepEqual(avisados, ['Não foi possível salvar x' + n + '.txt: o app não conseguiu conferir o arquivo no disco. Tente de novo.']);
  assert.deepEqual([disco, f.texto, f.mudouNoDisco], ['a\n', 'a\nc\n', false]);
});

test('sair: o main pede de novo enquanto a página libera (algo ficou sem salvar no meio): a página pergunta de novo, depois', async () => {
  m.esquecerEdicoesDoProjeto(1);
  m.instalarSaida();
  const pedir = pedidoDeSair!;
  podeSairChamadas = 0;
  // ao receber podeSair, o main ainda vê arquivo sem salvar e pede de novo, antes de responder ao podeSair
  aoPodeSair = () => { if (podeSairChamadas === 1) pedir(); };
  pedir();
  await ate(() => podeSairChamadas === 2);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(podeSairChamadas, 2, 'pergunta de novo uma vez, sem laço');
  aoPodeSair = () => {};
});
