import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarEstadoChat, type EstadoChat } from '../src/renderer/telas/chat-estado.ts';
import type { Resp } from '../src/shared/api.ts';
import type { ApiChat, ConversaChat, EnvioChat, EventoChat, MensagemChat } from '../src/shared/chat.ts';

const conversa = (id: string, p: Partial<ConversaChat> = {}): ConversaChat => ({ id, titulo: `Conversa ${id}`, criadaEm: 1, atualizadaEm: 1, respondendo: false, ...p });
const msg = (conversaId: string, id: string, p: Partial<MensagemChat> = {}): MensagemChat =>
  ({ id, conversaId, papel: 'claude', texto: '', estado: 'completa', erro: null, criadaEm: 1, ...p });
const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const erro = (e: string): Resp<never> => ({ ok: false, erro: e });

type Chamada = { nome: string; args: unknown[]; responder: (r: Resp<never> | Resp<unknown>) => Promise<void>; quebrar: () => Promise<void> };
const passo = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

/** Main de mentira: cada chamada espera o teste responder, na ordem que ele quiser. */
function montar() {
  const chamadas: Chamada[] = [];
  let ouvinte: (e: EventoChat) => void = () => {};
  const chamar = (nome: string) => (...args: unknown[]): Promise<never> => new Promise((resolver, rejeitar) => {
    chamadas.push({
      nome, args,
      responder: async (r) => { resolver(r as never); await passo(); },
      quebrar: async () => { rejeitar(new Error('canal')); await passo(); },
    });
  });
  const api = {
    ...Object.fromEntries(['disponivel', 'listar', 'abrir', 'enviar', 'tentarDeNovo', 'parar', 'renomear', 'apagar', 'abrirLink'].map((n) => [n, chamar(n)])),
    aoEvento: (cb: (e: EventoChat) => void) => { ouvinte = cb; return () => {}; },
  } as unknown as ApiChat;
  const falhas: string[] = [];
  const fins: string[] = [];
  const e = criarEstadoChat(api, (t) => { falhas.push(t); });
  const sairDaTela = e.ouvir({ aoMudar: () => {}, aoTerminar: (m, aberta) => { fins.push(`${m.id} ${m.estado} ${aberta ? 'aberta' : 'fora'}`); } });
  const ultima = (nome: string): Chamada => {
    const c = chamadas.findLast((x) => x.nome === nome);
    assert.ok(c, `ninguém chamou ${nome}`);
    return c;
  };
  return { e, falhas, fins, chamadas, ultima, sairDaTela, evento: (ev: EventoChat) => ouvinte(ev), vezes: (nome: string) => chamadas.filter((c) => c.nome === nome).length };
}
const texto = (conversaId: string, mensagemId: string, inicio: number, t: string): EventoChat => ({ tipo: 'texto', conversaId, mensagemId, inicio, texto: t });
const fim = (m: MensagemChat, salva = true): EventoChat => ({ tipo: 'mensagem', mensagem: m, salva });
const vista = (e: EstadoChat): string[] => (e.aberta().mensagens ?? []).map((m) => `${m.papel}:${m.texto}:${m.estado}`);
const envio = (c: string, n: number, pergunta: string, p: Partial<MensagemChat> = {}): EnvioChat => ({
  conversa: conversa(c, { respondendo: true, atualizadaEm: n }), pergunta: msg(c, `p${n}`, { papel: 'pessoa', texto: pergunta }), resposta: msg(c, `r${n}`, { estado: 'escrevendo', ...p }),
});
async function comConversa(id = 'a', mensagens: MensagemChat[] = [msg(id, 'p0', { papel: 'pessoa', texto: 'oi' }), msg(id, 'r0', { texto: 'olá' })]) {
  const m = montar();
  m.e.carregar();
  await m.ultima('listar').responder(ok([conversa(id, { atualizadaEm: 9 }), conversa('z')]));
  m.e.abrir(id);
  await m.ultima('abrir').responder(ok({ conversa: conversa(id), mensagens }));
  return m;
}

test('enviar numa conversa nova: a pergunta aparece na hora, e o campo só volta a enviar quando a resposta termina', async () => {
  const { e, ultima, evento, fins } = montar();
  assert.deepEqual([e.aberta().id, vista(e), e.ocupada()], [null, [], false]);
  e.rascunhar('como desfaço?');
  e.enviar();
  assert.deepEqual([vista(e), e.aberta().rascunho, e.ocupada()], [['pessoa:como desfaço?:completa', 'claude::escrevendo'], '', true]);
  const chaves = e.aberta().mensagens!.map((m) => m.chave);
  assert.deepEqual(ultima('enviar').args, [null, 'como desfaço?']);
  await ultima('enviar').responder(ok(envio('a', 1, 'como desfaço?')));
  assert.equal(e.aberta().id, 'a');
  assert.deepEqual(e.aberta().mensagens!.map((m) => m.chave), chaves, 'os mesmos itens na tela');
  evento(texto('a', 'r1', 0, 'Use '));
  evento(texto('a', 'r1', 4, 'git'));
  assert.equal(vista(e)[1], 'claude:Use git:escrevendo');
  evento(fim(msg('a', 'r1', { texto: 'Use git reset.' })));
  assert.deepEqual([vista(e)[1], e.ocupada(), fins], ['claude:Use git reset.:completa', false, ['r1 completa aberta']]);
  assert.deepEqual(e.historico().conversas.map((c) => [c.id, c.respondendo]), [['a', false]]);
});

