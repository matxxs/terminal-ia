// A situação de cada conta, a versão, os modelos e a saída da conta, com IAs de mentira: nunca as de verdade, nem as pastas da pessoa.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FimCurto } from '../src/main/chat/filho.ts';
import { ajudaTemSemTelaCheia } from '../src/main/contas/comandos.ts';
import { lerModelosDoCodex, situacaoDoClaude, situacaoDoCodex } from '../src/main/contas/respostas.ts';
import { criarLeitorDeIas, type OpcoesLeitor } from '../src/main/contas/situacao.ts';
import { Banco } from '../src/main/db.ts';
import { pastaDaConta } from '../src/main/contas/pasta.ts';
import { JEITOS, ate, espera } from './apoio/chat.ts';
import { conectada, montarIas, type Ias } from './apoio/contas.ts';

const fim = (o: Partial<FimCurto>): FimCurto => ({ codigo: 0, saida: '', erro: '', cortado: false, ...o });
const NADA = { email: null, plano: null, org: null };

test('Claude: loggedIn decide, mesmo com texto antes ou depois do JSON e qualquer código; o resto é "não deu para conferir"', () => {
  const sim = '{"loggedIn":true,"email":"ana@exemplo.com","orgId":"o1","subscriptionType":"max"}';
  const ana = { conexao: 'conectada', email: 'ana@exemplo.com', plano: 'max', org: 'o1' };
  assert.deepEqual(situacaoDoClaude(fim({ saida: sim })), ana);
  assert.deepEqual(situacaoDoClaude(fim({ saida: `Aviso {importante}: nova versão\n${sim}\n`, codigo: 1 })), ana);
  const cor = '\x1b[32m', semCor = '\x1b[0m', marca = '\uFEFF';
  for (const saida of [marca + sim, cor + sim + semCor, `${marca}${cor}${sim}\n${semCor}\n`, `${cor}Aviso${semCor}\n${semCor}${sim}${semCor}`, `\x1b]0;claude\x07${sim}`]) {
    assert.deepEqual(situacaoDoClaude(fim({ saida })), ana, JSON.stringify(saida));
  }
  const bonito = JSON.stringify({ ...JSON.parse(sim), orgName: 'A "B ]} \\' }, null, 2);
  for (const saida of [`${sim}\nHá uma versão nova.\n`, `${sim}Há uma versão nova.`, `${bonito}\n\n[aviso] {importante}: "nova versão\n`, `[aviso] antes\n${bonito}\ne depois`]) {
    assert.deepEqual(situacaoDoClaude(fim({ saida })), ana, saida);
  }
  assert.deepEqual(situacaoDoClaude(fim({ saida: '{"loggedIn":true,"planTier":"max_20x","subscriptionType":"max"}' })), { conexao: 'conectada', ...NADA, plano: 'max_20x' });
  assert.deepEqual(situacaoDoClaude(fim({ saida: '{"loggedIn":true,"planTier":null,"subscriptionType":"pro","email":7,"orgId":""}' })), { conexao: 'conectada', ...NADA, plano: 'pro' });
  assert.deepEqual(situacaoDoClaude(fim({ saida: '{"loggedIn":false,"authMethod":"none","email":"a@b.c"}', codigo: 1 })), { conexao: 'falta-entrar', ...NADA });
  const ruins: Partial<FimCurto>[] = [{}, { saida: sim.slice(0, -3) }, { saida: `${sim.slice(0, -1)}\nHá uma versão nova.` }, { saida: '{"loggedIn":true,}\nHá uma versão nova.' }, { saida: '{"loggedIn":"true"}' }, { saida: '[]' }, { saida: 'null' }, { erro: sim },
    { erro: "unknown command 'auth'", codigo: 1 }, { saida: sim, cortado: true, codigo: null }];
  for (const r of ruins) assert.deepEqual(situacaoDoClaude(fim(r)), { conexao: 'desconhecida', ...NADA }, JSON.stringify(r));
});

