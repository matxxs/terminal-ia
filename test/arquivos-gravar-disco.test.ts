// Gravar com o disco falhando no meio (cheio, por exemplo): o arquivo volta ao que era, byte a byte; se nem isso dá, a cópia do que
// ele tinha fica na pasta de dados do app, e a mensagem diz onde. O disco aqui é o de verdade; quem falha, no passo que o teste
// escolhe, é a alça que o Node devolve. Com um disco cheio de verdade: o relatório da 0.2.7 (um contêiner com 256 KB).
import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  closeSync, constants, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import fsp, { type FileHandle } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LIMITE_BYTES } from '../src/shared/arquivos.ts';
import { MUDOU, gravarNoLugar } from '../src/main/arquivos/gravar-no-lugar.ts';
import { criarServicoArquivos } from '../src/main/arquivos/servico.ts';
import { ehBinario } from '../src/main/arquivos/texto.ts';

const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'arquivos-disco ')));
const proj = path.join(temp, 'projeto');
const copias = path.join(temp, 'dados do app', 'copias-ao-salvar'); // não existe ainda: quem grava cria
mkdirSync(proj);
after(() => { rmSync(temp, { recursive: true, force: true }); });

const ALVO = path.join(proj, 'uPedido.pas');
const hash = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
/** Bytes que não se repetem por linha: uma parte fora do lugar aparece. */
const bytes = (semente: string, n: number): Buffer => {
  const partes: Buffer[] = [];
  for (let i = 0; i * 32 < n; i++) partes.push(createHash('sha256').update(`${semente} ${i}`).digest());
  return Buffer.concat(partes).subarray(0, n);
};
const guardadas = (): string[] => { try { return readdirSync(copias); } catch { return []; } }; // sem a pasta, nenhuma
const doProjeto = (): string[] => readdirSync(proj, { recursive: true, encoding: 'utf8' }) as string[];

// ---------- as alças que falham ----------
type Passo = 'write' | 'truncate' | 'sync' | 'close';
interface Chamada {
  arquivo: 'alvo' | 'copia';
  passo: Passo;
  /** Qual chamada deste passo neste arquivo, a partir de 1. */
  n: number;
  /** Está gravando o texto novo; false: pondo de volta o de antes. */
  novo: boolean;
  /** Já escreveu parte dele: o truncate de antes pede o lugar para crescer; o de depois corta o que sobrou. */
  escreveu: boolean;
  args: unknown[];
  real: (...args: unknown[]) => Promise<unknown>;
}
let interferir: ((c: Chamada) => Promise<unknown>) | null = null;
let aoAbrir: ((arquivo: 'alvo' | 'copia') => void) | null = null;
let passos: string[] = [];
/** O texto novo que está sendo gravado no alvo: diz o que é gravar e o que é pôr de volta. */
let novosAgora: Uint8Array = new Uint8Array(0);
/** O disco em que o alvo diz estar; null: o de verdade, o mesmo das cópias. */
let outroDisco: number | null = null;
const erroDe = (codigo: string): NodeJS.ErrnoException => Object.assign(new Error(`${codigo}: de mentira`), { code: codigo });
const CHEIO = (): Promise<never> => Promise.reject(erroDe('ENOSPC'));

const abrirDeVerdade = fsp.open;
fsp.open = (async (caminho: string, ...resto: unknown[]) => {
  const arquivo = path.dirname(String(caminho)) === copias ? 'copia' : 'alvo';
  aoAbrir?.(arquivo);
  const f = await (abrirDeVerdade as (...a: unknown[]) => Promise<FileHandle>)(caminho, ...resto);
  const vezes: Record<string, number> = {};
  let [novo, escreveu] = [false, false];
  return new Proxy(f, {
    get(t, k) {
      const v = Reflect.get(t, k, t) as unknown;
      if (typeof v !== 'function') return v;
      const real = (...args: unknown[]): Promise<unknown> => (v as (...a: unknown[]) => Promise<unknown>).apply(t, args);
      if (k === 'stat' && arquivo === 'alvo' && outroDisco !== null) return () => real().then((st) => Object.assign(st as object, { dev: outroDisco }));
      if (!['write', 'truncate', 'sync', 'close'].includes(String(k))) return real;
      return (...args: unknown[]) => {
        const passo = k as Passo;
        const n = vezes[passo] = (vezes[passo] ?? 0) + 1;
        passos.push(`${arquivo} ${passo}`);
        if (passo === 'write') [novo, escreveu] = [args[0] === novosAgora, true];
        else if (passo === 'truncate') { const era = novo; novo = args[0] === novosAgora.length; if (novo && !era) escreveu = false; }
        return interferir ? interferir({ arquivo, passo, n, novo, escreveu, args, real }) : real(...args);
      };
    },
  });
}) as typeof fsp.open;