test('eventos antes da resposta de enviar, até o fim inteiro, não se perdem nem se repetem', async () => {
  const { e, ultima, evento, fins } = montar();
  e.rascunhar('x'); e.enviar();
  evento({ tipo: 'conversa', conversa: conversa('a', { respondendo: true }) });
  evento(texto('a', 'r1', 0, 'Olá '));
  evento({ tipo: 'atividade', conversaId: 'a', mensagemId: 'r1', atividade: { tipo: 'pesquisando', termo: 'git' } });
  await ultima('enviar').responder(ok(envio('a', 1, 'x')));
  assert.equal(vista(e)[1], 'claude:Olá :escrevendo');
  assert.deepEqual(e.aberta().mensagens![1]!.atividade, { tipo: 'pesquisando', termo: 'git' });
  evento(texto('a', 'r1', 0, 'Olá '));
  evento(texto('a', 'r1', 2, 'á mundo'));
  assert.equal(vista(e)[1], 'claude:Olá mundo:escrevendo', 'o que se repete não entra duas vezes');
  assert.equal(e.aberta().mensagens![1]!.atividade, null, 'voltou a escrever');

  evento(fim(msg('a', 'r1', { texto: 'Olá mundo!' })));
  e.rascunhar('y'); e.enviar();
  evento(texto('a', 'r2', 0, 'sim'));
  evento(fim(msg('a', 'r2', { texto: 'sim.' })));
  evento({ tipo: 'conversa', conversa: conversa('a', { respondendo: false }) });
  await ultima('enviar').responder(ok(envio('a', 2, 'y'))); // ainda diz "escrevendo"
  assert.deepEqual([vista(e).at(-1), e.ocupada(), e.historico().conversas[0]!.respondendo], ['claude:sim.:completa', false, false]);
  assert.deepEqual(fins, ['r1 completa aberta', 'r2 completa aberta'], 'cada fim é dito uma vez, já sabendo de qual conversa é');
  evento({ tipo: 'atividade', conversaId: 'a', mensagemId: 'r2', atividade: null });
  assert.equal(vista(e).at(-1), 'claude:sim.:completa', 'fim da atividade depois do fim da resposta');
});

test('abrir no meio de uma resposta: junta o que veio do banco com os pedaços, em qualquer ordem', async () => {
  const aberta = async (antes: EventoChat[], doBanco: Partial<MensagemChat>, depois: EventoChat[]): Promise<string | undefined> => {
    const { e, ultima, evento } = montar();
    e.abrir('a');
    antes.forEach(evento);
    await ultima('abrir').responder(ok({ conversa: conversa('a'), mensagens: [msg('a', 'r', { estado: 'escrevendo', ...doBanco })] }));
    depois.forEach(evento);
    return vista(e)[0];
  };
  const [p1, p2, p3] = [texto('a', 'r', 0, 'abc'), texto('a', 'r', 3, 'def'), texto('a', 'r', 6, 'ghi')];
  assert.equal(await aberta([], { texto: 'abcd' }, [p2, p3]), 'claude:abcdefghi:escrevendo');
  assert.equal(await aberta([p2], { texto: 'abc' }, [p3]), 'claude:abcdefghi:escrevendo');
  assert.equal(await aberta([p1, p2], { texto: 'ab' }, []), 'claude:abcdef:escrevendo', 'o banco estava atrasado');
  assert.equal(await aberta([p1], { texto: 'abcdef' }, [p2, p3]), 'claude:abcdefghi:escrevendo', 'o banco estava adiantado');
  assert.equal(await aberta([], { texto: 'abcdefghi!', estado: 'completa' }, [p1, p2, p3]), 'claude:abcdefghi!:completa', 'pedaços atrasados de uma resposta que já acabou');
  assert.equal(await aberta([p1, fim(msg('a', 'r', { texto: 'pronto' }))], { texto: 'abc' }, []), 'claude:pronto:completa');
  assert.equal(await aberta([], { texto: 'ab' }, [p3]), 'claude:ab:escrevendo', 'com um buraco, espera o texto inteiro');
});

