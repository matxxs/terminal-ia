// edicoes.ts (a edição guardada de cada arquivo) com um main falso que confere a versão como gravarNoLugar: salvar duas vezes
// ao mesmo tempo, a geração que diz que uma leitura ficou velha, o formato mandado ao main e o erro do "Salvar sozinho".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { LeituraArquivo } from '../src/shared/arquivos.ts';

const h = (t: string): string => createHash('sha256').update(t).digest('hex');
let disco = '';
let recusa: { erro: string; codigo?: string } | null = null;
const gravados: { texto: string; versao: string; formato: unknown }[] = [];
const avisados: string[] = [];
const g = globalThis as unknown as Record<string, unknown>;
g.document = {
  getElementById: (id: string) => (id === 'avisos' ? { append: (x: { textContent: string }) => { avisados.push(x.textContent); } } : null),
  createElement: () => ({ setAttribute() {}, remove() {}, className: '', textContent: '' }),
};
g.window = { api: { arquivos: {
  naoSalvos: async () => ({ ok: true, dados: null }),
  gravar: async (_p: number, _c: string, texto: string, versao: string, formato: unknown) => {
    await new Promise((r) => setTimeout(r, 20)); // um disco devagar
    if (recusa) return { ok: false, ...recusa };
    if (h(disco) !== versao) return { ok: false, erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' };
    disco = texto;
    gravados.push({ texto, versao, formato });
    return { ok: true, dados: { versao: h(texto), codificacao: 'Windows-1252' } };
  },
} } };
const m = await import('../src/renderer/arquivos/edicoes.ts');

let n = 0;
function nova(texto: string, codificacao: 'UTF-8' | 'ASCII' | 'Windows-1252' = 'UTF-8') {
  disco = texto;
  recusa = null;
  gravados.length = 0;
  avisados.length = 0;
  const l = { tipo: 'texto', texto, codificacao, cortado: null, marca: null, trechos: null, git: 'sim', demais: false, versao: h(texto),
    quebra: 'LF', bloqueio: null } satisfies Extract<LeituraArquivo, { tipo: 'texto' }>;
  return m.comecarEdicao(1, `x${++n}.txt`, l);
}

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
