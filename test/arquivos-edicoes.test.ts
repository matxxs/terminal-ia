// edicoes.ts (a edição guardada de cada arquivo) com um main falso que confere a versão como gravarNoLugar: salvar duas vezes
// ao mesmo tempo, a geração que diz que uma leitura ficou velha, o formato mandado ao main, o erro do "Salvar sozinho", a
// mesma versão lida de outro jeito, o "mudou" sem nada mudado e o pedido de sair que chega de novo enquanto a página libera. E
// fechar (a aba, o projeto, o app): só quando o disco tem o texto do editor, também o que se digitou durante a gravação.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Codificacao, LeituraArquivo } from '../src/shared/arquivos.ts';
import type { Quebra } from '../src/shared/codificar.ts';

type Texto = Extract<LeituraArquivo, { tipo: 'texto' }>;
const h = (t: string): string => createHash('sha256').update(t).digest('hex');
const MUDOU = { erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' };
let disco = '';
/** Nos testes com mais de um arquivo, o disco de cada um; os outros usam `disco`. */
const discos = new Map<string, string>();
/** Como o main lê o disco agora. */
let codDisco: Codificacao = 'UTF-8';
let recusa: { erro: string; codigo?: string } | null = null;
/** Recusa só o próximo gravar. */
let recusaUnica: { erro: string; codigo?: string } | null = null;
let tentativas = 0;
/** A quebra de linha com que o main diz que o arquivo ficou. */
let quebraGravada: Quebra | null = 'LF';
const gravados: { texto: string; versao: string; formato: unknown }[] = [];
const avisados: string[] = [];
let pedidoDeSair: (() => void) | null = null;
let podeSairChamadas = 0;
let aoPodeSair = (): void => {};
/** As contagens de não salvos mandadas ao main. */
const contagens: number[] = [];
const g = globalThis as unknown as Record<string, unknown>;

/** O bastante de um elemento para as janelas (componentes/modal.ts) abrirem e os botões delas valerem. */
class Elemento {
  textContent = '';
  className = '';
  hidden = false;
  disabled = false;
  isConnected = true;
  filhos: Elemento[] = [];
  private ouvintes: [string, (e: unknown) => void][] = [];
  append(...n: Elemento[]): void { this.filhos.push(...n); }
  replaceChildren(...n: Elemento[]): void { this.filhos = n; }
  setAttribute(): void {}
  getAttribute(): null { return null; }
  remove(): void {}
  querySelector(): null { return null; }
  querySelectorAll(): Elemento[] { return this.filhos; }
  addEventListener(tipo: string, f: (e: unknown) => void): void { this.ouvintes.push([tipo, f]); }
  focus(): void { (g.document as { activeElement: unknown }).activeElement = this; }
  clicar(): void { for (const [t, f] of this.ouvintes) if (t === 'click') f({ detail: 1 }); }
}
g.HTMLElement = Elemento;
const pagina: Record<string, Elemento> = {};
for (const id of ['modal-fundo', 'modal', 'modal-titulo', 'modal-corpo', 'modal-acoes', 'principal', 'avisos']) pagina[id] = new Elemento();
pagina['modal-fundo']!.hidden = true;
pagina['avisos']!.append = (x) => { avisados.push(x!.textContent); };
g.document = { activeElement: null, addEventListener() {}, getElementById: (id: string) => pagina[id] ?? null, createElement: () => new Elemento() };
/** O título da janela à vista; null: nenhuma. */
const janela = (): string | null => (pagina['modal-fundo']!.hidden ? null : pagina['modal-titulo']!.textContent);
/** Espera a janela com este título e clica no botão dela. */
async function responder(titulo: string, rotulo: string): Promise<void> {
  await ate(() => janela() === titulo);
  const b = pagina['modal-acoes']!.filhos.find((x) => x.textContent === rotulo);
  assert.ok(b, `${rotulo}: ${pagina['modal-acoes']!.filhos.map((x) => x.textContent).join()}`);
  b.clicar();
}

g.window = { api: { config: { salvar: async () => ({ ok: true, dados: null }) }, arquivos: {
  naoSalvos: async (q: number) => { contagens.push(q); return { ok: true, dados: null }; },
  gravar: async (_p: number, c: string, texto: string, versao: string, formato: unknown) => {
    tentativas++;
    await new Promise((r) => setTimeout(r, 20)); // um disco devagar
    const r1 = recusaUnica;
    recusaUnica = null;
    if (r1) return { ok: false, ...r1 };
    if (recusa) return { ok: false, ...recusa };
    if (h(discos.get(c) ?? disco) !== versao) return { ok: false, ...MUDOU };
    if (discos.has(c)) discos.set(c, texto); else disco = texto;
    gravados.push({ texto, versao, formato });
    return { ok: true, dados: { versao: h(texto), codificacao: 'Windows-1252', quebra: quebraGravada } };
  },
  ler: async () => ({ ok: true, dados: leitura(disco, codDisco) }),
  podeSair: async () => { podeSairChamadas++; aoPodeSair(); return { ok: true, dados: null }; },
  aoPedirParaSair: (cb: () => void) => { pedidoDeSair = cb; return () => {}; },
} } };
const m = await import('../src/renderer/arquivos/edicoes.ts');
const { opcaoSalvar } = await import('../src/renderer/arquivos/opcao-salvar.ts');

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

test('salvar o arquivo que não tinha quebra de linha nenhuma: a edição passa a dizer a que o main gravou', async () => {
  const e = nova('uma');
  e.quebra = null;
  e.texto = 'uma\noutra\n';
  quebraGravada = 'CRLF';
  try {
    assert.equal(await m.salvar(e), 'salvo');
    assert.equal(e.quebra, 'CRLF');
  } finally { quebraGravada = 'LF'; }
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

// ---------- fechar só com o texto do editor no disco ----------

/** Espera a gravação número `q` chegar ao main (que ainda não respondeu). */
const gravando = (q: number): Promise<void> => ate(() => tentativas === q);

test('fechar com "Salvar": o que se digita durante a gravação também é gravado antes de fechar, sem perguntar de novo', async () => {
  const e = nova('a\n');
  e.texto = 'a\nb\n';
  const p = m.podeFechar(e);
  await responder(`Salvar as alterações em ${e.nome}?`, 'Salvar');
  await gravando(1);
  e.texto = 'a\nb\nc\n';
  await gravando(2);
  e.texto = 'a\nb\nc\nd\n'; // e de novo, durante a segunda
  assert.deepEqual([await p, disco, gravados.length, janela()], [true, 'a\nb\nc\nd\n', 3, null]);
});

test('fechar com "Salvar sozinho": idem, sem pergunta nenhuma', async () => {
  await opcaoSalvar.definir(true);
  try {
    const e = nova('a\n');
    e.texto = 'a\nb\n';
    const p = m.podeFechar(e);
    await gravando(1);
    e.texto = 'a\nb\nc\n';
    assert.deepEqual([await p, disco, janela()], [true, 'a\nb\nc\n', null]);
  } finally { await opcaoSalvar.definir(false); }
});

test('Ctrl+Z durante o salvar automático: o texto volta ao da base com a gravação em andamento; fechar espera, e o disco fica com o do editor', async () => {
  m.esquecerEdicoesDoProjeto(1);
  await opcaoSalvar.definir(true);
  try {
    const e = nova('a\n');
    e.texto = 'a\nb\n';
    m.notificar();
    const automatico = m.salvar(e, { calado: true });
    await gravando(1);
    e.texto = 'a\n'; // Ctrl+Z: igual à base, mas o disco vai ficar com o "b"
    m.notificar();
    assert.equal(contagens.at(-1), 1, 'o main segura o fechar enquanto a gravação anda');
    assert.equal(await m.podeFechar(e), true);
    assert.deepEqual([await automatico, disco, gravados.length, contagens.at(-1)], ['salvo', 'a\n', 2, 0]);
  } finally { await opcaoSalvar.definir(false); }
  // sem "Salvar sozinho" (Ctrl+S e Ctrl+Z): pergunta, porque o disco ficou diferente do editor
  const f = nova('a\n');
  f.texto = 'a\nb\n';
  void m.salvar(f);
  f.texto = 'a\n';
  const p = m.podeFechar(f);
  await responder(`Salvar as alterações em ${f.nome}?`, 'Salvar');
  assert.deepEqual([await p, disco], [true, 'a\n']);
});

test('o main só conta 0 não salvos quando a gravação acabou, e fica sabendo também quando ela falha', async () => {
  m.esquecerEdicoesDoProjeto(1);
  const e = nova('a\n');
  m.notificar();
  contagens.length = 0;
  e.texto = 'a\nb\n';
  m.notificar();
  assert.equal(await m.salvar(e), 'salvo');
  assert.deepEqual(contagens, [1, 0]);
  // Ctrl+Z durante uma gravação que falha: nada mudou no disco, e nada falta salvar
  e.texto = 'a\nb\nc\n';
  m.notificar();
  recusa = { erro: 'Disco cheio.' };
  const s = m.salvar(e);
  e.texto = 'a\nb\n';
  m.notificar();
  assert.equal(await s, 'erro');
  assert.deepEqual(contagens, [1, 0, 1, 0]);
});

test('salvar que falha não deixa fechar, sem laço: na primeira gravação, e na do que se digitou durante ela', async () => {
  const e = nova('a\n');
  e.texto = 'a\nb\n';
  recusa = { erro: 'Disco cheio.' };
  const p = m.podeFechar(e);
  await responder(`Salvar as alterações em ${e.nome}?`, 'Salvar');
  assert.deepEqual([await p, tentativas, avisados, disco, e.texto], [false, 1, ['Disco cheio.'], 'a\n', 'a\nb\n']);
  const f = nova('a\n');
  f.texto = 'a\nb\n';
  const q = m.podeFechar(f);
  await responder(`Salvar as alterações em ${f.nome}?`, 'Salvar');
  await gravando(1);
  f.texto = 'a\nb\nc\n';
  await ate(() => gravados.length === 1);
  recusa = { erro: 'Disco cheio.' };
  assert.deepEqual([await q, tentativas, avisados, disco, f.texto, janela()], [false, 2, ['Disco cheio.'], 'a\nb\n', 'a\nb\nc\n', null]);
});

test('outro programa grava o arquivo entre as duas gravações do fechar: aparecem as duas versões, nada é gravado por cima, e Voltar não fecha', async () => {
  const e = nova('a\n');
  e.texto = 'a\nb\n';
  const p = m.podeFechar(e);
  await responder(`Salvar as alterações em ${e.nome}?`, 'Salvar');
  await gravando(1);
  e.texto = 'a\nb\nc\n';
  await ate(() => gravados.length === 1);
  disco = 'de outro programa\n';
  await responder('O arquivo mudou no disco', 'Voltar');
  assert.deepEqual([await p, disco, e.texto], [false, 'de outro programa\n', 'a\nb\nc\n']);
});

test('Descartar com uma gravação em andamento espera por ela: nada fica por salvar depois', async () => {
  const e = nova('a\n');
  e.texto = 'a\nb\n';
  const p = m.podeFechar(e);
  await ate(() => janela() !== null);
  const automatico = m.salvar(e, { calado: true }); // o "Salvar sozinho" chegou com a pergunta à vista
  await responder(`Salvar as alterações em ${e.nome}?`, 'Descartar alterações');
  assert.deepEqual([await p, await automatico, m.naoSalvo(e), e.salvando], [true, 'salvo', false, null]);
});

test('fechar o projeto e sair do app: o que se digita num arquivo já salvo, enquanto outro é gravado, também vai ao disco', async () => {
  await opcaoSalvar.definir(true);
  try {
    m.esquecerEdicoesDoProjeto(1);
    const abrir = () => {
      nova('');
      return ['um.txt', 'dois.txt'].map((c) => { discos.set(c, 'a\n'); return m.comecarEdicao(1, c, leitura('a\n', 'UTF-8')); });
    };
    const digitarDurante = async ([um, dois]: ReturnType<typeof abrir>) => {
      await gravando(2); // o primeiro já foi; o segundo está sendo gravado
      assert.equal(m.naoSalvo(um!), false);
      um!.texto = 'a\nb\nmais\n';
      m.notificar();
      dois!.texto = 'a\nb\ntambém\n';
    };
    const salvos = ['a\nb\nmais\n', 'a\nb\ntambém\n'];
    let es = abrir();
    for (const e of es) e.texto = 'a\nb\n';
    const p = m.podeFecharProjeto(1);
    await digitarDurante(es);
    assert.deepEqual([await p, [...discos.values()]], [true, salvos]);
    m.esquecerEdicoesDoProjeto(1);
    // sair do app: podeSair só com tudo no disco
    es = abrir();
    for (const e of es) e.texto = 'a\nb\n';
    podeSairChamadas = 0;
    let aoSair: string[] = [];
    aoPodeSair = () => { aoSair = [...discos.values()]; };
    pedidoDeSair!();
    await digitarDurante(es);
    await ate(() => podeSairChamadas === 1);
    assert.deepEqual(aoSair, salvos);
    // um que falha segura a saída
    es[0]!.texto = 'não grava\n';
    recusa = { erro: 'Disco cheio.' };
    pedidoDeSair!();
    await responder('Salvar as alterações em um.txt?', 'Salvar');
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual([podeSairChamadas, janela()], [1, null]);
  } finally {
    aoPodeSair = () => {};
    recusa = null;
    discos.clear();
    m.esquecerEdicoesDoProjeto(1);
    await opcaoSalvar.definir(false);
  }
});