test('"Pensando" de novo depois do texto (sobrecarga): o texto fica, dá para parar, e a resposta inteira toma o lugar dele', async () => {
  const { e, evento, vezes } = await comConversa('a', [msg('a', 'r', { estado: 'escrevendo' })]);
  const pensando = { tipo: 'atividade', conversaId: 'a', mensagemId: 'r', atividade: { tipo: 'pensando' } } as const;
  const tela = (): unknown[] => { const m = e.aberta().mensagens![0]!; return [m.texto, m.atividade?.tipo ?? null, m.estado]; };
  evento(pensando);
  evento(texto('a', 'r', 0, 'Antes da sobre'));
  assert.deepEqual(tela(), ['Antes da sobre', null, 'escrevendo']);
  evento(pensando); evento(pensando);
  assert.deepEqual([tela(), e.ocupada()], [['Antes da sobre', 'pensando', 'escrevendo'], true]);
  e.parar();
  assert.equal(vezes('parar'), 1);
  evento(texto('a', 'r', 0, 'Resposta inteira.'));
  assert.deepEqual(tela(), ['Resposta inteira.', null, 'escrevendo']);
});

test('trecho refeito pelo Claude: o pedaço que começa dentro do texto corta o que havia dali em diante', async () => {
  const { e, evento } = await comConversa('a', [msg('a', 'r', { estado: 'escrevendo' })]);
  evento(texto('a', 'r', 0, 'Olá mundo')); evento(texto('a', 'r', 9, ', tudo bem?'));
  evento(texto('a', 'r', 4, 'gente'));
  assert.equal(vista(e)[0], 'claude:Olá gente:escrevendo', 'mais curto que antes');
  evento(texto('a', 'r', 9, '!'));
  assert.equal(vista(e)[0], 'claude:Olá gente!:escrevendo');
  evento(texto('a', 'r', 0, 'Oi'));
  assert.equal(vista(e)[0], 'claude:Oi:escrevendo', 'refeito do começo');
});

test('trecho refeito antes ou depois da resposta de abrir, com o que veio do banco mais velho ou mais novo', async () => {
  const aberta = async (antes: EventoChat[], doBanco: string, depois: EventoChat[]): Promise<string | undefined> => {
    const { e, ultima, evento } = montar();
    e.abrir('a');
    antes.forEach(evento);
    await ultima('abrir').responder(ok({ conversa: conversa('a'), mensagens: [msg('a', 'r', { estado: 'escrevendo', texto: doBanco })] }));
    depois.forEach(evento);
    return vista(e)[0]?.split(':')[1];
  };
  const [p1, p2, refeito] = [texto('a', 'r', 0, 'abc'), texto('a', 'r', 3, 'def'), texto('a', 'r', 2, 'XY')];
  assert.equal(await aberta([p1, p2, refeito], 'abcdef', []), 'abXY', 'o banco respondeu antes de refazer');
  assert.equal(await aberta([p1, p2], 'abXY', [refeito]), 'abXY', 'o banco já tinha o refeito');
  assert.equal(await aberta([], 'abcdef', [refeito]), 'abXY', 'a tela só conhecia o banco');
  assert.equal(await aberta([], 'abcXY', [texto('a', 'r', 3, 'XY'), texto('a', 'r', 5, 'Z')]), 'abcXYZ', 'pedaço que o banco já tinha');
  assert.equal(await aberta([texto('a', 'r', 3, 'def')], 'abcdef', [texto('a', 'r', 1, 'Z')]), 'aZ', 'refeito antes do primeiro pedaço visto');
});

test('em qualquer ordem entre eventos e resposta, a tela termina com o texto do main', async () => {
  let semente = 7;
  const sorte = (n: number): number => { semente = (semente * 1103515245 + 12345) % 2147483648; return Math.floor(semente / 65536) % n; };
  for (let vez = 0; vez < 400; vez++) {
    const { e, ultima, evento } = montar();
    // O main escreve, refaz de um ponto ou só encurta (o que não gera evento). Guarda o texto depois de cada passo.
    let doMain = '';
    const passos: { ev: EventoChat | null; texto: string }[] = [{ ev: null, texto: '' }];
    for (let i = 0; i < 12; i++) {
      const acao = sorte(6);
      if (acao === 0 && doMain !== '') { doMain = doMain.slice(0, sorte(doMain.length)); passos.push({ ev: null, texto: doMain }); continue; }
      const inicio = acao <= 2 && doMain !== '' ? sorte(doMain.length) : doMain.length;
      const pedaco = 'abcdefghij'.slice(sorte(5), 6 + sorte(4));
      doMain = doMain.slice(0, inicio) + pedaco;
      passos.push({ ev: texto('a', 'r', inicio, pedaco), texto: doMain });
    }
    const foto = sorte(passos.length); // o instante do que abrir() traz
    const ouveDesde = sorte(foto + 1); // a janela pode ter começado a ouvir no meio
    const chegou = ouveDesde + sorte(passos.length - ouveDesde); // eventos que chegam antes da resposta
    passos.slice(ouveDesde, 1 + chegou).forEach((p) => { if (p.ev) evento(p.ev); });
    e.abrir('a');
    await ultima('abrir').responder(ok({ conversa: conversa('a'), mensagens: [msg('a', 'r', { estado: 'escrevendo', texto: passos[foto]!.texto })] }));
    passos.slice(1 + chegou).forEach((p) => { if (p.ev) evento(p.ev); });
    const ultimo = passos.findLastIndex((p) => p.ev !== null);
    if (foto > ultimo) continue; // encurtou sem evento depois do último pedaço: quem corrige é o fim
    assert.equal(e.aberta().mensagens![0]!.texto, passos[ultimo]!.texto, `vez ${vez}: foto ${foto}, ouve desde ${ouveDesde}, chegou ${chegou}, ${JSON.stringify(passos)}`);
  }
});

