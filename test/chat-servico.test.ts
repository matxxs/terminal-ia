import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { ServicoChat } from '../src/main/chat/servico.ts';
import type { OpcoesChat } from '../src/main/chat/servico.ts';
import type { OpcoesProcesso, ProcessoDoChat } from '../src/main/chat/processo.ts';
import type { ItemClaude } from '../src/main/chat/protocolo.ts';
import { ERRO_DEMORA, ERRO_GENERICO, ERRO_LOGIN, ERRO_OCUPADO, ERRO_SEM_CLAUDE } from '../src/main/chat/erros.ts';
import type { EnvioChat, EventoChat, MensagemChat } from '../src/shared/chat.ts';
import type { Resp } from '../src/shared/api.ts';
import { ate, espera } from './apoio/chat.ts';

const TEMPOS_TESTE = { ocioso: 60_000, parar: 60, gravar: 20, fechar: 50, silencio: 60_000, pesquisa: 60_000, semStream: 60_000, saida: 300 };

/** Processo na memória: o teste dita o que o Claude responde e quando ele sai. */
class Simulado implements ProcessoDoChat {
  perguntas: { pergunta: string; contexto: string | null }[] = [];
  interrupcoes = 0;
  prazos: (number | undefined)[] = [];
  vivo = true;
  /** Falso: ignora o pedido de encerrar até o teste chamar sair(). */
  obediente = true;
  terminou: Promise<void>;
  private o: OpcoesProcesso;
  private resolver: () => void = () => {};
  constructor(o: OpcoesProcesso) { this.o = o; this.terminou = new Promise((r) => { this.resolver = r; }); }
  perguntar(pergunta: string, contexto: string | null): void { this.perguntas.push({ pergunta, contexto }); }
  interromper(): void { this.interrupcoes++; }
  encerrar(prazo?: number): Promise<void> {
    this.prazos.push(prazo);
    if (this.obediente) setTimeout(() => this.sair(), 5);
    return this.terminou;
  }
  sair(opcaoDesconhecida = false): void {
    if (!this.vivo) return;
    this.vivo = false;
    this.resolver();
    this.o.aoFim({ opcaoDesconhecida });
  }
  item(i: ItemClaude): void { this.o.aoItem(i); }
  texto(t: string): void { this.item({ tipo: 'texto', indice: 0, texto: t }); }
  fim(x: Partial<Extract<ItemClaude, { tipo: 'fim' }>> = {}): void { this.item({ tipo: 'fim', ok: true, texto: '', status: null, recusada: false, ...x }); }
  responder(t: string): void { this.item({ tipo: 'resposta', id: null }); this.texto(t); this.fim(); }
}

function montar(t: TestContext, extra: Partial<OpcoesChat> = {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'tia-chat-serv-'));
  const claude = path.join(base, 'claude.exe');
  writeFileSync(claude, '');
  const banco = new Banco(path.join(base, 'teste.db'));
  const eventos: EventoChat[] = [];
  const procs: Simulado[] = [];
  let maximo = 0;
  const opcoes: OpcoesChat = {
    historico: banco.chat, pasta: path.join(base, 'dados', 'chat'), emitir: (e) => { eventos.push(structuredClone(e)); },
    acharClaude: () => claude, lerVersao: async () => '2.1.341',
    criarProcesso: (o) => { const p = new Simulado(o); procs.push(p); maximo = Math.max(maximo, procs.filter((x) => x.vivo).length); return p; },
    ...extra, tempos: { ...TEMPOS_TESTE, ...extra.tempos },
  };
  const s = new ServicoChat(opcoes);
  t.after(async () => {
    for (const p of procs) { p.obediente = true; p.sair(); }
    await s.encerrar();
    try { banco.fechar(); } catch { /* o teste já fechou */ }
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const proc = async (n: number, perguntas = 1): Promise<Simulado> => {
    await ate(() => (procs[n]?.perguntas.length ?? 0) >= perguntas, `pergunta ${perguntas} no processo ${n}`, 2000);
    return procs[n]!;
  };
  const enviar = async (id: string | null, texto: string): Promise<EnvioChat> => dados(await s.enviar(id, texto));
  /** Pergunta e resposta completas num processo. */
  const conversar = async (id: string | null, texto: string, n: number, perguntas = 1): Promise<EnvioChat> => {
    const e = await enviar(id, texto);
    (await proc(n, perguntas)).responder(`R(${texto})`);
    return e;
  };
  return { base, claude, banco, s, opcoes, eventos, procs, proc, enviar, conversar, maximo: () => maximo, finais: () => eventos.flatMap((e) => (e.tipo === 'mensagem' ? [e] : [])) };
}
function dados<T>(r: Resp<T>): T { assert.ok(r.ok, r.ok ? '' : r.erro); return r.dados; }
function erro(r: Resp<unknown>): string { assert.ok(!r.ok, 'devia falhar'); return r.erro; }
const resumo = (ms: MensagemChat[]) => ms.map((m) => [m.papel, m.texto, m.estado]);

test('pergunta nova: gravada antes de ir ao Claude, texto pelos eventos com a posição, e o estado final com tudo', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'como desfaço\no commit?');
  assert.equal(e.conversa.titulo, 'como desfaço');
  assert.equal(e.conversa.respondendo, true);
  assert.deepEqual([e.pergunta.papel, e.pergunta.texto, e.pergunta.estado], ['pessoa', 'como desfaço\no commit?', 'completa']);
  assert.deepEqual([e.resposta.papel, e.resposta.texto, e.resposta.estado, e.resposta.erro], ['claude', '', 'escrevendo', null]);
  assert.match(e.conversa.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(resumo(c.banco.chat.mensagens(e.conversa.id)), [['pessoa', 'como desfaço\no commit?', 'completa'], ['claude', '', 'escrevendo']]);
  const p = await c.proc(0);
  assert.deepEqual(p.perguntas, [{ pergunta: 'como desfaço\no commit?', contexto: null }]);
  p.texto('Use 👩‍💻 ');
  p.texto('git reset');
  p.fim();
  const id = { conversaId: e.conversa.id, mensagemId: e.resposta.id };
  const final: MensagemChat = { ...e.resposta, texto: 'Use 👩‍💻 git reset', estado: 'completa' };
  assert.deepEqual(c.eventos, [
    { tipo: 'conversa', conversa: e.conversa },
    { tipo: 'atividade', ...id, atividade: { tipo: 'pensando' } },
    { tipo: 'atividade', ...id, atividade: null },
    { tipo: 'texto', ...id, inicio: 0, texto: 'Use 👩‍💻 ' },
    { tipo: 'texto', ...id, inicio: 'Use 👩‍💻 '.length, texto: 'git reset' },
    { tipo: 'mensagem', mensagem: final, salva: true },
    { tipo: 'conversa', conversa: { ...e.conversa, respondendo: false } },
  ]);
  const a = dados(c.s.abrir(e.conversa.id));
  assert.deepEqual(a, { conversa: { ...e.conversa, respondendo: false }, mensagens: [e.pergunta, final] });
});

