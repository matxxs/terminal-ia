// edicoes.ts (a edição guardada de cada arquivo) com um main falso que confere a versão como gravarNoLugar: salvar duas vezes
// ao mesmo tempo, a geração que diz que uma leitura ficou velha, o formato mandado ao main, o erro do "Salvar sozinho", a
// mesma versão lida de outro jeito, o "mudou" sem nada mudado e o pedido de sair que chega de novo enquanto a página libera. E
// fechar (a aba, o projeto, o app): só quando o disco tem o texto do editor, também o que se digitou durante a gravação. A
// gravação que não responde em 5 s não prende nada: o app pergunta, e a pessoa volta ou fecha assim mesmo.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Codificacao, LeituraArquivo } from '../src/shared/arquivos.ts';
import type { Quebra } from '../src/shared/codificar.ts';
import { aoPaginaImpedir, criarGuardaNaoSalvos, type GuardaNaoSalvos } from '../src/main/arquivos/nao-salvos.ts';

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
/** Os avisos que ainda não saíram da tela. */
const naTela: { textContent: string }[] = [];
let pedidoDeSair: (() => void) | null = null;
let podeSairChamadas = 0;
let aoPodeSair = (): void => {};
/** As contagens de não salvos mandadas ao main. */
const contagens: number[] = [];
/** O aviso dos não salvos não chega: a ponte recusa a promessa, o main responde com erro, ou nunca responde. */
type Falha = 'lança' | 'recusa' | 'sem resposta';
let avisoFalha: Falha | null = null;
/** O que a página faz com um aviso a caminho: é mandado, e o teste digita antes de o main responder. */
let aoAvisar = (): void => {};
/** O beforeunload da página; null: ela não segura a janela. */
let impedir: ((e: { preventDefault(): void }) => void) | null = null;
/** O relógio de verdade, também com o do teste parado (relogioParado). */
const esperarDeVerdade = globalThis.setTimeout;
type Resposta = { erro: string; codigo?: string } | null;
/** Com `prender`, o gravar não responde até o teste mandar: `null` grava; senão, é a recusa. */
let prender = false;
const presos: ((r: Resposta) => void)[] = [];
/** A guarda do main (a de verdade), nos testes de sair do app. */
let guarda: GuardaNaoSalvos | null = null;
const teclas: ((e: unknown) => void)[] = [];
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
  remove(): void { if (naTela.includes(this)) naTela.splice(naTela.indexOf(this), 1); }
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
pagina['avisos']!.append = (x) => { avisados.push(x!.textContent); naTela.push(x!); };
g.document = { activeElement: null, addEventListener: (t: string, f: (e: unknown) => void) => { if (t === 'keydown') teclas.push(f); }, removeEventListener: (_t: string, f: (e: unknown) => void) => { if (teclas.includes(f)) teclas.splice(teclas.indexOf(f), 1); }, getElementById: (id: string) => pagina[id] ?? null, createElement: () => new Elemento() };
/** O título da janela à vista; null: nenhuma. */
const janela = (): string | null => (pagina['modal-fundo']!.hidden ? null : pagina['modal-titulo']!.textContent);
/** Espera a janela com este título e clica no botão dela. */
async function responder(titulo: string, rotulo: string): Promise<void> {
  await ate(() => janela() === titulo);
  const b = pagina['modal-acoes']!.filhos.find((x) => x.textContent === rotulo);
  assert.ok(b, `${rotulo}: ${pagina['modal-acoes']!.filhos.map((x) => x.textContent).join()}`);
  b.clicar();
}

