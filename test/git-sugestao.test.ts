// "Sugerir a mensagem com a IA": vai a IA escolhida para o Chat, pelo mesmo caminho do Chat (ServicoChat, processo de verdade
// com o Claude e o Codex simulados), só com as mudanças marcadas e com limite de tamanho. Nada vai para o commit.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { ARGUMENTOS_AVULSOS, montarComando } from '../src/main/chat/comando.ts';
import { ARGUMENTOS_AVULSOS_CODEX, montarComandoCodex } from '../src/main/chat/comando-codex.ts';
import { ServicoChat } from '../src/main/chat/servico.ts';
import { limparSugestao, montarPedidoDeMensagem } from '../src/main/git/pedidos-ia.ts';
import { criarServicoGit } from '../src/main/git/servico.ts';
import type { Resp } from '../src/shared/api.ts';
import { LIMITE_SUGESTAO, MAX_MENSAGEM } from '../src/shared/git.ts';
import type { IaChat } from '../src/shared/chat.ts';
import { JEITOS, espera, montarCena } from './apoio/chat.ts';
import type { Jeito, Programa } from './apoio/chat.ts';
import { GIT, montarRepos } from './apoio/git-real.ts';

function dados<T>(r: Resp<T>): T {
  assert.ok(r.ok, r.ok ? '' : r.erro);
  return r.dados;
}

const SEM_GIT = { skip: GIT ? false : 'sem git no PATH', timeout: 120_000 };
const TEMPOS = { ocioso: 60_000, parar: 400, gravar: 50, fechar: 400, silencio: 10_000, pesquisa: 10_000, semStream: 10_000, saida: 10_000 };

function montar(t: TestContext, programa: Programa, jeito: Jeito = 'exe') {
  const r = montarRepos(t);
  const cena = montarCena(t, jeito, {}, programa);
  const banco = new Banco(path.join(cena.base, 'teste.db'));
  const ia: IaChat = programa;
  const chat = new ServicoChat({
    historico: banco.chat, pasta: cena.pasta, pastaCodex: path.join(cena.base, 'dados', 'chat-codex'), emitir: () => {}, env: cena.env, tempos: TEMPOS,
    escolha: { ler: () => ia, gravar: () => {} },
    acharClaude: () => cena.caminho, comando: cena.comando, codex: { achar: () => cena.caminho, comando: cena.comando },
  });
  cena.aoLimpar.push(() => chat.encerrar(), () => banco.fechar());
  const s = criarServicoGit({ rodar: () => r.rodar, pastaDoProjeto: () => r.pasta, perguntarIa: (texto) => chat.perguntarAvulso(texto) });
  // Marcados: a.ts (alterado), novo.txt (novo) e um arquivo enorme; b.ts fica de fora.
  r.escrever(r.pasta, 'src/a.ts', 'export const a = 1; // MARCADO_A\n');
  r.escrever(r.pasta, 'src/b.ts', 'export const b = 2; // NAO_MARCADO_B\n');
  r.escrever(r.pasta, 'novo.txt', 'conteúdo MARCADO_NOVO\n');
  r.escrever(r.pasta, 'grande.txt', `${'linha grande MARCADO_GRANDE\n'.repeat(5000)}FIM_DO_GRANDE\n`);
  return { ...r, cena, chat, s, ia };
}

for (const programa of ['claude', 'codex'] as const) {
  test(`${programa}: só as mudanças marcadas vão para a IA do Chat, com limite, e nada vai para o commit`, SEM_GIT, async (t) => {
    const c = montar(t, programa);
    const antes = c.git(c.pasta, 'rev-parse', 'HEAD');
    const r = await c.s.sugerir(1, ['src/a.ts', 'novo.txt', 'grande.txt']);
    assert.ok(r.ok, r.ok ? '' : r.erro);
    assert.equal(r.dados.ia, c.ia);
    // O que a IA recebeu: a pergunta inteira, como o simulado a leu.
    const recebido = programa === 'claude'
      ? (c.cena.entrada().find((l) => l.type === 'user') as { message: { content: { text: string }[] } }).message.content.map((b) => b.text).join('\n')
      : c.cena.entradaTexto();
    for (const marca of ['MARCADO_A', 'MARCADO_NOVO', 'MARCADO_GRANDE', 'src/a.ts', 'novo.txt']) assert.ok(recebido.includes(marca), marca);
    assert.ok(!recebido.includes('NAO_MARCADO_B'), 'o que não foi marcado não vai');
    assert.match(recebido, /português do Brasil/, 'a instrução exige português do Brasil');
    assert.match(recebido, /assunto e (o )?corpo/, 'vale para o assunto e o corpo');
    assert.ok(!recebido.includes('FIM_DO_GRANDE'), 'o fim do arquivo enorme foi cortado');
    assert.ok(recebido.length < LIMITE_SUGESTAO + 4000, `${recebido.length} caracteres`);
    // A resposta do simulado ecoa a pergunta: é ela que vem como sugestão, sem ir para o commit.
    assert.match(r.dados.mensagem, programa === 'claude' ? /^Você disse: Escreva a mensagem/ : /Escreva a mensagem/);
    assert.equal(c.git(c.pasta, 'rev-parse', 'HEAD'), antes);
    assert.match(c.git(c.pasta, 'status', '--porcelain'), /src\/a\.ts/);
  });
}

