// As duas metades do Chat juntas: o estado da tela, os canais, o serviço e o banco de verdade, com o Claude simulado. Entre
// elas só falta o IPC do Electron, trocado por cópias que demoram, nas duas ordens possíveis entre eventos e respostas.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { ERRO_DEMORA, ERRO_GENERICO, ERRO_LOGIN, ERRO_VERSAO_ANTIGA } from '../src/main/chat/erros.ts';
import { registrarIpcChat } from '../src/main/chat/ipc.ts';
import { ServicoChat } from '../src/main/chat/servico.ts';
import { criarEstadoChat } from '../src/renderer/telas/chat-estado.ts';
import type { Resp } from '../src/shared/api.ts';
import type { ApiChat, EventoChat } from '../src/shared/chat.ts';
import { JEITOS, ate, espera, montarCena, mudarSilencio } from './apoio/chat.ts';

interface Demoras { chamada: number; evento: number }

function montar(t: TestContext, demoras: Demoras, { tempos = {}, env = {} } = {}) {
  const c = montarCena(t, JEITOS[0]!, env);
  const banco = new Banco(path.join(c.base, 'teste.db'));
  c.aoLimpar.push(() => banco.fechar());

  /** Abre o app: um serviço novo e uma janela nova, com o mesmo banco. */
  function abrirApp() {
    const ouvintes = new Set<(e: EventoChat) => void>();
    const s = new ServicoChat({
      historico: banco.chat, pasta: c.pasta, env: c.env, acharClaude: () => c.caminho, comando: c.comando,
      tempos: { ocioso: 60_000, parar: 400, gravar: 50, fechar: 400, silencio: 10_000, pesquisa: 10_000, semStream: 10_000, saida: 10_000, ...tempos },
      emitir: (e) => { const copia = structuredClone(e); setTimeout(() => { for (const o of ouvintes) o(copia); }, demoras.evento); },
    });
    c.aoLimpar.unshift(() => s.encerrar());
    const canais = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
    const pagina = {};
    const recusas: string[] = [];
    registrarIpcChat({ handle: (canal, fn) => { canais.set(canal, fn); } }, s, async () => {}, () => ({ isDestroyed: () => false, webContents: pagina }));
    const chamar = (nome: string) => async (...a: unknown[]): Promise<unknown> => {
      const r = structuredClone(await canais.get(`chat:${nome}`)!({ sender: pagina }, ...structuredClone(a))) as Resp<unknown>;
      if (!r.ok) recusas.push(r.erro);
      await espera(demoras.chamada);
      return r;
    };
    const api = {
      ...Object.fromEntries(['disponivel', 'listar', 'abrir', 'enviar', 'tentarDeNovo', 'parar', 'renomear', 'apagar', 'abrirLink'].map((n) => [n, chamar(n)])),
      aoEvento: (cb: (e: EventoChat) => void) => { ouvintes.add(cb); return () => { ouvintes.delete(cb); }; },
    } as unknown as ApiChat;

    const falhas: string[] = []; // o que a tela diria que não deu certo, fora das respostas
    const fins: string[] = [];
    const vistos: string[] = []; // os textos por que a última resposta passou na tela
    const atividades = new Set<string>(); // "texto|atividade depois dele"
    const e = criarEstadoChat(api, (x) => { falhas.push(x); });
    const ultima = () => e.aberta().mensagens!.at(-1)!;
    e.ouvir({
      aoMudar() {
        if (e.historico().situacao === 'falhou') falhas.push(`busca por ${e.historico().busca}`);
        const m = e.aberta().mensagens?.at(-1);
        if (m?.papel !== 'claude') return;
        if (m.texto !== vistos.at(-1)) vistos.push(m.texto);
        if (m.atividade) atividades.add(`${m.texto}|${m.atividade.tipo === 'pesquisando' ? `pesquisando ${m.atividade.termo}` : m.atividade.tipo}`);
      },
      aoTerminar: (m) => { fins.push(m.estado); },
    });
    const fim = (oque: string): Promise<void> => ate(() => !e.ocupada(), `fim de ${oque}`);
    return {
      s, e, ultima, recusas, falhas, fins, vistos, atividades, fim,
      perguntar(x: string): void { e.rascunhar(x); vistos.length = 0; e.enviar(); assert.ok(e.ocupada(), x); },
      async responder(x: string): Promise<string> { this.perguntar(x); await fim(x); return ultima().texto; },
      tela: () => e.aberta().mensagens!.map((m) => [m.papel, m.texto, m.estado, m.erro]),
      ids: () => e.historico().conversas.map((x) => x.id).sort(),
      async buscar(x: string): Promise<void> { e.buscar(x); await ate(() => e.historico().busca === x, `resultado de ${x}`); },
    };
  }
  const doBanco = (id: string) => banco.chat.mensagens(id).map((m) => [m.papel, m.texto, m.estado, m.erro]);
  return { ...c, banco, abrirApp, doBanco };
}