test('Codex: 0 é conectada; 1 com "Not logged in", em qualquer das saídas, falta entrar; o resto é "não deu para conferir"', () => {
  const ler = (o: Partial<FimCurto>): string => situacaoDoCodex(fim(o)).conexao;
  assert.equal(ler({ erro: 'Logged in using ChatGPT' }), 'conectada');
  assert.equal(ler({ codigo: 1, erro: 'WARNING: algo\nNot logged in\n' }), 'falta-entrar');
  assert.equal(ler({ codigo: 1, saida: 'Not logged in' }), 'falta-entrar');
  const ruins: Partial<FimCurto>[] = [{ codigo: 1 }, { codigo: 2, erro: 'Not logged in' }, { codigo: null }, { codigo: null, erro: 'Not logged in', cortado: true },
    { codigo: 1, erro: 'Error checking login status' }];
  for (const r of ruins) assert.equal(ler(r), 'desconhecida', JSON.stringify(r));
});

const niveis = (...n: unknown[]) => ({ supported_reasoning_levels: n.map((effort) => ({ effort, description: 'x' })) });
test('modelos do Codex: só os visíveis e que podem ir para a CLI, cada um com os níveis de esforço que aceita; o que não se entende é lista vazia', () => {
  const lista = [{ slug: 'gpt-a', visibility: 'list', ...niveis('max', 'low', 'ultra', 'low', 7) }, { slug: 'gpt-b', visibility: 'hide' }, { slug: '--yolo', visibility: 'list' },
    { slug: 'gpt-c', visibility: 'list' }, { slug: 'gpt-d', visibility: 'list', ...niveis() }, { slug: 'gpt-e', visibility: 'list', supported_reasoning_levels: [null, 'high', {}] },
    { slug: 'gpt-a', visibility: 'list' }, null, 7, { visibility: 'list' }];
  const lidos = [{ nome: 'gpt-a', esforcos: ['low', 'max'] }, { nome: 'gpt-c', esforcos: ['low', 'medium', 'high'] }, { nome: 'gpt-d', esforcos: [] }, { nome: 'gpt-e', esforcos: [] }];
  for (const saida of [JSON.stringify(lista), JSON.stringify({ models: lista }), `WARNING: [algo]\n${JSON.stringify({ models: lista }, null, 2)}\n`,
    `[1] aviso\n${JSON.stringify({ models: lista })}\nHá uma versão nova.`]) {
    assert.deepEqual(lerModelosDoCodex(fim({ saida })), lidos, saida.slice(0, 20));
  }
  const ruins: Partial<FimCurto>[] = [{}, { saida: '{"models":7}' }, { saida: 'x' }, { saida: JSON.stringify(lista), codigo: 1 }, { saida: JSON.stringify(lista), cortado: true, codigo: null }];
  for (const r of ruins) assert.deepEqual(lerModelosDoCodex(fim(r)), [], JSON.stringify(r).slice(0, 60));
  const t0 = Date.now();
  assert.deepEqual(lerModelosDoCodex(fim({ saida: '{"models":['.repeat(200_000) })), []);
  assert.ok(Date.now() - t0 < 1000, 'uma resposta quebrada e enorme não prende o app');
});

function montar(t: TestContext, ias: Ias, o: Partial<OpcoesLeitor> = {}) {
  const banco = new Banco(':memory:');
  const leitor = criarLeitorDeIas(banco.contas, { raiz: ias.raiz, ambiente: () => ias.env, montar: ias.montar, limite: 60_000, ...o }); // só corta quem demora quando o teste é disso
  t.after(async () => { await leitor.parar(); banco.fechar(); });
  const nova = (ia: 'claude' | 'codex', nome: string): { id: string; pasta: string } => {
    const c = banco.contas.criar({ id: randomUUID(), ia, nome });
    return { id: c.id, pasta: pastaDaConta(ias.raiz, c)! };
  };
  return { banco, leitor, nova };
}