test('limparSugestao: tira as aspas só quando são um par em volta da mensagem inteira', () => {
  const casos: [string, string][] = [
    // um par em volta de tudo
    ['"Corrige o total"', 'Corrige o total'], ["'Corrige o total'", 'Corrige o total'], ['`Corrige o total`', 'Corrige o total'], ['“Corrige o total”', 'Corrige o total'],
    ['  " Corrige o total "  ', 'Corrige o total'], ['"Corrige o total\n\nO desconto entrava duas vezes."', 'Corrige o total\n\nO desconto entrava duas vezes.'],
    ['```text\n"Corrige o total"\n```', 'Corrige o total'],
    // a primeira fecha no meio: são de partes da mensagem, e ficam
    ...['"Salvar" vira "Gravar"', "'Salvar' vira 'Gravar'", '`Salvar` vira `Gravar`', '“Salvar” vira “Gravar”', '"Salvar", "Abrir" e "Fechar"', '"Salvar" e "Fechar" (o "X")',
      '"a" -> "b"', '"Salvar:" vira "Gravar:"', '"Salvar"\n\nO botão agora diz "Gravar"', "'d'água' vira 'de água'"].map((t): [string, string] => [t, t]),
    // aspas dentro das que abraçam
    ['"Corrige o "Salvar" do painel"', 'Corrige o "Salvar" do painel'], ['"Troca "Salvar" por "Gravar""', 'Troca "Salvar" por "Gravar"'],
    ['""Salvar" vira "Gravar""', '"Salvar" vira "Gravar"'], ['"Troca ("a") por ("b")"', 'Troca ("a") por ("b")'],
    ['“Corrige o “Salvar” do painel”', 'Corrige o “Salvar” do painel'], ['`Usa `git add` antes`', 'Usa `git add` antes'], ["'Corrige o copo d'água'", "Corrige o copo d'água"],
    ['"Usa `git add` e \'x\'"', "Usa `git add` e 'x'"],
    // sem par: ficam como a IA escreveu
    ...['"Salvar" agora grava', 'Agora grava "Salvar"', 'Troca "Salvar" por "Gravar"', '"Corrige o total', 'Corrige o total"', '“Corrige o total"', '"Corrige o total\'', 'Corrige o "Salvar', '"Corrige o "Salvar"', '"']
      .map((t): [string, string] => [t, t]),
    ['""', ''], ['', ''],
  ];
  for (const [veio, fica] of casos) assert.equal(limparSugestao(veio), fica, veio);
});

test('sugestão: sem nada marcado, nem pergunta', SEM_GIT, async (t) => {
  const c = montar(t, 'claude');
  const r = await c.s.sugerir(1, []);
  assert.equal(r.ok, false);
  assert.equal(c.cena.abertos(), 0);
});

/** O texto que a IA simulada recebeu. */
function recebido(c: ReturnType<typeof montar>, programa: 'claude' | 'codex'): string {
  return programa === 'claude'
    ? (c.cena.entrada().find((l) => l.type === 'user') as { message: { content: { text: string }[] } }).message.content.map((b) => b.text).join('\n')
    : c.cena.entradaTexto();
}