test('emoji partido entre dois pedaços: a posição conta unidades UTF-16', async () => {
  const { e, evento } = await comConversa('a', [msg('a', 'r', { estado: 'escrevendo' })]);
  evento(texto('a', 'r', 0, 'a\ud83d'));
  evento(texto('a', 'r', 2, '\ude00b'));
  assert.equal(vista(e)[0], 'claude:a😀b:escrevendo');
});

test('envio recusado: a pergunta volta ao campo, sem apagar o que foi escrito depois, e o motivo fica ao lado', async () => {
  const { e, ultima, falhas } = await comConversa();
  e.rascunhar('pergunta'); e.enviar();
  e.rascunhar('depois');
  await ultima('enviar').responder(erro('Três conversas já estão respondendo.'));
  assert.deepEqual([vista(e).length, e.aberta().rascunho, e.aberta().erro, e.ocupada(), falhas], [2, 'pergunta\n\ndepois', 'Três conversas já estão respondendo.', false, []]);
  e.rascunhar('pergunta');
  assert.equal(e.aberta().erro, null, 'some quando a pessoa volta a escrever');
  e.enviar();
  await ultima('enviar').quebrar();
  assert.deepEqual([e.aberta().rascunho, e.aberta().erro], ['pergunta', 'Não foi possível enviar a pergunta.']);
});

test('envio recusado depois que a pessoa foi para outra conversa: avisa, e a pergunta não se perde', async () => {
  const { e, ultima, falhas } = await comConversa();
  e.nova(); e.rascunhar('nova pergunta'); e.enviar();
  e.abrir('a'); e.nova();
  assert.deepEqual([vista(e), e.aberta().rascunho], [[], '']);
  e.abrir('a');
  await ultima('enviar').responder(erro('Sem espaço.'));
  assert.deepEqual([falhas, e.aberta().id], [['A pergunta “nova pergunta” não foi enviada. Sem espaço.'], 'a']);
  e.nova();
  assert.deepEqual([e.aberta().rascunho, e.aberta().erro], ['nova pergunta', 'Sem espaço.']);
});

test('envio recusado com o Chat fechado também avisa', async () => {
  const { e, ultima, falhas, sairDaTela } = await comConversa();
  e.rascunhar('pergunta'); e.enviar(); sairDaTela();
  await ultima('enviar').responder(erro('Sem espaço.'));
  assert.deepEqual([falhas, e.aberta().rascunho], [['A pergunta “pergunta” não foi enviada. Sem espaço.'], 'pergunta']);
});

test('um pedaço que se perdeu não apaga o que já está na tela; o texto inteiro chega no fim', async () => {
  const { e, evento } = await comConversa('a', [msg('a', 'r', { estado: 'escrevendo' })]);
  evento(texto('a', 'r', 0, 'abc')); evento(texto('a', 'r', 9, 'xyz'));
  assert.equal(vista(e)[0], 'claude:abc:escrevendo');
  evento(fim(msg('a', 'r', { texto: 'abc e mais xyz' })));
  assert.equal(vista(e)[0], 'claude:abc e mais xyz:completa');
});

test('não envia duas vezes, nem com resposta em andamento, nem texto vazio ou longo', async () => {
  const { e, vezes, ultima } = montar();
  e.enviar(); e.rascunhar('  \n'); e.enviar(); e.rascunhar('x'.repeat(50_001)); e.enviar();
  assert.equal(vezes('enviar'), 0);
  e.rascunhar('a'); e.enviar(); e.rascunhar('b'); e.enviar();
  await ultima('enviar').responder(ok(envio('a', 1, 'a')));
  e.enviar();
  assert.deepEqual([vezes('enviar'), e.aberta().rascunho], [1, 'b']);
});