for (const jeito of JEITOS) {
  test(`${jeito}: cada conta é lida na pasta dela, numa pasta de trabalho do app; a organização não sai daqui`, async (t) => {
    const ias = montarIas(t, jeito);
    const { leitor, nova } = montar(t, ias);
    const [trabalho, codex] = [nova('claude', 'Trabalho'), nova('codex', 'Trabalho')];
    ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'org-secreta') });
    ias.responder('claude', { 'auth status': conectada('bia@exemplo.com', 'org-2', 'team') }, trabalho.pasta);
    ias.responder('codex', { 'login status': { erro: 'Logged in using ChatGPT' } }, codex.pasta);
    const lidas = await Promise.all(['claude', trabalho.id, 'codex', codex.id].map((id) => leitor.situacao(id)));
    assert.deepEqual(lidas, [
      { contaId: 'claude', conexao: 'conectada', email: 'ana@exemplo.com', plano: 'max', mesmaQue: null },
      { contaId: trabalho.id, conexao: 'conectada', email: 'bia@exemplo.com', plano: 'team', mesmaQue: null },
      { contaId: 'codex', conexao: 'falta-entrar', email: null, plano: null, mesmaQue: null },
      { contaId: codex.id, conexao: 'conectada', email: null, plano: null, mesmaQue: null },
    ]);
    assert.ok(!JSON.stringify(lidas).includes('org-'));
    const chamadas = ias.chamadas();
    assert.deepEqual(chamadas.map((c) => `${c.ia} ${c.pedido}`).sort(), ['claude auth status', 'claude auth status', 'codex login status', 'codex login status']);
    const neutra = path.join(ias.raiz, 'leitura-contas').toLowerCase();
    assert.deepEqual(chamadas.map((c) => c.cwd.toLowerCase()).sort(), [1, 2, 3, 4].map((n) => path.join(neutra, String(n))), 'neutra, do app, e uma para cada');
    const daPrincipal = chamadas.filter((c) => c.pasta === ias.principal);
    assert.equal(daPrincipal.length, 2);
    for (const c of daPrincipal) assert.ok(!c.env.some((k) => /^(CLAUDE_CONFIG_DIR|CODEX_HOME|ANTHROPIC_CONFIG_DIR)$/i.test(k)), 'na Principal, nada é apontado');
    assert.match(readFileSync(path.join(codex.pasta, 'config.toml'), 'utf8'), /cli_auth_credentials_store = "file"/, 'o mesmo preparo do terminal');
  });

  test(`${jeito}: JSON quebrado, código inesperado e comando que a versão antiga não tem: não deu para conferir`, async (t) => {
    const ias = montarIas(t, jeito);
    const { leitor, nova } = montar(t, ias);
    const extra = nova('claude', 'Velha');
    ias.responder('claude', { 'auth status': { saida: '{"loggedIn":tr' } });
    ias.responder('claude', { 'auth status': { erro: "error: unknown command 'auth'", codigo: 1 } }, extra.pasta);
    ias.responder('codex', { 'login status': { codigo: 7, erro: 'Not logged in' } });
    for (const id of ['claude', extra.id, 'codex']) assert.equal((await leitor.situacao(id))?.conexao, 'desconhecida', id);
  });

  test(`${jeito}: a IA que não termina é encerrada no limite, com o que ela abriu`, async (t) => {
    const ias = montarIas(t, jeito);
    const { leitor } = montar(t, ias, { limite: 4000 });
    ias.responder('claude', { 'auth status': { saida: '{"loggedIn":true}', preso: true } });
    const t0 = Date.now();
    assert.equal((await leitor.situacao('claude'))?.conexao, 'desconhecida');
    assert.ok(Date.now() - t0 < 10_000);
    assert.equal(ias.abertos(), 2, 'o programa e o que ele abriu');
    await ate(() => ias.vivos() === 0, 'nada fica vivo', 5000);
  });

  test(`${jeito}: a IA que responde e deixa um programa segurando a saída: a resposta vale logo, e ele é encerrado`, { skip: process.platform !== 'win32' }, async (t) => {
    const ias = montarIas(t, jeito);
    const { leitor } = montar(t, ias, { limite: 60_000 });
    ias.responder('claude', { 'auth status': { ...conectada('ana@exemplo.com', 'o'), neto: true } });
    const t0 = Date.now();
    assert.equal((await leitor.situacao('claude'))?.email, 'ana@exemplo.com');
    assert.ok(Date.now() - t0 < 20_000, 'não espera o limite');
    await ate(() => ias.abertos() === 1, 'ele ficou rodando');
    await ate(() => ias.vivos() === 0, 'e é encerrado', 30_000);
  });

  test(`${jeito}: versão, modelos e saída da conta`, async (t) => {
    const ias = montarIas(t, jeito);
    const { leitor, nova } = montar(t, ias);
    const extra = nova('claude', 'Trabalho');
    ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'o') }, extra.pasta);
    ias.responder('codex', {
      'debug models': { saida: JSON.stringify({ models: [{ slug: 'gpt-a', visibility: 'list', ...niveis('medium') }, { slug: 'gpt-b', visibility: 'hide' }] }) },
      logout: { erro: 'sem rede', codigo: 1 },
    });
    assert.deepEqual(await Promise.all((['claude', 'codex', 'gemini', 'opencode'] as const).map((ia) => leitor.versao(ia))), ['2.1.348', '0.177.4', null, null]);
    assert.deepEqual(await leitor.modelos('codex'), [{ nome: 'gpt-a', esforcos: ['medium'] }]);
    assert.equal((await leitor.situacao(extra.id))?.conexao, 'conectada');
    assert.equal(await leitor.sair(extra.id), true);
    assert.equal((await leitor.situacao(extra.id))?.conexao, 'falta-entrar');
    assert.equal(await leitor.sair('codex'), false, 'o comando falhou');
    const saidas = ias.chamadas().filter((c) => /logout/.test(c.pedido));
    assert.deepEqual(saidas.map((c) => [c.ia, c.pedido, c.pasta]), [['claude', 'auth logout', extra.pasta], ['codex', 'logout', ias.principal]]);
  });
}

