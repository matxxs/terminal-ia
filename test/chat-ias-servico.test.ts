// O serviço do Chat com as duas IAs: quem responde é o escolhido a cada pergunta, o histórico é um só, e trocar no meio da
// conversa leva a conversa inteira, como contexto, para a outra.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { ServicoChat } from '../src/main/chat/servico.ts';
import type { OpcoesChat } from '../src/main/chat/servico.ts';
import type { FimProcesso, ProcessoDoChat } from '../src/main/chat/processo.ts';
import type { Comando } from '../src/main/chat/comando.ts';
import { motorClaude, motorCodex, NA_PRINCIPAL, type ContaDoChat } from '../src/main/chat/motor.ts';
import type { FimResposta } from '../src/main/chat/montador.ts';
import { ERRO_CONTA_DO_CHAT } from '../src/main/chat/servico.ts';
import { ERRO_LOGIN } from '../src/main/chat/erros.ts';
import type { ItemClaude } from '../src/main/chat/protocolo.ts';
import type { ItemCodex } from '../src/main/chat/protocolo-codex.ts';
import { ERRO_SEM_CLAUDE } from '../src/main/chat/erros.ts';
import { ERRO_LOGIN_CODEX, ERRO_REDE_CODEX, ERRO_SEM_CODEX, ERRO_VERSAO_ANTIGA_CODEX, ERRO_VERSAO_ILEGIVEL_CODEX } from '../src/main/chat/erros-codex.ts';
import type { EnvioChat, EventoChat, IaChat, MensagemChat } from '../src/shared/chat.ts';
import type { Resp } from '../src/shared/api.ts';
import { ate, espera } from './apoio/chat.ts';

const TEMPOS_TESTE = { ocioso: 60_000, parar: 60, gravar: 20, fechar: 50, silencio: 60_000, pesquisa: 60_000, semStream: 60_000, saida: 300 };

/** Processo na memória, de qualquer IA: o teste dita o que ela responde e quando sai. */
class Simulado<I> implements ProcessoDoChat {
  perguntas: { pergunta: string; contexto: string | null }[] = [];
  /** Como ele foi aberto: o programa, os argumentos e o ambiente. */
  readonly comando: Comando | undefined;
  interrupcoes = 0;
  encerrados = 0;
  vivo = true;
  terminou: Promise<void>;
  readonly ia: IaChat;
  private o: { aoItem: (i: I) => void; aoFim: (f: FimProcesso) => void };
  private resolver: () => void = () => {};
  constructor(ia: IaChat, o: { aoItem: (i: I) => void; aoFim: (f: FimProcesso) => void; comando?: Comando }) {
    this.ia = ia;
    this.o = o;
    this.comando = o.comando;
    this.terminou = new Promise((r) => { this.resolver = r; });
  }
  perguntar(pergunta: string, contexto: string | null): void { this.perguntas.push({ pergunta, contexto }); }
  /** Como o de verdade: o Codex morre na hora; o Claude atende pelo protocolo. */
  interromper(): void {
    this.interrupcoes++;
    if (this.ia === 'codex') setTimeout(() => this.sair(), 5);
  }
  encerrar(): Promise<void> {
    this.encerrados++;
    setTimeout(() => this.sair(), 5);
    return this.terminou;
  }
  sair(f: FimProcesso = { opcaoDesconhecida: false }): void {
    if (!this.vivo) return;
    this.vivo = false;
    this.resolver();
    this.o.aoFim(f);
  }
  item(i: I): void { this.o.aoItem(i); }
}