/** Com ele, apagar na pasta das cópias só dá certo se ele deixar (rejeitar: o Windows recusou); null: apaga de verdade. */
let aoApagar: ((nome: string) => Promise<void>) | null = null;
/** Quantas vezes a pasta das cópias foi listada: cada limpeza começa assim. */
let limpezas = 0;
const deVerdade = { rm: fsp.rm, unlink: fsp.unlink, readdir: fsp.readdir };
const nasCopias = (x: unknown): boolean => path.dirname(String(x)) === copias;
fsp.unlink = async (x) => { if (aoApagar && nasCopias(x)) await aoApagar(path.basename(String(x))); await deVerdade.unlink(x); };
fsp.rm = async (x, o) => {
  // as repetições são do rm: aqui, cada uma passa por aoApagar
  if (aoApagar && nasCopias(x)) for (let i = 1; ; i++) {
    try { await aoApagar(path.basename(String(x))); break; } catch (e) {
      if (i > (o?.maxRetries ?? 0)) throw e;
      await passar(i * (o?.retryDelay ?? 100));
    }
  }
  await deVerdade.rm(x, o);
};
fsp.readdir = ((...a: Parameters<typeof fsp.readdir>) => { if (String(a[0]) === copias) limpezas++; return deVerdade.readdir(...a); }) as typeof fsp.readdir;
syncBuiltinESMExports();
after(() => { fsp.open = abrirDeVerdade; Object.assign(fsp, deVerdade); syncBuiltinESMExports(); });
afterEach(() => { interferir = null; aoAbrir = null; aoApagar = null; limpezas = 0; outroDisco = null; passos = []; rmSync(copias, { recursive: true, force: true }); rmSync(path.dirname(copias), { recursive: true, force: true }); });

/** Escreve só `n` bytes do pedido, como o Windows faz ao chegar ao fim do disco. */
const soUmaParte = (c: Chamada, n: number): Promise<unknown> => c.real(c.args[0], c.args[1], Math.min(n, c.args[2] as number), c.args[3]);
/** As falhas de cada passo da gravação do texto novo; pôr o de antes de volta funciona. */
let partes = 0;
const depoisDeUmaParte = (c: Chamada): Promise<unknown> | null => (c.passo === 'write' && c.novo ? (++partes % 2 ? soUmaParte(c, 700) : CHEIO()) : null);
const FALHAS: Record<string, (c: Chamada) => Promise<unknown> | null> = {
  'escrever, antes do primeiro byte': (c) => (c.passo === 'write' && c.novo ? CHEIO() : null),
  'escrever, depois de uma parte': depoisDeUmaParte,
  // só 5 vezes: quem insistisse para sempre acabaria gravando, e o teste falha em vez de travar
  'escrever nada, sem erro': (c) => (c.passo === 'write' && c.novo && ++partes <= 5 ? Promise.resolve({ bytesWritten: 0, buffer: c.args[0] }) : null),
  'cortar': (c) => (c.passo === 'truncate' && c.novo && c.escreveu ? Promise.reject(erroDe('EIO')) : null),
  'cortar, depois de ter cortado': (c) => (c.passo === 'truncate' && c.novo && c.escreveu ? c.real(...c.args).then(() => Promise.reject(erroDe('EIO'))) : null),
  'sincronizar, com o disco cheio': (c) => (c.passo === 'sync' && c.novo ? CHEIO() : null),
  'sincronizar, por outro motivo': (c) => (c.passo === 'sync' && c.novo ? Promise.reject(erroDe('EIO')) : null),
};
const falharNoAlvo = (f: (c: Chamada) => Promise<unknown> | null): void => { partes = 0; interferir = (c) => (c.arquivo === 'alvo' ? f(c) : null) ?? c.real(...c.args); };
const gravar = (antes: Buffer, novos: Uint8Array, pasta: string | null = copias) => {
  novosAgora = novos;
  return gravarNoLugar(ALVO, hash(antes), () => ({ ok: true, dados: novos }), pasta);
};

const TAMANHOS: [string, Buffer, Buffer][] = [
  ['maior que o de antes', bytes('antes', 3000), bytes('novo', 9000)],
  ['menor que o de antes', bytes('antes', 9000), bytes('novo', 3000)],
  ['o arquivo era vazio', Buffer.alloc(0), bytes('novo', 3000)],
];

test('a gravação que falha em qualquer passo deixa o arquivo como estava, byte a byte, sem cópia sobrando, e salvar de novo funciona', async () => {
  for (const [tamanho, antes, novos] of TAMANHOS) for (const [passo, falha] of Object.entries(FALHAS)) {
    const oQue = `${tamanho}; falha ao ${passo}`;
    writeFileSync(ALVO, antes);
    const { ino, birthtimeMs } = statSync(ALVO);
    falharNoAlvo(falha);
    const r = await gravar(antes, novos);
    interferir = null;
    assert.deepEqual(readFileSync(ALVO), antes, oQue);
    assert.ok(!r.ok && /^Não foi possível gravar.* O arquivo continua como estava\.$/.test(r.erro) && r.codigo === undefined, `${oQue}: ${JSON.stringify(r)}`);
    assert.deepEqual([guardadas(), doProjeto()], [[], ['uPedido.pas']], oQue);
    assert.deepEqual([statSync(ALVO).ino, statSync(ALVO).birthtimeMs], [ino, birthtimeMs], `${oQue}: o mesmo arquivo`);
    const de_novo = await gravar(antes, novos); // a versão que a tela tem continua valendo: nada de "mudou no disco"
    assert.deepEqual(de_novo, { ok: true, dados: { versao: hash(novos), antes: new Uint8Array(antes) } }, oQue);
    assert.deepEqual([readFileSync(ALVO), guardadas()], [novos, []], oQue);
  }
});