g.window = { addEventListener: (_t: string, f: typeof impedir) => { impedir = f; }, removeEventListener: () => { impedir = null; }, api: { config: { salvar: async () => ({ ok: true, dados: null }) }, arquivos: {
  naoSalvos: async (q: number) => {
    contagens.push(q);
    if (avisoFalha === 'lança') throw new Error('sem resposta');
    if (avisoFalha === 'recusa') return { ok: false, erro: 'Janela inválida.' };
    if (avisoFalha === 'sem resposta') return new Promise<never>(() => {});
    guarda?.definir(q);
    aoAvisar();
    return { ok: true, dados: null };
  },
  gravar: async (_p: number, c: string, texto: string, versao: string, formato: unknown) => {
    tentativas++;
    let r1: Resposta;
    if (prender) r1 = await new Promise<Resposta>((r) => { presos.push(r); });
    else {
      await new Promise((r) => esperarDeVerdade(r, 20)); // um disco devagar
      r1 = recusaUnica;
      recusaUnica = null;
    }
    if (r1) return { ok: false, ...r1 };
    if (recusa) return { ok: false, ...recusa };
    if (h(discos.get(c) ?? disco) !== versao) return { ok: false, ...MUDOU };
    if (discos.has(c)) discos.set(c, texto); else disco = texto;
    gravados.push({ texto, versao, formato });
    return { ok: true, dados: { versao: h(texto), codificacao: 'Windows-1252', quebra: quebraGravada } };
  },
  ler: async () => ({ ok: true, dados: leitura(disco, codDisco) }),
  podeSair: async () => { podeSairChamadas++; aoPodeSair(); setImmediate(() => { guarda?.liberar(); }); return { ok: true, dados: null }; },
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
  naTela.length = 0;
  return m.comecarEdicao(1, `x${++n}.txt`, leitura(texto, codificacao));
}
const ate = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => esperarDeVerdade(r, 5));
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

test('o arquivo pode ter ficado incompleto: o aviso diz onde está a cópia também no "Salvar sozinho", um só por mais que ele tente; a cópia de outro conteúdo não sai da tela', async () => {
  const copiaEm = (n: number): string => `Não foi possível gravar o arquivo. O arquivo pode ter ficado incompleto. O que ele tinha antes está guardado em D:\\c\\${n} a.txt`;
  const SEM_COPIA = 'Não foi possível gravar o arquivo. O arquivo pode ter ficado incompleto, e não deu para guardar o que ele tinha antes.';
  const textos = (): string[] => naTela.map((x) => x.textContent);
  for (const calado of [true, false]) {
    const e = nova('a\n');
    const aviso = (t: string): string => (calado ? `${e.nome} não foi salvo. ${t}` : t);
    for (const i of [1, 2, 3]) {
      e.texto += `${i}\n`;
      recusa = { erro: copiaEm(i) };
      assert.equal(await m.salvar(e, { calado }), 'erro');
      assert.deepEqual([textos(), e.problema?.erro], [[aviso(copiaEm(i))], calado ? copiaEm(i) : undefined]);
    }
    // o mesmo texto: o "Salvar sozinho" nem tenta
    if (calado) { await m.salvar(e, { calado }); assert.deepEqual([tentativas, avisados.length], [3, 3]); }
    // sem cópia nova, o caminho da que existe continua à vista
    e.texto += '4\n';
    recusa = { erro: SEM_COPIA };
    await m.salvar(e, { calado });
    assert.deepEqual(textos(), [aviso(copiaEm(3)), aviso(SEM_COPIA)]);
    // "Gravar a minha por cima" do arquivo já incompleto: a cópia é do incompleto, e a boa é a de antes
    recusa = { erro: copiaEm(5) };
    await m.salvar(e, { calado, versao: h('incompleto') });
    assert.deepEqual(textos(), calado ? [aviso(copiaEm(3)), aviso(SEM_COPIA)] : [copiaEm(3), SEM_COPIA, copiaEm(5)], 'calado, é o mesmo texto: não tenta');
  }
  recusa = null;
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

/** Os textos da janela à vista: o parágrafo do alto, as duas versões lado a lado e os botões. */
function duasVersoesNaJanela(): { frase: string; versoes: string[]; botoes: string[] } {
  const [frase, versoes] = pagina['modal-corpo']!.filhos[0]!.filhos as [Elemento, Elemento];
  const pres: string[] = [];
  const andar = (x: Elemento): void => { if (x.className === 'ed-versao-linhas') pres.push(x.textContent); x.filhos.forEach(andar); };
  andar(versoes);
  return { frase: frase.textContent, versoes: pres, botoes: pagina['modal-acoes']!.filhos.map((x) => x.textContent) };
}

test('outro programa gravou o arquivo: "Ficar com a do disco" troca o texto e o formato, e nada é gravado', async () => {
  const e = nova('a\nb\n');
  e.texto = 'a\nminha\n';
  disco = 'a\nde lá\n';
  codDisco = 'Windows-1252';
  const g0 = e.geracao;
  const p = m.salvarResolvendo(e);
  await ate(() => janela() === 'O arquivo mudou no disco');
  assert.deepEqual(duasVersoesNaJanela(), {
    frase: `Outro programa (uma IA, por exemplo) gravou x${n}.txt depois que você abriu. Nada foi gravado por cima: escolha qual versão fica.`,
    versoes: ['de lá', 'minha'], botoes: ['Voltar', 'Ficar com a do disco', 'Gravar a minha por cima'],
  });
  await responder('O arquivo mudou no disco', 'Ficar com a do disco');
  assert.equal(await p, true);
  assert.deepEqual([e.texto, e.base.texto, e.base.versao, e.codificacao, e.mudouNoDisco, e.geracao], ['a\nde lá\n', 'a\nde lá\n', h('a\nde lá\n'), 'Windows-1252', false, g0 + 1]);
  assert.deepEqual([gravados.length, disco, avisados, janela()], [0, 'a\nde lá\n', [], null]);
});

test('outro programa gravou o arquivo: "Gravar a minha por cima" pede confirmação; o não volta às duas versões; mudou de novo, mostra as de agora', async () => {
  const e = nova('a\n');
  e.texto = 'minha\n';
  disco = 'de lá\n';
  const p = m.salvarResolvendo(e);
  await responder('O arquivo mudou no disco', 'Gravar a minha por cima');
  await responder('Gravar a sua versão por cima?', 'Cancelar');
  await ate(() => janela() === 'O arquivo mudou no disco');
  assert.deepEqual([gravados.length, disco], [0, 'de lá\n']);
  await responder('O arquivo mudou no disco', 'Gravar a minha por cima');
  await ate(() => janela() === 'Gravar a sua versão por cima?');
  disco = 'de lá, outra vez\n'; // gravado enquanto a pessoa decidia
  await responder('Gravar a sua versão por cima?', 'Gravar por cima');
  await ate(() => janela() === 'O arquivo mudou no disco');
  assert.deepEqual([duasVersoesNaJanela().versoes, gravados.length, disco], [['de lá, outra vez', 'minha'], 0, 'de lá, outra vez\n']);
  await responder('O arquivo mudou no disco', 'Gravar a minha por cima');
  await responder('Gravar a sua versão por cima?', 'Gravar por cima');
  assert.equal(await p, true);
  assert.deepEqual([disco, e.base.texto, e.mudouNoDisco, gravados.at(-1)!.versao, avisados], ['minha\n', 'minha\n', false, h('de lá, outra vez\n'), []]);
});

test('o disco igual, lido de outro jeito: a janela diz os dois formatos; chamada de novo com a janela aberta, não abre outra', async () => {
  const e = nova('a\n');
  e.texto = 'minha\n';
  codDisco = 'Windows-1252';
  const p = m.resolverConflito(e);
  await ate(() => janela() === 'O arquivo mudou no disco');
  assert.equal(duasVersoesNaJanela().frase,
    `x${n}.txt não mudou no disco, mas o app agora o lê como Windows-1252, e você editou o texto lido como UTF-8. Nada foi gravado: escolha qual versão fica.`);
  assert.equal(await m.resolverConflito(e), 'voltar');
  assert.equal(janela(), 'O arquivo mudou no disco');
  await responder('O arquivo mudou no disco', 'Voltar');
  assert.deepEqual([await p, e.texto, e.codificacao, gravados.length, e.resolvendo], ['voltar', 'minha\n', 'UTF-8', 0, false]);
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

// ---------- a gravação que não responde (o disco de rede que caiu) não prende a aba, o projeto nem o app ----------

const TITULO = 'O arquivo ainda está sendo salvo';
const ASSIM = 'Fechar assim mesmo';
const corpoDaJanela = (): string => pagina['modal-corpo']!.filhos.map((f) => f.textContent).join();
const textoDe = (nome: string): string => `“${nome}” está demorando para ser gravado. Se você fechar agora, as últimas mudanças podem não ficar no disco.`;
/** Deixa o que já pode andar andar, com o relógio do teste parado. */
const assentar = (): Promise<void> => new Promise((r) => { esperarDeVerdade(r, 15); });
/** O relógio do app só anda quando o teste manda, e o gravar só responde quando o teste manda. */
async function comDiscoPreso(t: TestContext, f: (passar: (ms: number) => Promise<void>) => Promise<void>): Promise<void> {
  m.esquecerEdicoesDoProjeto(1);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  prender = true;
  presos.length = 0;
  podeSairChamadas = 0;
  try {
    await f(async (ms) => { await assentar(); t.mock.timers.tick(ms); await assentar(); });
  } finally {
    prender = false;
    for (const r of presos.splice(0)) r(null);
    await assentar();
    if (janela()) teclas[0]!({ key: 'Escape', preventDefault() {} });
    guarda = null;
    m.esquecerEdicoesDoProjeto(1);
    await opcaoSalvar.definir(false);
    t.mock.timers.reset();
  }
}
const digitar = (e: ReturnType<typeof nova>, texto: string): void => { e.texto = texto; m.notificar(); };
/** Acompanha um fechar: o que ele respondeu, ou 'espera'. */
function acompanhar(p: Promise<boolean>): () => boolean | 'espera' {
  let r: boolean | 'espera' = 'espera';
  void p.then((x) => { r = x; });
  return () => r;
}

/** As cinco situações em que 0.2.4 prendia. A última só grava quando a pessoa responde à pergunta de sempre. */
const SITUACOES: Record<string, { sozinho: boolean; antes: (e: ReturnType<typeof nova>) => void; pergunta?: true }> = {
  'depois do Ctrl+S': { sozinho: false, antes: (e) => { void m.salvar(e); } },
  'depois do Ctrl+S e do Ctrl+Z': { sozinho: false, antes: (e) => { void m.salvar(e); digitar(e, 'a\n'); } },
  'depois de um salvar automático e do Ctrl+Z': { sozinho: true, antes: (e) => { void m.salvar(e, { calado: true }); digitar(e, 'a\n'); } },
  'depois de um salvar automático': { sozinho: true, antes: (e) => { void m.salvar(e, { calado: true }); } },
  '"Salvar" na pergunta de fechar': { sozinho: false, antes: () => {}, pergunta: true },
};
for (const [quando, s] of Object.entries(SITUACOES)) {
  test(`gravação que não responde, ${quando}: em 5 s pergunta, e "Fechar assim mesmo" fecha a aba, o projeto, a pasta e o app`, async (t) => {
    for (const oQue of ['aba', 'projeto', 'pasta', 'app']) {
      await comDiscoPreso(t, async (passar) => {
        await opcaoSalvar.definir(s.sozinho);
        const e = nova('a\n');
        digitar(e, 'a\nb\n');
        s.antes(e);
        let saiu = 0;
        let fechou: () => boolean | 'espera' = () => saiu > 0 || 'espera';
        const g1 = guarda = criarGuardaNaoSalvos(() => { pedidoDeSair!(); return true; });
        g1.definir(contagens.at(-1)!);
        const apertarX = (): void => { assert.equal(g1.segurar(() => { saiu++; }), true, 'o main segura'); };
        if (oQue === 'app') apertarX();
        else fechou = acompanhar(oQue === 'aba' ? m.podeFechar(e) : m.podeFecharProjeto(1));
        if (s.pergunta) await responder(`Salvar as alterações em ${e.nome}?`, 'Salvar');
        await gravando(1);
        if (oQue === 'app') apertarX(); // de novo: continua a esperar, sem outra pergunta
        await passar(4999);
        assert.deepEqual([janela(), fechou()], [null, 'espera'], `${oQue}: antes de 5 s, nada`);
        await passar(1);
        assert.deepEqual([janela(), corpoDaJanela(), pagina['modal-acoes']!.filhos.map((b) => b.textContent)], [TITULO, textoDe(e.nome), ['Voltar', ASSIM]], oQue);
        if (oQue === 'app') { apertarX(); await assentar(); assert.equal(janela(), TITULO, 'o X com a pergunta à vista não a fecha'); }
        await responder(TITULO, ASSIM);
        await assentar();
        assert.deepEqual([fechou(), janela(), contagens.at(-1), tentativas], [true, null, 0, 1], oQue);
        assert.equal(g1.segurar(() => {}), false, `${oQue}: o main não segura mais`);
        if (oQue === 'pasta') assert.equal(await m.tirarSemEditar(1, async () => true), true);
      });
    }
  });
}

test('gravação que não responde: "Voltar" e Esc deixam tudo como estava; fechar de novo pergunta na hora, e, gravado, fecha sem pergunta', async (t) => {
  await comDiscoPreso(t, async (passar) => {
    const e = nova('a\n');
    digitar(e, 'a\nb\n');
    const salvou = m.salvar(e);
    for (const voltar of [() => responder(TITULO, 'Voltar'), async () => { teclas[0]!({ key: 'Escape', preventDefault() {} }); }]) {
      const p = acompanhar(m.podeFechar(e));
      await passar(5000); // na segunda vez, a gravação já passou dos 5 s
      assert.equal(janela(), TITULO);
      await voltar();
      await assentar();
      assert.deepEqual([p(), janela(), e.texto, m.edicaoDe(1, e.caminho) === e, e.salvando !== null, contagens.at(-1), avisados], [false, null, 'a\nb\n', true, true, 1, []]);
    }
    const deNovo = acompanhar(m.podeFechar(e));
    await assentar();
    assert.equal(janela(), TITULO, 'já passou dos 5 s: pergunta na hora');
    await responder(TITULO, 'Voltar');
    digitar(e, 'a\nb\nc\n'); // o texto continua a editar
    presos.shift()!(null);
    assert.equal(await salvou, 'salvo');
    assert.deepEqual([deNovo(), disco, e.texto, m.naoSalvo(e)], [false, 'a\nb\n', 'a\nb\nc\n', true]);
    prender = false;
    assert.equal(await m.salvar(e), 'salvo');
    assert.deepEqual([await m.podeFechar(e), janela(), disco], [true, null, 'a\nb\nc\n']);
  });
});

test('"Fechar assim mesmo" e a resposta que chega depois: nada reabre, nenhuma janela aparece, e a falha vira um aviso com o nome', async (t) => {
  const casos: [string, Resposta, string[]][] = [
    ['gravou', null, []],
    ['falhou', { erro: 'Disco cheio.' }, ['NOME não foi salvo. Disco cheio.']],
    ['mudou', MUDOU, ['NOME não foi salvo. O arquivo mudou no disco depois que foi aberto.']],
    ['codificação', { erro: 'Escolha a codificação.', codigo: 'codificacao' }, ['NOME não foi salvo. Escolha a codificação.']],
  ];
  for (const sozinho of [false, true]) for (const [caso, resposta, avisos] of casos) {
    await comDiscoPreso(t, async (passar) => {
      await opcaoSalvar.definir(sozinho);
      const e = nova('a\n');
      digitar(e, 'a\nb\n');
      const salvou = sozinho ? m.salvar(e, { calado: true }) : m.salvarResolvendo(e);
      const p = m.podeFechar(e);
      await passar(5000);
      await responder(TITULO, ASSIM);
      assert.equal(await p, true);
      m.esquecerEdicao(e); // como a aba ao fechar (arquivos-tela.ts)
      presos.shift()!(resposta);
      await salvou;
      await assentar();
      assert.deepEqual([m.edicaoDe(1, e.caminho), janela(), tentativas, contagens.at(-1), avisados], [undefined, null, 1, 0, avisos.map((a) => a.replace('NOME', e.nome))], `${caso}, sozinho: ${sozinho}`);
    });
  }
});

test('a gravação que leva 6 s e acaba com a pergunta à vista: "Voltar" não fecha; "Fechar assim mesmo" só fecha se o texto está no disco, senão pergunta dele', async (t) => {
  const salvarAs = (e: { nome: string }): string => `Salvar as alterações em ${e.nome}?`;
  for (const escolheuSalvar of [false, true]) for (const [falha, digitouMais] of [[null, false], [null, true], [{ erro: 'Disco cheio.' }, false]] as const) {
    const caso = JSON.stringify({ escolheuSalvar, falha, digitouMais });
    const ate6s = async (passar: (ms: number) => Promise<void>) => {
      const e = nova('a\n');
      digitar(e, 'a\nb\n');
      if (!escolheuSalvar) void m.salvar(e);
      const p = acompanhar(m.podeFechar(e));
      if (escolheuSalvar) await responder(salvarAs(e), 'Salvar');
      await gravando(1);
      if (digitouMais) digitar(e, 'a\nb\nc\n');
      await passar(5000);
      assert.equal(janela(), TITULO, caso);
      await passar(1000);
      presos.shift()!(falha);
      await assentar();
      assert.deepEqual([janela(), p()], [TITULO, 'espera'], `${caso}: a pergunta fica até a resposta`);
      return { e, p };
    };
    await comDiscoPreso(t, async (passar) => {
      const { e, p } = await ate6s(passar);
      await responder(TITULO, 'Voltar');
      await assentar();
      assert.deepEqual([p(), janela(), m.edicaoDe(1, e.caminho) === e, e.texto], [false, null, true, digitouMais ? 'a\nb\nc\n' : 'a\nb\n'], caso);
    });
    await comDiscoPreso(t, async (passar) => {
      const { e, p } = await ate6s(passar);
      await responder(TITULO, ASSIM);
      await assentar();
      if (!falha && !digitouMais) { assert.deepEqual([p(), janela(), disco], [true, null, 'a\nb\n'], caso); return; }
      assert.deepEqual([p(), janela()], ['espera', salvarAs(e)], `${caso}: o que não está no disco só se perde com a pergunta dele`);
      prender = false;
      await responder(salvarAs(e), 'Salvar');
      await ate(() => p() !== 'espera');
      assert.deepEqual([p(), disco], [true, digitouMais ? 'a\nb\nc\n' : 'a\nb\n'], caso);
    });
  }
});

test('a pergunta da codificação não é disco devagar: fechar espera a pessoa; o gravar de depois dela tem os 5 s dele', async (t) => {
  await comDiscoPreso(t, async (passar) => {
    const e = nova('notas\n', 'ASCII');
    digitar(e, 'notas ç\n');
    void m.salvar(e);
    const p = acompanhar(m.podeFechar(e));
    await gravando(1);
    await passar(3000);
    presos.shift()!({ erro: 'Escolha a codificação.', codigo: 'codificacao' });
    await assentar();
    const PERGUNTA = `Em que codificação salvar ${e.nome}?`;
    await passar(60_000);
    assert.deepEqual([janela(), p()], [PERGUNTA, 'espera']);
    await responder(PERGUNTA, 'UTF-8');
    await gravando(2);
    await passar(4999);
    assert.equal(janela(), null);
    await passar(1);
    assert.equal(janela(), TITULO);
    await responder(TITULO, ASSIM);
    await assentar();
    assert.equal(p(), true);
  });
});

test('"Descartar alterações" com um salvar automático que não responde: pergunta em 5 s; "Voltar" não descarta, e "Fechar assim mesmo" fecha', async (t) => {
  for (const [resposta, fechou] of [['Voltar', false], [ASSIM, true]] as const) {
    await comDiscoPreso(t, async (passar) => {
      const e = nova('a\n');
      digitar(e, 'a\nb\n');
      const p = acompanhar(m.podeFechar(e));
      await ate(() => janela() !== null);
      void m.salvar(e, { calado: true }); // chegou com a pergunta à vista
      await responder(`Salvar as alterações em ${e.nome}?`, 'Descartar alterações');
      await passar(5000);
      await responder(TITULO, resposta);
      await assentar();
      // descartado, o texto da edição é o do disco: um salvar que ainda esperasse a vez não grava o que a pessoa descartou
      assert.deepEqual([p(), janela(), e.texto, contagens.at(-1)], [fechou, null, fechou ? 'a\n' : 'a\nb\n', fechou ? 0 : 1], resposta);
    });
  }
});

test('"Fechar assim mesmo" com outro Ctrl+S esperando a vez: quando o disco volta, o texto todo é gravado, mesmo que a gravação de antes tenha falhado', async (t) => {
  for (const [resposta, avisos] of [[null, []], [{ erro: 'Disco cheio.' }, ['NOME não foi salvo. Disco cheio.']]] as const) {
    await comDiscoPreso(t, async (passar) => {
      const e = nova('a\n');
      digitar(e, 'a\nb\n');
      void m.salvar(e);
      await gravando(1);
      const p = m.podeFechar(e);
      digitar(e, 'a\nb\nc\n');
      const segundo = m.salvar(e);
      await passar(5000);
      await responder(TITULO, ASSIM);
      assert.equal(await p, true);
      m.esquecerEdicao(e);
      prender = false;
      presos.shift()!(resposta);
      assert.equal(await segundo, 'salvo');
      await assentar();
      assert.deepEqual([disco, [...avisados], janela(), m.edicaoDe(1, e.caminho)], ['a\nb\nc\n', avisos.map((a) => a.replace('NOME', e.nome)), null, undefined]);
    });
  }
});

test('vários arquivos sem resposta: uma pergunta só, com os nomes; voltar atrás em outro arquivo faz todos contarem de novo', async (t) => {
  const abrir = (...nomes: string[]) => nomes.map((c) => {
    discos.set(c, 'a\n');
    const e = m.comecarEdicao(1, c, leitura('a\n', 'UTF-8'));
    digitar(e, 'a\nb\n');
    return e;
  });
  try {
    await comDiscoPreso(t, async (passar) => {
      nova('');
      const [um, dois] = abrir('um.txt', 'dois.txt');
      void m.salvar(um!);
      await passar(1000);
      void m.salvar(dois!);
      let saiu = 0;
      const g1 = guarda = criarGuardaNaoSalvos(() => { pedidoDeSair!(); return true; });
      g1.definir(contagens.at(-1)!);
      assert.equal(g1.segurar(() => { saiu++; }), true);
      await passar(4000);
      assert.equal(janela(), null, 'a do segundo ainda está nos 5 s dela');
      await passar(1000);
      assert.deepEqual([janela(), corpoDaJanela()], ['Os arquivos ainda estão sendo salvos',
        '“um.txt” e “dois.txt” estão demorando para ser gravados. Se você fechar agora, as últimas mudanças podem não ficar no disco.']);
      await responder('Os arquivos ainda estão sendo salvos', ASSIM);
      await assentar();
      assert.deepEqual([saiu, janela(), contagens.at(-1)], [1, null, 0]);
    });
    await comDiscoPreso(t, async (passar) => {
      nova('');
      const [um, dois] = abrir('um.txt', 'dois.txt');
      void m.salvar(um!);
      await assentar();
      const p = acompanhar(m.podeFecharProjeto(1));
      await passar(5000);
      await responder(TITULO, ASSIM);
      await ate(() => janela() === 'Salvar as alterações em dois.txt?');
      assert.equal(contagens.at(-1), 1, 'só o outro');
      await responder('Salvar as alterações em dois.txt?', 'Salvar');
      await gravando(2);
      digitar(um!, 'a\nb\nmais\n'); // digitado depois do "Fechar assim mesmo": a resposta não valia para isto
      await passar(5000);
      assert.equal(janela(), 'Os arquivos ainda estão sendo salvos');
      await responder('Os arquivos ainda estão sendo salvos', 'Voltar');
      await assentar();
      assert.deepEqual([p(), contagens.at(-1), um!.texto, dois!.texto], [false, 2, 'a\nb\nmais\n', 'a\nb\n']);
    });
    // sair espera os 5 s do segundo; nesse meio a pessoa fecha a aba do primeiro, e o segundo é gravado: nada mais a perguntar
    await comDiscoPreso(t, async (passar) => {
      nova('');
      const [um, dois] = abrir('um.txt', 'dois.txt');
      void m.salvar(um!);
      await passar(3000);
      void m.salvar(dois!);
      await assentar();
      const p = acompanhar(m.podeFecharProjeto(1));
      await passar(2000);
      assert.equal(janela(), null, 'espera o segundo');
      const aba = m.podeFechar(um!);
      await responder(TITULO, ASSIM);
      assert.equal(await aba, true);
      m.esquecerEdicao(um!);
      presos[1]!(null);
      await assentar();
      assert.deepEqual([janela(), p(), contagens.at(-1), discos.get('dois.txt')], [null, true, 0, 'a\nb\n']);
    });
    // fechar assim mesmo um, e voltar na pergunta do outro: o primeiro volta a segurar o app
    await comDiscoPreso(t, async (passar) => {
      nova('');
      const [um] = abrir('um.txt', 'dois.txt');
      void m.salvar(um!);
      await assentar();
      const p = acompanhar(m.podeFecharProjeto(1));
      await passar(5000);
      await responder(TITULO, ASSIM);
      await responder('Salvar as alterações em dois.txt?', 'Voltar');
      await assentar();
      assert.deepEqual([p(), contagens.at(-1)], [false, 2]);
      const deNovo = acompanhar(m.podeFechar(um!));
      await assentar();
      assert.equal(janela(), TITULO, 'pergunta de novo');
      await responder(TITULO, 'Voltar');
      await assentar();
      assert.equal(deNovo(), false);
    });
  } finally { discos.clear(); }
});

// ---------- antes do commit (o painel Commit, git-tela.ts): o que está só no editor ----------

const NAO_SALVOS = 'Há arquivos não salvos';
/** Os textos da janela à vista, também os de dentro de um bloco. */
const textosDaJanela = (): string[] => {
  const de = (x: Elemento): string[] => (x.filhos.length ? x.filhos.flatMap(de) : [x.textContent]);
  return pagina['modal-corpo']!.filhos.flatMap(de);
};
const botoesDaJanela = (): string[] => pagina['modal-acoes']!.filhos.map((b) => b.textContent);
/** Vários arquivos de um projeto, cada um com o disco dele, já mudados no editor. */
function mudados(projetoId: number, ...nomes: string[]) {
  nova(''); // zera as contas
  return nomes.map((c) => {
    discos.set(c, 'a\n');
    const e = m.comecarEdicao(projetoId, c, leitura('a\n', 'UTF-8'));
    digitar(e, 'a\nb\n');
    return e;
  });
}
const limpar = (): void => { discos.clear(); m.esquecerEdicoesDoProjeto(1); m.esquecerEdicoesDoProjeto(2); };

test('o aviso dos não salvos que falha é mandado de novo na próxima mudança, e sair volta a perguntar; o que deu certo não se repete', async () => {
  for (const falha of ['lança', 'recusa'] as const) {
    const e = nova('a\n');
    await assentar();
    guarda = criarGuardaNaoSalvos(() => true);
    contagens.length = 0;
    try {
      avisoFalha = falha;
      digitar(e, 'a\nb');
      await assentar();
      assert.deepEqual([contagens, guarda.segurar(() => {})], [[1], false], falha);
      digitar(e, 'a\nbc'); // ainda falhando
      await assentar();
      avisoFalha = null;
      digitar(e, 'a\nbcd');
      await assentar();
      assert.deepEqual([contagens, guarda.segurar(() => {})], [[1, 1, 1], true], `${falha}: sair pergunta`);
      digitar(e, 'a\nbcde');
      await assentar();
      assert.equal(contagens.length, 3, 'já avisado: a mesma contagem não vai de novo');
      // o aviso de que não há mais nada também: senão sair perguntaria à toa
      avisoFalha = falha;
      digitar(e, 'a\n');
      await assentar();
      avisoFalha = null;
      m.notificar();
      await assentar();
      assert.deepEqual([contagens, guarda.segurar(() => {})], [[1, 1, 1, 0, 0], false], falha);
    } finally { avisoFalha = null; guarda = null; }
  }
});

// ---------- sair do app com o aviso dos não salvos falhando: a guarda do main (a de verdade) e a página ----------

const FALHAS: Falha[] = ['lança', 'recusa', 'sem resposta'];
/**
 * O app de um teste: `fechar` é a pessoa pedindo para sair. Como o main e o Electron fazem: a guarda segura e a página pergunta;
 * sem a guarda, a janela fecha, a não ser que a página não deixe (beforeunload), e aí o main pergunta (main.ts).
 */
async function comSaida(t: TestContext, f: (app: { fechar(): void; saiu(): number; passar(ms: number): Promise<void> }) => Promise<void>): Promise<void> {
  m.esquecerEdicoesDoProjeto(1);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const passar = async (ms: number): Promise<void> => { await assentar(); t.mock.timers.tick(ms); await assentar(); };
  let saiu = 0;
  const minha = guarda = criarGuardaNaoSalvos(() => { pedidoDeSair!(); return true; });
  const fechar = (): void => {
    if (minha.segurar(fechar)) return;
    let segurou = false;
    impedir?.({ preventDefault() { segurou = true; } });
    if (segurou) aoPaginaImpedir(minha, fechar); else saiu++;
  };
  podeSairChamadas = 0;
  contagens.length = 0;
  try { await f({ fechar, saiu: () => saiu, passar }); } finally {
    avisoFalha = null;
    aoAvisar = () => {};
    guarda = null;
    if (janela()) teclas[0]!({ key: 'Escape', preventDefault() {} });
    await assentar();
    m.esquecerEdicoesDoProjeto(1);
    t.mock.timers.reset();
  }
}

test('sair com o aviso de que nada mais falta salvar perdido, uma vez ou sempre: o app sai, sem pergunta e sem rodar em círculo', async (t) => {
  for (const falha of FALHAS) for (const sempre of [false, true]) {
    const caso = `${falha}, ${sempre ? 'sempre' : 'uma vez'}`;
    await comSaida(t, async (app) => {
      const e = nova('a\n');
      digitar(e, 'a\nb\n');
      await assentar();
      avisoFalha = falha;
      digitar(e, 'a\n'); // desfez tudo: nada falta salvar, e o main não fica sabendo
      await assentar();
      assert.equal(guarda!.quantos(), 1, caso);
      if (!sempre) avisoFalha = null;
      app.fechar();
      await app.passar(2000); // sem resposta, a saída não espera mais que isto por vez
      await app.passar(2000);
      assert.deepEqual([app.saiu(), janela(), contagens.slice(0, 3)], [1, null, [1, 0, 0]], caso);
      assert.ok(podeSairChamadas <= 2, `${caso}: ${podeSairChamadas} vezes`);
    });
  }
});

test('sair espera a resposta do aviso: o que se digita nessa espera, e entre liberar e sair, tem a pergunta dele', async (t) => {
  for (const quando of ['durante o aviso', 'depois de liberar']) for (const salvar of [true, false]) {
    await comSaida(t, async (app) => {
      const e = nova('a\n');
      digitar(e, 'a\nb\n');
      await assentar();
      const digitarMais = (): void => { aoAvisar = aoPodeSair = () => {}; digitar(e, 'a\nmais\n'); };
      app.fechar();
      await ate(() => janela() !== null);
      if (quando === 'durante o aviso') aoAvisar = () => { if (contagens.at(-1) === 0 && contagens.filter((q) => q === 0).length === 2) digitarMais(); };
      else aoPodeSair = digitarMais;
      await responder(`Salvar as alterações em ${e.nome}?`, 'Descartar alterações');
      await ate(() => janela() !== null);
      assert.deepEqual([app.saiu(), janela(), e.texto], [0, `Salvar as alterações em ${e.nome}?`, 'a\nmais\n'], quando);
      await responder(`Salvar as alterações em ${e.nome}?`, salvar ? 'Salvar' : 'Voltar');
      if (salvar) await ate(() => app.saiu() === 1);
      await assentar();
      assert.deepEqual([app.saiu(), disco, janela()], salvar ? [1, 'a\nmais\n', null] : [0, 'a\n', null], quando);
    });
  }
});

test('texto não salvo com o aviso falhando sempre: fechar nunca leva o texto sem perguntar, mesmo que o main conte 0; Voltar fica, e depois se sai', async (t) => {
  for (const falha of FALHAS) for (const mainConta of [0, 1]) {
    const caso = `${falha}, o main conta ${mainConta}`;
    await comSaida(t, async (app) => {
      const e = nova('a\n');
      if (mainConta === 1) { digitar(e, 'a\nb'); await assentar(); }
      avisoFalha = falha;
      digitar(e, 'a\nb\n');
      await assentar();
      assert.equal(guarda!.quantos(), mainConta, caso);
      const pergunta = `Salvar as alterações em ${e.nome}?`;
      for (let vez = 0; vez < 2; vez++) {
        app.fechar();
        await responder(pergunta, 'Voltar');
        await app.passar(5000);
        assert.deepEqual([app.saiu(), janela(), e.texto], [0, null, 'a\nb\n'], caso);
      }
      app.fechar();
      await responder(pergunta, 'Salvar');
      await ate(() => disco === 'a\nb\n');
      for (let vez = 0; vez < 3; vez++) await app.passar(2000);
      assert.deepEqual([app.saiu(), janela()], [1, null], caso);
      assert.ok(podeSairChamadas <= 2, `${caso}: ${podeSairChamadas} vezes`);
    });
  }
});

test('"Reiniciar agora": o que se digita enquanto a página espera a resposta do aviso tem a pergunta dele antes do instalador, mesmo que o main não fique sabendo', async (t) => {
  for (const falha of FALHAS) {
    await comSaida(t, async (app) => {
      const e = nova('a\n');
      digitar(e, 'a\nb\n');
      await assentar();
      const pergunta = `Salvar as alterações em ${e.nome}?`;
      let instalou = 0;
      assert.ok(guarda!.segurar(() => { instalou++; })); // o instalador fecha o app à força: o beforeunload da página não o segura
      // o aviso de que nada falta chegou (o main conta 0), e o do que a pessoa digita em seguida, não
      aoAvisar = () => {
        if (contagens.filter((q) => q === 0).length < 2) return;
        aoAvisar = () => {};
        avisoFalha = falha;
        digitar(e, 'a\nmais\n');
      };
      await responder(pergunta, 'Descartar alterações');
      await app.passar(2000);
      assert.deepEqual([instalou, janela(), e.texto, guarda!.quantos()], [0, pergunta, 'a\nmais\n', 0], falha);
      await responder(pergunta, 'Salvar');
      await ate(() => disco === 'a\nmais\n');
      for (let vez = 0; vez < 2; vez++) await app.passar(2000);
      assert.deepEqual([instalou, janela()], [1, null], falha);
    });
  }
});

test('com o main avisado, a página não segura a janela (uma página parada fecharia só à força)', async () => {
  m.esquecerEdicoesDoProjeto(1);
  const e = nova('a\n');
  digitar(e, 'a\nb\n');
  await assentar();
  assert.equal(impedir, null);
  digitar(e, 'a\n');
  await assentar();
  assert.equal(impedir, null);
});

test('antes do commit: sem nada por salvar neste projeto, segue sem pergunta; o não salvo de outro projeto não conta', async () => {
  limpar();
  try {
    assert.equal(await m.salvarAntesDoCommit(1, 'commit'), null);
    mudados(2, 'outro/um.txt');
    assert.deepEqual([await m.salvarAntesDoCommit(1, 'commit'), janela(), gravados.length], [null, null, 0]);
  } finally { limpar(); }
});

test('antes do commit: pergunta com os nomes, e o foco em "Salvar e continuar"; Cancelar e Esc não salvam nem seguem; "Continuar sem salvar" segue sem salvar', async () => {
  limpar();
  try {
    const [um, dois] = mudados(1, 'src/um.txt', 'dois.txt');
    for (const sair of [() => responder(NAO_SALVOS, 'Cancelar'), async () => { teclas[0]!({ key: 'Escape', preventDefault() {} }); }]) {
      const p = m.salvarAntesDoCommit(1, 'commit');
      await ate(() => janela() === NAO_SALVOS);
      assert.deepEqual(botoesDaJanela(), ['Cancelar', 'Continuar sem salvar', 'Salvar e continuar']);
      assert.equal((g.document as { activeElement: Elemento }).activeElement.textContent, 'Salvar e continuar');
      assert.match(textosDaJanela()[0]!, /^um\.txt e dois\.txt têm mudanças que ainda não estão no disco/);
      await sair();
      assert.equal((await p)?.codigo, 'cancelado');
    }
    const p = m.salvarAntesDoCommit(1, 'commit');
    await responder(NAO_SALVOS, 'Continuar sem salvar');
    assert.deepEqual([await p, gravados.length, um!.texto, m.naoSalvo(um!), m.naoSalvo(dois!), janela(), avisados], [null, 0, 'a\nb\n', true, true, null, []]);
  } finally { limpar(); }
});

test('antes do commit: dois arquivos com o mesmo nome aparecem na pergunta com o caminho; os outros, só com o nome', async () => {
  limpar();
  try {
    mudados(1, 'src/a/index.ts', 'src/b/index.ts', 'src/um.txt');
    const p = m.salvarAntesDoCommit(1, 'commit');
    await ate(() => janela() === NAO_SALVOS);
    assert.match(textosDaJanela()[0]!, /^src\/a\/index\.ts, src\/b\/index\.ts e um\.txt têm mudanças/);
    await responder(NAO_SALVOS, 'Cancelar');
    assert.equal((await p)?.codigo, 'cancelado');
  } finally { limpar(); }
});

test('antes do commit: "Salvar e continuar" só segue com tudo no disco, também o que se digitou enquanto outro era gravado', async () => {
  limpar();
  try {
    const [um, dois] = mudados(1, 'um.txt', 'dois.txt');
    const p = m.salvarAntesDoCommit(1, 'commit');
    await responder(NAO_SALVOS, 'Salvar e continuar');
    await gravando(2);
    digitar(um!, 'a\nb\nmais\n');
    assert.deepEqual([await p, discos.get('um.txt'), discos.get('dois.txt'), m.naoSalvo(um!), m.naoSalvo(dois!), janela()], [null, 'a\nb\nmais\n', 'a\nb\n', false, false, null]);
  } finally { limpar(); }
});

test('antes do commit, com "Salvar sozinho": salva sem perguntar', async () => {
  limpar();
  await opcaoSalvar.definir(true);
  try {
    mudados(1, 'um.txt', 'dois.txt');
    assert.deepEqual([await m.salvarAntesDoCommit(1, 'commit'), janela(), [...discos.values()]], [null, null, ['a\nb\n', 'a\nb\n']]);
    // e o que não salva segura o commit do mesmo jeito
    const [e] = mudados(1, 'tres.txt');
    recusa = { erro: 'Disco cheio.' };
    assert.deepEqual([(await m.salvarAntesDoCommit(1, 'commit'))?.erro, janela(), e!.texto], ['“tres.txt” não foi salvo. O commit não foi feito: salve o arquivo ou feche a aba dele e tente de novo.', null, 'a\nb\n']);
    // o arquivo sumiu do disco: o app não o cria de novo, e a saída é fechar a aba
    recusa = null;
    limpar();
    const [s] = mudados(1, 'quatro.txt');
    m.definirSemSalvar(s!, 'O arquivo não existe mais.');
    assert.deepEqual([(await m.salvarAntesDoCommit(1, 'commit'))?.erro, janela(), s!.texto],
      ['“quatro.txt” não pode mais ser salvo. O commit não foi feito: copie o texto, se precisar dele, feche a aba e tente de novo.', null, 'a\nb\n']);
  } finally { recusa = null; await opcaoSalvar.definir(false); limpar(); }
});

test('antes do commit: o que não salva segura, com o nome e o texto no editor: falhou, sumiu, mudou no disco (sem abrir outra janela) ou a pessoa voltou na codificação', async () => {
  limpar();
  try {
    const casos: [string, (e: ReturnType<typeof nova>) => void, RegExp, string[]][] = [
      ['falhou', () => { recusa = { erro: 'Disco cheio.' }; }, /^“um\.txt” não foi salvo\. O commit não foi feito: salve o arquivo ou feche a aba/, ['Disco cheio.']],
      ['sumiu', (e) => { m.definirSemSalvar(e, 'O arquivo não existe mais.'); }, /^“um\.txt” não pode mais ser salvo\. O commit não foi feito: .*feche a aba/, ['O arquivo não existe mais.']],
      ['mudou no disco', () => { discos.set('um.txt', 'outro programa\n'); }, /^“um\.txt” mudou no disco depois que foi aberto\. O commit não foi feito: .*qual versão fica/, []],
    ];
    for (const [caso, antes, erro, avisos] of casos) {
      limpar();
      const [e] = mudados(1, 'um.txt');
      antes(e!);
      const p = m.salvarAntesDoCommit(1, 'commit');
      await responder(NAO_SALVOS, 'Salvar e continuar');
      const r = await p;
      assert.match(r?.erro ?? '', erro, caso);
      assert.deepEqual([r?.codigo, janela(), e!.texto, m.naoSalvo(e!), gravados.length, avisados], [undefined, null, 'a\nb\n', true, 0, avisos], caso);
      recusa = null;
    }
    limpar();
    const [e] = mudados(1, 'um.txt');
    recusa = { erro: 'Escolha a codificação.', codigo: 'codificacao' };
    const p = m.salvarAntesDoCommit(1, 'commit');
    await responder(NAO_SALVOS, 'Salvar e continuar');
    await responder('Em que codificação salvar um.txt?', 'Voltar');
    assert.deepEqual([(await p)?.erro, m.naoSalvo(e!)], ['“um.txt” não foi salvo. O commit não foi feito: salve o arquivo ou feche a aba dele e tente de novo.', true]);
    // o mesmo ao concluir a junção, com o texto dela
    const q = m.salvarAntesDoCommit(1, 'juncao');
    await ate(() => janela() === NAO_SALVOS);
    assert.match(textosDaJanela()[1]!, /junção/);
    await responder(NAO_SALVOS, 'Salvar e continuar');
    await responder('Em que codificação salvar um.txt?', 'Voltar');
    assert.equal((await q)?.erro, '“um.txt” não foi salvo. A junção não foi concluída: salve o arquivo ou feche a aba dele e tente de novo.');
  } finally { recusa = null; limpar(); }
});

test('antes do commit: espera a gravação em andamento (também com o texto já igual ao da base); sem resposta em 5 s, o commit não segue e o texto fica', async (t) => {
  const PRESO = '“NOME” está demorando para ser gravado. O commit não foi feito: tente de novo quando ele estiver salvo.';
  // a gravação já estava a caminho
  for (const ctrlZ of [false, true]) {
    await comDiscoPreso(t, async (passar) => {
      const e = nova('a\n');
      digitar(e, 'a\nb\n');
      const salvou = m.salvar(e);
      if (ctrlZ) digitar(e, 'a\n');
      let r: Awaited<ReturnType<typeof m.salvarAntesDoCommit>> | 'espera' = 'espera';
      void m.salvarAntesDoCommit(1, 'commit').then((x) => { r = x; });
      await passar(4999);
      assert.deepEqual([r, janela()], ['espera', null]);
      await passar(1);
      assert.deepEqual([(r as unknown as { erro: string }).erro, janela(), e.texto], [PRESO.replace('NOME', e.nome), null, ctrlZ ? 'a\n' : 'a\nb\n']);
      // o disco voltou: com o texto do editor nele, segue sem pergunta; com outro, pergunta
      presos.shift()!(null);
      assert.equal(await salvou, 'salvo');
      prender = false;
      const p = m.salvarAntesDoCommit(1, 'commit');
      if (ctrlZ) await responder(NAO_SALVOS, 'Salvar e continuar');
      assert.deepEqual([await p, disco], [null, ctrlZ ? 'a\n' : 'a\nb\n']);
    });
  }
  // a gravação que a própria pergunta começou
  await comDiscoPreso(t, async (passar) => {
    const e = nova('a\n');
    digitar(e, 'a\nb\n');
    let r: Awaited<ReturnType<typeof m.salvarAntesDoCommit>> | 'espera' = 'espera';
    void m.salvarAntesDoCommit(1, 'commit').then((x) => { r = x; });
    await responder(NAO_SALVOS, 'Salvar e continuar');
    await gravando(1);
    await passar(5000);
    assert.deepEqual([(r as unknown as { erro: string }).erro, janela(), e.texto, m.naoSalvo(e)], [PRESO.replace('NOME', e.nome), null, 'a\nb\n', true]);
  });
});