function montar(t: TestContext, extra: Partial<OpcoesChat> = {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'tia-chat-ias-'));
  const claude = path.join(base, 'claude.exe');
  const codex = path.join(base, 'codex.cmd');
  writeFileSync(claude, '');
  writeFileSync(codex, '');
  const banco = new Banco(path.join(base, 'teste.db'));
  const eventos: EventoChat[] = [];
  const procs: Simulado<ItemClaude | ItemCodex>[] = [];
  let escolhida: IaChat = 'codex';
  const instalado = { claude: true, codex: true };
  const versao = { claude: '2.1.341' as string | null, codex: '0.175.0' as string | null };
  const opcoes: OpcoesChat = {
    historico: banco.chat, pasta: path.join(base, 'dados', 'chat'), pastaCodex: path.join(base, 'dados', 'chat-codex'),
    emitir: (e) => { eventos.push(structuredClone(e)); },
    escolha: { ler: () => escolhida, gravar: (ia) => { escolhida = ia; } },
    acharClaude: () => (instalado.claude ? claude : null),
    lerVersao: async (c) => (c.env.TERMINAL_IA_CODEX || /codex/.test(c.arquivo) ? versao.codex : versao.claude),
    criarProcesso: (o) => { const p = new Simulado<ItemClaude>('claude', o); procs.push(p as Simulado<ItemClaude | ItemCodex>); return p; },
    codex: {
      achar: () => (instalado.codex ? codex : null),
      lerVersao: async () => versao.codex,
      criarProcesso: (o) => { const p = new Simulado<ItemCodex>('codex', o); procs.push(p as Simulado<ItemClaude | ItemCodex>); return p; },
    },
    ...extra, tempos: { ...TEMPOS_TESTE, ...extra.tempos },
  };
  const s = new ServicoChat(opcoes);
  t.after(async () => {
    for (const p of procs) p.sair();
    await s.encerrar();
    try { banco.fechar(); } catch { /* o teste já fechou */ }
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const proc = async (n: number, perguntas = 1) => {
    await ate(() => (procs[n]?.perguntas.length ?? 0) >= perguntas, `pergunta ${perguntas} no processo ${n}`, 2000);
    return procs[n]!;
  };
  const enviar = async (id: string | null, texto: string): Promise<EnvioChat> => dados(await s.enviar(id, texto));
  const codexResponde = (p: Simulado<ItemClaude | ItemCodex>, texto: string) => {
    for (const i of [{ tipo: 'inicio-turno' }, { tipo: 'raciocinio' }, { tipo: 'mensagem', texto }, { tipo: 'fim', ok: true, mensagem: null }] as ItemCodex[]) p.item(i);
  };
  const claudeResponde = (p: Simulado<ItemClaude | ItemCodex>, texto: string) => {
    for (const i of [{ tipo: 'resposta', id: null }, { tipo: 'texto', indice: 0, texto }, { tipo: 'fim', ok: true, texto: '', status: null, recusada: false }] as ItemClaude[]) p.item(i);
  };
  return {
    base, banco, s, eventos, procs, proc, enviar, codexResponde, claudeResponde, instalado, versao,
    escolher: (ia: IaChat) => { escolhida = ia; }, escolhida: () => escolhida,
    finais: () => eventos.flatMap((e) => (e.tipo === 'mensagem' ? [e.mensagem] : [])),
  };
}
function dados<T>(r: Resp<T>): T { assert.ok(r.ok, r.ok ? '' : r.erro); return r.dados; }
function erro(r: Resp<unknown>): string { assert.ok(!r.ok, 'devia falhar'); return r.erro; }
const quem = (ms: MensagemChat[]) => ms.map((m) => [m.papel, m.ia ?? (m.papel === 'claude' ? 'claude' : '-'), m.texto, m.estado]);

test('Codex escolhido: responde, a resposta leva o nome dele no histórico, e cada pergunta é um processo que sai', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'como desfaço o commit?');
  assert.deepEqual([e.resposta.papel, e.resposta.ia, e.resposta.estado], ['claude', 'codex', 'escrevendo']);
  const p = await c.proc(0);
  assert.equal(p.ia, 'codex');
  assert.deepEqual(p.perguntas, [{ pergunta: 'como desfaço o commit?', contexto: null }]);
  c.codexResponde(p, 'Use git reset --soft HEAD~1');
  // "Codex está escrevendo" até o fim: a resposta inteira chega e a atividade volta, porque ele pode continuar.
  assert.deepEqual(c.eventos.flatMap((x): unknown[] => (x.tipo === 'atividade' ? [x.atividade] : x.tipo === 'texto' ? [x.texto] : [])),
    [{ tipo: 'pensando' }, 'Use git reset --soft HEAD~1', { tipo: 'pensando' }, null]);
  const final = c.finais().at(-1)!;
  assert.deepEqual([final.ia, final.texto, final.estado], ['codex', 'Use git reset --soft HEAD~1', 'completa']);
  assert.equal(p.encerrados, 1, 'depois da resposta, o processo é encerrado (ele já está saindo)');
  await ate(() => !p.vivo, 'saiu');
  assert.deepEqual(quem(c.banco.chat.mensagens(e.conversa.id)), [['pessoa', '-', 'como desfaço o commit?', 'completa'], ['claude', 'codex', 'Use git reset --soft HEAD~1', 'completa']]);
  await c.enviar(e.conversa.id, 'e se já enviei?');
  const p2 = await c.proc(1);
  assert.equal(p2.ia, 'codex');
  assert.match(p2.perguntas[0]!.contexto!, /\{"autor":"pessoa","texto":"como desfaço o commit\?"\}\n\{"autor":"codex","texto":"Use git reset --soft HEAD~1"\}/);
});