test('rascunho por conversa; enviar em uma enquanto a outra responde', async () => {
  const { e, ultima, evento, fins } = await comConversa();
  e.rascunhar('na a'); e.abrir('z'); e.rascunhar('na z'); e.nova(); e.rascunhar('na nova');
  e.abrir('a');
  assert.equal(e.aberta().rascunho, 'na a');
  e.enviar();
  await ultima('enviar').responder(ok(envio('a', 1, 'na a')));
  e.nova();
  assert.deepEqual([e.aberta().rascunho, e.ocupada(), e.historico().conversas.find((c) => c.id === 'a')!.respondendo], ['na nova', false, true]);
  e.enviar();
  await ultima('enviar').responder(ok(envio('n', 2, 'na nova')));
  evento(texto('a', 'r1', 0, 'resposta da a'));
  evento(texto('n', 'r2', 0, 'resposta da nova'));
  evento(fim(msg('a', 'r1', { texto: 'resposta da a.' })));
  assert.deepEqual([vista(e).at(-1), fins], ['claude:resposta da nova:escrevendo', ['r1 completa fora']]);
  e.abrir('a');
  assert.deepEqual([vista(e).at(-1), e.ocupada()], ['claude:resposta da a.:completa', false], 'sem perguntar ao banco de novo');
  e.abrir('z');
  assert.equal(e.aberta().rascunho, 'na z');
});

test('a resposta de enviar não tira a pessoa da conversa em que ela está', async () => {
  const { e, ultima } = await comConversa();
  e.nova(); e.rascunhar('x'); e.enviar(); e.abrir('a');
  await ultima('enviar').responder(ok(envio('n', 5, 'x')));
  assert.equal(e.aberta().id, 'a');
  e.abrir('n');
  assert.deepEqual(vista(e), ['pessoa:x:completa', 'claude::escrevendo']);
});

test('clicar na conversa nova no histórico antes da resposta de enviar: fica uma conversa só', async () => {
  const { e, ultima, evento } = montar();
  e.rascunhar('x'); e.enviar();
  evento({ tipo: 'conversa', conversa: conversa('n', { respondendo: true }) });
  e.rascunhar('continua');
  e.abrir('n');
  const abrir = ultima('abrir');
  await ultima('enviar').responder(ok(envio('n', 1, 'x')));
  await abrir.responder(ok({ conversa: conversa('n'), mensagens: [msg('n', 'p1', { papel: 'pessoa', texto: 'x' }), msg('n', 'r1', { estado: 'escrevendo', texto: 'oi' })] }));
  assert.deepEqual([e.aberta().id, vista(e), e.aberta().rascunho], ['n', ['pessoa:x:completa', 'claude:oi:escrevendo'], 'continua']);
  evento(texto('n', 'r1', 2, '!'));
  assert.equal(vista(e)[1], 'claude:oi!:escrevendo');
});

for (const [caso, id] of [['com o mesmo id', 'r0'], ['com um id novo', 'r9']] as const) {
  test(`tentar de novo ${caso}: a resposta antiga some, a pergunta não se repete, e os eventos podem vir antes`, async () => {
    const { e, ultima, evento } = await comConversa('a', [msg('a', 'p0', { papel: 'pessoa', texto: 'oi' }), msg('a', 'r0', { texto: 'meio', estado: 'erro', erro: 'Caiu.' })]);
    evento(fim(msg('a', 'r0', { texto: 'meio', estado: 'erro', erro: 'Caiu.' })));
    e.tentarDeNovo();
    assert.deepEqual([vista(e), e.ocupada()], [['pessoa:oi:completa', 'claude::escrevendo'], true]);
    evento(texto('a', id, 0, 'ag'));
    await ultima('tentarDeNovo').responder(ok({ conversa: conversa('a', { respondendo: true }), pergunta: msg('a', 'p0', { papel: 'pessoa', texto: 'oi' }), resposta: msg('a', id, { estado: 'escrevendo' }) }));
    evento(texto('a', id, 2, 'ora'));
    assert.deepEqual(vista(e), ['pessoa:oi:completa', 'claude:agora:escrevendo']);
    evento(fim(msg('a', id, { texto: 'agora sim' })));
    assert.deepEqual(vista(e), ['pessoa:oi:completa', 'claude:agora sim:completa']);
  });
}

test('tentar de novo que falha devolve a resposta de antes; só vale para a última, com erro ou parada', async () => {
  const { e, ultima, vezes } = await comConversa('a', [msg('a', 'p0', { papel: 'pessoa', texto: 'oi' }), msg('a', 'r0', { texto: 'meio', estado: 'parada' })]);
  e.tentarDeNovo();
  await ultima('tentarDeNovo').responder(erro('Ocupado.'));
  assert.deepEqual([vista(e).at(-1), e.aberta().erro, e.ocupada()], ['claude:meio:parada', 'Ocupado.', false]);
  const outra = await comConversa();
  outra.e.tentarDeNovo();
  assert.deepEqual([vezes('tentarDeNovo'), outra.vezes('tentarDeNovo')], [1, 0]);
});