test('unidade do PATH que não responde: a IA que foi achada continua sendo lida', { skip: process.platform !== 'win32' }, async (t) => {
  const ias = montarIas(t, 'exe', ['claude']);
  const { leitor } = montar(t, { ...ias, env: { ...ias.env, PATH: ['\\\\fora\\do-ar', ias.env.PATH].join(path.delimiter) } });
  const deVerdade = fsp.stat;
  t.mock.method(fsp, 'stat', (p: string, ...o: []) => (p.startsWith('\\\\fora') ? new Promise(() => {}) : deVerdade(p, ...o)));
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'o') });
  assert.deepEqual([await leitor.versao('claude'), (await leitor.situacao('claude'))?.conexao, await leitor.versao('codex')], ['2.1.348', 'conectada', null]);
});

test('pasta da conta apagada por fora: falta entrar, sem abrir a IA nem criar a pasta; sair também não tem o que fazer', async (t) => {
  const ias = montarIas(t, 'exe');
  const { leitor, nova } = montar(t, ias);
  const extra = nova('claude', 'Trabalho');
  assert.equal((await leitor.situacao(extra.id))?.conexao, 'falta-entrar');
  assert.equal(await leitor.sair(extra.id), true);
  assert.deepEqual([existsSync(extra.pasta), ias.chamadas()], [false, []]);
});