test('trocar de IA no meio da conversa: a outra recebe a conversa inteira e continua; o processo vivo da primeira é encerrado', async (t) => {
  const c = montar(t);
  c.escolher('claude');
  const e = await c.enviar(null, 'um');
  const claude1 = await c.proc(0);
  c.claudeResponde(claude1, 'R(um)');
  assert.equal(claude1.vivo, true, 'o do Claude fica esperando a próxima');
  c.escolher('codex');
  const e2 = await c.enviar(e.conversa.id, 'dois');
  assert.equal(e2.resposta.ia, 'codex');
  const codex = await c.proc(1);
  assert.equal(claude1.encerrados, 1, 'o do Claude não viu o que o Codex vai responder');
  assert.match(codex.perguntas[0]!.contexto!, /\{"autor":"pessoa","texto":"um"\}\n\{"autor":"claude","texto":"R\(um\)"\}\n/);
  assert.equal(codex.perguntas[0]!.pergunta, 'dois');
  c.codexResponde(codex, 'R(dois)');
  c.escolher('claude');
  const e3 = await c.enviar(e.conversa.id, 'três');
  assert.equal('ia' in e3.resposta, false);
  const claude2 = await c.proc(2);
  assert.equal(claude2.ia, 'claude');
  assert.match(claude2.perguntas[0]!.contexto!, /"autor":"claude","texto":"R\(um\)".*\n.*"autor":"pessoa","texto":"dois".*\n\{"autor":"codex","texto":"R\(dois\)"\}/);
  c.claudeResponde(claude2, 'R(três)');
  assert.deepEqual(quem(dados(c.s.abrir(e.conversa.id)).mensagens).map((m) => m.slice(1, 3)), [
    ['-', 'um'], ['claude', 'R(um)'], ['-', 'dois'], ['codex', 'R(dois)'], ['-', 'três'], ['claude', 'R(três)'],
  ]);
});