test('parar: um pedido só, e o texto que já veio fica; antes de o main responder, para assim que der', async () => {
  const { e, ultima, evento, vezes } = montar();
  e.parar();
  assert.equal(vezes('parar'), 0);
  e.rascunhar('x'); e.enviar(); e.parar(); e.parar();
  assert.deepEqual([vezes('parar'), e.aberta().parando], [0, true]);
  await ultima('enviar').responder(ok(envio('a', 1, 'x')));
  assert.deepEqual([vezes('parar'), ultima('parar').args], [1, ['a']]);
  await ultima('parar').responder(ok(null));
  evento(fim(msg('a', 'r1', { texto: 'meio', estado: 'parada' })));
  assert.deepEqual([vista(e)[1], e.aberta().parando, e.ocupada()], ['claude:meio:parada', false, false]);
  e.rascunhar('y'); e.enviar();
  await ultima('enviar').responder(ok(envio('a', 2, 'y')));
  e.parar();
  await ultima('parar').responder(erro('Não deu.'));
  assert.deepEqual([e.aberta().parando, e.aberta().erro, e.ocupada()], [false, 'Não deu.', true]);
});

test('parar durante "Tentar de novo", antes de o main responder: para assim que der; recusado, volta a resposta de antes', async () => {
  const antes = msg('a', 'r0', { texto: 'metade', estado: 'erro', erro: 'Caiu.' });
  const { e, ultima, evento, vezes } = await comConversa('a', [msg('a', 'p0', { papel: 'pessoa', texto: 'oi' }), antes]);
  e.tentarDeNovo(); e.parar(); e.parar();
  assert.deepEqual([vezes('parar'), e.aberta().parando, e.ocupada(), vista(e)[1]], [0, true, true, 'claude::escrevendo']);
  await ultima('tentarDeNovo').responder(ok({ ...envio('a', 1, 'oi'), resposta: msg('a', 'r0', { estado: 'escrevendo' }) }));
  assert.deepEqual([vezes('parar'), ultima('parar').args, e.aberta().parando], [1, ['a'], true]);
  await ultima('parar').responder(ok(null));
  evento(fim(msg('a', 'r0', { estado: 'parada' })));
  assert.deepEqual([vista(e)[1], e.aberta().parando, e.ocupada()], ['claude::parada', false, false]);

  const b = await comConversa('a', [msg('a', 'p0', { papel: 'pessoa', texto: 'oi' }), antes]);
  b.e.tentarDeNovo(); b.e.parar();
  await b.ultima('tentarDeNovo').responder(erro('Três conversas já estão respondendo.'));
  assert.deepEqual([b.vezes('parar'), b.e.aberta().parando, b.e.ocupada(), vista(b.e)[1]], [0, false, false, 'claude:metade:erro']);
});

test('o texto do fim vale mesmo mais curto do que os pedaços, e continua valendo ao reabrir', async () => {
  const { e, evento } = await comConversa('a', [msg('a', 'r', { texto: 'Um texto longo', estado: 'escrevendo' })]);
  evento(texto('a', 'r', 14, ' que o Claude refez'));
  assert.deepEqual(vista(e), ['claude:Um texto longo que o Claude refez:escrevendo']);
  evento(fim(msg('a', 'r', { texto: 'Um texto' })));
  assert.deepEqual(vista(e), ['claude:Um texto:completa']);
  e.nova(); e.abrir('a');
  assert.deepEqual(vista(e), ['claude:Um texto:completa']);
});

test('o mesmo fim é anunciado uma vez só, também quando a conversa é lida do banco depois dele', async () => {
  const { e, ultima, evento, fins } = await comConversa();
  e.abrir('z');
  evento(fim(msg('z', 'r9', { texto: 'pronto' })));
  assert.deepEqual(fins, ['r9 completa fora'], 'ainda não lida: não dá para saber que é da conversa na tela');
  await ultima('abrir').responder(ok({ conversa: conversa('z'), mensagens: [msg('z', 'r9', { texto: 'pronto' })] }));
  e.abrir('a'); e.abrir('z');
  assert.deepEqual([fins, vista(e)], [['r9 completa fora'], ['claude:pronto:completa']]);
});

test('resposta que não foi salva continua na tela, marcada', async () => {
  const { e, evento } = await comConversa('a', [msg('a', 'r', { estado: 'escrevendo' })]);
  evento(fim(msg('a', 'r', { texto: 'tudo' }), false));
  assert.deepEqual(e.aberta().mensagens!.map((m) => [m.texto, m.salva]), [['tudo', false]]);
  e.nova(); e.abrir('a');
  assert.equal(e.aberta().mensagens![0]!.salva, false);
});

test('histórico: a lista que demora não desfaz o que os eventos já disseram', async () => {
  const { e, ultima, evento } = montar();
  e.carregar();
  evento({ tipo: 'conversa', conversa: conversa('a', { titulo: 'Nome novo', respondendo: true }) });
  evento({ tipo: 'conversa', conversa: conversa('n') });
  evento({ tipo: 'apagada', conversaId: 'b' });
  await ultima('listar').responder(ok([conversa('a'), conversa('b'), conversa('c')]));
  assert.deepEqual(e.historico().conversas.map((c) => [c.id, c.titulo, c.respondendo]).sort(), [['a', 'Nome novo', true], ['c', 'Conversa c', false], ['n', 'Conversa n', false]]);
  e.carregar();
  await ultima('listar').responder(ok([conversa('a')]));
  assert.deepEqual(e.historico().conversas.map((c) => [c.id, c.titulo]), [['a', 'Conversa a']], 'a lista mais nova vale');
});