test('com o disco cheio, a mensagem diz que o disco está cheio', async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  writeFileSync(ALVO, antes);
  falharNoAlvo(FALHAS['escrever, depois de uma parte']!);
  assert.deepEqual(await gravar(antes, novos), { ok: false, erro: 'Não foi possível gravar: o disco está cheio. O arquivo continua como estava.' });
});

test('se nem pôr de volta dá, a cópia com o conteúdo de antes fica, e a mensagem diz onde ela está', async () => {
  const casos: [string, (c: Chamada) => Promise<unknown> | null][] = [
    ['escrever falha sempre, depois de uma parte', (c) => (c.passo !== 'write' ? null : c.n === 1 ? soUmaParte(c, 700) : CHEIO())],
    ['cortar falha sempre', (c) => (c.passo === 'truncate' && c.escreveu ? CHEIO() : null)],
    ['sincronizar falha sempre', (c) => (c.passo === 'sync' ? CHEIO() : null)], // o que se lê de volta pode estar só na memória
    ['o que se pôs de volta não é o de antes', (c) => (c.passo === 'sync' ? (c.n === 1 ? CHEIO() : c.real().then(() => { aoVoltar(); })) : null)],
  ];
  let aoVoltar = (): void => {};
  for (const [tamanho, antes, novos] of TAMANHOS.slice(0, 2)) for (const [passo, falha] of casos) {
    const oQue = `${tamanho}; ${passo}`;
    writeFileSync(ALVO, antes);
    // um leitor aberto: a alça da gravação é a comum, e o teste consegue mexer no arquivo no meio
    const fd = openSync(ALVO, 'r');
    aoVoltar = () => { writeFileSync(ALVO, 'lixo'); };
    let r: Awaited<ReturnType<typeof gravar>>;
    try { falharNoAlvo(falha); r = await gravar(antes, novos); } finally { interferir = null; closeSync(fd); }
    const [copia, ...mais] = guardadas();
    assert.ok(copia !== undefined && mais.length === 0, `${oQue}: ${JSON.stringify(guardadas())}`);
    assert.deepEqual(readFileSync(path.join(copias, copia)), antes, oQue);
    assert.ok(!r.ok && r.erro.includes('O que ele tinha antes está guardado em ') && r.erro.endsWith(path.join(copias, copia)), `${oQue}: ${JSON.stringify(r)}`);
    assert.match(copia, /uPedido\.pas$/, 'com o nome do arquivo, abre no programa certo');
    assert.deepEqual(doProjeto(), ['uPedido.pas'], oQue);
    unlinkSync(path.join(copias, copia));
  }
});

test('a cópia já está inteira no disco antes do primeiro byte por cima do arquivo, fora do projeto, e sai quando a gravação termina', async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  writeFileSync(ALVO, antes);
  let vista: unknown[] | null = null;
  falharNoAlvo((c) => {
    if (c.passo === 'write' && c.n === 1) vista = [guardadas().map((g) => readFileSync(path.join(copias, g))), doProjeto()];
    return null;
  });
  const r = await gravar(antes, novos);
  assert.ok(r.ok);
  assert.deepEqual(vista, [[antes], ['uPedido.pas']]);
  assert.deepEqual(passos, ['copia write', 'copia truncate', 'copia sync', 'copia close', 'alvo truncate', 'alvo write', 'alvo truncate', 'alvo sync', 'alvo close', 'alvo close']);
  assert.deepEqual([guardadas(), readFileSync(ALVO)], [[], novos]);
});

test('fechar o arquivo falha depois de tudo gravado: vale o que o disco tem', async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  const fecharEFalhar = (antesDeFalhar: () => void) => (c: Chamada): Promise<unknown> | null =>
    (c.passo === 'close' && c.n === 1 ? c.real().then(() => { antesDeFalhar(); return Promise.reject(erroDe('EIO')); }) : null);
  writeFileSync(ALVO, antes);
  falharNoAlvo(fecharEFalhar(() => {}));
  const inteiro = await gravar(antes, novos);
  assert.deepEqual([inteiro.ok, readFileSync(ALVO), guardadas()], [true, novos, []], 'está tudo lá');
  for (const [oQue, estragar] of [['pela metade', () => { writeFileSync(ALVO, novos.subarray(0, 100)); }], ['sumiu', () => { unlinkSync(ALVO); }]] as const) {
    writeFileSync(ALVO, antes);
    falharNoAlvo(fecharEFalhar(estragar));
    const r = await gravar(antes, novos);
    const [copia] = guardadas();
    assert.ok(copia && !r.ok && r.erro.endsWith(path.join(copias, copia)), `${oQue}: ${JSON.stringify(r)}`);
    assert.deepEqual(readFileSync(path.join(copias, copia)), antes, oQue);
    unlinkSync(path.join(copias, copia));
  }
});