test('a conta de cada IA no Chat: a pasta, o modelo e o esforço dela; trocar de conta no meio da conversa leva a conversa a um processo novo', async (t) => {
  const contas: Record<IaChat, ContaDoChat> = { claude: NA_PRINCIPAL, codex: NA_PRINCIPAL }; // como o app, sem nada marcado
  const c = montar(t, { env: { PATH: process.env.PATH, ANTHROPIC_API_KEY: 'chave', CODEX_HOME: 'C:\\fora', OPENAI_API_KEY: 'chave' }, conta: (ia) => contas[ia] });
  const pasta = (ia: string) => path.join(c.base, 'contas', `${ia}-x`);
  const ver = (p: Simulado<ItemClaude | ItemCodex>) => {
    const { args, env } = p.comando!;
    const de = (op: string) => (args.includes(op) ? args[args.indexOf(op) + 1] : null);
    return { config: env.CLAUDE_CONFIG_DIR ?? null, home: env.CODEX_HOME ?? null, chave: env.ANTHROPIC_API_KEY ?? env.OPENAI_API_KEY ?? null, modelo: de('--model'), esforco: de('--effort') };
  };
  c.escolher('claude');
  const e = await c.enviar(null, 'um');
  const p0 = await c.proc(0);
  assert.deepEqual(ver(p0), { config: null, home: 'C:\\fora', chave: 'chave', modelo: null, esforco: null }, 'sem conta escolhida, como antes');
  c.claudeResponde(p0, 'R(um)');
  contas.claude = { pasta: pasta('claude'), nome: 'Trabalho', modelo: 'haiku', esforco: 'low' };
  await c.enviar(e.conversa.id, 'dois');
  const p1 = await c.proc(1);
  assert.equal(p0.encerrados, 1, 'o processo da Principal não viu o que a outra conta vai responder');
  assert.deepEqual(ver(p1), { config: pasta('claude'), home: null, chave: null, modelo: 'haiku', esforco: 'low' }, 'as chaves e pastas de fora não passam na frente do login da conta');
  assert.match(p1.perguntas[0]!.contexto!, /"texto":"um"\}\n\{"autor":"claude","texto":"R\(um\)"\}/);
  c.claudeResponde(p1, 'R(dois)');
  await c.enviar(e.conversa.id, 'três');
  await c.proc(1, 2);
  assert.equal(c.procs.length, 2, 'a mesma conta continua no mesmo processo');
  c.claudeResponde(p1, 'R(três)');
  contas.codex = { pasta: pasta('codex'), nome: 'Pessoal', modelo: 'gpt-5.2', esforco: 'high' };
  c.escolher('codex');
  await c.enviar(e.conversa.id, 'quatro');
  const p2 = await c.proc(2);
  const { config, home, chave } = ver(p2); // pelo codex.cmd, os argumentos vão numa linha só: o modelo e o esforço são vistos nela
  assert.deepEqual({ config, home, chave }, { config: null, home: pasta('codex'), chave: null });
  assert.ok(p2.comando!.args.at(-1)!.endsWith(' -c "cli_auth_credentials_store=file" --model gpt-5.2 -c "model_reasoning_effort=high" -"'),
    'o codex.cmd recebe tudo numa linha só, e antes do "-" da pergunta pela entrada');
  assert.equal(p2.comando!.env.CODEX_SQLITE_HOME, path.join(c.base, 'dados', 'chat-codex'));
});

test('a mensagem do commit vai na conta do Chat; a Principal com modelo leva o modelo; a conta que não deu para ler recusa, sem abrir nada', async (t) => {
  let conta: () => ContaDoChat = () => ({ ...NA_PRINCIPAL, modelo: 'opus', esforco: 'max' });
  const c = montar(t, { conta: () => conta() });
  c.escolher('claude');
  const args = (n: number) => { const a = c.procs[n]!.comando!.args; return [a[a.indexOf('--model') + 1], a[a.indexOf('--effort') + 1], c.procs[n]!.comando!.env.CLAUDE_CONFIG_DIR ?? null]; };
  const r1 = c.s.perguntarAvulso('as mudanças');
  c.claudeResponde(await c.proc(0), 'feat: um');
  assert.deepEqual([await r1, args(0)], [{ ok: true, dados: { ia: 'claude', texto: 'feat: um' } }, ['opus', 'max', null]]);
  const trabalho = path.join(c.base, 'contas', 'claude-x');
  conta = () => ({ pasta: trabalho, nome: 'Trabalho', modelo: 'sonnet', esforco: null });
  const r2 = c.s.perguntarAvulso('as mudanças');
  c.claudeResponde(await c.proc(1), 'feat: dois');
  assert.deepEqual([(await r2).ok, args(1).slice(0, 1), args(1)[2]], [true, ['sonnet'], trabalho]);
  conta = () => { throw new Error('banco'); };
  assert.deepEqual(await c.s.perguntarAvulso('as mudanças'), { ok: false, erro: ERRO_CONTA_DO_CHAT });
  assert.deepEqual(await c.s.enviar(null, 'oi'), { ok: false, erro: ERRO_CONTA_DO_CHAT });
  assert.equal(c.procs.length, 2, 'nada abre na Principal no lugar dela');
});

