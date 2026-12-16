import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Resp } from '../src/shared/api.ts';
import type { Codificacao, EscolhaAscii, LeituraArquivo, PedacoDesfazer } from '../src/shared/arquivos.ts';
import { LIMITE_BYTES } from '../src/shared/arquivos.ts';
import type { ExecutorGit } from '../src/main/arquivos/git-status.ts';
import { bytesNovos, desfazerNasLinhas, formatoParaAscii, interpretar, juntarTexto, semPerda } from '../src/main/arquivos/gravar.ts';
import { MUDOU, gravarNoLugar } from '../src/main/arquivos/gravar-no-lugar.ts';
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
/** Como a tela leu o texto (e, no arquivo só ASCII, a codificação que a pessoa escolheu). */
const F = (lida: Codificacao, escolha: EscolhaAscii | null = null): { lida: Codificacao; escolha: EscolhaAscii | null } => ({ lida, escolha });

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
/** O git falso: a resposta de cada comando ('demorou': passou do tempo; sem resposta: falhou). */
function gitEm(respostas: Record<string, string | Buffer>): ExecutorGit {
  return async (args) => {
    const r = respostas[args.join(' ')];
    return r === 'demorou' ? 'demorou' : r === undefined ? null : new Uint8Array(Buffer.from(r));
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
  return criarServicoArquivos({ caminhoDoProjeto: (id) => (id === 1 ? proj : null), git: () => gitEm(repo), mostrarNaPasta: () => {}, abrirPasta: async () => '' });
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
  assert.equal(r.codificacao, 'Windows-1252');
  assert.deepEqual(Buffer.from(r.bytes), cp1252('unit uPedido;\r\ninterface\r\n// ação “nova” €\r\nimplementation\r\nend.\r\n'));
  const inicio = cp1252('unit uPedido;\r\ninterface\r\n').length;
  assert.deepEqual(Buffer.from(r.bytes.subarray(0, inicio)), atuais.subarray(0, inicio), 'o começo, byte a byte');
  const fim = cp1252('\r\nimplementation\r\nend.\r\n');
  assert.deepEqual(Buffer.from(r.bytes.subarray(r.bytes.length - fim.length)), fim, 'o fim, byte a byte');

  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('ação\nfim\n')]);
  assert.deepEqual(bytesNovos(bom, 'ação\nfim!\n'), { ok: true, bytes: new Uint8Array(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('ação\nfim!\n')])), codificacao: 'UTF-8 com BOM' });
  assert.deepEqual(bytesNovos(Buffer.from('aç\nb\n'), 'aç\nb 😀\n'), { ok: true, bytes: new Uint8Array(Buffer.from('aç\nb 😀\n')), codificacao: 'UTF-8' });
  for (const ordem of ['le', 'be'] as const) {
    assert.deepEqual(bytesNovos(utf16('ação\r\nfim\r\n', ordem), 'ação\nfim 😀\n'), { ok: true, bytes: new Uint8Array(utf16('ação\r\nfim 😀\r\n', ordem)), codificacao: 'UTF-16' }, ordem);
  }
});

test('bytes: arquivo só ASCII que ganha outro caractere grava no formato dado; sem ele, pede a escolha; continuando ASCII, nada a escolher', () => {
  assert.deepEqual(bytesNovos(Buffer.from('a\r\nb\r\n'), 'a\nb ç\n'), { ok: false, erro: 'Escolha a codificação para salvar.', codigo: 'codificacao' });
  assert.deepEqual(bytesNovos(Buffer.from('a\r\nb\r\n'), 'a\nb ç\n', { alvoAscii: 'windows-1252' }), { ok: true, bytes: new Uint8Array(cp1252('a\r\nb ç\r\n')), codificacao: 'Windows-1252' });
  assert.deepEqual(bytesNovos(Buffer.from('a\r\nb\r\n'), 'a\nb ç\n', { alvoAscii: 'utf-8' }), { ok: true, bytes: new Uint8Array(Buffer.from('a\r\nb ç\r\n')), codificacao: 'UTF-8' });
  assert.deepEqual(bytesNovos(Buffer.from('a\r\nb\r\n'), 'a\nc\n'), { ok: true, bytes: new Uint8Array(Buffer.from('a\r\nc\r\n')), codificacao: 'ASCII' });
  // um UTF-8 que passou a ser só ASCII é lido de novo como ASCII
  assert.deepEqual(bytesNovos(Buffer.from('ação\n'), 'acao\n'), { ok: true, bytes: new Uint8Array(Buffer.from('acao\n')), codificacao: 'ASCII' });
  // Windows-1252 que parece UTF-8 (Ã©), lido como Windows-1252: o resto fica byte a byte, o novo vai em Windows-1252
  assert.deepEqual(bytesNovos(Buffer.from([0x41, 0xc3, 0xa9, 0x0d, 0x0a]), 'AÃ©\nç\n', { lida: 'Windows-1252' }),
    { ok: true, bytes: new Uint8Array([0x41, 0xc3, 0xa9, 0x0d, 0x0a, 0xe7, 0x0d, 0x0a]), codificacao: 'Windows-1252' });
});

