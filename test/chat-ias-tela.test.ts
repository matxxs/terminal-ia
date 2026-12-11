// A tela do Chat com duas IAs, sem DOM: quem responde, o nome em cada resposta, a atividade do Codex e a troca de IA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarEstadoChat } from '../src/renderer/telas/chat-estado.ts';
import { anuncioDoFim, textoDaAtividade, textoDaParada } from '../src/renderer/telas/chat-logica.ts';
import type { Resp } from '../src/shared/api.ts';
import type { ApiChat, ApiIasChat, ConversaChat, EnvioChat, EventoChat, IasChat, MensagemChat } from '../src/shared/chat.ts';

test('atividade e anúncio com o nome de quem responde; o Codex "escrevendo" enquanto pensa', () => {
  assert.equal(textoDaAtividade({ tipo: 'pensando' }), 'Pensando…');
  assert.equal(textoDaAtividade({ tipo: 'pensando' }, 'claude'), 'Pensando…');
  assert.equal(textoDaAtividade({ tipo: 'pensando' }, 'codex'), 'Codex está escrevendo…');
  assert.equal(textoDaAtividade({ tipo: 'pesquisando', termo: 'tempo hoje' }, 'codex'), 'Pesquisando: tempo hoje');
  assert.equal(anuncioDoFim({ estado: 'completa', erro: null }, 'Use git.'), 'Claude respondeu: Use git.');
  assert.equal(anuncioDoFim({ estado: 'completa', erro: null, ia: 'codex' }, 'Use git.'), 'Codex respondeu: Use git.');
  assert.equal(anuncioDoFim({ estado: 'parada', erro: null }, ''), 'Resposta interrompida.');
  assert.equal(anuncioDoFim({ estado: 'parada', erro: null, ia: 'codex' }, ''), `Resposta interrompida. ${textoDaParada('codex')}`);
  assert.equal(textoDaParada('claude'), null);
  assert.match(textoDaParada('codex')!, /Codex .*no fim.*perdeu/);
});

// ---- estado

const conversa = (id: string, p: Partial<ConversaChat> = {}): ConversaChat => ({ id, titulo: `Conversa ${id}`, criadaEm: 1, atualizadaEm: 1, respondendo: false, ...p });
const msg = (conversaId: string, id: string, p: Partial<MensagemChat> = {}): MensagemChat =>
  ({ id, conversaId, papel: 'claude', texto: '', estado: 'completa', erro: null, criadaEm: 1, ...p });
const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const passo = async (): Promise<void> => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const ias = (escolhida: 'claude' | 'codex', codex: 'pronta' | 'ausente' = 'pronta', claude: 'pronta' | 'ausente' = 'pronta'): IasChat => ({
  escolhida, opcoes: [{ ia: 'claude', situacao: claude, motivo: claude === 'pronta' ? null : 'sem Claude' }, { ia: 'codex', situacao: codex, motivo: codex === 'pronta' ? null : 'sem Codex' }],
});

/** Main de mentira que responde na hora o que o teste deixou pronto. */
function montar(inicial: IasChat, disponivel: { disponivel: boolean; motivo: string | null } = { disponivel: true, motivo: null }) {
  const r = { ias: inicial, disponivel, enviar: null as EnvioChat | null, tentar: null as EnvioChat | null, escolher: null as Resp<IasChat> | null };
  const chamadas: string[] = [];
  let ouvinte: (e: EventoChat) => void = () => {};
  const api = {
    disponivel: async () => { chamadas.push('disponivel'); return ok(r.disponivel); },
    listar: async () => ok([]),
    abrir: async (id: string) => ok({ conversa: conversa(id), mensagens: [msg(id, 'p0', { papel: 'pessoa', texto: 'oi' }), msg(id, 'r0', { texto: 'olá', estado: 'erro', erro: 'x', ia: 'codex' })] }),
    enviar: async () => ok(r.enviar!),
    tentarDeNovo: async () => ok(r.tentar!),
    parar: async () => ok(null), renomear: async () => ok(conversa('a')), apagar: async () => ok(null), abrirLink: async () => ok(null),
    aoEvento: (cb: (e: EventoChat) => void) => { ouvinte = cb; return () => {}; },
  } as unknown as ApiChat;
  const apiIas: ApiIasChat = {
    ler: async () => { chamadas.push('ler'); return ok(r.ias); },
    escolher: async (ia) => { chamadas.push(`escolher ${ia}`); return r.escolher ?? ok({ ...r.ias, escolhida: ia }); },
  };
  const e = criarEstadoChat(api, () => {}, apiIas);
  return { e, r, chamadas, evento: (ev: EventoChat) => ouvinte(ev) };
}