test('pasta da conta que está lá e não pode ser lida: não deu para conferir, e sair falha, porque o login pode continuar nela', async (t) => {
  const ias = montarIas(t, 'exe');
  const { leitor, nova } = montar(t, ias);
  const [arquivo, semVolta] = [nova('claude', 'A'), nova('claude', 'B')];
  mkdirSync(path.dirname(arquivo.pasta), { recursive: true });
  writeFileSync(arquivo.pasta, 'um arquivo no lugar da pasta');
  symlinkSync(semVolta.pasta, semVolta.pasta, 'junction'); // aponta para ela mesma: existe, e o Windows não consegue abrir
  for (const { id } of [arquivo, semVolta]) assert.deepEqual([(await leitor.situacao(id))?.conexao, await leitor.sair(id)], ['desconhecida', false]);
  assert.deepEqual(ias.chamadas(), []);
});

test('a pasta da conta extra pronta passa pelo preparo antes de a IA abrir nela (os atalhos da .claude da pessoa); a Principal e a pasta apagada, não', async (t) => {
  const ias = montarIas(t, 'exe');
  const preparadas: string[] = [];
  const { leitor, nova } = montar(t, ias, { aoPreparar: (c) => { preparadas.push(`${c.id} ${existsSync(pastaDaConta(ias.raiz, c)!)}`); } });
  const [lida, apagada] = [nova('claude', 'Trabalho'), nova('claude', 'Apagada')];
  mkdirSync(lida.pasta, { recursive: true });
  for (const id of ['claude', lida.id, apagada.id]) await leitor.situacao(id);
  assert.deepEqual(preparadas, [`${lida.id} true`]);
  assert.equal(existsSync(apagada.pasta), false);
});

test('IA que não está instalada, conta que não existe e IA sem contas', async (t) => {
  const ias = montarIas(t, 'exe', []);
  const { leitor } = montar(t, ias);
  assert.equal((await leitor.situacao('claude'))?.conexao, 'desconhecida');
  assert.deepEqual([await leitor.situacao(randomUUID()), await leitor.situacao('gemini')], [null, null]);
  assert.deepEqual([await leitor.sair('gemini'), await leitor.sair('claude')], [false, false]);
  assert.deepEqual([await leitor.versao('claude'), await leitor.modelos('codex')], [null, []]);
});

test('mesma conta duas vezes: mesmo e-mail e mesma organização. Quem avisa é a de baixo, com o nome de agora da outra', async (t) => {
  const ias = montarIas(t, 'exe');
  const { leitor, nova, banco } = montar(t, ias);
  const [a, b, c] = [nova('claude', 'A'), nova('claude', 'B'), nova('claude', 'C')];
  ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'o1') });
  ias.responder('claude', { 'auth status': conectada('Ana@Exemplo.com', 'o1') }, a.pasta);
  ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'o2') }, b.pasta);
  ias.responder('claude', { 'auth status': { saida: '{"loggedIn":true,"email":"ana@exemplo.com"}' } }, c.pasta);
  banco.contas.renomear('claude', 'Casa');
  const mesmas = async (): Promise<(string | null | undefined)[]> =>
    (await Promise.all(['claude', a.id, b.id, c.id].map((id) => leitor.situacao(id)))).map((s) => s?.mesmaQue);
  assert.deepEqual(await mesmas(), [null, 'Casa', null, null]);
  ias.responder('claude', {});
  assert.deepEqual(await mesmas(), [null, null, null, null], 'a Principal saiu: o que se sabia dela não vale mais');
});

test('pedir de novo encerra a leitura antiga da mesma conta, e ela não apaga o que a nova descobriu; parar() encerra todas', async (t) => {
  const ias = montarIas(t, 'exe');
  const { leitor, nova } = montar(t, ias);
  const extra = nova('claude', 'Trabalho');
  ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'o1') }, extra.pasta);
  ias.responder('claude', { 'auth status': { preso: true } });
  const antiga = leitor.situacao('claude');
  await ate(() => ias.abertos() === 2, 'presa');
  ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'o1') });
  const [nova2, daExtra] = await Promise.all([leitor.situacao('claude'), leitor.situacao(extra.id)]);
  assert.deepEqual([nova2?.conexao, daExtra?.mesmaQue, (await antiga)?.conexao], ['conectada', 'Principal', 'desconhecida']);
  assert.equal((await leitor.situacao(extra.id))?.mesmaQue, 'Principal');
  await ate(() => ias.vivos() === 0, 'a antiga encerrada', 5000);
  ias.responder('claude', { 'auth status': { preso: true } });
  const ultima = leitor.situacao('claude');
  await ate(() => ias.abertos() === 4, 'presa outra vez');
  await leitor.parar();
  assert.equal((await ultima)?.conexao, 'desconhecida');
  await ate(() => ias.vivos() === 0, 'nada fica vivo ao sair do app', 1000);
});