// ---------- sem a cópia ----------
/** Os jeitos de não dar para guardar a cópia. */
const SEM_COPIA: [string, () => void][] = [
  ['a pasta não pode ser criada', () => { writeFileSync(path.dirname(copias), 'um arquivo no lugar da pasta'); }],
  ['a cópia não abre', () => { aoAbrir = (a) => { if (a === 'copia') throw erroDe('ENOSPC'); }; }],
  ['a cópia fica pela metade', () => { interferir = (c) => (c.arquivo === 'copia' && c.passo === 'write' ? (c.n === 1 ? soUmaParte(c, 10) : CHEIO()) : c.real(...c.args)); }],
  ['a cópia não vai para o disco', () => { interferir = (c) => (c.arquivo === 'copia' && c.passo === 'sync' ? CHEIO() : c.real(...c.args)); }],
];

test('sem conseguir guardar a cópia (o disco do sistema cheio, por exemplo), salva mesmo assim, e não deixa cópia pela metade', async () => {
  for (const [oQue, impedir] of SEM_COPIA) for (const [tamanho, antes, novos] of TAMANHOS) {
    writeFileSync(ALVO, antes);
    impedir();
    const r = await gravar(antes, novos);
    interferir = null; aoAbrir = null;
    assert.deepEqual([r.ok, readFileSync(ALVO), guardadas()], [true, novos, []], `${oQue}; ${tamanho}`);
    rmSync(path.dirname(copias), { recursive: true, force: true });
  }
});
test('o lugar para crescer é pedido antes de escrever por cima: com o disco cheio, o arquivo nunca deixa de ter o que tinha', async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  // a cópia em outro disco não tomou o lugar de ninguém, e sem a cópia não há o que tirar: uma tentativa só
  for (const [pasta, disco, vezes] of [[copias, null, 2], [copias, 1, 1], [null, null, 1]] as const) {
    writeFileSync(ALVO, antes);
    outroDisco = disco;
    const aoPedir: Buffer[] = [];
    falharNoAlvo((c) => {
      assert.ok(!(c.passo === 'write' && c.novo), 'nada do texto novo é escrito');
      if (c.passo !== 'truncate' || !c.novo) return null;
      aoPedir.push(readFileSync(ALVO));
      return CHEIO();
    });
    const fd = openSync(ALVO, 'r'); // a alça comum: o teste lê no meio
    try {
      assert.deepEqual(await gravar(antes, novos, pasta), { ok: false, erro: 'Não foi possível gravar: o disco está cheio. O arquivo continua como estava.' });
    } finally { closeSync(fd); }
    assert.deepEqual([aoPedir, readFileSync(ALVO), guardadas()], [Array<Buffer>(vezes).fill(antes), antes, []]);
  }
});

test('se foi a cópia que tomou o lugar que faltava no disco, ela sai, e o arquivo é salvo', async () => {
  for (const passo of ['truncate', 'write', 'sync']) for (const [tamanho, antes, novos] of TAMANHOS) {
    writeFileSync(ALVO, antes);
    falharNoAlvo((c) => (c.passo === passo && c.novo && guardadas().length > 0 ? CHEIO() : null));
    const r = await gravar(antes, novos);
    assert.deepEqual([r.ok, readFileSync(ALVO), guardadas()], [true, novos, []], `${tamanho}; ${passo}`);
  }
});

test('por outro motivo que não a falta de lugar, não tenta de novo', async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  writeFileSync(ALVO, antes);
  falharNoAlvo(FALHAS['sincronizar, por outro motivo']!);
  assert.deepEqual(await gravar(antes, novos), { ok: false, erro: 'Não foi possível gravar o arquivo. O arquivo continua como estava.' });
  assert.deepEqual(passos.filter((p) => p === 'alvo sync').length, 2, 'gravar e pôr de volta');
});

test('sem a cópia, o que o arquivo tinha volta da memória', async () => {
  for (const [tamanho, a, n] of TAMANHOS) for (const [passo, falha] of Object.entries(FALHAS)) {
    writeFileSync(ALVO, a);
    falharNoAlvo(falha);
    const r = await gravar(a, n, null);
    interferir = null;
    assert.deepEqual([r.ok, readFileSync(ALVO)], [false, a], `${tamanho}; falha ao ${passo}`);
  }
});