test('o formato do arquivo só ASCII que ganha acento: o do commit (se ele tinha acento), senão o da extensão, senão a escolha', () => {
  const utf8 = Buffer.from('ação\r\n');
  assert.equal(formatoParaAscii('src/uPedido.pas', null, null), 'windows-1252');
  for (const n of ['a.dfm', 'a.DPR', 'a.dpk', 'a.inc']) assert.equal(formatoParaAscii(n, null, null), 'windows-1252', n);
  for (const n of ['a.ts', 'a.tsx', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs', 'a.json', 'a.md', 'a.html', 'a.css', 'a.scss', 'a.java', 'a.py', 'a.go', 'a.rs',
    'a.cs', 'a.xml', 'a.yml', 'a.yaml', 'a.svg', 'a.vue']) assert.equal(formatoParaAscii(n, null, null), 'utf-8', n);
  assert.equal(formatoParaAscii('notas.txt', null, null), null);
  assert.equal(formatoParaAscii('notas.txt', null, 'Windows-1252'), 'windows-1252');
  assert.equal(formatoParaAscii('notas.txt', null, 'UTF-8'), 'utf-8');
  assert.equal(formatoParaAscii('uPedido.pas', utf8, null), 'utf-8', 'o commit vale mais que a extensão');
  assert.equal(formatoParaAscii('notas.txt', cp1252('ação\r\n'), 'UTF-8'), 'windows-1252', 'e mais que a escolha');
  assert.equal(formatoParaAscii('app.ts', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), utf8]), null), 'utf-8-bom');
  assert.equal(formatoParaAscii('app.ts', utf16('ação', 'be'), null), 'utf-16be');
  assert.equal(formatoParaAscii('notas.txt', Buffer.from('acao\r\n'), null), null, 'o commit só ASCII não diz nada');
});

test('como ler os bytes: UTF-8 sem BOM é Windows-1252 quando o commit é Windows-1252 sem dúvida; senão, o que a leitura diz', () => {
  const parece = Buffer.from([0x41, 0xc3, 0xa9, 0x0d, 0x0a]);
  assert.equal(interpretar(parece, cp1252('café\r\n'), 'notas.txt'), 'Windows-1252');
  assert.equal(interpretar(parece, Buffer.from('cafe\r\n'), 'notas.txt'), 'UTF-8');
  assert.equal(interpretar(parece, Buffer.from('café\r\n'), 'notas.txt'), 'UTF-8');
  assert.equal(interpretar(parece, null, 'notas.txt'), 'UTF-8');
  assert.equal(interpretar(cp1252('ação'), Buffer.from('ação'), 'notas.txt'), 'Windows-1252');
  assert.equal(interpretar(Buffer.from('acao'), cp1252('ação'), 'notas.txt'), 'ASCII');
  // a extensão do Delphi segue o commit; a de UTF-8 (web e o resto) é sempre UTF-8, diga o commit o que disser
  assert.equal(interpretar(parece, cp1252('café\r\n'), 'src/uPedido.pas'), 'Windows-1252');
  for (const nome of ['README.md', 'web/App.TS', 'dados.json']) assert.equal(interpretar(parece, cp1252('café\r\n'), nome), 'UTF-8', nome);
});

test('bytes: um caractere que o Windows-1252 não tem não grava, e a mensagem diz qual e em que linha', () => {
  assert.deepEqual(bytesNovos(cp1252(PEDIDO), 'unit uPedido;\ninterface\n// ação 😀\n'),
    { ok: false, erro: 'O caractere “😀” (linha 3) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.' });
  assert.deepEqual(bytesNovos(Buffer.from('a\r\n'), 'a 中\n', { alvoAscii: 'windows-1252' }),
    { ok: false, erro: 'O caractere “中” (linha 1) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.' });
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
  const g = dados(await s.gravar(1, 'src/uPedido.pas', 'unit uPedido;\ninterface\n// ação “nova”\nimplementation\nend.\n', r.versao!, F('Windows-1252')));
  const esperado = cp1252('unit uPedido;\r\ninterface\r\n// ação “nova”\r\nimplementation\r\nend.\r\n');
  assert.deepEqual(disco('src/uPedido.pas'), esperado);
  assert.equal(g.versao, hash(esperado));
  assert.deepEqual([retrato(proj, ['src/uPedido.pas']), retrato(fora)], antes, 'nenhum outro arquivo foi criado ou mudou');
  assert.equal((await lerTexto(s, 'src/uPedido.pas')).versao, g.versao);
  // UTF-16 BE com BOM continua UTF-16 BE com BOM
  escrever('docs/be.txt', utf16('ação\r\n', 'be'));
  const be = await lerTexto(s, 'docs/be.txt');
  assert.equal(be.bloqueio, null);
  dados(await s.gravar(1, 'docs/be.txt', 'ação\nmais\n', be.versao!, F('UTF-16')));
  assert.deepEqual(disco('docs/be.txt'), utf16('ação\r\nmais\r\n', 'be'));
});