for (const programa of ['claude', 'codex'] as const) {
  test(`${programa}: a sugestão vai sem ferramentas e sem pesquisa na internet (não com as opções do Chat)`, SEM_GIT, async (t) => {
    const c = montar(t, programa);
    dados(await c.s.sugerir(1, ['src/a.ts']));
    const args = (c.cena.chamada() as { args: string[] }).args;
    assert.ok(!args.some((a) => /WebSearch|web_search=live/.test(a)), args.join(' '));
    if (programa === 'claude') {
      // Nenhuma ferramenta: a forma documentada, `--tools ""` (dois argumentos, o segundo vazio).
      assert.deepEqual(args.slice(args.indexOf('--tools'), args.indexOf('--tools') + 2), ['--tools', '']);
      assert.ok(!args.some((a) => a.startsWith('--tools=')), args.join(' '));
      assert.ok(!args.includes('--allowedTools'));
      assert.deepEqual(args.slice(args.indexOf('--max-turns'), args.indexOf('--max-turns') + 2), ['--max-turns', '1']);
      assert.deepEqual(args.slice(args.indexOf('--permission-mode'), args.indexOf('--permission-mode') + 2), ['--permission-mode', 'dontAsk']);
    } else {
      assert.ok(args.includes('web_search=disabled'));
      assert.deepEqual(args.slice(args.indexOf('--sandbox'), args.indexOf('--sandbox') + 2), ['--sandbox', 'read-only']);
    }
    // O .cmd do npm recebe as mesmas opções sem recusar nenhuma.
    const montar2 = programa === 'claude' ? montarComando : montarComandoCodex;
    const avulsos = programa === 'claude' ? ARGUMENTOS_AVULSOS : ARGUMENTOS_AVULSOS_CODEX;
    assert.doesNotThrow(() => montar2(`C:\\npm\\${programa}.cmd`, avulsos, {}));
  });

  test(`${programa}: arquivo que parece guardar senha vai só pelo nome, sem o conteúdo`, SEM_GIT, async (t) => {
    const c = montar(t, programa);
    c.escrever(c.pasta, 'banco.ini', 'password=SEGREDO_ANTIGO\n');
    c.git(c.pasta, 'add', 'banco.ini');
    c.git(c.pasta, 'commit', '-qm', 'banco');
    c.escrever(c.pasta, 'banco.ini', 'cor=verde\n');
    const segredos: Record<string, string> = {
      '.env': 'TOKEN=SEGREDO_ENV', '.env.local': 'X=SEGREDO_ENV_LOCAL', 'config/altis.ini': 'x=SEGREDO_ALTIS', 'app.ini': 'Senha=SEGREDO_INI',
      'certs/chave.pem': 'SEGREDO_PEM', 'certs/chave.KEY': 'SEGREDO_KEY', 'certs/loja.pfx': 'SEGREDO_PFX', 'certs/loja.p12': 'SEGREDO_P12',
      'ssh/id_rsa': 'SEGREDO_RSA', 'ssh/id_ed25519.pub': 'SEGREDO_ED', 'credentials.json': 'SEGREDO_CRED', 'secrets.yaml': 'SEGREDO_SECRETS',
    };
    for (const [nome, texto] of Object.entries(segredos)) c.escrever(c.pasta, nome, `${texto}\n`);
    c.escrever(c.pasta, 'cores.ini', 'cor=azul OK_INI\n');
    const marcados = [...Object.keys(segredos), 'banco.ini', 'cores.ini', 'src/a.ts'];
    dados(await c.s.sugerir(1, marcados));
    const texto = recebido(c, programa);
    for (const nome of marcados) assert.ok(texto.includes(nome), nome);
    assert.doesNotMatch(texto, /SEGREDO_/);
    assert.match(texto, /OK_INI/);
    assert.match(texto, /MARCADO_A/);
    assert.match(texto, /app\.ini: conteúdo omitido/);
  });
}

test('cancelar a sugestão: a pergunta para, o processo da IA sai e a resposta diz que foi cancelada', SEM_GIT, async (t) => {
  const c = montar(t, 'claude');
  const pergunta = c.chat.perguntarAvulso('LENTO oi');
  while (c.cena.vivos() === 0) await espera(20);
  assert.equal((await c.s.cancelarSugestao(1)).ok, true, 'sem sugestão deste projeto, cancelar não faz mal');
  assert.deepEqual(c.chat.cancelarAvulso(), { ok: true, dados: null });
  const r = await pergunta;
  assert.deepEqual(r, { ok: false, erro: 'Pergunta cancelada.', codigo: 'cancelado' });
  for (let i = 0; i < 200 && c.cena.vivos() > 0; i++) await espera(20);
  assert.equal(c.cena.vivos(), 0);
  assert.equal(c.chat.cancelarAvulso().ok, false, 'nada em andamento');
});

test('parar e pedir de novo: a pergunta seguinte vai na hora (o processo parado não a segura)', SEM_GIT, async (t) => {
  const c = montar(t, 'claude');
  const primeira = c.chat.perguntarAvulso('LENTO oi');
  while (c.cena.vivos() === 0) await espera(20);
  assert.deepEqual(c.chat.cancelarAvulso(), { ok: true, dados: null });
  assert.deepEqual(await primeira, { ok: false, erro: 'Pergunta cancelada.', codigo: 'cancelado' });
  // Logo depois do parar, como o botão do painel volta: sem esperar o processo antigo sair.
  const segunda = dados(await c.chat.perguntarAvulso('de novo'));
  assert.match(segunda.texto, /^Você disse: de novo/);
  for (let i = 0; i < 200 && c.cena.vivos() > 0; i++) await espera(20);
  assert.equal(c.cena.vivos(), 0, 'os dois processos saíram');
});