test('histórico que não carrega: diz que falhou, e carregar de novo resolve', async () => {
  const { e, ultima } = montar();
  assert.equal(e.historico().situacao, 'carregando');
  e.carregar();
  await ultima('listar').quebrar();
  assert.equal(e.historico().situacao, 'falhou');
  e.carregar();
  await ultima('listar').responder(ok([]));
  assert.equal(e.historico().situacao, 'pronto');
});

test('busca: vale a última, fora de ordem também; limpar volta à lista inteira na hora', async () => {
  const { e, ultima, chamadas } = await comConversa();
  e.buscar('gi'); const primeira = ultima('listar');
  e.buscar('git'); const segunda = ultima('listar');
  assert.deepEqual(segunda.args, ['git']);
  await segunda.responder(ok([conversa('z')]));
  await primeira.responder(ok([conversa('a'), conversa('z')]));
  assert.deepEqual([e.historico().conversas.map((c) => c.id), e.historico().busca], [['z'], 'git']);
  const n = chamadas.length;
  e.buscar('  ');
  assert.deepEqual([e.historico().conversas.map((c) => c.id).sort(), e.historico().busca, chamadas.length], [['a', 'z'], '', n]);
});

test('busca em andamento: o termo é o do resultado na tela, e não há "nada encontrado" antes de procurar', async () => {
  const { e, ultima } = montar();
  const tela = (): unknown[] => { const h = e.historico(); return [h.busca, h.situacao, h.conversas.map((c) => c.id)]; };
  e.buscar('git');
  assert.deepEqual(tela(), ['', 'carregando', []]);
  const busca = ultima('listar');
  e.carregar();
  await ultima('listar').responder(ok([]));
  assert.deepEqual(tela(), ['', 'pronto', []], 'a lista chegou vazia, mas a busca ainda não');
  await busca.responder(ok([]));
  assert.deepEqual(tela(), ['git', 'pronto', []]);
  e.buscar('node');
  assert.deepEqual(tela(), ['git', 'pronto', []], 'continua o resultado de antes, com o termo dele');
  await ultima('listar').quebrar();
  assert.deepEqual(tela(), ['node', 'falhou', []], 'tentar de novo procura o que foi pedido por último');
  e.buscar('');
  assert.deepEqual(tela(), ['', 'pronto', []]);
});

test('busca derrubada por uma mais nova: a recusa não aparece, em qualquer ordem', async () => {
  const { e, ultima, falhas } = await comConversa();
  const derrubada = erro('Uma busca mais nova tomou o lugar desta.');
  e.buscar('g'); const primeira = ultima('listar');
  e.buscar('gi'); const segunda = ultima('listar');
  e.buscar('git');
  await primeira.responder(derrubada);
  assert.deepEqual([e.historico().situacao, e.historico().busca], ['pronto', '']);
  await ultima('listar').responder(ok([conversa('z')]));
  await segunda.responder(derrubada);
  assert.deepEqual([e.historico().situacao, e.historico().busca, e.historico().conversas.map((c) => c.id), falhas], ['pronto', 'git', ['z'], []]);
});

test('busca aberta acompanha nomes, apagadas e respostas novas', async () => {
  const { e, ultima, evento, vezes } = await comConversa();
  e.buscar('git');
  await ultima('listar').responder(ok([conversa('a'), conversa('z')]));
  evento({ tipo: 'apagada', conversaId: 'z' });
  assert.deepEqual(e.historico().conversas.map((c) => c.id), ['a']);
  const n = vezes('listar');
  evento(fim(msg('q', 'r', { texto: 'fala de git' })));
  await new Promise((r) => { setTimeout(r, 400); });
  assert.deepEqual([vezes('listar'), ultima('listar').args], [n + 1, ['git']]);
  await ultima('listar').quebrar();
  assert.deepEqual([e.historico().situacao, e.historico().conversas.map((c) => c.id)], ['pronto', ['a']], 'refazer que falha não apaga o resultado');
});

test('apagar a conversa aberta mostra uma nova; o que ainda chegar dela é ignorado', async () => {
  const { e, ultima, evento } = await comConversa();
  e.rascunhar('x'); e.enviar();
  const envioPendente = ultima('enviar');
  const p = e.apagar('a');
  await ultima('apagar').responder(ok(null));
  assert.equal(await p, null);
  assert.deepEqual([e.aberta().id, vista(e), e.historico().conversas.map((c) => c.id)], [null, [], ['z']]);
  await envioPendente.responder(ok(envio('a', 1, 'x')));
  evento({ tipo: 'conversa', conversa: conversa('a') });
  evento(texto('a', 'r1', 0, 'x'));
  evento(fim(msg('a', 'r1')));
  evento({ tipo: 'apagada', conversaId: 'a' });
  assert.deepEqual([e.aberta().id, vista(e), e.historico().conversas.map((c) => c.id)], [null, [], ['z']]);
});