// O atalho .cmd é o que interessa: aberta direto, a IA acaba com o app (o Node põe os filhos dele num grupo que morre junto).
test('o app fecha no meio das leituras: nenhuma IA, nem o que ela abriu ou deixou, continua viva sem ele', { skip: process.platform !== 'win32' }, async (t) => {
  const ias = montarIas(t, 'cmd');
  ias.responder('claude', { 'auth status': { preso: true }, 'auth logout': { preso: true, codigo: 1 } });
  ias.responder('codex', { 'debug models': { preso: true }, '--version': { saida: '1.2.3', neto: true } });
  const app = spawn(process.execPath, [fileURLToPath(new URL('./apoio/app-que-fecha.ts', import.meta.url)), ias.raiz],
    { env: ias.env as NodeJS.ProcessEnv, stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true });
  const acabou = once(app, 'exit');
  t.after(() => { app.kill(); });
  await ate(() => ias.abertos() === 7, 'três presas, com o que cada uma abriu, e o que a outra deixou', 30_000);
  app.stdin.end();
  assert.deepEqual(await acabou, [0, null]);
  await ate(() => ias.vivos() === 0, 'nada fica vivo', 3000);
});

test('parar() não passa do prazo, e retomar() volta a ler sem reabrir o app', async (t) => {
  const ias = montarIas(t, 'exe');
  const { leitor } = montar(t, ias, { prazoSaida: 0 });
  ias.responder('claude', { 'auth status': { preso: true } });
  const leitura = leitor.situacao('claude');
  await ate(() => ias.abertos() === 2, 'presa');
  let acabou = false;
  void leitura.then(() => { acabou = true; });
  await leitor.parar();
  await new Promise((r) => { setImmediate(r); });
  assert.equal(acabou, false, 'o prazo é 0, e a IA ainda está sendo encerrada');
  await leitura;
  ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'o') });
  assert.equal((await leitor.situacao('claude'))?.conexao, 'desconhecida', 'fechando, nada novo abre');
  leitor.retomar();
  assert.equal((await leitor.situacao('claude'))?.conexao, 'conectada');
});

test('a versão e os modelos pedidos no meio de uma leitura recebem a resposta dela, sem abrir a IA de novo; depois, outra leitura', async (t) => {
  const ias = montarIas(t, 'exe');
  const { leitor } = montar(t, ias);
  const modelos = { saida: JSON.stringify([{ slug: 'gpt-a', visibility: 'list', ...niveis('high') }]), demora: 800 };
  const gptA = [{ nome: 'gpt-a', esforcos: ['high'] }];
  ias.responder('codex', { '--version': { saida: 'codex-cli 1.2.3', demora: 800 }, 'debug models': modelos });
  const vezes = (pedido: string): number => ias.chamadas().filter((c) => c.ia === 'codex' && c.pedido === pedido).length;
  const juntas = Promise.all([leitor.versao('codex'), leitor.modelos('codex'), leitor.versao('codex'), leitor.modelos('codex'), leitor.versao('claude')]);
  await ate(() => vezes('--version') > 0 && vezes('debug models') > 0, 'as duas abriram');
  const noMeio = Promise.all([leitor.versao('codex'), leitor.modelos('codex')]);
  assert.deepEqual([await juntas, await noMeio], [['1.2.3', gptA, '1.2.3', gptA, '2.1.348'], ['1.2.3', gptA]]);
  assert.deepEqual([vezes('--version'), vezes('debug models')], [1, 1]);
  ias.responder('codex', { '--version': { saida: 'codex-cli 1.2.4' }, 'debug models': { codigo: 1 } });
  assert.deepEqual([await leitor.versao('codex'), await leitor.modelos('codex')], ['1.2.4', []]);
});

