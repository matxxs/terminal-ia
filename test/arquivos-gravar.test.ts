import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Resp } from '../src/shared/api.ts';
import type { LeituraArquivo, PedacoDesfazer } from '../src/shared/arquivos.ts';
import { LIMITE_BYTES } from '../src/shared/arquivos.ts';
import type { ExecutorGit } from '../src/main/arquivos/git-status.ts';
import { bytesNovos, desfazerNasLinhas, juntarTexto, semPerda } from '../src/main/arquivos/gravar.ts';
import { registrarIpcArquivos } from '../src/main/arquivos/ipc.ts';
import { criarServicoArquivos } from '../src/main/arquivos/servico.ts';

// Uma pasta de projeto de mentira, criada aqui. Nenhum git de verdade: o "git" responde o que o teste diz.
const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'arquivos-gravar ')));
const proj = path.join(temp, 'projeto');
const fora = path.join(temp, 'fora');
const cp1252 = (t: string): Buffer => Buffer.from([...t].map((c) => ({ ç: 0xe7, ã: 0xe3, é: 0xe9, '€': 0x80, '“': 0x93, '”': 0x94 } as Record<string, number>)[c] ?? c.charCodeAt(0)));
const utf16 = (t: string, ordem: 'le' | 'be'): Buffer => {
  const corpo = Buffer.from(t, 'utf16le');
  if (ordem === 'be') corpo.swap16();
  return Buffer.concat([Buffer.from(ordem === 'le' ? [0xff, 0xfe] : [0xfe, 0xff]), corpo]);
};
const hash = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const caminho = (rel: string): string => path.join(proj, ...rel.split('/'));
function escrever(rel: string, conteudo: string | Buffer): Buffer {
  mkdirSync(path.dirname(caminho(rel)), { recursive: true });
  try { chmodSync(caminho(rel), 0o666); } catch { /* ainda não existe */ }
  writeFileSync(caminho(rel), conteudo);
  return readFileSync(caminho(rel));
}
const disco = (rel: string): Buffer => readFileSync(caminho(rel));

/** O arquivo do commit (HEAD) e o de agora: a 3ª linha entrou, "begin" saiu. */
const PEDIDO_HEAD = 'unit uPedido;\r\ninterface\r\nimplementation\r\nbegin\r\nend.\r\n';
const PEDIDO = 'unit uPedido;\r\ninterface\r\n// ação nova\r\nimplementation\r\nend.\r\n';

before(() => {
  mkdirSync(fora, { recursive: true });
  writeFileSync(path.join(fora, 'segredo.txt'), 'não pode ser gravado');
  escrever('src/uPedido.pas', cp1252(PEDIDO));
  escrever('README.md', '# Vendas\n');
});
after(() => {
  for (const r of readdirSync(proj, { recursive: true, encoding: 'utf8' }) as string[]) { try { chmodSync(path.join(proj, r), 0o666); } catch { /* pasta */ } }
  rmSync(temp, { recursive: true, force: true });
});

const STATUS = 'status --porcelain=v1 -z --untracked-files=all --ignore-submodules=all -- .';
function gitEm(respostas: Record<string, string | Buffer>): ExecutorGit {
  return async (args) => {
    const r = respostas[args.join(' ')];
    return r === undefined ? null : new Uint8Array(Buffer.from(r));
  };
}
let repo: Record<string, string | Buffer> = {};
function repoPadrao(): void {
  repo = {
    'rev-parse --show-prefix': '\n',
    [STATUS]: ' M src/uPedido.pas\0?? src/novo.pas\0',
    'cat-file blob HEAD:src/uPedido.pas': cp1252(PEDIDO_HEAD),
  };
}
repoPadrao();
function servico() {
  return criarServicoArquivos({ caminhoDoProjeto: (id) => (id === 1 ? proj : null), git: () => gitEm(repo), mostrarNaPasta: () => {} });
}
const dados = <T>(r: Resp<T>): T => { assert.ok(r.ok, JSON.stringify(r)); return r.dados; };
async function lerTexto(s: ReturnType<typeof servico>, rel: string): Promise<Extract<LeituraArquivo, { tipo: 'texto' }>> {
  const r = dados(await s.ler(1, rel, true));
  assert.equal(r.tipo, 'texto');
  return r as Extract<LeituraArquivo, { tipo: 'texto' }>;
}