test('segunda pergunta usa o mesmo processo, sem repetir o contexto; pesquisa vira atividade', async (t) => {
  const c = montar(t);
  const e = await c.conversar(null, 'um', 0);
  c.eventos.length = 0;
  await c.enviar(e.conversa.id, 'dois');
  const p = await c.proc(0, 2);
  assert.deepEqual(p.perguntas[1], { pergunta: 'dois', contexto: null });
  p.item({ tipo: 'bloco', indice: 0, bloco: { tipo: 'pesquisa', texto: '', termo: 'café' } });
  p.item({ tipo: 'fim-bloco', indice: 0 });
  p.responder('ok');
  assert.deepEqual(c.eventos.flatMap((x) => (x.tipo === 'atividade' ? [x.atividade] : [])), [{ tipo: 'pensando' }, { tipo: 'pesquisando', termo: null }, { tipo: 'pesquisando', termo: 'café' }, null]);
  assert.equal(c.procs.length, 1);
  assert.deepEqual(resumo(dados(c.s.abrir(e.conversa.id)).mensagens).map((x) => x[1]), ['um', 'R(um)', 'dois', 'ok']);
});

test('parado há muito tempo, o processo encerra; a próxima pergunta leva a conversa anterior a um processo novo', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, ocioso: 40 } });
  const e = await c.conversar(null, 'um', 0);
  await ate(() => !c.procs[0]!.vivo, 'encerrado por inatividade', 2000);
  assert.deepEqual(c.procs[0]!.prazos, [undefined], 'pede antes de matar');
  await c.enviar(e.conversa.id, 'dois');
  const p = await c.proc(1);
  assert.equal(p.perguntas[0]!.pergunta, 'dois');
  assert.match(p.perguntas[0]!.contexto!, /\{"autor":"pessoa","texto":"um"\}\n\{"autor":"claude","texto":"R\(um\)"\}\n/);
  assert.doesNotMatch(p.perguntas[0]!.contexto!, /dois/);
  await espera(80);
  assert.ok(p.vivo, 'respondendo não é inatividade');
});

test('no máximo 3 processos: o quarto encerra o parado mais antigo e espera ele sair', async (t) => {
  const c = montar(t);
  const a = await c.conversar(null, 'a', 0);
  await c.conversar(null, 'b', 1);
  await c.conversar(null, 'c', 2);
  await c.conversar(a.conversa.id, 'a de novo', 0, 2); // o mais antigo passa a ser o b
  c.procs[1]!.obediente = false;
  await c.enviar(null, 'd');
  await espera(40);
  assert.equal(c.procs.length, 3, 'ainda esperando o b sair');
  assert.deepEqual(c.procs.map((p) => p.prazos.length), [0, 1, 0]);
  c.procs[1]!.sair();
  await c.proc(3);
  assert.equal(c.maximo(), 3);
});

test('várias perguntas ao mesmo tempo nunca passam de 3 processos', async (t) => {
  const c = montar(t);
  for (const n of [0, 1, 2]) await c.conversar(null, `velha ${n}`, n);
  const r = await Promise.all(['x', 'y', 'z', 'w'].map((q) => c.s.enviar(null, q)));
  assert.deepEqual(r.map((x) => x.ok), [true, true, true, false]);
  await ate(() => c.procs.length === 6 && c.procs.slice(3).every((p) => p.perguntas.length === 1), '3 processos novos', 2000);
  assert.equal(c.maximo(), 3);
});

test('com 3 respondendo, a quarta pergunta é recusada com explicação e não fica gravada', async (t) => {
  const c = montar(t);
  const a = await c.enviar(null, 'a');
  await c.enviar(null, 'b');
  await c.enviar(null, 'c');
  assert.match(erro(await c.s.enviar(null, 'd')), /^Três conversas já estão respondendo\./);
  assert.equal(dados(await c.s.listar('')).length, 3);
  (await c.proc(0)).responder('ok');
  await c.enviar(null, 'd');
  assert.equal(a.conversa.respondendo, true);
});