test('quem responde vem do main; a resposta que espera já mostra o nome da escolhida, e a do main confirma', async () => {
  const { e, r, evento } = montar(ias('codex'));
  assert.equal(e.responde(), 'claude', 'antes de conferir, o padrão');
  await e.conferir();
  assert.equal(e.responde(), 'codex');
  r.enviar = { conversa: conversa('a', { respondendo: true }), pergunta: msg('a', 'p1', { papel: 'pessoa', texto: 'oi' }), resposta: msg('a', 'r1', { estado: 'escrevendo', ia: 'codex' }) };
  e.rascunhar('oi');
  e.enviar();
  assert.deepEqual(e.aberta().mensagens!.map((m) => [m.papel, m.ia]), [['pessoa', 'claude'], ['claude', 'codex']], 'antes da resposta do main');
  await passo();
  evento({ tipo: 'mensagem', mensagem: msg('a', 'r1', { texto: 'Olá!', ia: 'codex' }), salva: true });
  assert.deepEqual(e.aberta().mensagens!.map((m) => [m.ia, m.texto, m.estado]), [['claude', 'oi', 'completa'], ['codex', 'Olá!', 'completa']]);
});

test('respostas antigas são do Claude; "Tentar de novo" espera com o nome da escolhida agora', async () => {
  const { e, r } = montar(ias('claude'));
  await e.conferir();
  e.abrir('a');
  await passo();
  assert.deepEqual(e.aberta().mensagens!.map((m) => m.ia), ['claude', 'codex']);
  r.tentar = { conversa: conversa('a', { respondendo: true }), pergunta: msg('a', 'p0', { papel: 'pessoa', texto: 'oi' }), resposta: msg('a', 'r0', { estado: 'escrevendo' }) };
  e.tentarDeNovo();
  assert.deepEqual([e.aberta().mensagens![1]!.ia, e.aberta().mensagens![1]!.estado], ['claude', 'escrevendo'], 'antes da resposta do main');
  await passo();
  assert.equal(e.aberta().mensagens![1]!.ia, 'claude');
});

test('a escolhida sumiu: o Chat diz o motivo e oferece a outra; trocar libera o Chat', async () => {
  const { e, r, chamadas } = montar(ias('codex', 'ausente'), { disponivel: false, motivo: 'O Chat usa o Codex, que não foi encontrado neste computador.' });
  await e.conferir();
  assert.equal(e.indisponivel(), 'O Chat usa o Codex, que não foi encontrado neste computador.');
  assert.equal(e.alternativa(), 'claude');
  r.ias = ias('claude', 'ausente');
  r.disponivel = { disponivel: true, motivo: null };
  assert.equal(await e.escolher('claude'), null);
  assert.deepEqual([e.responde(), e.indisponivel(), e.alternativa()], ['claude', null, null]);
  assert.deepEqual(chamadas.slice(-3), ['escolher claude', 'ler', 'disponivel']);
  r.escolher = { ok: false, erro: 'O Chat usa o Codex, que não foi encontrado neste computador.' };
  assert.equal(await e.escolher('codex'), 'O Chat usa o Codex, que não foi encontrado neste computador.');
  assert.equal(e.responde(), 'claude');
});

test('sem a outra pronta, nada a oferecer', async () => {
  const { e } = montar(ias('codex', 'ausente', 'ausente'), { disponivel: false, motivo: 'sem Codex' });
  await e.conferir();
  assert.equal(e.alternativa(), null);
});

test('sem a API das IAs (janelas antigas, testes de antes), tudo é do Claude', async () => {
  const api = { disponivel: async () => ok({ disponivel: true, motivo: null }), aoEvento: () => () => {} } as unknown as ApiChat;
  const e = criarEstadoChat(api, () => {});
  await e.conferir();
  assert.deepEqual([e.responde(), e.alternativa(), await e.escolher('codex')], ['claude', null, 'Não foi possível trocar a IA do Chat.']);
});