test('ajuda do Codex: diz se ele abre sem tela cheia; sem o Codex, com erro ou cortada antes da opção, não se sabe', async (t) => {
  const textos = ['      --no-alt-screen\n          Disable alternate screen mode', 'x --no-alt-screen', '  \x1b[1m--no-alt-screen\x1b[0m\n', '--no-alt-screen-x', '--no-alt-screens', 'no-alt-screen'];
  assert.deepEqual(textos.map(ajudaTemSemTelaCheia), [true, true, true, false, false, false], 'com cores também');
  const ias = montarIas(t, 'exe');
  const { leitor } = montar(t, ias);
  const ajuda = async (r: { saida?: string; codigo?: number }): Promise<boolean | null> => { ias.responder('codex', { '--help': r }); return leitor.codexSemTelaCheia(); };
  assert.deepEqual([
    await ajuda({ saida: `Usage: codex [OPTIONS]\n${textos[0]}\n` }), await ajuda({ saida: 'Usage: codex [OPTIONS]\n  -m, --model <MODEL>\n' }),
    await ajuda({ saida: textos[0], codigo: 2 }), await ajuda({ saida: 'x'.repeat(70_000) }),
  ], [true, false, null, null]);
  assert.deepEqual(ias.chamadas().map((c) => [c.ia, c.pedido]), Array(4).fill(['codex', '--help']), 'cada pergunta abre a IA uma vez, na Principal');
  assert.equal(await montar(t, montarIas(t, 'exe', ['claude'])).leitor.codexSemTelaCheia(), null, 'sem o Codex instalado');
});

test('níveis de esforço do Codex: sem modelo escolhido, nem abre a IA; com um, os da lista, que é lida uma vez e continua valendo se a próxima leitura falhar', async (t) => {
  const ias = montarIas(t, 'exe');
  const { leitor } = montar(t, ias);
  const lista = { saida: JSON.stringify({ models: [{ slug: 'gpt-a', visibility: 'list', ...niveis('low', 'xhigh') }] }) };
  const TRES = ['low', 'medium', 'high'];
  assert.deepEqual(await Promise.all([leitor.esforcos('claude', 'opus'), leitor.esforcos('codex', null), leitor.esforcos('gemini', 'x')]), [['low', 'medium', 'high', 'xhigh', 'max'], TRES, []]);
  assert.deepEqual(ias.chamadas(), []);
  assert.deepEqual(await leitor.esforcos('codex', 'gpt-a'), TRES, 'a lista não veio');
  ias.responder('codex', { 'debug models': lista });
  assert.deepEqual(await leitor.esforcos('codex', 'gpt-a'), ['low', 'xhigh']);
  const vezes = ias.chamadas().length;
  assert.deepEqual([await leitor.esforcos('codex', 'gpt-a'), await leitor.esforcos('codex', 'outro')], [['low', 'xhigh'], TRES]);
  assert.equal(ias.chamadas().length, vezes, 'sem abrir a IA de novo');
  ias.responder('codex', { 'debug models': { codigo: 1 } });
  assert.deepEqual(await leitor.modelos('codex'), []);
  assert.deepEqual(await leitor.esforcos('codex', 'gpt-a'), ['low', 'xhigh']);
});