test('uma resposta por vez em cada conversa, mesmo com dois envios juntos', async (t) => {
  const c = montar(t);
  const e = await c.conversar(null, 'um', 0);
  const r = await Promise.all([c.s.enviar(e.conversa.id, 'dois'), c.s.enviar(e.conversa.id, 'três')]);
  assert.deepEqual(r.map((x) => x.ok), [true, false]);
  assert.match(erro(r[1]!), /Espere a resposta/);
  assert.match(erro(await c.s.tentarDeNovo(e.conversa.id)), /Espere a resposta/);
  assert.equal(c.banco.chat.mensagens(e.conversa.id).length, 4);
});

test('parar pelo protocolo: mantém o que veio, e o processo continua com a conversa', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'longa');
  const p = await c.proc(0);
  p.texto('pela met');
  assert.deepEqual(c.s.parar(e.conversa.id), { ok: true, dados: null });
  assert.deepEqual(c.s.parar(e.conversa.id), { ok: true, dados: null });
  assert.equal(p.interrupcoes, 1);
  assert.equal(c.finais().length, 0);
  p.fim({ ok: false });
  assert.deepEqual(c.finais(), [{ tipo: 'mensagem', mensagem: { ...e.resposta, texto: 'pela met', estado: 'parada' }, salva: true }]);
  await espera(90);
  assert.ok(p.vivo, 'o prazo de 3 s foi cancelado');
  await c.conversar(e.conversa.id, 'outra', 0, 2);
  assert.deepEqual(c.s.parar(e.conversa.id), { ok: true, dados: null }, 'nada para parar');
});

test('parada ignorada: no prazo a resposta para, o processo é morto na hora e o que ele ainda disser não conta', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'longa');
  const p = await c.proc(0);
  p.obediente = false;
  p.texto('pela met');
  c.s.parar(e.conversa.id);
  await ate(() => c.finais().length === 1, 'parada no prazo', 2000);
  assert.deepEqual(p.prazos, [0]);
  p.texto('fantasma');
  p.fim();
  p.sair();
  assert.equal(c.finais().length, 1);
  assert.deepEqual(resumo(c.banco.chat.mensagens(e.conversa.id))[1], ['claude', 'pela met', 'parada']);
  await c.enviar(e.conversa.id, 'e agora?');
  assert.match((await c.proc(1)).perguntas[0]!.contexto!, /"texto":"pela met","interrompida":true/);
});

test('parar antes de o processo abrir, e resposta que termina junto com o pedido de parar', async (t) => {
  const c = montar(t);
  for (const n of [0, 1, 2]) await c.conversar(null, `v${n}`, n);
  for (const p of c.procs) p.obediente = false;
  const e = await c.enviar(null, 'd');
  c.s.parar(e.conversa.id);
  assert.deepEqual(c.finais().at(-1)!.mensagem, { ...e.resposta, estado: 'parada' });
  c.procs[0]!.sair();
  await espera(30);
  assert.equal(c.procs.length, 3, 'não abre processo para resposta parada');
  const f = await c.enviar(null, 'f');
  const p = await c.proc(3);
  p.texto('inteira');
  c.s.parar(f.conversa.id);
  p.fim();
  assert.equal(c.finais().at(-1)!.mensagem.estado, 'completa');
});

test('erro: explica, guarda o que veio e solta o processo; tentar de novo refaz a mesma resposta sem repetir a pergunta', async (t) => {
  const c = montar(t);
  const e = await c.conversar(null, 'um', 0);
  const f = await c.enviar(e.conversa.id, 'dois');
  const p = await c.proc(0, 2);
  p.texto('começo ruim');
  p.item({ tipo: 'aviso', categoria: 'server_error', texto: 'API Error: 500' });
  p.fim({ ok: false, status: 500 });
  assert.deepEqual(c.finais().at(-1)!.mensagem, { ...f.resposta, texto: 'começo ruim', estado: 'erro', erro: ERRO_GENERICO });
  assert.equal(p.prazos.length, 1);
  c.eventos.length = 0;
  const g = dados(await c.s.tentarDeNovo(e.conversa.id));
  assert.equal(g.resposta.id, f.resposta.id, 'é a mesma mensagem');
  assert.deepEqual([g.resposta.texto, g.resposta.estado, g.resposta.erro], ['', 'escrevendo', null]);
  assert.deepEqual(g.pergunta, f.pergunta);
  const q = await c.proc(1);
  assert.equal(q.perguntas[0]!.pergunta, 'dois');
  assert.match(q.perguntas[0]!.contexto!, /R\(um\)/);
  assert.doesNotMatch(q.perguntas[0]!.contexto!, /dois|começo ruim/);
  q.responder('certa');
  assert.deepEqual(resumo(dados(c.s.abrir(e.conversa.id)).mensagens).map((x) => x[1]), ['um', 'R(um)', 'dois', 'certa']);
  assert.match(erro(await c.s.tentarDeNovo(e.conversa.id)), /Não há resposta/);
});

test('tentar de novo uma resposta parada troca o processo vivo, que já conhece a pergunta', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'um');
  const p = await c.proc(0);
  p.texto('x');
  c.s.parar(e.conversa.id);
  p.fim({ ok: false });
  dados(await c.s.tentarDeNovo(e.conversa.id));
  const q = await c.proc(1);
  assert.deepEqual(q.perguntas, [{ pergunta: 'um', contexto: null }]);
  await ate(() => !p.vivo, 'o antigo sai', 1000);
});