/** Tudo o que há na pasta: caminho, tamanho, data de modificação e conteúdo. */
function retrato(pasta: string, menos: string[] = []): string[] {
  return (readdirSync(pasta, { recursive: true, encoding: 'utf8' }) as string[]).filter((r) => !menos.includes(r.replace(/\\/g, '/'))).sort().map((r) => {
    const c = path.join(pasta, r);
    const st = statSync(c);
    return `${r} ${st.isDirectory() ? 'pasta' : st.size + ' ' + hash(readFileSync(c))} ${st.mtimeMs}`;
  });
}

// ---------- texto → bytes, sem mexer no que não mudou ----------

test('a quebra de cada linha que não mudou fica como estava; a linha nova leva a do arquivo; o fim do arquivo segue o texto', () => {
  assert.equal(juntarTexto('a\r\nb\r\nc\r\n', 'a\nB\nc\n'), 'a\r\nB\r\nc\r\n');
  assert.equal(juntarTexto('a\r\nb\r\n', 'a\nb\nnova\n'), 'a\r\nb\r\nnova\r\n');
  assert.equal(juntarTexto('a\nb\n', 'a\nx\nb\n'), 'a\nx\nb\n');
  // mista: cada uma fica com a sua; a nova leva a que mais aparece
  assert.equal(juntarTexto('a\r\nb\nc\r\nd\r\n', 'a\nb\nc\nnova\nd\n'), 'a\r\nb\nc\r\nnova\r\nd\r\n');
  // a alterada fica com a quebra que tinha
  assert.equal(juntarTexto('a\r\nb\nc\r\n', 'a\nB\nc\n'), 'a\r\nB\nc\r\n');
  // sem quebra no fim, e quem passa a ser a última perde a quebra
  assert.equal(juntarTexto('a\r\nb', 'a\nb\nc'), 'a\r\nb\r\nc');
  assert.equal(juntarTexto('a\r\nb\r\n', 'a\nb'), 'a\r\nb');
  assert.equal(juntarTexto('a\r\nb\r\n', 'a'), 'a');
  // arquivo sem quebra nenhuma: a nova é CRLF, a do Windows
  assert.equal(juntarTexto('só uma', 'só uma\nduas'), 'só uma\r\nduas');
  assert.equal(juntarTexto('', ''), '');
  // mudanças demais para o diff linha a linha: o que vem antes e depois do meio mudado continua igual
  const antes = Array.from({ length: 3000 }, (_v, i) => `l${i}`);
  const depois = antes.map((l, i) => (i > 0 && i < 2999 ? l + 'x' : l));
  assert.equal(juntarTexto(antes.join('\r\n') + '\r\n', depois.join('\n') + '\n'), depois.join('\r\n') + '\r\n');
});

test('bytes: Windows-1252 com CRLF muda só a linha editada; UTF-8 com BOM e UTF-16 nas duas ordens guardam BOM e ordem', () => {
  const atuais = cp1252(PEDIDO);
  const r = bytesNovos(atuais, 'unit uPedido;\ninterface\n// ação “nova” €\nimplementation\nend.\n');
  assert.ok(r.ok);
  assert.deepEqual(Buffer.from(r.bytes), cp1252('unit uPedido;\r\ninterface\r\n// ação “nova” €\r\nimplementation\r\nend.\r\n'));
  const inicio = cp1252('unit uPedido;\r\ninterface\r\n').length;
  assert.deepEqual(Buffer.from(r.bytes.subarray(0, inicio)), atuais.subarray(0, inicio), 'o começo, byte a byte');
  const fim = cp1252('\r\nimplementation\r\nend.\r\n');
  assert.deepEqual(Buffer.from(r.bytes.subarray(r.bytes.length - fim.length)), fim, 'o fim, byte a byte');

  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('ação\nfim\n')]);
  assert.deepEqual(bytesNovos(bom, 'ação\nfim!\n'), { ok: true, bytes: new Uint8Array(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('ação\nfim!\n')])) });
  assert.deepEqual(bytesNovos(Buffer.from('a\nb\n'), 'a\nb 😀\n'), { ok: true, bytes: new Uint8Array(Buffer.from('a\nb 😀\n')) });
  for (const ordem of ['le', 'be'] as const) {
    assert.deepEqual(bytesNovos(utf16('ação\r\nfim\r\n', ordem), 'ação\nfim 😀\n'), { ok: true, bytes: new Uint8Array(utf16('ação\r\nfim 😀\r\n', ordem)) }, ordem);
  }
});