test('conta extra sem login: o aviso manda entrar pela tela "CLIs e modelos", e não por um terminal, que entraria em outra conta', () => {
  const extra: ContaDoChat = { pasta: 'C:\\dados\\contas\\x', nome: 'Trabalho', modelo: null, esforco: null };
  const fim401 = { ok: false, categoria: null, mensagem: null, status: 401, renovaEm: null, recusada: false, demorou: false, resposta: null } as unknown as FimResposta;
  assert.equal(motorClaude({}).explicar(fim401), ERRO_LOGIN);
  assert.equal(motorClaude({}, {}, extra).explicar(fim401), 'Entre na conta Trabalho do Claude Code: em "CLIs e modelos", abra "Gerenciar" no cartão dela e use "Entrar".');
  const saida = { opcaoDesconhecida: false, aviso: 'Error: not logged in' };
  assert.equal(motorCodex({}, 'C:\\d', {}, { ...extra, nome: 'Pessoal' }).erroDaSaida(saida), 'Entre na conta Pessoal do Codex: em "CLIs e modelos", abra "Gerenciar" no cartão dela e use "Entrar".');
  assert.equal(motorCodex({}, 'C:\\d', {}, extra).naConta({ ...extra, nome: 'Casa' }).erroDaSaida(saida), 'Entre na conta Casa do Codex: em "CLIs e modelos", abra "Gerenciar" no cartão dela e use "Entrar".');
  assert.notEqual(motorCodex({}, 'C:\\d').erroDaSaida(saida), motorCodex({}, 'C:\\d', {}, extra).erroDaSaida(saida), 'na Principal, o texto de sempre');
});

test('Parar o Codex: mata o processo na hora, e a resposta fica parada, sem o que ele não entregou', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'LENTO');
  const p = await c.proc(0);
  p.item({ tipo: 'inicio-turno' });
  p.item({ tipo: 'raciocinio' });
  dados(c.s.parar(e.conversa.id));
  assert.equal(p.interrupcoes, 1);
  await ate(() => c.finais().length === 1, 'fim');
  const final = c.finais()[0]!;
  assert.deepEqual([final.ia, final.texto, final.estado, final.erro], ['codex', '', 'parada', null]);
  assert.equal(p.vivo, false);
  assert.deepEqual(quem(c.banco.chat.mensagens(e.conversa.id))[1], ['claude', 'codex', '', 'parada']);
});

test('Codex sem rede: calado enquanto escreve não é erro; tentando de novo, o limite curto termina com o aviso da rede', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, silencio: 150, semStream: 60_000 } });
  const e = await c.enviar(null, 'oi');
  const p = await c.proc(0);
  p.item({ tipo: 'inicio-turno' });
  await espera(300);
  assert.equal(c.finais().length, 0, 'o Codex escreve a resposta inteira calado');
  p.item({ tipo: 'reconexao', motivo: 'stream disconnected before completion: os error 10061', semConexao: true });
  for (let i = 0; i < 3; i++) { await espera(40); p.item({ tipo: 'reconexao', motivo: 'Connection failed: error sending request', semConexao: true }); }
  await ate(() => c.finais().length === 1, 'desistiu', 2000);
  assert.deepEqual([c.finais()[0]!.estado, c.finais()[0]!.erro], ['erro', ERRO_REDE_CODEX]);
  await ate(() => !p.vivo, 'processo encerrado');
  assert.equal(dados(c.s.abrir(e.conversa.id)).conversa.respondendo, false);
});