test('sem login, limite do plano, queda do processo e Claude antigo', async (t) => {
  const c = montar(t);
  const casos: [(p: Simulado) => void, string | RegExp][] = [
    [(p) => { p.item({ tipo: 'aviso', categoria: 'authentication_failed', texto: 'Not logged in · Please run /login' }); p.fim({ ok: false }); }, ERRO_LOGIN],
    [(p) => { p.item({ tipo: 'aviso', categoria: 'rate_limit', texto: "You've hit your session limit · resets 3:45pm" }); p.fim({ ok: false, status: 429 }); }, "You've hit your session limit · resets 3:45pm"],
    [(p) => p.sair(), ERRO_GENERICO],
    [(p) => p.sair(true), /2\.1\.280 ou mais novo/],
    [(p) => p.fim(), ERRO_GENERICO],
  ];
  for (const [i, [agir, esperado]] of casos.entries()) {
    await c.enviar(null, `caso ${i}`);
    agir(await c.proc(i));
    const m = c.finais().at(-1)!.mensagem;
    assert.equal(m.estado, 'erro');
    if (typeof esperado === 'string') assert.equal(m.erro, esperado); else assert.match(m.erro!, esperado);
  }
  assert.equal(c.finais().length, casos.length);
});

test('durante a escrita grava de tempos em tempos, e abrir mostra o texto de agora', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'um');
  const p = await c.proc(0);
  p.texto('abc');
  assert.equal(c.banco.chat.mensagens(e.conversa.id)[1]!.texto, '', 'não a cada pedaço');
  const a = dados(c.s.abrir(e.conversa.id));
  assert.equal(a.conversa.respondendo, true);
  assert.deepEqual(resumo(a.mensagens)[1], ['claude', 'abc', 'escrevendo']);
  await ate(() => c.banco.chat.mensagens(e.conversa.id)[1]!.texto === 'abc', 'gravação parcial', 1000);
  p.texto('def');
  const pedaco = c.eventos.at(-1)!;
  assert.ok(pedaco.tipo === 'texto' && pedaco.inicio === 3, 'continua de onde abrir parou');
  await ate(() => c.banco.chat.mensagens(e.conversa.id)[1]!.texto === 'abcdef', 'segunda gravação', 1000);
  assert.equal(c.banco.chat.mensagens(e.conversa.id)[1]!.estado, 'escrevendo');
});

test('app reaberto no meio da resposta: ela vira parada, dá para tentar de novo e seguir a conversa', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'um');
  (await c.proc(0)).texto('metade');
  await ate(() => c.banco.chat.mensagens(e.conversa.id)[1]!.texto === 'metade', 'gravação parcial', 1000);
  const procs: Simulado[] = []; // outro serviço no mesmo banco, como depois de uma queda
  const s = new ServicoChat({ ...c.opcoes, criarProcesso: (o) => { const p = new Simulado(o); procs.push(p); return p; } });
  t.after(() => s.encerrar());
  const a = dados(s.abrir(e.conversa.id));
  assert.equal(a.conversa.respondendo, false);
  assert.deepEqual(resumo(a.mensagens)[1], ['claude', 'metade', 'parada']);
  dados(await s.enviar(e.conversa.id, 'dois'));
  await ate(() => procs[0]?.perguntas.length === 1, 'pergunta', 1000);
  assert.match(procs[0]!.perguntas[0]!.contexto!, /"texto":"metade","interrompida":true/);
});

test('banco falha ao gravar a resposta: ela continua na tela, marcada como não salva, e é gravada quando der', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'um');
  const p = await c.proc(0);
  const ruim = t.mock.method(c.banco.chat, 'gravarResposta', () => { throw new Error('disco cheio'); });
  p.texto('resposta ');
  await espera(50);
  p.texto('inteira');
  p.fim();
  const final = { ...e.resposta, texto: 'resposta inteira', estado: 'completa' };
  assert.deepEqual(c.finais(), [{ tipo: 'mensagem', mensagem: final, salva: false }]);
  assert.deepEqual(dados(c.s.abrir(e.conversa.id)).mensagens[1], final, 'reabrir não volta para "escrevendo"');
  assert.equal(c.banco.chat.mensagens(e.conversa.id)[1]!.estado, 'escrevendo');
  ruim.mock.restore();
  dados(c.s.abrir(e.conversa.id));
  assert.deepEqual(c.banco.chat.mensagens(e.conversa.id)[1], final);
});

test('banco falha ao gravar a pergunta: nada vai para o Claude e nada fica respondendo', async (t) => {
  const c = montar(t);
  const ruim = t.mock.method(c.banco.chat, 'criar', () => { throw new Error('disco cheio'); });
  assert.equal(erro(await c.s.enviar(null, 'um')), 'Não foi possível salvar a pergunta.');
  await espera(20);
  assert.equal(c.procs.length, 0);
  assert.deepEqual(c.eventos, []);
  ruim.mock.restore();
  await c.enviar(null, 'um');
});

test('apagar no meio da resposta: encerra o processo, não sobra texto e nada mais é dito da conversa', async (t) => {
  const c = montar(t);
  const outra = await c.conversar(null, 'fica', 0);
  const e = await c.enviar(null, 'um');
  const p = await c.proc(1);
  p.obediente = false;
  p.texto('segredo');
  assert.deepEqual(c.s.apagar(e.conversa.id), { ok: true, dados: null });
  assert.deepEqual(c.eventos.at(-1), { tipo: 'apagada', conversaId: e.conversa.id });
  const n = c.eventos.length;
  p.texto('mais');
  p.fim();
  await espera(50);
  p.sair();
  assert.equal(c.eventos.length, n);
  assert.equal(p.prazos.length, 1);
  assert.deepEqual(dados(await c.s.listar('')).map((x) => x.id), [outra.conversa.id]);
  assert.deepEqual(c.banco.chat.mensagens(e.conversa.id), []);
  assert.equal(erro(c.s.abrir(e.conversa.id)), 'Conversa não encontrada.');
  assert.equal(erro(await c.s.enviar(e.conversa.id, 'x')), 'Conversa não encontrada.');
  assert.deepEqual(c.s.apagar(e.conversa.id), { ok: true, dados: null });
});