test('bytes: um caractere que o Windows-1252 não tem não grava, e a mensagem diz qual e em que linha', () => {
  assert.deepEqual(bytesNovos(cp1252(PEDIDO), 'unit uPedido;\ninterface\n// ação 😀\n'),
    { ok: false, erro: 'O caractere “😀” (linha 3) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.' });
});

test('sem perda: só edita o arquivo que, lido e gravado de novo sem mudança, dá os mesmos bytes', () => {
  assert.equal(semPerda(cp1252(PEDIDO)), true);
  assert.equal(semPerda(Buffer.from([0xef, 0xbb, 0xbf, 0x61])), true);
  assert.equal(semPerda(Buffer.from('ação')), true);
  assert.equal(semPerda(utf16('ação', 'le')), true);
  assert.equal(semPerda(utf16('ação', 'be')), true);
  assert.equal(semPerda(Buffer.concat([utf16('ação', 'le'), Buffer.from([0x41])])), false, 'UTF-16 com um byte sobrando');
  assert.equal(semPerda(Buffer.from([0xff, 0xfe, 0x00, 0xd8, 0x41, 0x00])), false, 'UTF-16 com metade de um par');
  assert.equal(semPerda(Buffer.from([0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, 0x61])), true, 'dois BOMs: o segundo é texto e volta igual');
});

test('desfazer nas linhas: o trecho inteiro, ou só as linhas marcadas (alterada, nova ou apagada)', () => {
  const agora = ['a', 'B', 'nova1', 'nova2', 'c', 'e'];
  // B era b (alterada), nova1 e nova2 entraram; depois de c, d saiu
  const t1 = { linha: 1, novas: 3, antigas: ['b'] };
  const t2 = { linha: 5, novas: 0, antigas: ['d'] };
  assert.deepEqual(desfazerNasLinhas(agora, [{ trecho: t1, unidades: null }]), ['a', 'b', 'c', 'e']);
  assert.deepEqual(desfazerNasLinhas(agora, [{ trecho: t1, unidades: [0] }]), ['a', 'b', 'nova1', 'nova2', 'c', 'e']);
  assert.deepEqual(desfazerNasLinhas(agora, [{ trecho: t1, unidades: [2] }]), ['a', 'B', 'nova1', 'c', 'e']);
  assert.deepEqual(desfazerNasLinhas(agora, [{ trecho: t2, unidades: null }]), ['a', 'B', 'nova1', 'nova2', 'c', 'd', 'e']);
  assert.deepEqual(desfazerNasLinhas(agora, [{ trecho: t2, unidades: [0] }, { trecho: t1, unidades: [1, 2] }]), ['a', 'B', 'c', 'd', 'e']);
  // alterada com mais antigas que novas: as que sobram voltam no lugar
  assert.deepEqual(desfazerNasLinhas(['x', 'Y', 'z'], [{ trecho: { linha: 1, novas: 1, antigas: ['y1', 'y2'] }, unidades: [1] }]), ['x', 'Y', 'y2', 'z']);
});

// ---------- o serviço: grava só o arquivo aberto, conferindo o disco ----------

test('ler: o hash do arquivo, a quebra de linha e, se der para editar, nenhum bloqueio', async () => {
  const bytes = escrever('src/uPedido.pas', cp1252(PEDIDO));
  const r = await lerTexto(servico(), 'src/uPedido.pas');
  assert.deepEqual([r.versao, r.quebra, r.bloqueio, r.codificacao], [hash(bytes), 'CRLF', null, 'Windows-1252']);
  escrever('docs/lf.txt', 'a\nb\n');
  assert.equal((await lerTexto(servico(), 'docs/lf.txt')).quebra, 'LF');
});