test('sem a cópia e sem conseguir pôr de volta: tenta guardá-la mais uma vez; se não dá, a mensagem diz que o arquivo pode estar incompleto', async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  for (const volta of [true, false]) {
    writeFileSync(ALVO, antes);
    let abertas = 0;
    aoAbrir = (a) => { if (a === 'copia' && (++abertas === 1 || !volta)) throw erroDe('ENOSPC'); };
    falharNoAlvo((c) => (c.passo === 'write' && c.n > 1 ? CHEIO() : c.passo === 'write' ? soUmaParte(c, 700) : null));
    const r = await gravar(antes, novos);
    interferir = null; aoAbrir = null;
    assert.equal(abertas, 2);
    const [copia] = guardadas();
    if (volta) {
      assert.ok(copia && !r.ok && r.erro.endsWith(path.join(copias, copia)), JSON.stringify(r));
      assert.deepEqual(readFileSync(path.join(copias, copia)), antes);
      unlinkSync(path.join(copias, copia));
    } else assert.deepEqual([r, copia], [{ ok: false, erro: 'Não foi possível gravar: o disco está cheio. O arquivo pode ter ficado incompleto, e não deu para guardar o que ele tinha antes.' }, undefined]);
  }
});

test('se a volta falha, o arquivo não fica com zeros no fim: continua sendo texto, e dá para salvar por cima', async () => {
  const texto = (letra: string, n: number): Buffer => Buffer.from(`${letra.repeat(62)}\r\n`.repeat(Math.ceil(n / 64)).slice(0, n));
  const daVolta = (c: Chamada): Promise<unknown> | null => (c.passo === 'write' && !c.novo ? (c.n % 2 ? soUmaParte(c, 700) : CHEIO()) : null);
  const casos: [string, Buffer, Buffer, (c: Chamada) => Promise<unknown> | null][] = [
    // o lugar para crescer já foi pedido: o fim do arquivo são zeros até o texto novo chegar lá
    ['crescia, e escrever falha depois de uma parte', texto('a', 3000), texto('n', 9000), (c) => (c.passo === 'write' ? (c.n === 1 ? soUmaParte(c, 700) : CHEIO()) : null)],
    ['crescia, e a volta também escreve uma parte', texto('a', 3000), texto('n', 9000), (c) => (c.passo === 'write' && c.novo ? CHEIO() : daVolta(c))],
    // já cortado no tamanho novo: aqui o arquivo é menor que o de antes, e levá-lo ao tamanho de antes é que poria zeros
    ['diminuía, e falha depois de cortar', texto('a', 9000), texto('n', 3000), (c) => (c.passo === 'sync' && c.novo ? CHEIO() : c.passo === 'write' && !c.novo ? CHEIO() : null)],
  ];
  for (const [oQue, antes, novos, falha] of casos) {
    writeFileSync(ALVO, antes);
    falharNoAlvo(falha);
    const r = await gravar(antes, novos);
    interferir = null;
    assert.ok(!r.ok && r.erro.includes('O arquivo pode ter ficado incompleto'), `${oQue}: ${JSON.stringify(r)}`);
    const ficou = readFileSync(ALVO);
    assert.deepEqual([ficou.filter((b) => b === 0).length, ehBinario(ficou), ficou.length <= antes.length], [0, false, true], oQue);
    assert.ok((await gravar(ficou, novos)).ok, oQue);
    assert.deepEqual(readFileSync(ALVO), novos, oQue);
    rmSync(copias, { recursive: true });
  }
});

// ---------- a cópia que outro programa está lendo na hora de apagar ----------
const SO_WINDOWS = { skip: process.platform !== 'win32' && 'só o Windows impede apagar um arquivo aberto' };
const SEM_COMPARTILHAR = 0x10000000;
const passar = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const ate = async (f: () => boolean, oQue: string): Promise<void> => {
  for (const fim = Date.now() + 5000; !f(); await passar(10)) assert.ok(Date.now() < fim, `${oQue}: ${JSON.stringify(guardadas())}`);
};
/** Outro programa abre cada cópia assim que ela fica pronta, sem deixar apagar (um antivírus, um backup). Devolve o que solta as presas. */
const lerAsCopias = (falha: (c: Chamada) => Promise<unknown> | null = () => null): (() => void) => {
  const fds: number[] = [];
  falharNoAlvo(falha);
  const noAlvo = interferir!;
  interferir = async (c) => {
    const r = await noAlvo(c);
    if (c.arquivo === 'copia' && c.passo === 'close') for (const g of guardadas()) { try { fds.push(openSync(path.join(copias, g), constants.O_RDONLY | SEM_COMPARTILHAR)); } catch { /* já aberta */ } }
    return r;
  };
  return () => { for (const fd of fds.splice(0)) closeSync(fd); };
};
const servico = () => criarServicoArquivos({ caminhoDoProjeto: () => proj, git: () => null, mostrarNaPasta: () => {}, abrirPasta: async () => '', pastaCopias: copias });