test('apagar que falha no banco não mexe na resposta em andamento', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'um');
  const p = await c.proc(0);
  const ruim = t.mock.method(c.banco.chat, 'apagar', () => { throw new Error('travado'); });
  assert.throws(() => c.s.apagar(e.conversa.id)); // o canal responde { ok: false } (chat-ipc.test.ts)
  ruim.mock.restore();
  p.responder('ok');
  assert.equal(c.finais().length, 1);
  assert.equal(p.prazos.length, 0);
});

test('renomear avisa a tela e não muda a ordem nem o "respondendo"', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'um');
  const r = dados(c.s.renomear(e.conversa.id, 'Outro'));
  assert.deepEqual(r, { ...e.conversa, titulo: 'Outro', respondendo: true });
  assert.deepEqual(c.eventos.at(-1), { tipo: 'conversa', conversa: r });
  (await c.proc(0)).responder('ok');
  assert.deepEqual(c.eventos.at(-1), { tipo: 'conversa', conversa: { ...r, respondendo: false } }, 'o nome novo continua');
  assert.equal(erro(c.s.renomear('00000000-0000-4000-8000-000000000000', 'x')), 'Conversa não encontrada.');
});

test('sair do app: grava o que veio como parada, encerra todos os processos e recusa pedidos novos', async (t) => {
  const c = montar(t);
  const a = await c.conversar(null, 'parada', 0);
  const e = await c.enviar(null, 'respondendo');
  (await c.proc(1)).texto('metade');
  const fim = c.s.encerrar();
  assert.deepEqual(resumo(c.banco.chat.mensagens(e.conversa.id))[1], ['claude', 'metade', 'parada'], 'gravado antes de esperar os processos');
  await fim;
  assert.ok(c.procs.every((p) => !p.vivo));
  for (const r of [await c.s.enviar(null, 'x'), await c.s.enviar(a.conversa.id, 'x'), await c.s.tentarDeNovo(e.conversa.id)]) assert.equal(erro(r), 'O aplicativo está fechando.');
  await c.s.encerrar();
  assert.equal(c.procs.length, 2);
});

test('sair enquanto uma pergunta espera vaga ou a versão do Claude não abre processo depois', async (t) => {
  let soltar: (v: string) => void = () => {};
  const c = montar(t, { lerVersao: () => new Promise((r) => { soltar = r; }) });
  const envio = c.s.enviar(null, 'um');
  await espera(5);
  await c.s.encerrar();
  soltar('2.1.341');
  assert.equal(erro(await envio), 'O aplicativo está fechando.');
  assert.equal(c.procs.length, 0);
  assert.deepEqual(c.banco.chat.listar(), []);
});

test('disponível: não instalado, antigo, versão ilegível e certo; a versão boa só é lida uma vez', async (t) => {
  let caminho: string | null = null;
  let versao: string | null = '2.1.279';
  let leituras = 0;
  const c = montar(t, { acharClaude: () => caminho, lerVersao: async () => { leituras++; return versao; } });
  assert.deepEqual(await c.s.disponivel(), { ok: true, dados: { disponivel: false, motivo: ERRO_SEM_CLAUDE } });
  assert.equal(ERRO_SEM_CLAUDE, 'O Chat usa o Claude Code, que não foi encontrado neste computador.');
  assert.equal(erro(await c.s.enviar(null, 'um')), ERRO_SEM_CLAUDE);
  caminho = c.claude;
  const antigo = dados(await c.s.disponivel());
  assert.equal(antigo.disponivel, false);
  assert.match(antigo.motivo!, /2\.1\.280 ou mais novo.*claude update/);
  assert.equal(erro(await c.s.enviar(null, 'um')), antigo.motivo);
  versao = null;
  assert.match(dados(await c.s.disponivel()).motivo!, /versão/);
  versao = '2.1.280';
  assert.deepEqual(await c.s.disponivel(), { ok: true, dados: { disponivel: true, motivo: null } });
  const antes = leituras;
  await c.conversar(null, 'um', 0);
  assert.equal(leituras, antes);
  assert.deepEqual(dados(await c.s.listar('')).length, 1, 'o que foi recusado não entrou no histórico');
});

test('quem recebe os eventos pode falhar sem derrubar a resposta; pasta que não dá para criar vira erro na conversa', async (t) => {
  const c = montar(t, { emitir: () => { throw new Error('janela fechada'); } });
  const e = await c.conversar(null, 'um', 0);
  assert.equal(c.banco.chat.mensagens(e.conversa.id)[1]!.estado, 'completa');
  const d = montar(t);
  writeFileSync(path.join(d.base, 'dados'), 'um arquivo no lugar da pasta');
  await d.enviar(null, 'um');
  await ate(() => d.finais().length === 1, 'erro', 1000);
  assert.equal(d.finais()[0]!.mensagem.erro, ERRO_GENERICO);
});

// ---- servidor calado

test('sem sinal da API pelo tempo limite: explica, guarda o que veio e encerra o processo', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, silencio: 80 } });
  const e = await c.enviar(null, 'nada vem');
  const t0 = Date.now();
  await ate(() => c.finais().length === 1, 'fim por demora', 2000);
  assert.ok(Date.now() - t0 < 1000);
  assert.deepEqual([c.finais()[0]!.mensagem.estado, c.finais()[0]!.mensagem.erro], ['erro', ERRO_DEMORA]);
  await ate(() => !c.procs[0]!.vivo, 'processo encerrado', 1000);
  const n = dados(await c.s.tentarDeNovo(e.conversa.id));
  const p = await c.proc(1);
  p.item({ tipo: 'resposta', id: 'a' });
  p.texto('metade');
  await ate(() => c.finais().length === 2, 'calou no meio', 2000);
  const m = c.finais()[1]!.mensagem;
  assert.deepEqual([m.id, m.texto, m.estado, m.erro], [n.resposta.id, 'metade', 'erro', ERRO_DEMORA]);
});