const ORDENS: [string, Demoras][] = [['eventos antes das respostas', { chamada: 120, evento: 0 }], ['respostas antes dos eventos', { chamada: 0, evento: 120 }]];
for (const [ordem, demoras] of ORDENS) {
  test(`tela e main juntos, ${ordem}: sobrecarga no meio da resposta, com "Pensando" depois do texto que já veio`, async (t) => {
    const c = montar(t, demoras);
    const a = c.abrirApp();
    const esperando = () => ate(() => a.ultima().texto === 'Antes da sobre' && a.ultima().atividade?.tipo === 'pensando', 'pensando depois do texto');
    a.perguntar('SOBRECARGA');
    await esperando();
    assert.ok(a.e.ocupada());
    await a.fim('a resposta inteira');
    assert.deepEqual([a.ultima().texto, a.ultima().estado, a.ultima().atividade, a.vistos], ['Resposta inteira.', 'completa', null, ['', 'Antes da sobre', 'Resposta inteira.']]);
    a.perguntar('SOBRECARGA');
    await esperando();
    a.e.parar();
    await a.fim('parar');
    assert.deepEqual([a.ultima().texto, a.ultima().estado, a.ultima().atividade], ['Antes da sobre', 'parada', null]);
    assert.deepEqual([a.tela(), a.falhas], [c.doBanco(a.e.aberta().id!), []]);
  });

  test(`tela e main juntos, ${ordem}: perguntar, pesquisar, parar, tentar de novo, trecho refeito, fechar e reabrir`, async (t) => {
    const c = montar(t, demoras);
    const a = c.abrirApp();
    const aosPoucos = demoras.evento > demoras.chamada; // na outra ordem, uma resposta rápida chega inteira antes de a tela saber de quem é
    await a.e.conferir();
    a.e.carregar();
    assert.equal(a.e.indisponivel(), null);
    assert.equal(await a.responder('olá "ação" 👩‍💻'), 'Você disse: olá "ação" 👩‍💻.');
    const id = a.e.aberta().id!;
    assert.equal(a.e.titulo(), 'olá "ação" 👩‍💻');
    assert.equal(await a.responder('PESQUISA preço do café'), 'Achei: preço do café');
    if (aosPoucos) assert.deepEqual([...a.atividades], ['|pensando', '|pesquisando null', '|pesquisando preço do café']);

    // O trecho que o Claude refez troca o de antes: a tela nunca mistura os dois.
    assert.equal(await a.responder('QUEDA'), 'Versão nova.');
    if (aosPoucos) assert.deepEqual(a.vistos, ['', 'Versão antiga que caiu no mei', 'Versão ', 'Versão nova.']);

    // Parar no meio: o texto que veio fica, igual ao do banco. Tentar de novo refaz a mesma resposta, sem repetir a pergunta.
    const completa = Array.from({ length: 200 }, (_v, i) => `p${i} `).join('');
    a.perguntar('LENTO');
    await ate(() => a.vistos.length > 4, 'pedaços chegando');
    for (const [i, x] of a.vistos.entries()) assert.ok(completa.startsWith(x) && x.length >= (a.vistos[i - 1]?.length ?? 0), x);
    a.e.parar();
    await a.fim('parar');
    const parada = a.ultima();
    assert.ok(parada.estado === 'parada' && parada.texto.length > 0 && parada.texto.length < completa.length && completa.startsWith(parada.texto), JSON.stringify(parada));
    assert.deepEqual(a.tela(), c.doBanco(id));
    a.vistos.length = 0;
    a.e.tentarDeNovo();
    await ate(() => a.vistos.length > 4, 'a resposta refeita chegando');
    assert.deepEqual([a.vistos[0], a.e.aberta().mensagens!.length, a.ultima().estado], ['', 8, 'escrevendo']);

    // Fechar o app no meio dela e abrir de novo: aparece como parada, e a conversa segue com o contexto.
    await a.s.encerrar();
    await ate(() => c.vivos() === 0 && a.fins.length === 5, 'nenhum processo vivo, e o fim na tela');
    assert.deepEqual(a.fins, ['completa', 'completa', 'completa', 'parada', 'parada']);
    const b = c.abrirApp();
    b.e.carregar();
    await ate(() => b.ids().length === 1, 'histórico');
    b.e.abrir(id);
    await ate(() => b.e.aberta().mensagens !== null, 'conversa lida');
    assert.deepEqual(b.tela(), c.doBanco(id));
    assert.deepEqual([b.ultima().estado, b.ultima().texto.startsWith('p0 '), b.e.ocupada()], ['parada', true, false]);
    const { blocos } = JSON.parse(await b.responder('CONTEXTO')) as { blocos: string[] };
    assert.equal(blocos.at(-1), 'CONTEXTO');
    for (const x of ['preço do café', 'Versão nova.', 'p0 p1 ']) assert.ok(blocos[0]!.includes(x), x);
    assert.ok(!blocos[0]!.includes('Versão antiga'), 'o trecho descartado não volta');
    assert.deepEqual([b.tela(), a.falhas, b.falhas], [c.doBanco(id), [], []]);
  });

  test(`tela e main juntos, ${ordem}: renomear, buscar e apagar, com uma resposta em andamento`, async (t) => {
    const c = montar(t, demoras);
    const a = c.abrirApp();
    a.e.carregar();
    await a.responder('receita de pão');
    const pao = a.e.aberta().id!;
    a.e.nova();
    a.perguntar('LENTO');
    await ate(() => a.vistos.length > 3 && a.e.aberta().id !== null, 'pedaços chegando');
    const lenta = a.e.aberta().id!;
    a.e.abrir(pao);
    assert.equal(await a.e.renomear(lenta, 'Conversa demorada'), null);
    a.e.abrir(lenta);
    assert.deepEqual([a.e.titulo(), a.e.ocupada()], ['Conversa demorada', true]);

    await a.buscar('DEMORADA');
    assert.deepEqual([a.ids(), a.e.historico().conversas[0]!.respondendo], [[lenta], true]);
    await a.buscar('voce disse');
    assert.deepEqual(a.ids(), [pao], 'pelo texto da resposta, sem acento');
    a.e.buscar('');
    assert.deepEqual(a.ids(), [pao, lenta].sort());

    a.e.parar();
    await a.fim('parar');
    assert.deepEqual(a.tela(), c.doBanco(lenta));
    a.perguntar('LENTO de novo');
    await ate(() => a.vistos.length > 3, 'pedaços chegando');
    // O nome novo ainda está a caminho quando ela é apagada: o evento não a traz de volta.
    assert.deepEqual(await Promise.all([a.e.renomear(lenta, 'Último nome'), a.e.apagar(lenta)]), [null, null]);
    assert.deepEqual([a.e.aberta().id, a.tela(), a.ids()], [null, [], [pao]]);
    await a.buscar('demorada');
    assert.deepEqual(a.ids(), []);
    await espera(200);
    a.e.buscar('');
    assert.deepEqual([a.ids(), c.doBanco(lenta), a.falhas], [[pao], [], []]);
  });

  test(`tela e main juntos, ${ordem}: cada problema vira uma explicação, e dá para continuar`, async (t) => {
    const c = montar(t, demoras); // silêncio folgado (10 s): só o MUDO o encurta, depois de o servidor falso dar sinal de vida
    const a = c.abrirApp();
    /** O servidor se cala no meio: espera o texto que ele escreve antes de se calar (o processo já partiu) e só então encurta o limite. */
    const calar = async (oque: string): Promise<void> => {
      await ate(() => a.ultima().texto === 'até aqui', `texto antes do silêncio (${oque})`);
      mudarSilencio(a.s, 300);
      await a.fim(oque);
      mudarSilencio(a.s, 10_000);
    };
    for (const [modo, texto, erro] of [['SEMLOGIN', '', ERRO_LOGIN], ['LIMITE', '', "You've hit your session limit · resets 3:45pm"], ['CAI', 'metade da resposta', ERRO_GENERICO], ['MUDO', 'até aqui', ERRO_DEMORA]] as const) {
      if (modo === 'MUDO') { a.perguntar(modo); await calar(modo); } else await a.responder(modo);
      assert.equal(a.ultima().texto, texto);
      assert.deepEqual([a.ultima().estado, a.ultima().erro], ['erro', erro], modo);
    }
    const id = a.e.aberta().id!;
    a.e.tentarDeNovo();
    assert.ok(a.e.ocupada());
    await calar('tentar de novo');
    assert.deepEqual([a.ultima().erro, a.e.aberta().mensagens!.length], [ERRO_DEMORA, 8], 'a pergunta não se repete');
    assert.equal(await a.responder('e agora?'), 'Você disse: e agora?.');
    assert.deepEqual(a.tela(), c.doBanco(id));

    // Três respondendo: a quarta pergunta volta para o campo, com o motivo.
    for (let i = 0; i < 3; i++) { a.e.nova(); a.perguntar('LENTO'); await ate(() => a.e.aberta().id !== null && a.e.historico().conversas.filter((x) => x.respondendo).length === i + 1, 'respondendo'); }
    a.e.nova();
    a.perguntar('quarta');
    await a.fim('recusa');
    assert.deepEqual([a.e.aberta().rascunho, a.tela(), /^Três conversas já estão respondendo\./.test(a.e.aberta().erro!), a.falhas], ['quarta', [], true, []]);
  });
}

