// O Chat inteiro (serviço, banco e processo de verdade) com o Claude simulado, chamado direto e pelo claude.cmd.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { ServicoChat } from '../src/main/chat/servico.ts';
import { ERRO_DEMORA, ERRO_GENERICO, ERRO_LOGIN } from '../src/main/chat/erros.ts';
import type { EnvioChat, EventoChat, MensagemChat } from '../src/shared/chat.ts';
import type { Resp } from '../src/shared/api.ts';
import { JEITOS, ate, montarCena } from './apoio/chat.ts';
import type { Jeito } from './apoio/chat.ts';

function dados<T>(r: Resp<T>): T { assert.ok(r.ok, r.ok ? '' : r.erro); return r.dados; }

function montar(t: TestContext, jeito: Jeito, extra = {}) {
  const c = montarCena(t, jeito);
  const tempos = { ocioso: 60_000, parar: 400, gravar: 50, fechar: 400, silencio: 10_000, pesquisa: 10_000, semStream: 10_000, saida: 10_000, ...extra };
  const banco = new Banco(path.join(c.base, 'teste.db'));
  const eventos: EventoChat[] = [];
  const abrir = () => new ServicoChat({ historico: banco.chat, pasta: c.pasta, emitir: (e) => { eventos.push(e); }, env: c.env, acharClaude: () => c.caminho, comando: c.comando, tempos });
  const s = abrir();
  c.aoLimpar.push(() => s.encerrar(), () => banco.fechar());
  const final = async (e: EnvioChat): Promise<MensagemChat> => {
    const achar = () => eventos.findLast((x) => x.tipo === 'mensagem' && x.mensagem.id === e.resposta.id);
    await ate(() => achar() !== undefined, `fim de "${e.pergunta.texto.slice(0, 30)}"`);
    const x = achar()!;
    assert.ok(x.tipo === 'mensagem' && x.salva);
    return x.mensagem;
  };
  const enviar = async (id: string | null, texto: string) => dados(await s.enviar(id, texto));
  const escrito = (e: EnvioChat) => ate(() => eventos.some((x) => x.tipo === 'texto' && x.mensagemId === e.resposta.id), 'texto chegando');
  /** O texto como a tela o monta, só com os pedaços. */
  const pedacos = (id: string) => eventos.reduce((s2, x) => (x.tipo === 'texto' && x.mensagemId === id ? s2.slice(0, x.inicio) + x.texto : s2), '');
  return { ...c, banco, eventos, s, abrir, final, enviar, escrito, pedacos };
}