test('apagar e renomear que falham devolvem o motivo e não mudam nada', async () => {
  const { e, ultima } = await comConversa();
  const p = e.apagar('a');
  await ultima('apagar').quebrar();
  assert.equal(await p, 'Não foi possível apagar a conversa.');
  const q = e.renomear('a', 'Outro');
  await ultima('renomear').responder(erro('Nome inválido.'));
  assert.deepEqual([await q, e.aberta().id, e.titulo()], ['Nome inválido.', 'a', 'Conversa a']);
  const r = e.renomear('a', 'Outro');
  await ultima('renomear').responder(ok(conversa('a', { titulo: 'Outro', respondendo: true })));
  assert.deepEqual([await r, e.titulo(), e.historico().conversas.find((c) => c.id === 'a')!.respondendo], [null, 'Outro', false]);
});

test('renomear pelo main durante a resposta muda só o nome', async () => {
  const { e, evento } = await comConversa('a', [msg('a', 'r', { estado: 'escrevendo', texto: 'meio' })]);
  evento({ tipo: 'conversa', conversa: conversa('a', { titulo: 'Novo', respondendo: true }) });
  assert.deepEqual([e.titulo(), vista(e)], ['Novo', ['claude:meio:escrevendo']]);
});

test('conversa que não abre: diz o motivo, não deixa enviar, e tentar de novo resolve', async () => {
  const { e, ultima, vezes } = montar();
  e.abrir('a'); e.rascunhar('x'); e.enviar();
  assert.deepEqual([e.aberta().mensagens, vezes('enviar')], [null, 0]);
  await ultima('abrir').responder(erro('Banco fechado.'));
  assert.deepEqual([e.aberta().erroAoAbrir, e.aberta().mensagens], ['Banco fechado.', null]);
  e.abrir('a');
  await ultima('abrir').responder(ok({ conversa: conversa('a'), mensagens: [] }));
  assert.deepEqual([e.aberta().erroAoAbrir, e.aberta().mensagens, e.aberta().rascunho], [null, [], 'x']);
});

test('clicar depressa em várias conversas: fica a última, e cada uma recebe as suas mensagens', async () => {
  const { e, chamadas } = montar();
  e.abrir('a'); e.abrir('b'); e.abrir('a'); e.abrir('b');
  const [a, b] = chamadas.filter((c) => c.nome === 'abrir');
  assert.equal(chamadas.filter((c) => c.nome === 'abrir').length, 2, 'uma leitura por conversa');
  await b!.responder(ok({ conversa: conversa('b'), mensagens: [msg('b', 'rb', { texto: 'b' })] }));
  await a!.responder(ok({ conversa: conversa('a'), mensagens: [msg('a', 'ra', { texto: 'a' })] }));
  assert.deepEqual([e.aberta().id, vista(e)], ['b', ['claude:b:completa']]);
});

test('reabrir uma conversa que parou de responder sem o evento final: lê do banco de novo', async () => {
  const { e, evento, vezes, ultima } = await comConversa('a', [msg('a', 'r', { estado: 'escrevendo', texto: 'meio' })]);
  evento({ tipo: 'conversa', conversa: conversa('a', { respondendo: false }) });
  e.nova();
  e.abrir('a');
  assert.equal(vezes('abrir'), 2);
  assert.deepEqual(vista(e), ['claude:meio:escrevendo'], 'sem piscar enquanto lê');
  await ultima('abrir').responder(ok({ conversa: conversa('a'), mensagens: [msg('a', 'r', { estado: 'parada', texto: 'meio' })] }));
  assert.deepEqual([vista(e), e.ocupada()], [['claude:meio:parada'], false]);
});

test('Claude ausente: o motivo aparece e nada é enviado; falha ao conferir não desliga o Chat', async () => {
  const { e, ultima, vezes } = montar();
  e.conferir();
  await ultima('disponivel').responder(ok({ disponivel: false, motivo: 'Não achei.' }));
  e.rascunhar('x'); e.enviar();
  assert.deepEqual([e.indisponivel(), vezes('enviar'), e.aberta().rascunho], ['Não achei.', 0, 'x']);
  e.conferir();
  await ultima('disponivel').quebrar();
  assert.equal(e.indisponivel(), 'Não achei.', 'fica o que se sabia');
  e.conferir();
  await ultima('disponivel').responder(ok({ disponivel: true, motivo: null }));
  assert.equal(e.indisponivel(), null);
  const outro = montar();
  outro.e.conferir();
  await outro.ultima('disponivel').quebrar();
  assert.equal(outro.e.indisponivel(), null);
  const conferindo = outro.e.conferir();
  await outro.ultima('disponivel').responder(ok({ disponivel: false, motivo: 'Atualize com o comando claude update e tente de novo.' }));
  await conferindo;
  assert.equal(outro.e.indisponivel(), 'Atualize com o comando claude update e tente de novo.', 'o motivo como veio');
});