test('a cópia que outro programa está lendo: salvar não espera por ela nem segura o arquivo, e ela sai logo depois', SO_WINDOWS, async () => {
  for (const [oQue, falha, ok] of [['deu certo', () => null, true], ['falhou, e o arquivo voltou', FALHAS['sincronizar, por outro motivo']!, false]] as const) {
    const [, antes, novos] = TAMANHOS[0]!;
    writeFileSync(ALVO, antes);
    const soltar = lerAsCopias(falha);
    try {
      const inicio = performance.now();
      assert.equal((await gravar(antes, novos)).ok, ok, oQue);
      assert.ok(performance.now() - inicio < 500, 'insistir em apagar leva mais de 1 s');
      const [presa, marca] = guardadas().sort(); // a marca diz que ela pode sair até em outra abertura do app: só a da gravação que deu certo
      assert.match(presa ?? '', /^\d.*uPedido\.pas$/, 'ainda presa quando salvar respondeu');
      assert.equal(marca, ok ? `pode-apagar ${presa}` : undefined, oQue);
      closeSync(openSync(ALVO, constants.O_RDWR | SEM_COMPARTILHAR)); // ninguém mais está com o arquivo
      assert.deepEqual(readFileSync(ALVO), ok ? novos : antes, oQue);
    } finally { soltar(); }
    await ate(() => guardadas().length === 0, oQue);
  }
});

test('se a cópia fica presa por mais tempo, ela sai na gravação seguinte ou quando o app abre de novo', SO_WINDOWS, async () => {
  for (const [oQue, depois] of [['outra gravação', () => gravar(TAMANHOS[0]![2], TAMANHOS[0]![1])], ['abrir o app', async () => { servico(); }]] as const) {
    const [, antes, novos] = TAMANHOS[0]!;
    writeFileSync(ALVO, antes);
    const soltar = lerAsCopias();
    try { assert.ok((await gravar(antes, novos)).ok); await passar(2500); } finally { interferir = null; soltar(); }
    await passar(300);
    assert.ok(guardadas().some((g) => /^\d.*uPedido\.pas$/.test(g)), `${oQue}: já desistiu de insistir`);
    await depois();
    await ate(() => guardadas().length === 0, oQue);
  }
});

test('a cópia de uma gravação que falhou nunca é apagada: nem pelas gravações seguintes, nem quando o app abre de novo', async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  writeFileSync(ALVO, antes);
  falharNoAlvo((c) => (c.passo === 'sync' ? CHEIO() : null));
  assert.equal((await gravar(antes, novos)).ok, false);
  interferir = null;
  const [copia, ...mais] = guardadas();
  assert.ok(copia && mais.length === 0);
  // nem com um nome que a pessoa pôs na pasta, parecido com os do app
  for (const nome of ['pode-apagar', 'pode-apagar nada.txt', 'pode-apagar ..']) { try { writeFileSync(path.join(copias, nome), ''); } catch { /* o Windows recusa */ } }
  const antesDisso = guardadas();
  const agora = readFileSync(ALVO);
  for (let i = 0; i < 3; i++) assert.ok((await gravar(i ? novos : agora, novos)).ok);
  servico();
  await passar(300);
  assert.deepEqual([guardadas(), readFileSync(path.join(copias, copia))], [antesDisso, antes]);
});

test('o disco encheu e a cópia que tomou o lugar está presa: espera um instante por ela e salva; se não sai, o arquivo fica como estava', SO_WINDOWS, async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  for (const solta of [true, false]) {
    writeFileSync(ALVO, antes);
    const soltar = lerAsCopias((c) => {
      if (c.passo !== 'truncate' || !c.novo || guardadas().length === 0) return null;
      if (solta) setTimeout(soltar, 30); // ainda presa quando o app a quer tirar
      return CHEIO();
    });
    try {
      const inicio = performance.now();
      const r = await gravar(antes, novos);
      const levou = performance.now() - inicio;
      assert.deepEqual(solta ? r.ok : r, solta ? true : { ok: false, erro: 'Não foi possível gravar: o disco está cheio. O arquivo continua como estava.' });
      assert.ok(levou < 800, `o arquivo da pessoa ficou preso por ${levou} ms`);
      assert.deepEqual(readFileSync(ALVO), solta ? novos : antes);
    } finally { soltar(); }
    await ate(() => guardadas().length === 0, String(solta));
  }
});

// ---------- uma limpeza por vez ----------
/** Grava `vezes` vezes seguidas, e todas têm de dar certo. */
const gravarVezes = async (vezes: number, antesDeCada: (i: number) => void = () => {}): Promise<void> => {
  const [a, b] = [bytes('a', 3000), bytes('b', 3000)];
  writeFileSync(ALVO, a);
  for (let i = 0; i < vezes; i++) { antesDeCada(i); assert.ok((await (i % 2 ? gravar(b, a) : gravar(a, b))).ok, `gravação ${i + 1}`); }
};
const porCopia = (nome: string): string[] => [nome, `pode-apagar ${nome}`];