test('gravar: só o arquivo aberto muda, no mesmo formato, com as partes que não mudaram iguais byte a byte; nada fora muda', async () => {
  const s = servico();
  escrever('src/uPedido.pas', cp1252(PEDIDO));
  const antes = [retrato(proj, ['src/uPedido.pas']), retrato(fora)];
  const r = await lerTexto(s, 'src/uPedido.pas');
  const g = dados(await s.gravar(1, 'src/uPedido.pas', 'unit uPedido;\ninterface\n// ação “nova”\nimplementation\nend.\n', r.versao!));
  const esperado = cp1252('unit uPedido;\r\ninterface\r\n// ação “nova”\r\nimplementation\r\nend.\r\n');
  assert.deepEqual(disco('src/uPedido.pas'), esperado);
  assert.equal(g.versao, hash(esperado));
  assert.deepEqual([retrato(proj, ['src/uPedido.pas']), retrato(fora)], antes, 'nenhum outro arquivo foi criado ou mudou');
  assert.equal((await lerTexto(s, 'src/uPedido.pas')).versao, g.versao);
  // UTF-16 BE com BOM continua UTF-16 BE com BOM
  escrever('docs/be.txt', utf16('ação\r\n', 'be'));
  const be = await lerTexto(s, 'docs/be.txt');
  assert.equal(be.bloqueio, null);
  dados(await s.gravar(1, 'docs/be.txt', 'ação\nmais\n', be.versao!));
  assert.deepEqual(disco('docs/be.txt'), utf16('ação\r\nmais\r\n', 'be'));
});