// Os limites de verdade (60 s calado, 90 s pesquisando, 300 s sem stream) num centésimo: 1 ms aqui é 100 ms lá.
const CENTESIMO = { ...TEMPOS_TESTE, silencio: 600, pesquisa: 900, semStream: 3_000 };
const WEBSOCKET_RECUSADO = 'unexpected status 404 Not Found: Unknown error, url: ws://SERVIDOR/v1/responses';
/** A pergunta já enviada ao Codex; `ms()`: quanto passou desde então; `ate(alvo)`: espera até lá, ou até a resposta acabar. */
async function perguntarAoCodex(t: TestContext) {
  const c = montar(t, { tempos: CENTESIMO });
  const e = await c.enviar(null, 'oi');
  const p = await c.proc(0);
  const t0 = Date.now();
  const ms = () => Date.now() - t0;
  const viva = async (alvo: number): Promise<void> => {
    while (ms() < alvo && c.finais().length === 0) await espera(5);
    assert.equal(c.finais().length, 0, `cortada aos ${(ms() / 10).toFixed(1)} s: ${c.finais()[0]?.erro}`);
  };
  return { c, e, p, ms, viva };
}

test('Codex: WebSocket recusado, ele cai para HTTPS e responde aos 75 s: as tentativas não encurtam o prazo', async (t) => {
  const { c, p, viva } = await perguntarAoCodex(t);
  p.item({ tipo: 'inicio-turno' });
  p.item({ tipo: 'inicio-turno' });
  for (let i = 0; i < 4; i++) { await espera(15); p.item({ tipo: 'reconexao', motivo: WEBSOCKET_RECUSADO, semConexao: false }); }
  p.item({ tipo: 'nota', transporte: true }); // "Falling back from WebSockets to HTTPS transport"
  await viva(750);
  c.codexResponde(p, 'Resposta que demorou.');
  assert.deepEqual([c.finais()[0]!.estado, c.finais()[0]!.texto], ['completa', 'Resposta que demorou.']);
});

// Antivírus, firewall ou proxy que corta o WebSocket ("os error 10054") com o HTTPS funcionando: as tentativas do WebSocket
// parecem sem conexão, mas depois da troca para HTTPS a resposta vem calada até chegar inteira.
const WEBSOCKET_CORTADO = 'stream disconnected before completion: forçadamente cancelada pelo host remoto. (os error 10054), url: wss://SERVIDOR/v1/responses';

test('Codex: WebSocket cortado pelo firewall (os error), ele cai para HTTPS e responde aos 75 s', async (t) => {
  const { c, p, viva } = await perguntarAoCodex(t);
  p.item({ tipo: 'inicio-turno' });
  for (let i = 0; i < 4; i++) { await espera(15); p.item({ tipo: 'reconexao', motivo: WEBSOCKET_CORTADO, semConexao: true }); }
  p.item({ tipo: 'nota', transporte: true }); // "Falling back from WebSockets to HTTPS transport"
  await viva(750);
  c.codexResponde(p, 'Resposta que demorou.');
  assert.deepEqual([c.finais()[0]!.estado, c.finais()[0]!.texto], ['completa', 'Resposta que demorou.']);
});