test('tela e main juntos: uma busca derruba a anterior, e a tela só mostra a última, sem dizer que falhou', async (t) => {
  const c = montar(t, { chamada: 0, evento: 0 });
  for (let i = 0; i < 20; i++) { // texto que chegue para uma busca não acabar na primeira fatia
    const comum = { conversaId: `c${i}`, erro: null, criadaEm: i, texto: 'ação '.repeat(20_000), estado: 'completa' as const };
    c.banco.chat.criar({ id: `c${i}`, titulo: `Assunto ${i}`, criadaEm: i, atualizadaEm: i }, { ...comum, id: `p${i}`, papel: 'pessoa' }, { ...comum, id: `r${i}`, papel: 'claude' });
  }
  const a = c.abrirApp();
  a.e.carregar();
  await ate(() => a.ids().length === 20, 'histórico');
  await a.buscar('Assunto 7');
  for (const x of ['n', 'na', 'nada', 'nada disso']) { a.e.buscar(x); await espera(1); }
  assert.deepEqual([a.e.historico().busca, a.ids()], ['Assunto 7', ['c7']], 'até a resposta, fica o resultado de antes');
  await ate(() => a.e.historico().busca === 'nada disso', 'a última busca');
  await espera(100);
  assert.deepEqual([a.e.historico().busca, a.e.historico().situacao, a.ids(), a.falhas], ['nada disso', 'pronto', [], []]);
  assert.ok(a.recusas.length > 0 && a.recusas.every((x) => x === 'Uma busca mais nova tomou o lugar desta.'), JSON.stringify(a.recusas));
});

test('tela e main juntos: Claude Code antigo, a tela diz o que fazer e não envia', async (t) => {
  const c = montar(t, { chamada: 0, evento: 0 }, { env: { FALSO_VERSAO: '2.0.1' } });
  const a = c.abrirApp();
  await a.e.conferir();
  a.e.rascunhar('oi');
  a.e.enviar();
  assert.deepEqual([a.e.indisponivel(), a.e.ocupada(), a.e.aberta().rascunho, c.abertos()], [ERRO_VERSAO_ANTIGA, false, 'oi', 0]);
});