test('a situação de uma conta espera a saída dela que está em andamento, e a leitura que já ia é refeita depois da saída', async (t) => {
  const ias = montarIas(t, 'exe');
  const { leitor, nova } = montar(t, ias);
  const [a, b] = [nova('claude', 'A'), nova('claude', 'B')];
  const sim = conectada('ana@exemplo.com', 'o');
  const chamou = (pasta: string, pedido: string) => ate(() => ias.chamadas().some((c) => c.pasta === pasta && c.pedido === pedido), pedido);
  ias.responder('claude', { 'auth status': sim, 'auth logout': { demora: 1000 } }, a.pasta);
  const saindo = leitor.sair(a.id);
  await chamou(a.pasta, 'auth logout');
  assert.deepEqual([(await leitor.situacao(a.id))?.conexao, await saindo], ['falta-entrar', true]);

  ias.responder('claude', { 'auth status': { ...sim, demora: 1000 } }, b.pasta);
  const lendo = leitor.situacao(b.id);
  await chamou(b.pasta, 'auth status');
  assert.equal(await leitor.sair(b.id), true);
  assert.equal((await lendo)?.conexao, 'falta-entrar', 'o que ela leu antes da saída não vale');

  ias.responder('claude', { 'auth status': sim, 'auth logout': { demora: 500, codigo: 1 } }, b.pasta);
  const falhou = leitor.sair(b.id);
  assert.deepEqual([(await leitor.situacao(b.id))?.conexao, await falhou], ['conectada', false], 'a saída que falhou não tira a conta');
});

test('uma saída presa numa conta não segura a leitura das outras: da que está saindo, vale o que já se sabia', async (t) => {
  const ias = montarIas(t, 'exe');
  const { leitor, nova } = montar(t, ias);
  const extra = nova('claude', 'Trabalho');
  const sim = conectada('ana@exemplo.com', 'o');
  const logo = (id: string) => Promise.race([leitor.situacao(id), espera(30_000).then(() => 'ficou esperando')]);
  ias.responder('claude', { 'auth status': sim }, extra.pasta);
  ias.responder('claude', { 'auth status': sim, 'auth logout': { preso: true, codigo: 1 } });
  await leitor.situacao('claude');
  const daExtra = { contaId: extra.id, conexao: 'conectada', email: 'ana@exemplo.com', plano: 'max', mesmaQue: 'Principal' };

  ias.responder('claude', { 'auth status': { ...sim, demora: 1000 }, 'auth logout': { preso: true, codigo: 1 } });
  const antes = leitor.situacao('claude'); // já ia quando a saída começou
  await ate(() => ias.chamadas().filter((c) => c.pedido === 'auth status').length === 2, 'lendo');
  const saindo = leitor.sair('claude');
  await ate(() => ias.abertos() === 2, 'a saída presa');
  assert.deepEqual(await logo(extra.id), daExtra);
  const depois = leitor.situacao('claude');
  assert.deepEqual(await logo(extra.id), daExtra);
  await leitor.parar();
  assert.deepEqual([await saindo, (await antes)?.conexao, (await depois)?.conexao], [false, 'desconhecida', 'desconhecida']);
});

test('a leitura não grava nem registra quem está conectado', async (t) => {
  const ias = montarIas(t, 'exe');
  const arquivo = path.join(ias.raiz, 'x.db');
  const banco = new Banco(arquivo);
  const leitor = criarLeitorDeIas(banco.contas, { raiz: ias.raiz, ambiente: () => ias.env, montar: ias.montar });
  const registros: string[] = [];
  const antes = { warn: console.warn, log: console.log, error: console.error };
  for (const k of ['warn', 'log', 'error'] as const) console[k] = (...a: unknown[]) => { registros.push(a.join(' ')); };
  try {
    ias.responder('claude', { 'auth status': conectada('ana@exemplo.com', 'org-secreta', 'plano-raro') });
    assert.equal((await leitor.situacao('claude'))?.email, 'ana@exemplo.com');
  } finally {
    Object.assign(console, antes);
    await leitor.parar();
    banco.fechar();
  }
  assert.deepEqual(registros, []);
  const bytes = readFileSync(arquivo).toString('latin1');
  for (const s of ['ana@exemplo', 'org-secreta', 'plano-raro']) assert.ok(!bytes.includes(s), s);
});