test('Codex sem conexão antes e depois da troca para HTTPS: termina uns 60 s depois da primeira tentativa pelo HTTPS', async (t) => {
  const { c, p, ms } = await perguntarAoCodex(t);
  p.item({ tipo: 'inicio-turno' });
  for (let i = 0; i < 4; i++) { await espera(15); p.item({ tipo: 'reconexao', motivo: WEBSOCKET_CORTADO, semConexao: true }); }
  p.item({ tipo: 'nota', transporte: true });
  await espera(10);
  const t1 = ms();
  p.item({ tipo: 'reconexao', motivo: 'Connection failed: error sending request', semConexao: true });
  const tentar = setInterval(() => { p.item({ tipo: 'reconexao', motivo: 'Connection failed: error sending request', semConexao: true }); }, 100);
  t.after(() => clearInterval(tentar));
  await ate(() => c.finais().length === 1, 'desistiu', 3_000);
  clearInterval(tentar);
  const levou = ms() - t1;
  assert.ok(levou >= 590 && levou < 1_200, `terminou ${levou / 10} s depois da primeira tentativa pelo HTTPS (aos ${ms() / 10} s)`);
  assert.deepEqual([c.finais()[0]!.estado, c.finais()[0]!.erro], ['erro', ERRO_REDE_CODEX]);
});

test('Codex: queda no meio e a resposta refeita leva 90 s: vale o prazo do pedido inteiro, do último sinal', async (t) => {
  const { c, p, viva } = await perguntarAoCodex(t);
  p.item({ tipo: 'inicio-turno' });
  p.item({ tipo: 'raciocinio' });
  await espera(100);
  p.item({ tipo: 'mensagem', texto: 'Antes da ' });
  p.item({ tipo: 'reconexao', motivo: 'stream disconnected before completion: Transport error: network error: error decoding response body', semConexao: false });
  await viva(1_000);
  c.codexResponde(p, 'Refeita inteira.');
  assert.deepEqual([c.finais()[0]!.estado, c.finais()[0]!.texto], ['completa', 'Refeita inteira.']);
});

test('Codex sem conexão nenhuma: termina uns 60 s depois da primeira tentativa, com o aviso da rede', async (t) => {
  const { c, p } = await perguntarAoCodex(t);
  p.item({ tipo: 'inicio-turno' });
  await espera(30);
  const t1 = Date.now();
  p.item({ tipo: 'reconexao', motivo: 'stream disconnected before completion: recusou ativamente. (os error 10061)', semConexao: true });
  const tentar = setInterval(() => { p.item({ tipo: 'reconexao', motivo: 'Connection failed: error sending request', semConexao: true }); }, 100);
  t.after(() => clearInterval(tentar));
  await ate(() => c.finais().length === 1, 'desistiu', 3_000);
  clearInterval(tentar);
  const levou = Date.now() - t1;
  assert.ok(levou >= 590 && levou < 1_200, `terminou aos ${levou / 10} s`);
  assert.deepEqual([c.finais()[0]!.estado, c.finais()[0]!.erro], ['erro', ERRO_REDE_CODEX]);
});

test('erros do Codex em português; versão que recusa as opções; e "Tentar de novo" com a IA escolhida agora', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'LOGIN');
  const p = await c.proc(0);
  p.item({ tipo: 'reconexao', motivo: 'unexpected status 401 Unauthorized: Incorrect API key provided', semConexao: false });
  p.item({ tipo: 'fim', ok: false, mensagem: 'unexpected status 401 Unauthorized: Incorrect API key provided' });
  assert.deepEqual([c.finais()[0]!.estado, c.finais()[0]!.erro], ['erro', ERRO_LOGIN_CODEX]);
  const outra = dados(await c.s.tentarDeNovo(e.conversa.id));
  assert.deepEqual([outra.resposta.id, outra.resposta.ia], [e.resposta.id, 'codex'], 'refeita pelo Codex, a mesma mensagem');
  const p2 = await c.proc(1);
  p2.sair({ opcaoDesconhecida: true });
  assert.deepEqual([c.finais()[1]!.erro, c.finais()[1]!.ia], [ERRO_VERSAO_ANTIGA_CODEX, 'codex']);
  c.escolher('claude');
  const de = dados(await c.s.tentarDeNovo(e.conversa.id));
  assert.equal('ia' in de.resposta, false, 'agora é do Claude');
  assert.equal(de.resposta.id, e.resposta.id, 'a mesma mensagem');
  const p3 = await c.proc(2);
  c.claudeResponde(p3, 'agora sim');
  assert.deepEqual(quem(c.banco.chat.mensagens(e.conversa.id))[1], ['claude', 'claude', 'agora sim', 'completa']);
});

