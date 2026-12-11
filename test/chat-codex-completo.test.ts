// O Chat inteiro (serviço, banco e processos de verdade) com o Codex simulado, direto e pelo codex.cmd, e a troca para o
// Claude simulado no meio da conversa.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { ServicoChat } from '../src/main/chat/servico.ts';
import { ERRO_COTA_CODEX, ERRO_LOGIN_CODEX, ERRO_REDE_CODEX, ERRO_VERSAO_ANTIGA_CODEX } from '../src/main/chat/erros-codex.ts';
import type { EnvioChat, EventoChat, IaChat, MensagemChat } from '../src/shared/chat.ts';
import type { Resp } from '../src/shared/api.ts';
import { JEITOS, ate, montarCena } from './apoio/chat.ts';
import type { Jeito } from './apoio/chat.ts';

function dados<T>(r: Resp<T>): T { assert.ok(r.ok, r.ok ? '' : r.erro); return r.dados; }

function montar(t: TestContext, jeito: Jeito, env: Record<string, string> = {}, extra = {}) {
  const cx = montarCena(t, jeito, env, 'codex');
  const cl = montarCena(t, jeito, env);
  const tempos = { ocioso: 60_000, parar: 400, gravar: 50, fechar: 400, silencio: 10_000, pesquisa: 10_000, semStream: 10_000, saida: 10_000, ...extra };
  const banco = new Banco(path.join(cx.base, 'teste.db'));
  const eventos: EventoChat[] = [];
  let escolhida: IaChat = 'codex';
  const pastaCodex = path.join(cx.base, 'dados', 'chat-codex');
  const s = new ServicoChat({
    historico: banco.chat, pasta: cx.pasta, pastaCodex, emitir: (e) => { eventos.push(e); }, env: cx.env, tempos,
    escolha: { ler: () => escolhida, gravar: (ia) => { escolhida = ia; } },
    // Cada simulado fala com o próprio teste: o Claude com o cano e a pasta da cena dele.
    acharClaude: () => cl.caminho, comando: (caminho, args, e) => cl.comando(caminho, args, { ...e, FALSO_PASTA: cl.env.FALSO_PASTA, FALSO_CANO: cl.env.FALSO_CANO }),
    codex: { achar: () => cx.caminho, comando: cx.comando },
  });
  cx.aoLimpar.push(() => s.encerrar(), () => banco.fechar());
  const final = async (e: EnvioChat): Promise<MensagemChat> => {
    const achar = () => eventos.findLast((x) => x.tipo === 'mensagem' && x.mensagem.id === e.resposta.id);
    await ate(() => achar() !== undefined, `fim de "${e.pergunta.texto.slice(0, 30)}"`);
    const x = achar()!;
    assert.ok(x.tipo === 'mensagem' && x.salva);
    return x.mensagem;
  };
  const enviar = async (id: string | null, texto: string) => dados(await s.enviar(id, texto));
  return { cx, cl, banco, eventos, s, final, enviar, pastaCodex, escolher: (ia: IaChat) => { escolhida = ia; } };
}

for (const jeito of JEITOS) {
  test(`codex ${jeito}: responde com o nome dele, pesquisa, e a conversa segue no Claude e volta`, async (t) => {
    const c = montar(t, jeito);
    const e = await c.enviar(null, 'olá "ação" 👩‍💻 %PATH%');
    const m = await c.final(e);
    assert.deepEqual([m.ia, m.texto, m.estado], ['codex', 'Codex disse: olá "ação" 👩‍💻 %PATH%', 'completa']);
    assert.ok(existsSync(c.pastaCodex), 'os bancos do Codex ficam na pasta do app');
    assert.deepEqual(readdirSync(c.cx.pasta), [], 'a pasta de trabalho continua vazia');
    await ate(() => c.cx.vivos() === 0, 'o processo da pergunta saiu', 3000);
    const p = await c.final(await c.enviar(e.conversa.id, 'PESQUISA tempo'));
    assert.equal(p.texto, 'Segundo a fonte, sol.');
    const termos = c.eventos.flatMap((x) => (x.tipo === 'atividade' && x.atividade?.tipo === 'pesquisando' ? [x.atividade.termo] : []));
    assert.deepEqual(termos, [null, 'previsao do tempo goiania', 'previsao do tempo goiania hospedada']);
    assert.equal(c.cx.abertos(), 2, 'um processo por pergunta');
    c.escolher('claude');
    const r = await c.final(await c.enviar(e.conversa.id, 'CONTEXTO'));
    assert.equal('ia' in r, false);
    const { blocos } = JSON.parse(r.texto) as { blocos: string[] };
    assert.match(blocos[0]!, /"autor":"codex","texto":"Segundo a fonte, sol\."/);
    c.escolher('codex');
    const v = await c.final(await c.enviar(e.conversa.id, 'CONTEXTO'));
    const volta = JSON.parse(v.texto.replace(/^Codex disse: /, '')) as { contexto: string; pergunta: string };
    assert.equal(volta.pergunta, 'CONTEXTO');
    assert.match(volta.contexto, /"autor":"claude","texto":"\{\\"blocos\\"/);
    await ate(() => c.cl.vivos() === 0, 'o do Claude, que não viu a última resposta, foi encerrado', 3000);
    assert.deepEqual(dados(c.s.abrir(e.conversa.id)).mensagens.map((x) => x.papel === 'pessoa' ? '-' : x.ia ?? 'claude'), ['-', 'codex', '-', 'codex', '-', 'claude', '-', 'codex']);
  });

  test(`codex ${jeito}: Parar mata a árvore e a resposta fica parada; erros e versão antiga em português`, async (t) => {
    const c = montar(t, jeito);
    const e = await c.enviar(null, 'NETO');
    await ate(() => c.cx.abertos() === 2, 'neto aberto');
    dados(c.s.parar(e.conversa.id));
    const m = await c.final(e);
    assert.deepEqual([m.ia, m.texto, m.estado], ['codex', '', 'parada']);
    await ate(() => c.cx.vivos() === 0, 'árvore encerrada', 3000);
    for (const [pergunta, aviso] of [['LOGIN', ERRO_LOGIN_CODEX], ['COTA', ERRO_COTA_CODEX]] as const) {
      const f = await c.final(await c.enviar(e.conversa.id, pergunta));
      assert.deepEqual([f.estado, f.erro], ['erro', aviso], pergunta);
    }
    const q = await c.final(await c.enviar(e.conversa.id, 'QUEDA'));
    assert.deepEqual([q.texto, q.estado], ['Refeita inteira.', 'completa']);
  });

  test(`codex ${jeito}: sem rede ele insiste; o Chat desiste no limite e encerra o processo`, async (t) => {
    const c = montar(t, jeito, {}, { silencio: 600 });
    const m = await c.final(await c.enviar(null, 'SEMREDE'));
    assert.deepEqual([m.estado, m.erro], ['erro', ERRO_REDE_CODEX]);
    await ate(() => c.cx.vivos() === 0, 'encerrado', 3000);
  });

  test(`codex ${jeito}: versão que recusa as opções`, async (t) => {
    const c = montar(t, jeito, { FALSO_SEM_OPCAO: '1' });
    const m = await c.final(await c.enviar(null, 'oi'));
    assert.deepEqual([m.estado, m.erro], ['erro', ERRO_VERSAO_ANTIGA_CODEX]);
  });
}