for (const jeito of JEITOS) {
  test(`claude por ${jeito === 'cmd' ? 'claude.cmd (npm)' : 'claude.exe'}: o valor vazio de --tools chega ao programa como um argumento vazio`, SEM_GIT, async (t) => {
    const c = montar(t, 'claude', jeito);
    // O simulado recusa `--tools=` e `--tools` sem valor, como um erro de opção da CLI.
    dados(await c.chat.perguntarAvulso('oi'));
    const args = (c.cena.chamada() as { args: string[] }).args;
    const i = args.indexOf('--tools');
    assert.deepEqual(args.slice(i, i + 3), ['--tools', '', '--permission-mode'], args.join(' | '));
  });
}

test('cancelar a sugestão pelo painel: sugerir responde cancelado, e a próxima pergunta já pode ir', async () => {
  let soltar: (r: Resp<{ ia: IaChat; texto: string }>) => void = () => {};
  let cancelou = 0;
  const s = criarServicoGit({
    rodar: () => null, pastaDoProjeto: () => null,
    perguntarIa: () => new Promise((r) => { soltar = r; }),
    cancelarIa: () => { cancelou++; soltar({ ok: false, erro: 'Sugestão cancelada.', codigo: 'cancelado' }); },
  });
  // Sem git, a sugestão nem chega à IA; aqui só a parte do cancelar, com um projeto que não existe: recusa sem perguntar.
  assert.equal((await s.sugerir(9, ['a.ts'])).ok, false);
  assert.equal(cancelou, 0);
  assert.deepEqual(await s.cancelarSugestao(9), { ok: true, dados: null });
  assert.equal(cancelou, 0, 'nada em andamento: não para a pergunta de outro projeto');
});

test('cancelar no meio: a sugestão do projeto para', SEM_GIT, async (t) => {
  const r = montarRepos(t);
  r.escrever(r.pasta, 'src/a.ts', 'mudou\n');
  let soltar: (x: Resp<{ ia: IaChat; texto: string }>) => void = () => {};
  let perguntou = false;
  let cancelou = 0;
  const s = criarServicoGit({
    rodar: () => r.rodar, pastaDoProjeto: () => r.pasta,
    perguntarIa: () => new Promise((f) => { perguntou = true; soltar = f; }),
    cancelarIa: () => { cancelou++; soltar({ ok: false, erro: 'Sugestão cancelada.', codigo: 'cancelado' }); },
  });
  const sugestao = s.sugerir(1, ['src/a.ts']);
  while (!perguntou) await espera(10);
  assert.deepEqual(await s.cancelarSugestao(2), { ok: true, dados: null });
  assert.equal(cancelou, 0, 'outro projeto não para esta');
  assert.deepEqual(await s.cancelarSugestao(1), { ok: true, dados: null });
  assert.equal(cancelou, 1);
  assert.deepEqual(await sugestao, { ok: false, erro: 'Sugestão cancelada.', codigo: 'cancelado' });
});

test('pedido da mensagem: exige português do Brasil, qualquer que seja o idioma do diff, dos arquivos e dos commits antigos', () => {
  const p = montarPedidoDeMensagem([{ marca: 'M', caminho: 'src/main.rs' } as never], 'fix: handle null pointer\nadd retry', '+fn main() {}');
  assert.match(p, /português do Brasil/);
  assert.match(p, /assunto e o corpo/);
  assert.match(p, /mesmo que o diff, os\s+nomes dos arquivos ou os commits recentes estejam em outro idioma/);
  assert.doesNotMatch(p, /Siga o idioma/);
  assert.match(p, /72 caracteres/, 'o resto do formato continua');
});

test('a sugestão da IA sem cerca de código nem aspas em volta, até o limite da mensagem', () => {
  assert.equal(limparSugestao('  feat: preço à vista\n\nO porquê.  \n'), 'feat: preço à vista\n\nO porquê.');
  assert.equal(limparSugestao('```text\nfix: soma\n```'), 'fix: soma');
  assert.equal(limparSugestao('```\n"fix: soma"\n```\n'), 'fix: soma');
  assert.equal(limparSugestao('“fix: soma”'), 'fix: soma');
  assert.equal(limparSugestao('"Salvar" vira "Gravar"'), '"Salvar" vira "Gravar"', 'não são um par em volta do texto: ficam');
  for (const igual of ['fix: usa `x`', 'veja:\n```\ncódigo\n```', '"', '']) assert.equal(limparSugestao(igual), igual);
  assert.equal(limparSugestao('a'.repeat(MAX_MENSAGEM + 5)).length, MAX_MENSAGEM);
});