test('enquanto a API dá sinal, espera; o motivo da última tentativa explica a demora', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, silencio: 150, semStream: 200 } });
  await c.enviar(null, 'pensa muito');
  const p = await c.proc(0);
  p.item({ tipo: 'resposta', id: 'a' });
  for (let i = 0; i < 12; i++) { await espera(30); p.item({ tipo: 'sinal' }); }
  assert.equal(c.finais().length, 0, 'mais que o dobro do limite, com sinal');
  p.item({ tipo: 'fim-resposta', cortada: false });
  p.item({ tipo: 'tentativa', categoria: 'rate_limit', status: 429 });
  const t0 = Date.now();
  for (let i = 0; i < 20 && c.finais().length === 0; i++) { await espera(30); p.item({ tipo: 'sinal' }); }
  assert.ok(Date.now() - t0 < 500, 'sinal fora de uma resposta não conta');
  assert.deepEqual([c.finais()[0]!.mensagem.estado, c.finais()[0]!.mensagem.erro], ['erro', ERRO_OCUPADO]);
});

test('durante a pesquisa o limite é maior, e depois dela volta ao comum', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, silencio: 100, pesquisa: 1500 } });
  await c.enviar(null, 'pesquisa');
  const p = await c.proc(0);
  p.item({ tipo: 'resposta', id: 'a' });
  p.item({ tipo: 'completa', id: 'a', uuid: 'u', substitui: [], blocos: [{ tipo: 'pesquisa', texto: '', termo: 'x' }] });
  p.item({ tipo: 'fim-resposta', cortada: false });
  await espera(250);
  assert.equal(c.finais().length, 0);
  p.item({ tipo: 'resultado-pesquisa' });
  const t0 = Date.now();
  await ate(() => c.finais().length === 1, 'calou depois da pesquisa', 3000);
  assert.ok(Date.now() - t0 < 700, `o limite comum volta assim que a pesquisa acaba: ${Date.now() - t0} ms`);
});

test('o limite de silêncio não transforma em erro uma resposta que a pessoa mandou parar', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, silencio: 100, pesquisa: 100, parar: 300 } });
  const e = await c.enviar(null, 'x');
  const p = await c.proc(0);
  p.item({ tipo: 'bloco', indice: 0, bloco: { tipo: 'pesquisa', texto: '', termo: null } });
  c.s.parar(e.conversa.id);
  p.item({ tipo: 'resultado-pesquisa' }); // o Claude devolve a pesquisa cancelada antes de terminar
  await ate(() => c.finais().length === 1, 'fim', 2000);
  assert.deepEqual([c.finais()[0]!.mensagem.estado, c.finais()[0]!.mensagem.erro], ['parada', null]);
});

test('parar e terminar desligam o limite de silêncio', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, silencio: 120 } });
  const e = await c.conversar(null, 'rápida', 0);
  const f = await c.enviar(null, 'parada');
  await c.proc(1);
  c.s.parar(f.conversa.id);
  c.procs[1]!.fim({ ok: false });
  await espera(250);
  assert.deepEqual(c.finais().map((x) => x.mensagem.estado), ['completa', 'parada']);
  assert.ok(c.procs[0]!.vivo && c.procs[1]!.vivo, 'processos seguem para a próxima pergunta');
  assert.ok(e);
});

// ---- revisão 1

test('a versão é lida uma vez para todos que perguntam juntos, e sair do app encerra a leitura', async (t) => {
  const sinais: AbortSignal[] = [];
  const c = montar(t, {
    lerVersao: (_c, _p, _l, desistir) => new Promise((r) => { sinais.push(desistir!); desistir!.addEventListener('abort', () => r(null)); }),
  });
  const pedidos = [c.s.disponivel(), c.s.disponivel(), c.s.enviar(null, 'um')];
  await espera(5);
  assert.equal(sinais.length, 1);
  await c.s.encerrar();
  assert.equal(sinais[0]!.aborted, true);
  assert.equal(erro(await pedidos[2]!), 'O aplicativo está fechando.');
  assert.equal(dados(await c.s.disponivel()).disponivel, false);
  assert.equal(sinais.length, 1, 'saindo, nenhuma leitura nova');
});

test('sair do app tem limite, mesmo com processo que nunca termina', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, saida: 80 } });
  await c.conversar(null, 'um', 0);
  c.procs[0]!.obediente = false;
  const t0 = Date.now();
  await c.s.encerrar();
  const durou = Date.now() - t0;
  assert.ok(durou >= 70 && durou < 1000, String(durou));
});