test('gravar: o arquivo mudou no disco depois de aberto (uma IA editou): não grava por cima', async () => {
  const s = servico();
  escrever('src/uPedido.pas', cp1252(PEDIDO));
  const r = await lerTexto(s, 'src/uPedido.pas');
  const daIa = escrever('src/uPedido.pas', cp1252(PEDIDO + '// da IA\r\n'));
  const g = await s.gravar(1, 'src/uPedido.pas', 'minha versão\n', r.versao!);
  assert.deepEqual(g, { ok: false, erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' });
  assert.deepEqual(disco('src/uPedido.pas'), daIa);
  // "Gravar a minha por cima": a tela relê (hash novo) e grava com ele
  const nova = await lerTexto(s, 'src/uPedido.pas');
  dados(await s.gravar(1, 'src/uPedido.pas', 'minha versão\n', nova.versao!));
  assert.deepEqual(disco('src/uPedido.pas'), Buffer.from('minha versão\r\n', 'latin1'));
});

test('não grava: somente leitura no Windows, arquivo grande, caractere fora do formato, arquivo não aberto, fora do projeto', async () => {
  const s = servico();
  const so = escrever('docs/so-leitura.txt', 'fixo\r\n');
  chmodSync(caminho('docs/so-leitura.txt'), 0o444);
  const r = await lerTexto(s, 'docs/so-leitura.txt');
  assert.equal(r.bloqueio, 'Não dá para editar nem desfazer mudanças: o arquivo está marcado como somente leitura no Windows.');
  assert.deepEqual(await s.gravar(1, 'docs/so-leitura.txt', 'outro\n', hash(so)), { ok: false, erro: 'O arquivo está marcado como somente leitura no Windows.' });
  assert.deepEqual(disco('docs/so-leitura.txt'), so);

  const grande = escrever('docs/grande.txt', Buffer.alloc(LIMITE_BYTES + 10, 0x61));
  const g = await lerTexto(s, 'docs/grande.txt');
  assert.deepEqual([g.versao, g.bloqueio], [null, 'Não dá para editar nem desfazer mudanças: o app abriu só o começo deste arquivo, que é grande.']);
  assert.deepEqual(await s.gravar(1, 'docs/grande.txt', 'a', hash(grande)), { ok: false, erro: 'Este arquivo não pode ser editado no app.' });
  assert.equal(disco('docs/grande.txt').length, LIMITE_BYTES + 10);

  const pedido = escrever('src/uPedido.pas', cp1252(PEDIDO));
  const p = await lerTexto(s, 'src/uPedido.pas');
  assert.deepEqual(await s.gravar(1, 'src/uPedido.pas', 'ação 中\n', p.versao!),
    { ok: false, erro: 'O caractere “中” (linha 1) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.' });
  assert.deepEqual(disco('src/uPedido.pas'), pedido);

  const readme = disco('README.md');
  assert.deepEqual(await servico().gravar(1, 'README.md', 'x', hash(readme)), { ok: false, erro: 'Esse arquivo não está aberto no app.' });
  assert.deepEqual(await s.gravar(1, '../fora/segredo.txt', 'x', 'a'.repeat(64)), { ok: false, erro: 'Caminho inválido.' });
  assert.deepEqual(await s.gravar(9, 'README.md', 'x', hash(readme)), { ok: false, erro: 'Projeto não encontrado.' });
  assert.deepEqual(disco('README.md'), readme);
  assert.equal(readFileSync(path.join(fora, 'segredo.txt'), 'utf8'), 'não pode ser gravado');
});

test('gravar não cria arquivo: o que sumiu depois de aberto continua sumido', async () => {
  const s = servico();
  escrever('docs/some.txt', 'a\n');
  const r = await lerTexto(s, 'docs/some.txt');
  rmSync(caminho('docs/some.txt'));
  assert.deepEqual(await s.gravar(1, 'docs/some.txt', 'b\n', r.versao!), { ok: false, erro: 'Esse arquivo não existe mais.' });
  assert.equal(readdirSync(path.join(proj, 'docs')).includes('some.txt'), false);
});

// ---------- desfazer até o último commit, e trazer de volta ----------

test('desfazer o trecho volta as linhas do commit, com a quebra do arquivo; trazer de volta devolve os bytes de antes', async () => {
  repoPadrao();
  const s = servico();
  const original = escrever('src/uPedido.pas', cp1252(PEDIDO));
  const r = await lerTexto(s, 'src/uPedido.pas');
  assert.deepEqual(r.trechos, [{ linha: 2, novas: 1, antigas: [] }, { linha: 4, novas: 0, antigas: ['begin'] }]);
  const d = dados(await s.desfazer(1, 'src/uPedido.pas', r.versao!, [{ trecho: r.trechos![1]!, unidades: null }]));
  const desfeito = cp1252('unit uPedido;\r\ninterface\r\n// ação nova\r\nimplementation\r\nbegin\r\nend.\r\n');
  assert.deepEqual(disco('src/uPedido.pas'), desfeito);
  assert.equal(d.versao, hash(desfeito));
  const t = dados(await s.trazerDeVolta(1, 'src/uPedido.pas', d.versao));
  assert.deepEqual([disco('src/uPedido.pas'), t.versao], [original, hash(original)]);
  // só uma vez, e só com o arquivo como o desfazer deixou
  assert.deepEqual(await s.trazerDeVolta(1, 'src/uPedido.pas', t.versao), { ok: false, erro: 'Não há o que trazer de volta.' });
  const d2 = dados(await s.desfazer(1, 'src/uPedido.pas', t.versao, [{ trecho: r.trechos![0]!, unidades: [0] }]));
  assert.deepEqual(disco('src/uPedido.pas'), cp1252(PEDIDO_HEAD.replace('begin\r\n', '') ));
  escrever('src/uPedido.pas', cp1252('outra coisa\r\n'));
  assert.deepEqual(await s.trazerDeVolta(1, 'src/uPedido.pas', d2.versao), { ok: false, erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' });
  assert.deepEqual(disco('src/uPedido.pas'), cp1252('outra coisa\r\n'));
});

test('desfazer recusa quando o arquivo ou o commit mudou depois das marcas, e quando não há versão do commit', async () => {
  repoPadrao();
  const s = servico();
  escrever('src/uPedido.pas', cp1252(PEDIDO));
  const r = await lerTexto(s, 'src/uPedido.pas');
  const p: PedacoDesfazer[] = [{ trecho: r.trechos![0]!, unidades: null }];
  const mudado = escrever('src/uPedido.pas', cp1252(PEDIDO + 'x\r\n'));
  assert.deepEqual(await s.desfazer(1, 'src/uPedido.pas', r.versao!, p), { ok: false, erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' });
  assert.deepEqual(disco('src/uPedido.pas'), mudado);
  // o arquivo é o mesmo, mas houve um commit: as marcas que a tela mostra já não valem
  const igual = escrever('src/uPedido.pas', cp1252(PEDIDO));
  const s2 = servico();
  const r2 = await lerTexto(s2, 'src/uPedido.pas');
  repo['cat-file blob HEAD:src/uPedido.pas'] = cp1252(PEDIDO_HEAD.replace('interface', 'interface // commit novo'));
  const s3 = servico(); // sem o status guardado
  await lerTexto(s3, 'src/uPedido.pas');
  assert.deepEqual(await s3.desfazer(1, 'src/uPedido.pas', r2.versao!, [{ trecho: r2.trechos![0]!, unidades: null }]),
    { ok: false, erro: 'As mudanças do arquivo não são mais as que estavam marcadas.', codigo: 'mudou' });
  assert.deepEqual(disco('src/uPedido.pas'), igual);
  repoPadrao();
  // arquivo novo (sem versão no commit) e unidade que não existe no trecho
  escrever('src/novo.pas', 'x\r\n');
  const n = await lerTexto(s, 'src/novo.pas');
  assert.deepEqual(await s.desfazer(1, 'src/novo.pas', n.versao!, [{ trecho: n.trechos![0]!, unidades: null }]),
    { ok: false, erro: 'Não há versão do último commit para voltar.' });
  assert.deepEqual(await s.desfazer(1, 'src/uPedido.pas', r2.versao!, [{ trecho: r2.trechos![0]!, unidades: [1] }]), { ok: false, erro: 'Trechos inválidos.' });
  assert.deepEqual(disco('src/uPedido.pas'), igual);
});

// ---------- IPC ----------

test('IPC: gravar, desfazer e trazer de volta só da página do app, com cada argumento conferido', async () => {
  const canais = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
  const pagina = Object.assign(new EventEmitter(), { send: () => {}, isDestroyed: () => false });
  let janela: { isDestroyed(): boolean; webContents: unknown } | null = { isDestroyed: () => false, webContents: pagina };
  repoPadrao();
  const s = servico();
  registrarIpcArquivos({ handle: (c, f) => { canais.set(c, f); } }, s, () => janela);
  const pedir = (canal: string, sender: unknown, ...a: unknown[]): unknown => canais.get(`arquivos:${canal}`)!({ sender }, ...a);
  const bytes = escrever('src/uPedido.pas', cp1252(PEDIDO));
  const r = await lerTexto(s, 'src/uPedido.pas');
  const v = r.versao!;
  const INVALIDA = { ok: false, erro: 'Janela inválida.' };
  assert.deepEqual(await pedir('gravar', {}, 1, 'src/uPedido.pas', 'x', v), INVALIDA);
  janela = null;
  assert.deepEqual(await pedir('desfazer', pagina, 1, 'src/uPedido.pas', v, []), INVALIDA);
  janela = { isDestroyed: () => false, webContents: pagina };
  const PEDIDO_INV = { ok: false, erro: 'Pedido inválido.' };
  for (const args of [
    [1.5, 'src/uPedido.pas', 'x', v], [1, '../x', 'x', v], [1, '', 'x', v], [1, 'src/uPedido.pas', 5, v], [1, 'src/uPedido.pas', 'x', 'abc'],
    [1, 'src/uPedido.pas', 'x', v.toUpperCase()], [1, 'src/uPedido.pas', 'x', v, true], [1, 'src/uPedido.pas', 'x'.repeat(2 * LIMITE_BYTES + 1), v],
  ]) assert.notEqual((await pedir('gravar', pagina, ...args) as Resp<unknown>).ok, true, JSON.stringify(args).slice(0, 80));
  assert.deepEqual(await pedir('gravar', pagina, 1, 'src/uPedido.pas', 'x', v, 1), PEDIDO_INV);
  const t = r.trechos![0]!;
  for (const pedacos of [
    null, [], {}, [{ trecho: t }], [{ trecho: t, unidades: 'tudo' }], [{ trecho: { ...t, linha: -1 }, unidades: null }],
    [{ trecho: { ...t, antigas: [1] }, unidades: null }], [{ trecho: t, unidades: [0.5] }], [{ trecho: t, unidades: [0, 0] }],
    [{ trecho: t, unidades: null, extra: 1 }], Array(1001).fill({ trecho: t, unidades: null }),
  ]) assert.deepEqual(await pedir('desfazer', pagina, 1, 'src/uPedido.pas', v, pedacos), { ok: false, erro: 'Trechos inválidos.' }, JSON.stringify(pedacos)?.slice(0, 80));
  assert.deepEqual(await pedir('trazerDeVolta', pagina, 1, 'src/uPedido.pas', 'x'), { ok: false, erro: 'Versão inválida.' });
  assert.deepEqual(disco('src/uPedido.pas'), bytes, 'nada gravado pelos pedidos recusados');
  const g = await pedir('gravar', pagina, 1, 'src/uPedido.pas', 'unit uPedido;\n', v) as Resp<{ versao: string }>;
  assert.ok(g.ok);
  assert.deepEqual(disco('src/uPedido.pas'), cp1252('unit uPedido;\r\n'));
});