for (const jeito of JEITOS) {
  test(`${jeito}: conversa, fecha o app, reabre e segue de onde parou`, async (t) => {
    const c = montar(t, jeito);
    const e = await c.enviar(null, 'olá "ação" 👩‍💻');
    const m = await c.final(e);
    assert.deepEqual([m.texto, m.estado], ['Você disse: olá "ação" 👩‍💻.', 'completa']);
    assert.equal(c.pedacos(m.id), m.texto);
    const p = await c.final(await c.enviar(e.conversa.id, 'PESQUISA preço do café'));
    assert.equal(p.texto, 'Achei: preço do café');
    assert.ok(c.eventos.some((x) => x.tipo === 'atividade' && x.atividade?.tipo === 'pesquisando' && x.atividade.termo === 'preço do café'));
    assert.equal(c.abertos(), 1, 'mesmo processo');
    await c.s.encerrar();
    await ate(() => c.vivos() === 0, 'nenhum vivo', 1000);
    const s = c.abrir();
    c.aoLimpar.unshift(() => s.encerrar());
    const r = await c.final(dados(await s.enviar(e.conversa.id, 'CONTEXTO')));
    const { blocos } = JSON.parse(r.texto) as { blocos: string[] };
    assert.equal(blocos.length, 2);
    assert.match(blocos[0]!, /Achei: preço do café/);
    assert.equal(blocos[1], 'CONTEXTO');
    assert.equal(dados(s.abrir(e.conversa.id)).mensagens.length, 6);
  });

  test(`${jeito}: parar atendido e parar ignorado`, async (t) => {
    const c = montar(t, jeito);
    const e = await c.enviar(null, 'LENTO');
    await c.escrito(e);
    c.s.parar(e.conversa.id);
    const m = await c.final(e);
    assert.equal(m.estado, 'parada');
    assert.ok(m.texto.startsWith('p0 ') && !m.texto.includes('p199'));
    assert.equal((await c.final(await c.enviar(e.conversa.id, 'segue'))).texto, 'Você disse: segue.');
    assert.equal(c.abertos(), 1);
    const f = await c.enviar(null, 'SURDO');
    await c.escrito(f);
    c.s.parar(f.conversa.id);
    assert.equal((await c.final(f)).estado, 'parada');
    await ate(() => c.vivos() === 1, 'processo surdo morto', 3000);
    assert.equal((await c.final(await c.enviar(f.conversa.id, 'e agora?'))).texto, 'Você disse: e agora?.');
  });

  test(`${jeito}: erros viram explicação e tentar de novo funciona`, async (t) => {
    const c = montar(t, jeito);
    const casos: [string, string, string][] = [['SEMLOGIN', '', ERRO_LOGIN], ['LIMITE', '', "You've hit your session limit · resets 3:45pm"],
      ['ERRO', 'começo', ERRO_GENERICO], ['CAI', 'metade da resposta', ERRO_GENERICO], ['CAIJA', '', ERRO_GENERICO]];
    for (const [modo, texto, erro] of casos) {
      const e = await c.enviar(null, modo);
      const m = await c.final(e);
      assert.deepEqual([m.texto, m.estado, m.erro], [texto, 'erro', erro], modo);
      c.eventos.length = 0;
      const n = dados(await c.s.tentarDeNovo(e.conversa.id));
      assert.equal((await c.final(n)).erro, erro, `${modo} de novo`);
      assert.equal(dados(c.s.abrir(e.conversa.id)).mensagens.length, 2, 'a pergunta não se repete');
    }
    const e = await c.enviar(null, 'oi');
    await c.final(e);
    const antes = c.abertos();
    assert.equal((await c.final(await c.enviar(e.conversa.id, 'CAIJA'))).erro, ERRO_GENERICO);
    assert.equal(c.abertos(), antes + 1, 'saiu ao receber a pergunta: ela foi uma vez para um processo novo');
    assert.equal((await c.final(await c.enviar(null, 'LIXO'))).texto, 'ação 👩‍💻 ok');
    assert.equal((await c.final(await c.enviar(null, 'SEMLINHA'))).texto, 'fim sem linha');
    await ate(() => c.vivos() <= 1, 'só o processo do LIXO pode ficar', 3000);
  });

  test(`${jeito}: no máximo 3 vivos, e inatividade encerra também quem não sai sozinho`, async (t) => {
    const c = montar(t, jeito, { ocioso: 700, fechar: 300 });
    let maximo = 0;
    const relogio = setInterval(() => { maximo = Math.max(maximo, c.vivos()); }, 15);
    c.aoLimpar.push(() => clearInterval(relogio));
    for (const q of ['TEIMOSO a', 'b', 'c', 'd', 'e']) await c.final(await c.enviar(null, q));
    assert.ok(maximo <= 3 && maximo > 0, String(maximo));
    assert.equal(c.abertos(), 5);
    await ate(() => c.vivos() === 0, 'todos encerrados por inatividade', 6000);
  });

  test(`${jeito}: sair do app com 3 respostas em andamento não deixa órfão e guarda o que veio`, async (t) => {
    const c = montar(t, jeito);
    const es = [await c.enviar(null, 'LENTO'), await c.enviar(null, 'SURDO'), await c.enviar(null, 'NETO')];
    for (const e of es) await c.escrito(e);
    assert.equal((await c.s.enviar(null, 'quarta')).ok, false);
    await ate(() => c.abertos() === 4, 'neto aberto');
    const t0 = Date.now();
    await c.s.encerrar();
    assert.ok(Date.now() - t0 < 4000);
    await ate(() => c.vivos() === 0, 'nenhum órfão', 1000);
    for (const e of es) {
      const m = c.banco.chat.mensagens(e.conversa.id)[1]!;
      assert.equal(m.estado, 'parada');
      assert.ok(m.texto.length > 0);
    }
  });

  test(`${jeito}: servidor que se cala vira explicação; sobrecarga e queda são refeitas`, async (t) => {
    const c = montar(t, jeito, { silencio: 900 });
    const e = await c.enviar(null, 'MUDO');
    const m = await c.final(e);
    assert.deepEqual([m.texto, m.estado, m.erro], ['até aqui', 'erro', ERRO_DEMORA]);
    await ate(() => c.vivos() === 0, 'processo encerrado', 3000);
    const s = await c.final(await c.enviar(e.conversa.id, 'SOBRECARGA'));
    assert.deepEqual([s.texto, s.estado], ['Resposta inteira.', 'completa'], 'levou mais que o dobro do limite comum');
    assert.equal(c.pedacos(s.id), s.texto);
    const q = await c.final(await c.enviar(e.conversa.id, 'QUEDA'));
    assert.deepEqual([q.texto, q.estado], ['Versão nova.', 'completa']);
    assert.equal(c.pedacos(q.id), q.texto, 'cortando em `inicio`, a tela não mistura as duas tentativas');
  });

  test(`${jeito}: apagar no meio da resposta encerra o processo e não deixa texto`, async (t) => {
    const c = montar(t, jeito);
    const e = await c.enviar(null, 'LENTO segredo');
    await c.escrito(e);
    dados(c.s.apagar(e.conversa.id));
    await ate(() => c.vivos() === 0, 'encerrado', 3000);
    assert.equal(c.eventos.at(-1)!.tipo, 'apagada');
    assert.deepEqual(dados(await c.s.listar('')), []);
  });
}