test('resposta que ficou "escrevendo" no banco sem ninguém respondendo aparece parada e aceita tentar de novo', async (t) => {
  const c = montar(t);
  const falhar = c.banco.chat.pararInterrompidas;
  const agora = Date.now();
  const comum = { conversaId: 'a', erro: null, criadaEm: agora };
  c.banco.chat.criar({ id: 'a', titulo: 'A', criadaEm: agora, atualizadaEm: agora },
    { ...comum, id: 'p', papel: 'pessoa', texto: 'oi', estado: 'completa' }, { ...comum, id: 'r', papel: 'claude', texto: 'pela met', estado: 'escrevendo' });
  c.banco.chat.pararInterrompidas = () => { throw new Error('disco cheio'); };
  const s = new ServicoChat(c.opcoes);
  c.banco.chat.pararInterrompidas = falhar;
  assert.deepEqual(resumo(dados(s.abrir('a')).mensagens), [['pessoa', 'oi', 'completa'], ['claude', 'pela met', 'parada']]);
  dados(await s.tentarDeNovo('a'));
  assert.equal(dados(s.abrir('a')).mensagens[1]!.estado, 'escrevendo', 'com a resposta em andamento, é isso mesmo');
  (await c.proc(0)).responder('agora sim');
  assert.deepEqual(resumo(dados(s.abrir('a')).mensagens)[1], ['claude', 'agora sim', 'completa']);
  await s.encerrar();
});

test('processo reaproveitado que sai no instante da pergunta: ela vai uma vez para um novo, com a conversa', async (t) => {
  const c = montar(t);
  const e = await c.conversar(null, 'um', 0);
  const f = await c.enviar(e.conversa.id, 'dois');
  (await c.proc(0, 2)).sair();
  const novo = await c.proc(1);
  assert.equal(novo.perguntas[0]!.pergunta, 'dois');
  assert.match(novo.perguntas[0]!.contexto!, /R\(um\)/);
  assert.equal(c.finais().length, 1, 'nenhum erro apareceu');
  novo.sair();
  await ate(() => c.finais().length === 2, 'fim', 2000);
  assert.deepEqual([c.finais()[1]!.mensagem.id, c.finais()[1]!.mensagem.erro], [f.resposta.id, ERRO_GENERICO], 'na segunda vez, explica');
  await espera(20);
  assert.equal(c.procs.length, 2);
});

test('processo que cai depois de começar a responder, ou logo ao abrir, não repete a pergunta', async (t) => {
  const c = montar(t);
  const e = await c.conversar(null, 'um', 0);
  await c.enviar(e.conversa.id, 'dois');
  const p = await c.proc(0, 2);
  p.texto('metade');
  p.sair();
  assert.deepEqual([c.finais()[1]!.mensagem.texto, c.finais()[1]!.mensagem.erro], ['metade', ERRO_GENERICO]);
  await c.enviar(null, 'outra');
  (await c.proc(1)).sair();
  assert.equal(c.finais()[2]!.mensagem.erro, ERRO_GENERICO);
  await espera(20);
  assert.equal(c.procs.length, 2);
});

test('parar enquanto a pergunta passa para outro processo: fica parada e nada abre', async (t) => {
  const c = montar(t);
  const e = await c.conversar(null, 'um', 0);
  await c.enviar(e.conversa.id, 'dois');
  (await c.proc(0, 2)).sair();
  c.s.parar(e.conversa.id);
  assert.deepEqual([c.finais()[1]!.mensagem.estado, c.finais()[1]!.mensagem.erro], ['parada', null]);
  await espera(20);
  assert.equal(c.procs.length, 1);
});

test('queda do processo durante o "Parar" é parada, sem erro', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'um');
  const p = await c.proc(0);
  p.texto('metade');
  c.s.parar(e.conversa.id);
  p.sair();
  assert.deepEqual(c.finais().map((x) => [x.mensagem.texto, x.mensagem.estado, x.mensagem.erro]), [['metade', 'parada', null]]);
  // O mesmo com o processo reaproveitado, que poderia repetir a pergunta.
  const f = await c.conversar(null, 'a', 1);
  await c.enviar(f.conversa.id, 'b');
  const q = await c.proc(1, 2);
  c.s.parar(f.conversa.id);
  q.sair();
  await espera(20);
  assert.deepEqual([c.finais()[2]!.mensagem.estado, c.procs.length], ['parada', 2]);
});

test('pergunta nova desliga o relógio de inatividade: o processo não é encerrado no meio da resposta', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, ocioso: 60 } });
  const e = await c.conversar(null, 'um', 0);
  await c.enviar(e.conversa.id, 'dois');
  const p = await c.proc(0, 2);
  await espera(150);
  assert.deepEqual([p.vivo, p.prazos], [true, []]);
  p.responder('ok');
  assert.equal(c.finais()[1]!.mensagem.estado, 'completa');
  assert.equal(c.procs.length, 1);
});

test('o que um processo trocado ainda diz, e a saída dele, não contam para a resposta nova', async (t) => {
  const c = montar(t);
  const e = await c.enviar(null, 'um');
  const velho = await c.proc(0);
  velho.obediente = false;
  velho.texto('resposta velha');
  c.s.parar(e.conversa.id);
  await ate(() => c.finais().length === 1, 'parada', 2000);
  dados(await c.s.tentarDeNovo(e.conversa.id));
  const novo = await c.proc(1);
  novo.texto('nova');
  velho.texto(' FANTASMA');
  velho.fim();
  velho.sair();
  assert.equal(dados(c.s.abrir(e.conversa.id)).mensagens[1]!.texto, 'nova');
  assert.equal(c.finais().length, 1, 'a resposta nova continua');
  novo.texto(' resposta');
  novo.fim();
  assert.deepEqual([c.finais()[1]!.mensagem.texto, c.finais()[1]!.mensagem.estado], ['nova resposta', 'completa']);
});

test('sair do app grava a resposta que o banco tinha recusado', async (t) => {
  const c = montar(t);
  const gravar = c.banco.chat.gravarResposta;
  const e = await c.enviar(null, 'um');
  const p = await c.proc(0);
  c.banco.chat.gravarResposta = () => { throw new Error('disco cheio'); };
  p.responder('não perder');
  assert.equal(c.finais()[0]!.salva, false);
  c.banco.chat.gravarResposta = gravar;
  assert.equal(c.banco.chat.mensagens(e.conversa.id)[1]!.texto, '');
  await c.s.encerrar();
  assert.deepEqual(resumo(c.banco.chat.mensagens(e.conversa.id))[1], ['claude', 'não perder', 'completa']);
});