test('gravar: o arquivo mudou no disco depois de aberto (uma IA editou): não grava por cima', async () => {
  const s = servico();
  escrever('src/uPedido.pas', cp1252(PEDIDO));
  const r = await lerTexto(s, 'src/uPedido.pas');
  const daIa = escrever('src/uPedido.pas', cp1252(PEDIDO + '// da IA\r\n'));
  const g = await s.gravar(1, 'src/uPedido.pas', 'minha versão\n', r.versao!, F('Windows-1252'));
  assert.deepEqual(g, { ok: false, erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' });
  assert.deepEqual(disco('src/uPedido.pas'), daIa);
  // "Gravar a minha por cima": a tela relê (hash novo) e grava com ele
  const nova = await lerTexto(s, 'src/uPedido.pas');
  dados(await s.gravar(1, 'src/uPedido.pas', 'minha versão\n', nova.versao!, F('Windows-1252')));
  assert.deepEqual(disco('src/uPedido.pas'), Buffer.from('minha versão\r\n', 'latin1'));
});

test('gravando: só enquanto uma gravação não termina, dê certo ou não (o fim do app não a corta no meio)', async () => {
  const s = servico();
  escrever('docs/lf.txt', 'a\nb\n');
  const r = await lerTexto(s, 'docs/lf.txt');
  assert.equal(s.gravando(), false);
  for (const ok of [true, false]) { // a segunda vez é recusada: o disco já não tem a versão lida
    const g = s.gravar(1, 'docs/lf.txt', 'a\nc\n', r.versao!, F('ASCII'));
    assert.equal(s.gravando(), true);
    assert.equal((await g).ok, ok);
    assert.equal(s.gravando(), false);
  }
});

test('não grava: somente leitura no Windows, arquivo grande, caractere fora do formato, arquivo não aberto, fora do projeto', async () => {
  const s = servico();
  const so = escrever('docs/so-leitura.txt', 'fixo\r\n');
  chmodSync(caminho('docs/so-leitura.txt'), 0o444);
  const r = await lerTexto(s, 'docs/so-leitura.txt');
  assert.equal(r.bloqueio, 'Não dá para editar nem desfazer mudanças: o arquivo está marcado como somente leitura no Windows.');
  assert.deepEqual(await s.gravar(1, 'docs/so-leitura.txt', 'outro\n', hash(so), F('ASCII')), { ok: false, erro: 'O arquivo está marcado como somente leitura no Windows.' });
  assert.deepEqual(disco('docs/so-leitura.txt'), so);

  const grande = escrever('docs/grande.txt', Buffer.alloc(LIMITE_BYTES + 10, 0x61));
  const g = await lerTexto(s, 'docs/grande.txt');
  assert.deepEqual([g.versao, g.bloqueio], [null, 'Não dá para editar nem desfazer mudanças: o app abriu só o começo deste arquivo, que é grande.']);
  assert.deepEqual(await s.gravar(1, 'docs/grande.txt', 'a', hash(grande), F('ASCII')), { ok: false, erro: 'Este arquivo não pode ser editado no app.' });
  assert.equal(disco('docs/grande.txt').length, LIMITE_BYTES + 10);

  const pedido = escrever('src/uPedido.pas', cp1252(PEDIDO));
  const p = await lerTexto(s, 'src/uPedido.pas');
  assert.deepEqual(await s.gravar(1, 'src/uPedido.pas', 'ação 中\n', p.versao!, F('Windows-1252')),
    { ok: false, erro: 'O caractere “中” (linha 1) não existe em Windows-1252, o formato deste arquivo. Troque-o para salvar.' });
  assert.deepEqual(disco('src/uPedido.pas'), pedido);

  const readme = disco('README.md');
  assert.deepEqual(await servico().gravar(1, 'README.md', 'x', hash(readme), F('ASCII')), { ok: false, erro: 'Esse arquivo não está aberto no app.' });
  assert.deepEqual(await s.gravar(1, '../fora/segredo.txt', 'x', 'a'.repeat(64), F('ASCII')), { ok: false, erro: 'Caminho inválido.' });
  assert.deepEqual(await s.gravar(9, 'README.md', 'x', hash(readme), F('ASCII')), { ok: false, erro: 'Projeto não encontrado.' });
  assert.deepEqual(disco('README.md'), readme);
  assert.equal(readFileSync(path.join(fora, 'segredo.txt'), 'utf8'), 'não pode ser gravado');
});

test('gravar, desfazer e trazer de volta dizem com que quebra de linha o arquivo ficou', async () => {
  const s = servico();
  const gravar = async (rel: string, de: string | Buffer, para: string, lida: Codificacao) => {
    escrever(rel, de);
    const r = await lerTexto(s, rel);
    return [r.quebra, dados(await s.gravar(1, rel, para, r.versao!, F(lida))).quebra];
  };
  assert.deepEqual(await gravar('docs/uma.txt', 'uma linha', 'uma linha\noutra\n', 'ASCII'), [null, 'CRLF'], 'não tinha nenhuma');
  assert.equal(disco('docs/uma.txt').toString(), 'uma linha\r\noutra\r\n');
  assert.deepEqual(await gravar('docs/uma16.txt', utf16('uma', 'be'), 'uma\noutra', 'UTF-16'), [null, 'CRLF']);
  assert.deepEqual(await gravar('docs/lf.txt', 'a\nb\n', 'a\nb\nc\n', 'ASCII'), ['LF', 'LF']);
  assert.deepEqual(await gravar('docs/lf.txt', 'a\nb\n', 'ab', 'ASCII'), ['LF', null], 'ficou sem nenhuma');
  // o desfazer e o trazer de volta
  repoPadrao();
  escrever('src/uPedido.pas', cp1252(PEDIDO));
  const r = await lerTexto(s, 'src/uPedido.pas');
  const d = dados(await s.desfazer(1, 'src/uPedido.pas', r.versao!, [{ trecho: r.trechos![0]!, unidades: null }]));
  assert.deepEqual([d.quebra, dados(await s.trazerDeVolta(1, 'src/uPedido.pas', d.versao)).quebra], ['CRLF', 'CRLF']);
});

test('gravar não cria arquivo: o que sumiu depois de aberto continua sumido', async () => {
  const s = servico();
  escrever('docs/some.txt', 'a\n');
  const r = await lerTexto(s, 'docs/some.txt');
  rmSync(caminho('docs/some.txt'));
  assert.deepEqual(await s.gravar(1, 'docs/some.txt', 'b\n', r.versao!, F('ASCII')), { ok: false, erro: 'Esse arquivo não existe mais.' });
  assert.equal(readdirSync(path.join(proj, 'docs')).includes('some.txt'), false);
});

// ---------- arquivo só ASCII que ganha acento, e o Windows-1252 que parece UTF-8 ----------

test('ASCII que ganha acento: .pas vai em Windows-1252 e .ts em UTF-8; outra extensão pede a escolha, e com ela grava', async () => {
  repo = { 'rev-parse --show-prefix': '\n', [STATUS]: '' };
  const s = servico();
  escrever('src/uAscii.pas', 'unit uAscii;\r\nend.\r\n');
  const p = await lerTexto(s, 'src/uAscii.pas');
  assert.equal(p.codificacao, 'ASCII');
  const g = dados(await s.gravar(1, 'src/uAscii.pas', 'unit uAscii; // ação\nend.\n', p.versao!, F('ASCII')));
  assert.deepEqual([disco('src/uAscii.pas'), g.codificacao], [cp1252('unit uAscii; // ação\r\nend.\r\n'), 'Windows-1252']);
  escrever('web/app.ts', 'const a = 1;\n');
  const t = await lerTexto(s, 'web/app.ts');
  assert.equal(dados(await s.gravar(1, 'web/app.ts', 'const a = "ação";\n', t.versao!, F('ASCII'))).codificacao, 'UTF-8');
  assert.deepEqual(disco('web/app.ts'), Buffer.from('const a = "ação";\n'));
  const notas = escrever('docs/notas.txt', 'notas\r\n');
  const n = await lerTexto(s, 'docs/notas.txt');
  assert.deepEqual(await s.gravar(1, 'docs/notas.txt', 'notas: ação\n', n.versao!, F('ASCII')),
    { ok: false, erro: 'Escolha a codificação para salvar notas.txt.', codigo: 'codificacao' });
  assert.deepEqual(disco('docs/notas.txt'), notas);
  assert.equal(dados(await s.gravar(1, 'docs/notas.txt', 'outras notas\n', n.versao!, F('ASCII'))).codificacao, 'ASCII', 'continua ASCII: nada a escolher');
  const n2 = await lerTexto(s, 'docs/notas.txt');
  dados(await s.gravar(1, 'docs/notas.txt', 'notas: ação\n', n2.versao!, F('ASCII', 'Windows-1252')));
  assert.deepEqual(disco('docs/notas.txt'), cp1252('notas: ação\r\n'));
  escrever('docs/outra.txt', 'x\n');
  const o = await lerTexto(s, 'docs/outra.txt');
  dados(await s.gravar(1, 'docs/outra.txt', 'x ç\n', o.versao!, F('ASCII', 'UTF-8')));
  assert.deepEqual(disco('docs/outra.txt'), Buffer.from('x ç\n'));
});

test('ASCII que ganha acento: o formato do commit (que tinha acento) vale mais que a extensão e a escolha', async () => {
  repo = {
    'rev-parse --show-prefix': '\n', [STATUS]: ' M docs/era1252.txt\0 M src/uEraUtf8.pas\0',
    'cat-file blob HEAD:docs/era1252.txt': cp1252('ação\r\n'), 'cat-file blob HEAD:src/uEraUtf8.pas': Buffer.from('ação\r\n'),
  };
  const s = servico();
  escrever('docs/era1252.txt', 'acao\r\n');
  const a = await lerTexto(s, 'docs/era1252.txt');
  dados(await s.gravar(1, 'docs/era1252.txt', 'ação\n', a.versao!, F('ASCII', 'UTF-8')));
  assert.deepEqual(disco('docs/era1252.txt'), cp1252('ação\r\n'));
  escrever('src/uEraUtf8.pas', 'acao\r\n');
  const b = await lerTexto(s, 'src/uEraUtf8.pas');
  dados(await s.gravar(1, 'src/uEraUtf8.pas', 'ação\n', b.versao!, F('ASCII')));
  assert.deepEqual(disco('src/uEraUtf8.pas'), Buffer.from('ação\r\n'));
  repoPadrao();
});

test('Windows-1252 que parece UTF-8 (Ã©): com o commit em Windows-1252, lê e grava como Windows-1252; senão, UTF-8', async () => {
  repo = { 'rev-parse --show-prefix': '\n', [STATUS]: ' M docs/parece.txt\0', 'cat-file blob HEAD:docs/parece.txt': cp1252('café\r\n') };
  const s = servico();
  const bytes = escrever('docs/parece.txt', Buffer.from([0x41, 0xc3, 0xa9, 0x0d, 0x0a]));
  // sem esperar o git ainda não se sabe como ler: não dá para editar até a leitura que espera
  const rapido = dados(await s.ler(1, 'docs/parece.txt'));
  assert.ok(rapido.tipo === 'texto' && rapido.versao === null && rapido.git === 'lendo', JSON.stringify(rapido));
  const r = await lerTexto(s, 'docs/parece.txt');
  assert.deepEqual([r.codificacao, r.texto, r.versao], ['Windows-1252', 'AÃ©\r\n', hash(bytes)]);
  assert.deepEqual(r.trechos, [{ linha: 0, novas: 1, antigas: ['café'] }]);
  const g = dados(await s.gravar(1, 'docs/parece.txt', 'AÃ©\nç\n', r.versao!, F('Windows-1252')));
  assert.deepEqual(disco('docs/parece.txt'), Buffer.from([0x41, 0xc3, 0xa9, 0x0d, 0x0a, 0xe7, 0x0d, 0x0a]));
  // quem leu como UTF-8 (antes de o commit dizer outra coisa) não grava: o texto dele não é o do disco
  escrever('docs/parece.txt', bytes);
  assert.deepEqual(await s.gravar(1, 'docs/parece.txt', 'Aé\nç\n', r.versao!, F('UTF-8')), { ok: false, erro: MUDOU, codigo: 'mudou' });
  assert.deepEqual(disco('docs/parece.txt'), bytes);
  assert.equal(g.codificacao, 'Windows-1252');
  // o commit em ASCII (ou UTF-8): continua a regra de sempre, UTF-8
  repo['cat-file blob HEAD:docs/parece.txt'] = 'cafe\r\n';
  const u = await lerTexto(servico(), 'docs/parece.txt');
  assert.deepEqual([u.codificacao, u.texto], ['UTF-8', 'Aé\r\n']);
  repoPadrao();
});

/** O serviço com um relógio que o teste adianta: o status do git guardado vence, e a próxima leitura pergunta de novo. */
function servicoComRelogio() {
  let relogio = 1_000_000;
  const s = criarServicoArquivos({ caminhoDoProjeto: (id) => (id === 1 ? proj : null), git: () => gitEm(repo), mostrarNaPasta: () => {}, abrirPasta: async () => '', agora: () => relogio });
  return { s, passar: (): void => { relogio += 3_600_000; } };
}
/** "AÃ©" em Windows-1252, "Aé" em UTF-8: só o commit diz qual. */
const PARECE = (): Buffer => Buffer.from([0x41, 0xc3, 0xa9, 0x0d, 0x0a]);

test('commit feito no terminal no meio da edição de um arquivo que só o commit diz como ler: continua lido como antes, e Ctrl+S grava', async () => {
  repo = { 'rev-parse --show-prefix': '\n', [STATUS]: ' M docs/parece.txt\0', 'cat-file blob HEAD:docs/parece.txt': cp1252('café\r\n') };
  const { s, passar } = servicoComRelogio();
  const bytes = escrever('docs/parece.txt', PARECE());
  const antes = await lerTexto(s, 'docs/parece.txt');
  assert.deepEqual([antes.codificacao, antes.texto], ['Windows-1252', 'AÃ©\r\n']);
  // o commit: o arquivo deixa de estar mudado e o commit é o próprio disco, que sozinho parece UTF-8. A leitura de agora não
  // consulta o commit, e a primeira decisão sobre estes bytes fica
  repo = { 'rev-parse --show-prefix': '\n', [STATUS]: '', 'cat-file blob HEAD:docs/parece.txt': bytes };
  passar();
  const depois = await lerTexto(s, 'docs/parece.txt');
  assert.deepEqual([depois.codificacao, depois.texto, depois.versao, depois.marca], ['Windows-1252', 'AÃ©\r\n', antes.versao, null]);
  const g = dados(await s.gravar(1, 'docs/parece.txt', 'AÃ©\nmais\n', antes.versao!, F('Windows-1252')));
  assert.equal(g.codificacao, 'Windows-1252');
  assert.deepEqual(disco('docs/parece.txt'), Buffer.concat([bytes, Buffer.from('mais\r\n')]));
  // bytes novos: decisão nova (sem commit que diga outra coisa, UTF-8)
  escrever('docs/parece.txt', Buffer.from('Bé\r\n'));
  const novo = await lerTexto(s, 'docs/parece.txt');
  assert.deepEqual([novo.codificacao, novo.texto], ['UTF-8', 'Bé\r\n']);
  repoPadrao();
});

test('com o git demorando, a leitura que não consultou o commit não troca como os bytes foram lidos; a que consultou corrige o palpite', async () => {
  // lido como Windows-1252 pelo commit; depois o status do git demora: continua Windows-1252, e grava
  repo = { 'rev-parse --show-prefix': '\n', [STATUS]: ' M docs/parece.txt\0', 'cat-file blob HEAD:docs/parece.txt': cp1252('café\r\n') };
  const { s, passar } = servicoComRelogio();
  const bytes = escrever('docs/parece.txt', PARECE());
  const r1 = await lerTexto(s, 'docs/parece.txt');
  assert.equal(r1.codificacao, 'Windows-1252');
  repo[STATUS] = 'demorou';
  passar();
  const r2 = await lerTexto(s, 'docs/parece.txt');
  assert.deepEqual([r2.codificacao, r2.texto, r2.versao], ['Windows-1252', 'AÃ©\r\n', r1.versao]);
  dados(await s.gravar(1, 'docs/parece.txt', 'AÃ©\nç\n', r1.versao!, F('Windows-1252')));
  assert.deepEqual(disco('docs/parece.txt'), Buffer.from([0x41, 0xc3, 0xa9, 0x0d, 0x0a, 0xe7, 0x0d, 0x0a]));
  // o commit demorou na primeira leitura: o palpite é UTF-8...
  repo = { 'rev-parse --show-prefix': '\n', [STATUS]: ' M docs/parece.txt\0', 'cat-file blob HEAD:docs/parece.txt': 'demorou' };
  const t = servicoComRelogio();
  escrever('docs/parece.txt', bytes);
  const palpite = await lerTexto(t.s, 'docs/parece.txt');
  assert.deepEqual([palpite.codificacao, palpite.git], ['UTF-8', 'demorou']);
  // ...e a leitura que consulta o commit corrige: quem editava como UTF-8 não grava por cima (a tela mostra as duas versões)
  repo['cat-file blob HEAD:docs/parece.txt'] = cp1252('café\r\n');
  const certo = await lerTexto(t.s, 'docs/parece.txt');
  assert.deepEqual([certo.codificacao, certo.texto, certo.versao], ['Windows-1252', 'AÃ©\r\n', palpite.versao]);
  assert.deepEqual(await t.s.gravar(1, 'docs/parece.txt', 'Aé\nç\n', palpite.versao!, F('UTF-8')), { ok: false, erro: MUDOU, codigo: 'mudou' });
  assert.deepEqual(disco('docs/parece.txt'), bytes);
  // e o commit que volta a demorar não desfaz a correção
  repo['cat-file blob HEAD:docs/parece.txt'] = 'demorou';
  assert.equal((await lerTexto(t.s, 'docs/parece.txt')).codificacao, 'Windows-1252');
  repoPadrao();
});

test('"Ã©" com o commit em Windows-1252: no .pas é Windows-1252; no .md (extensão de UTF-8) é UTF-8, já na leitura sem o git', async () => {
  const head = cp1252('café\r\n');
  repo = { 'rev-parse --show-prefix': '\n', [STATUS]: ' M src/parece.pas\0 M docs/parece.md\0', 'cat-file blob HEAD:src/parece.pas': head,
    'cat-file blob HEAD:docs/parece.md': head };
  const s = servico();
  escrever('src/parece.pas', PARECE());
  const md = escrever('docs/parece.md', PARECE());
  const pas = await lerTexto(s, 'src/parece.pas');
  assert.deepEqual([pas.codificacao, pas.texto], ['Windows-1252', 'AÃ©\r\n']);
  const rapido = dados(await s.ler(1, 'docs/parece.md'));
  assert.ok(rapido.tipo === 'texto' && rapido.codificacao === 'UTF-8' && rapido.versao === hash(md), JSON.stringify(rapido));
  const r = await lerTexto(s, 'docs/parece.md');
  assert.deepEqual([r.codificacao, r.texto, r.trechos], ['UTF-8', 'Aé\r\n', [{ linha: 0, novas: 1, antigas: ['café'] }]]);
  dados(await s.gravar(1, 'docs/parece.md', 'Aé\nç\n', r.versao!, F('UTF-8')));
  assert.deepEqual(disco('docs/parece.md'), Buffer.from('Aé\r\nç\r\n'));
  repoPadrao();
});

test('gravar no lugar: com a alça exclusiva, outro programa não escreve no meio; sem ela (arquivo aberto por outro), tamanho e data são conferidos de novo',
  { skip: process.platform !== 'win32' }, async () => {
    const c = caminho('docs/corrida.txt');
    const antes = escrever('docs/corrida.txt', 'um\r\n');
    let outro = '';
    const r = await gravarNoLugar(c, hash(antes), () => {
      try { writeFileSync(c, 'do outro programa, maior\r\n'); outro = 'escreveu'; } catch (e) { outro = (e as NodeJS.ErrnoException).code ?? '?'; }
      return { ok: true, dados: Buffer.from('dois\r\n') };
    });
    assert.deepEqual([outro, r.ok], ['EBUSY', true]);
    assert.deepEqual(disco('docs/corrida.txt'), Buffer.from('dois\r\n'));
    const fd = openSync(c, 'r'); // um leitor com o arquivo aberto: a alça exclusiva não sai, e grava pela comum
    try {
      const r2 = await gravarNoLugar(c, hash(Buffer.from('dois\r\n')), () => {
        writeFileSync(c, 'do outro programa, maior\r\n');
        return { ok: true, dados: Buffer.from('três\r\n') };
      });
      assert.deepEqual(r2, { ok: false, erro: MUDOU, codigo: 'mudou' });
      assert.deepEqual(disco('docs/corrida.txt'), Buffer.from('do outro programa, maior\r\n'));
    } finally { closeSync(fd); }
  });

test('fechar a aba esquece o arquivo: não grava nem traz de volta até ser lido de novo', async () => {
  repoPadrao();
  const s = servico();
  escrever('src/uPedido.pas', cp1252(PEDIDO));
  const r = await lerTexto(s, 'src/uPedido.pas');
  const d = dados(await s.desfazer(1, 'src/uPedido.pas', r.versao!, [{ trecho: r.trechos![0]!, unidades: null }]));
  s.esquecerArquivo(1, 'src/uPedido.pas');
  assert.deepEqual(await s.gravar(1, 'src/uPedido.pas', 'x\n', d.versao, F('Windows-1252')), { ok: false, erro: 'Esse arquivo não está aberto no app.' });
  await lerTexto(s, 'src/uPedido.pas');
  assert.deepEqual(await s.trazerDeVolta(1, 'src/uPedido.pas', d.versao), { ok: false, erro: 'Não há o que trazer de volta.' });
  // o arquivo apagado também é esquecido (pelo caminho que a tela conhece)
  escrever('docs/vai.txt', 'a\n');
  const v = await lerTexto(s, 'docs/vai.txt');
  rmSync(caminho('docs/vai.txt'));
  s.esquecerArquivo(1, 'docs/vai.txt');
  escrever('docs/vai.txt', 'a\n');
  assert.deepEqual(await s.gravar(1, 'docs/vai.txt', 'b\n', v.versao!, F('ASCII')), { ok: false, erro: 'Esse arquivo não está aberto no app.' });
});

// ---------- desfazer até o último commit, e trazer de volta ----------

test('desfazer o trecho que chega ao fim do arquivo volta também a quebra do fim como no commit, nos dois sentidos', async () => {
  const s = servico();
  const com = (head: string, agora: string): void => {
    repo = { 'rev-parse --show-prefix': '\n', [STATUS]: ' M docs/fim.txt\0', 'cat-file blob HEAD:docs/fim.txt': head };
    escrever('docs/fim.txt', agora);
  };
  const tudo = async (): Promise<void> => {
    const r = await lerTexto(s, 'docs/fim.txt');
    dados(await s.desfazer(1, 'docs/fim.txt', r.versao!, r.trechos!.map((t) => ({ trecho: t, unidades: null }))));
  };
  com('a\r\nb\r\nc\r\nd\r\n', 'A\r\nb\r\nC\r\nd\r\nX');
  await tudo();
  assert.equal(disco('docs/fim.txt').toString('latin1'), 'a\r\nb\r\nc\r\nd\r\n');
  com('a\r\nb', 'a\r\nb\r\nc\r\n');
  await tudo();
  assert.equal(disco('docs/fim.txt').toString('latin1'), 'a\r\nb');
  com('a\r\nb\r\nc', 'a\r\nb\r\nC\r\n'); // a alteração na última linha também
  await tudo();
  assert.equal(disco('docs/fim.txt').toString('latin1'), 'a\r\nb\r\nc');
  // só uma linha do trecho do fim: a última unidade desfeita leva o fim do commit; outra, não
  com('a\nb\n', 'a\nb\nX\nY');
  let r = await lerTexto(s, 'docs/fim.txt');
  dados(await s.desfazer(1, 'docs/fim.txt', r.versao!, [{ trecho: r.trechos![0]!, unidades: [0] }]));
  assert.equal(disco('docs/fim.txt').toString('latin1'), 'a\nb\nY');
  com('a\nb\n', 'a\nb\nX\nY');
  r = await lerTexto(s, 'docs/fim.txt');
  dados(await s.desfazer(1, 'docs/fim.txt', r.versao!, [{ trecho: r.trechos![0]!, unidades: [1] }]));
  assert.equal(disco('docs/fim.txt').toString('latin1'), 'a\nb\nX\n');
  repoPadrao();
});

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
  const f = F('Windows-1252');
  assert.deepEqual(await pedir('gravar', {}, 1, 'src/uPedido.pas', 'x', v, f), INVALIDA);
  janela = null;
  assert.deepEqual(await pedir('desfazer', pagina, 1, 'src/uPedido.pas', v, []), INVALIDA);
  janela = { isDestroyed: () => false, webContents: pagina };
  const PEDIDO_INV = { ok: false, erro: 'Pedido inválido.' };
  for (const args of [
    [1.5, 'src/uPedido.pas', 'x', v, f], [1, '../x', 'x', v, f], [1, '', 'x', v, f], [1, 'src/uPedido.pas', 5, v, f], [1, 'src/uPedido.pas', 'x', 'abc', f],
    [1, 'src/uPedido.pas', 'x', v.toUpperCase(), f], [1, 'src/uPedido.pas', 'x', v], [1, 'src/uPedido.pas', 'x'.repeat(2 * LIMITE_BYTES + 1), v, f],
  ]) assert.notEqual((await pedir('gravar', pagina, ...args) as Resp<unknown>).ok, true, JSON.stringify(args).slice(0, 80));
  assert.deepEqual(await pedir('gravar', pagina, 1, 'src/uPedido.pas', 'x', v, f, 1), PEDIDO_INV);
  for (const formato of [true, 1, null, {}, { lida: 'UTF-8' }, { lida: 'Latin-1', escolha: null }, { lida: 'ASCII', escolha: 'UTF-16' },
    { lida: 'ASCII', escolha: null, extra: 1 }]) {
    assert.deepEqual(await pedir('gravar', pagina, 1, 'src/uPedido.pas', 'x', v, formato), PEDIDO_INV, JSON.stringify(formato));
  }
  const t = r.trechos![0]!;
  for (const pedacos of [
    null, [], {}, [{ trecho: t }], [{ trecho: t, unidades: 'tudo' }], [{ trecho: { ...t, linha: -1 }, unidades: null }],
    [{ trecho: { ...t, antigas: [1] }, unidades: null }], [{ trecho: t, unidades: [0.5] }], [{ trecho: t, unidades: [0, 0] }],
    [{ trecho: t, unidades: null, extra: 1 }], Array(1001).fill({ trecho: t, unidades: null }),
    [{ trecho: t, unidades: null }, { trecho: t, unidades: null }], [{ trecho: t, unidades: [0] }, { trecho: { ...t }, unidades: [0] }],
  ]) assert.deepEqual(await pedir('desfazer', pagina, 1, 'src/uPedido.pas', v, pedacos), { ok: false, erro: 'Trechos inválidos.' }, JSON.stringify(pedacos)?.slice(0, 80));
  assert.deepEqual(await pedir('trazerDeVolta', pagina, 1, 'src/uPedido.pas', 'x'), { ok: false, erro: 'Versão inválida.' });
  assert.deepEqual(disco('src/uPedido.pas'), bytes, 'nada gravado pelos pedidos recusados');
  const g = await pedir('gravar', pagina, 1, 'src/uPedido.pas', 'unit uPedido;\n', v, f) as Resp<{ versao: string }>;
  assert.ok(g.ok);
  assert.deepEqual(disco('src/uPedido.pas'), cp1252('unit uPedido;\r\n'));
  // fechou a aba: esquecer(projeto, caminho), conferido como os outros
  for (const args of [[1.5, 'src/uPedido.pas'], [1, '../x'], [1, ''], [1, 'src/uPedido.pas', true]]) {
    assert.notEqual((await pedir('esquecer', pagina, ...args) as Resp<unknown>).ok, true, JSON.stringify(args));
  }
  assert.deepEqual(await pedir('esquecer', {}, 1, 'src/uPedido.pas'), INVALIDA);
  assert.deepEqual(await pedir('esquecer', pagina, 1, 'src/uPedido.pas'), { ok: true, dados: null });
  assert.deepEqual(await pedir('gravar', pagina, 1, 'src/uPedido.pas', 'x\n', (g as { dados: { versao: string } }).dados.versao, f),
    { ok: false, erro: 'Esse arquivo não está aberto no app.' });
});