test('uma limpeza das cópias por vez: com uma em andamento, gravar e abrir o app não começam outra nem esperam por ela, e a cópia marcada no meio não é esquecida', async () => {
  const velha = '1700000000000-0a1b2c3d velha.pas';
  mkdirSync(copias, { recursive: true });
  for (const x of porCopia(velha)) writeFileSync(path.join(copias, x), '');
  let soltar = (): void => {};
  const aLimpeza = new Promise<void>((r) => { soltar = r; });
  let segurar = false; // outro programa está com as cópias novas
  aoApagar = async (nome) => { if (nome === velha) await aLimpeza; else if (segurar && nome.endsWith('uPedido.pas')) throw erroDe('EBUSY'); };
  await gravarVezes(5, (i) => { segurar = i >= 3; if (i === 2) servico(); });
  assert.equal(limpezas, 1, 'limpezas ao mesmo tempo');
  const marcadas = guardadas().filter((g) => g.startsWith('pode-apagar ') && !g.endsWith('velha.pas'));
  assert.equal(marcadas.length, 2, JSON.stringify(guardadas()));
  soltar();
  await ate(() => !guardadas().includes(velha), 'a limpeza que estava parada termina');
  await passar(2500); // quem gravou já desistiu de insistir nas duas
  assert.deepEqual(guardadas().filter((g) => g.startsWith('pode-apagar ')), marcadas);
  segurar = false;
  await gravarVezes(1);
  await ate(() => guardadas().length === 0, 'saem na gravação seguinte');
});

test('numa pasta que deixa criar e não deixa apagar, o trabalho acaba quando as gravações param; quando ela volta a deixar, saem todas as marcadas, e só elas', async () => {
  const semMarca = '1700000000000-0a1b2c3d de uma que falhou.pas';
  mkdirSync(copias, { recursive: true });
  writeFileSync(path.join(copias, semMarca), '');
  let tentativas = 0;
  aoApagar = async () => { tentativas++; throw erroDe('EPERM'); };
  // muitas gravações seguidas; e uma só, com todas aquelas cópias já presas
  for (const [vezes, presas] of [[40, 40], [1, 41]] as const) {
    await gravarVezes(vezes);
    assert.equal(guardadas().length, 1 + 2 * presas);
    // parado: em 1 s inteiro ninguém tenta apagar nada. Limpezas somadas, ou insistindo em cada cópia, levariam perto de 1 s por cópia
    for (const fim = Date.now() + 15_000; ;) {
      const antes = tentativas;
      await passar(1000);
      if (tentativas === antes) break;
      assert.ok(Date.now() < fim, `${vezes} gravações: ainda tentando apagar, ${tentativas} tentativas`);
    }
  }
  aoApagar = null;
  await gravarVezes(1);
  await ate(() => guardadas().length <= 1, 'as marcadas');
  assert.deepEqual(guardadas(), [semMarca]);
});

// ---------- o que não pode mudar ----------
test('a conferência de que o arquivo não mudou vem antes da cópia e de novo logo antes de escrever; nos dois casos, nada gravado e nenhuma cópia sobra', async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  writeFileSync(ALVO, antes);
  assert.deepEqual(await gravarNoLugar(ALVO, hash(novos), () => { throw new Error('não chega aqui'); }, copias), { ok: false, erro: MUDOU, codigo: 'mudou' });
  assert.deepEqual([passos, guardadas()], [['alvo close'], []]);
  const fd = openSync(ALVO, 'r'); // a alça comum: outro programa consegue gravar no meio
  try {
    interferir = (c) => { if (c.arquivo === 'copia' && c.passo === 'close') writeFileSync(ALVO, 'de outro programa'); return c.real(...c.args); };
    assert.deepEqual(await gravar(antes, novos), { ok: false, erro: MUDOU, codigo: 'mudou' });
  } finally { closeSync(fd); }
  assert.deepEqual([readFileSync(ALVO, 'utf8'), guardadas()], ['de outro programa', []], 'enquanto a cópia era feita');
  writeFileSync(ALVO, antes);
  assert.deepEqual(await gravarNoLugar(ALVO, hash(antes), () => ({ ok: false, erro: 'recusado' }), copias), { ok: false, erro: 'recusado' });
  assert.deepEqual([readFileSync(ALVO), guardadas().length > 0], [antes, false]);
});

test('é o mesmo arquivo: o outro nome dele e quem o tem aberto veem o que foi gravado, e o que voltou', async () => {
  const [, antes, novos] = TAMANHOS[0]!;
  writeFileSync(ALVO, antes);
  const outroNome = path.join(proj, 'outro nome.pas');
  linkSync(ALVO, outroNome);
  const fd = openSync(ALVO, 'r');
  const pelaAlca = (n: number): Buffer => { const b = Buffer.alloc(n + 1); return b.subarray(0, readSync(fd, b, 0, n + 1, 0)); };
  try {
    assert.ok((await gravar(antes, novos)).ok);
    assert.deepEqual([readFileSync(outroNome), pelaAlca(novos.length), statSync(ALVO).nlink], [novos, novos, 2]);
    falharNoAlvo(FALHAS['escrever, depois de uma parte']!);
    assert.equal((await gravar(novos, antes)).ok, false);
    assert.deepEqual([readFileSync(outroNome), pelaAlca(novos.length), statSync(ALVO).nlink], [novos, novos, 2]);
  } finally { interferir = null; closeSync(fd); unlinkSync(outroNome); }
});