test('IA de cada computador: instalada, ausente, antiga ou ilegível; só se escolhe a que está pronta', async (t) => {
  const c = montar(t);
  c.escolher('claude');
  assert.deepEqual(dados(await c.s.ias()), { escolhida: 'claude', opcoes: [{ ia: 'claude', situacao: 'pronta', motivo: null }, { ia: 'codex', situacao: 'pronta', motivo: null }] });
  c.instalado.codex = false;
  assert.deepEqual(dados(await c.s.ias()).opcoes[1], { ia: 'codex', situacao: 'ausente', motivo: ERRO_SEM_CODEX });
  assert.equal(erro(await c.s.escolher('codex')), ERRO_SEM_CODEX);
  assert.equal(c.escolhida(), 'claude');
  c.instalado.codex = true;
  c.versao.codex = '0.166.0';
  writeFileSync(path.join(c.base, 'codex.cmd'), 'outro'); // a versão boa é lembrada enquanto o arquivo não muda
  assert.deepEqual(dados(await c.s.ias()).opcoes[1], { ia: 'codex', situacao: 'antiga', motivo: ERRO_VERSAO_ANTIGA_CODEX });
  c.versao.codex = null;
  assert.deepEqual(dados(await c.s.ias()).opcoes[1], { ia: 'codex', situacao: 'ilegivel', motivo: ERRO_VERSAO_ILEGIVEL_CODEX });
  c.versao.codex = '0.180.0';
  assert.deepEqual(dados(await c.s.escolher('codex')).escolhida, 'codex');
  assert.equal(c.escolhida(), 'codex');
  c.instalado.claude = false;
  assert.deepEqual(dados(await c.s.disponivel()), { disponivel: true, motivo: null }, 'o Chat depende só da escolhida');
  c.escolher('claude');
  assert.deepEqual(dados(await c.s.disponivel()), { disponivel: false, motivo: ERRO_SEM_CLAUDE });
  assert.equal(erro(await c.s.enviar(null, 'oi')), ERRO_SEM_CLAUDE, 'a escolhida sumiu: o Chat diz o que houve');
  assert.equal(c.procs.length, 0);
});

test('escolha que o banco não lê ou não entende vale o Claude', async (t) => {
  const c = montar(t, { escolha: { ler: () => { throw new Error('banco'); }, gravar: () => { throw new Error('banco'); } } });
  assert.equal(dados(await c.s.ias()).escolhida, 'claude');
  assert.equal(erro(await c.s.escolher('codex')), 'Não foi possível salvar a escolha.');
  const d = montar(t, { escolha: { ler: () => 'gemini' as IaChat, gravar: () => {} } });
  assert.equal(dados(await d.s.ias()).escolhida, 'claude');
});

test('no máximo 3 processos, das duas IAs juntas; a saída do app espera os do Codex também', async (t) => {
  const c = montar(t);
  const conversas: EnvioChat[] = [];
  for (const ia of ['codex', 'claude', 'codex'] as const) { c.escolher(ia); conversas.push(await c.enviar(null, `${ia} lento`)); }
  await c.proc(2);
  assert.match(erro(await c.s.enviar(null, 'quarta')), /Três conversas/);
  await c.s.encerrar();
  assert.deepEqual(c.procs.map((p) => p.vivo), [false, false, false]);
  assert.deepEqual(c.finais().map((m) => m.estado), ['parada', 'parada', 'parada']);
});