test('busca nova derruba a anterior; a lista comum não; e o resto do app roda no meio', async (t) => {
  const c = montar(t);
  const agora = Date.now();
  for (let i = 0; i < 120; i++) {
    const comum = { conversaId: `c${i}`, erro: null, criadaEm: agora };
    c.banco.chat.criar({ id: `c${i}`, titulo: `T${i}`, criadaEm: agora, atualizadaEm: agora + i }, { ...comum, id: `p${i}`, papel: 'pessoa', texto: 'oi', estado: 'completa' },
      { ...comum, id: `r${i}`, papel: 'claude', texto: `${'ação não é só coração '.repeat(3000)}${i === 7 ? 'agulha' : ''}`, estado: 'completa' });
  }
  let voltas = 0;
  const contar = () => { voltas++; relogio = setImmediate(contar); };
  let relogio = setImmediate(contar);
  t.after(() => clearImmediate(relogio)); // se algo falhar, o processo do teste ainda termina
  const velha = c.s.listar('agulha');
  const nova = c.s.listar('AGULHA');
  const lista = c.s.listar('');
  assert.equal(dados(await lista).length, 120);
  assert.equal(dados(await c.s.listar('  \n')).length, 120, 'só espaços é a lista comum');
  assert.equal(erro(await velha), 'Uma busca mais nova tomou o lugar desta.');
  assert.deepEqual(dados(await nova).map((x) => x.id), ['c7']);
  assert.ok(voltas >= 5, `o laço de eventos rodou ${voltas} vezes`);
  const saindo = c.s.listar('agulha');
  await c.s.encerrar();
  assert.equal(erro(await saindo), 'O aplicativo está fechando.');
});

// ---- revisão 2

test('sobrecarga no meio: enquanto o Claude refaz a resposta num pedido só, mostra "pensando" e espera mais', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, silencio: 150, semStream: 700 } });
  await c.enviar(null, 'um');
  const p = await c.proc(0);
  p.item({ tipo: 'resposta', id: 'a' });
  p.texto('Antes da ');
  p.item({ tipo: 'fim-resposta', cortada: false });
  assert.deepEqual(c.eventos.at(-1), { ...c.eventos.at(-1), tipo: 'atividade', atividade: { tipo: 'pensando' } }, 'o texto não fica parado sem explicação');
  p.item({ tipo: 'sinal' });
  await espera(400);
  assert.equal(c.finais().length, 0, 'passou do limite comum');
  p.item({ tipo: 'completa', id: 'b', uuid: 'u', substitui: [], blocos: [{ tipo: 'texto', texto: 'Inteira.', termo: null }] });
  const t0 = Date.now();
  await ate(() => c.finais().length === 1, 'calou depois dela', 2000);
  assert.ok(Date.now() - t0 < 280, `o limite comum volta na hora: ${Date.now() - t0} ms`);
  assert.equal(c.finais()[0]!.mensagem.texto, 'Inteira.');
});

test('o pedido só também tem limite', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, silencio: 60, semStream: 250 } });
  await c.enviar(null, 'um');
  const p = await c.proc(0);
  const t0 = Date.now();
  p.item({ tipo: 'resposta', id: 'a' });
  p.item({ tipo: 'fim-resposta', cortada: false });
  for (let i = 0; i < 40 && c.finais().length === 0; i++) { p.item({ tipo: 'sinal' }); await espera(20); }
  assert.ok(Date.now() - t0 >= 240, String(Date.now() - t0));
  assert.deepEqual(c.finais().map((x) => x.mensagem.erro), [ERRO_DEMORA], 'os pings do Claude Code não renovam o prazo');
});

test('computador que dormiu: o limite de silêncio recomeça, em vez de cortar a resposta ao acordar', async (t) => {
  const c = montar(t, { tempos: { ...TEMPOS_TESTE, silencio: 200 } });
  await c.enviar(null, 'um');
  const p = await c.proc(0);
  p.texto('metade');
  const agora = Date.now;
  t.after(() => { Date.now = agora; });
  Date.now = () => agora() + 3_600_000;
  const t0 = agora();
  await espera(300);
  assert.equal(c.finais().length, 0, 'o relógio tocou uma hora depois do previsto');
  await ate(() => c.finais().length === 1, 'o segundo período vale', 2000);
  assert.ok(agora() - t0 < 900, String(agora() - t0));
  assert.equal(c.finais()[0]!.mensagem.erro, ERRO_DEMORA);
});

test('apagar esquece a resposta que o banco tinha recusado: o texto não volta a ser gravado', async (t) => {
  const c = montar(t);
  const gravar = c.banco.chat.gravarResposta.bind(c.banco.chat);
  const fica = await c.enviar(null, 'fica');
  const e = await c.enviar(null, 'some');
  const [p, q] = [await c.proc(0), await c.proc(1)];
  c.banco.chat.gravarResposta = () => { throw new Error('disco cheio'); };
  p.responder('texto que fica');
  q.responder('segredo');
  const gravados: string[] = [];
  c.banco.chat.gravarResposta = (m) => { gravados.push(m.texto); gravar(m); };
  dados(c.s.apagar(e.conversa.id));
  await c.s.encerrar();
  assert.deepEqual(gravados, ['texto que fica']);
  assert.equal(c.banco.chat.mensagens(fica.conversa.id)[1]!.texto, 'texto que fica');
});