test('dois arquivos de mesmo nome gravados ao mesmo tempo: cada um com a sua cópia; e o nome mais comprido que o Windows aceita também', async () => {
  const pasta = path.join(proj, 'a');
  mkdirSync(pasta, { recursive: true });
  const comprido = path.join(proj, `${'n'.repeat(250)}.pas`);
  const alvos = [ALVO, path.join(pasta, 'uPedido.pas'), comprido];
  const antes = alvos.map((_a, i) => bytes(`antes ${i}`, 3000));
  alvos.forEach((a, i) => { writeFileSync(a, antes[i]!); });
  const naHora = new Set<string>();
  falharNoAlvo((c) => { if (c.passo === 'write') for (const g of guardadas()) naHora.add(g); return c.passo === 'sync' ? CHEIO() : null; });
  const rs = await Promise.all(alvos.map((a, i) => gravarNoLugar(a, hash(antes[i]!), () => ({ ok: true, dados: bytes('novo', 100) }), copias)));
  interferir = null;
  const onde = rs.map((r) => (r.ok ? '' : r.erro.slice(r.erro.indexOf(copias))));
  assert.equal(new Set(onde).size, 3);
  onde.forEach((c, i) => { assert.deepEqual(readFileSync(c), antes[i], c); });
  assert.ok(naHora.size >= 1);
  for (const a of alvos.slice(1)) unlinkSync(a);
  rmSync(pasta, { recursive: true });
});

test('pelo serviço: salvar, desfazer e trazer de volta com o disco cheio deixam o arquivo como estava; com o maior arquivo que o editor aceita também', async () => {
  const head = 'um\r\ndois\r\n';
  const git = async (args: readonly string[]): Promise<Uint8Array | null> => {
    const r = ({ 'rev-parse --show-prefix': '\n', 'status --porcelain=v1 -z --untracked-files=all --ignore-submodules=all -- .': ' M uPedido.pas\0', 'cat-file blob HEAD:uPedido.pas': head } as Record<string, string>)[args.join(' ')];
    return r === undefined ? null : new Uint8Array(Buffer.from(r));
  };
  const s = criarServicoArquivos({ caminhoDoProjeto: () => proj, git: () => git, mostrarNaPasta: () => {}, abrirPasta: async () => '', pastaCopias: copias });
  writeFileSync(ALVO, 'um\r\nDOIS\r\n');
  const l = await s.ler(1, 'uPedido.pas', true);
  assert.ok(l.ok && l.dados.tipo === 'texto' && l.dados.trechos?.length === 1, JSON.stringify(l));
  const { versao, trechos } = l.dados;
  const erro = { ok: false, erro: 'Não foi possível gravar: o disco está cheio. O arquivo continua como estava.' };
  // aqui o texto novo é feito pelo serviço: quem falha é a 1ª, a 3ª… sincronização, e as de pôr de volta funcionam
  let sincronias = 0;
  const cheio = async <T>(fn: () => Promise<T>): Promise<T> => { falharNoAlvo((c) => (c.passo === 'sync' && ++sincronias % 2 ? CHEIO() : null)); try { return await fn(); } finally { interferir = null; } };
  const pedacos = [{ trecho: trechos![0]!, unidades: null }];
  const formato = { lida: 'ASCII' as const, escolha: null };
  assert.deepEqual(await cheio(() => s.gravar(1, 'uPedido.pas', 'um\nDOIS\nmais\n', versao!, formato)), erro);
  assert.deepEqual(await cheio(() => s.desfazer(1, 'uPedido.pas', versao!, pedacos)), erro);
  assert.equal(readFileSync(ALVO, 'utf8'), 'um\r\nDOIS\r\n');
  const d = await s.desfazer(1, 'uPedido.pas', versao!, pedacos);
  assert.ok(d.ok, JSON.stringify(d));
  assert.deepEqual(await cheio(() => s.trazerDeVolta(1, 'uPedido.pas', d.dados.versao)), erro);
  assert.equal(readFileSync(ALVO, 'utf8'), head);
  assert.ok((await s.trazerDeVolta(1, 'uPedido.pas', d.dados.versao)).ok, 'a falha não gasta o trazer de volta');
  assert.equal(readFileSync(ALVO, 'utf8'), 'um\r\nDOIS\r\n');
  const [antes, novos] = [bytes('grande', LIMITE_BYTES), bytes('maior', LIMITE_BYTES)];
  writeFileSync(ALVO, antes);
  falharNoAlvo((c) => (c.passo === 'write' && c.novo ? (++partes % 2 ? soUmaParte(c, LIMITE_BYTES / 2) : CHEIO()) : null));
  assert.equal((await gravar(antes, novos)).ok, false);
  assert.ok(readFileSync(ALVO).equals(antes));
  assert.deepEqual(guardadas(), []);
});
