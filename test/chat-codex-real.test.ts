// Linhas que o Codex 0.175.0 imprimiu de verdade (`codex exec --json`, com as opções do Chat) contra uma API falsa neste
// computador, sem conta. Só ids e o endereço foram trocados. Em apoio/codex-real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { LeitorLinhas } from '../src/main/chat/linhas.ts';
import { interpretarLinhaCodex } from '../src/main/chat/protocolo-codex.ts';
import { MontadorCodex } from '../src/main/chat/montador-codex.ts';
import {
  ERRO_COTA_CODEX, ERRO_DEMORA_CODEX, ERRO_LIMITE_CODEX, ERRO_LOGIN_CODEX, ERRO_OCUPADO_CODEX, ERRO_REDE_CODEX, ERRO_VERSAO_ANTIGA_CODEX,
  erroDaSaidaCodex, explicarErroCodex,
} from '../src/main/chat/erros-codex.ts';
import { ERRO_GENERICO } from '../src/main/chat/erros.ts';

const PASTA = new URL('./apoio/codex-real/', import.meta.url);

/** A resposta do arquivo, com o texto que a tela monta só com os eventos e os passos de atividade. */
function ler(nome: string) {
  const m = new MontadorCodex();
  /** `curtos`: depois de cada tentativa ("Reconnecting"), se vale o limite curto (o de quem está sem conexão). */
  const r = { m, tela: '', passos: [] as string[], sinais: [] as boolean[], curtos: [] as boolean[] };
  const leitor = new LeitorLinhas((linha) => {
    for (const i of interpretarLinhaCodex(linha)) {
      const antes = m.ultimoSinal;
      m.ultimoSinal = -1;
      for (const x of m.receber(i)) {
        if (x.tipo === 'texto') {
          assert.ok(x.inicio <= r.tela.length, 'sem buraco');
          r.tela = r.tela.slice(0, x.inicio) + x.texto;
          r.passos.push(x.texto === '' && x.inicio === 0 ? 'apagou' : 'texto');
        } else r.passos.push(x.atividade === null ? 'nada' : x.atividade.tipo === 'pesquisando' ? `pesquisando ${x.atividade.termo ?? ''}`.trim() : x.atividade.tipo);
      }
      r.sinais.push(m.ultimoSinal !== -1);
      if (m.ultimoSinal === -1) m.ultimoSinal = antes;
      if (i.tipo === 'reconexao') r.curtos.push(!m.semStream);
    }
  });
  const bruto = readFileSync(new URL(`${nome}.jsonl`, PASTA));
  for (let i = 0; i < bruto.length; i += 97) leitor.receber(bruto.subarray(i, i + 97));
  leitor.terminar();
  assert.equal(r.tela, m.texto, 'os eventos dão o texto final');
  return r;
}

test('real: a resposta chega inteira, depois do raciocínio; "Codex está escrevendo" volta até o fim', () => {
  const r = ler('pensar');
  assert.deepEqual([r.m.texto, r.m.fim?.ok], ['Primeiro pedaço. Segundo.', true]);
  assert.deepEqual(r.passos, ['texto', 'pensando']);
  for (const nome of ['prova', 'prova2', 'gravado', 'sqlitehome', 'subagente']) assert.equal(ler(nome).m.fim?.ok, true, nome);
  assert.equal(ler('prova').m.texto, 'Resposta falsa em pedaços.', 'o aviso do modo de código não aparece');
});

test('real: pesquisa no modo de código (termo só no fim) e hospedada (termo no começo)', () => {
  const r = ler('pesquisa');
  assert.equal(r.m.texto, 'Segundo a fonte, sol.');
  assert.deepEqual(r.passos, ['pesquisando', 'pesquisando previsao do tempo goiania', 'pesquisando previsao do tempo goiania hospedada', 'texto', 'pensando']);
});

test('real: ferramenta oferecida e recusada não aparece', () => {
  const r = ler('ferramentas');
  assert.deepEqual([r.m.texto, r.m.fim?.ok], ['Não consegui usar ferramentas.', true]);
});

test('real: queda no meio: a mensagem da tentativa que caiu sai, e fica a refeita', () => {
  const r = ler('erro-queda');
  assert.deepEqual([r.m.texto, r.m.fim?.ok], ['Refeita inteira.', true]);
  assert.deepEqual(r.passos, ['texto', 'pensando', 'apagou', 'pensando', 'texto', 'pensando']);
  const f = ler('erro-falhou');
  assert.equal(f.m.texto, 'Começo ', 'só a da última tentativa, sem repetir');
  assert.equal(f.m.fim?.ok, false);
  assert.equal(explicarErroCodex(f.m.fim!), ERRO_OCUPADO_CODEX);
});

test('real: Parar: o processo morre sem fim e sem texto', () => {
  const r = ler('parar');
  assert.deepEqual([r.m.texto, r.m.fim], ['', null]);
});

test('real: erros conhecidos viram português; sem rede, só o limite do Chat termina', () => {
  const fim = (nome: string) => ler(nome).m.fim!;
  assert.equal(explicarErroCodex(fim('erro-401')), ERRO_LOGIN_CODEX);
  assert.equal(explicarErroCodex(fim('erro-500')), ERRO_OCUPADO_CODEX);
  assert.equal(explicarErroCodex(fim('erro-cota')), ERRO_COTA_CODEX);
  assert.equal(explicarErroCodex(fim('erro-limite-plano')), `${ERRO_LIMITE_CODEX} Tente de novo às 18:37.`);
  for (const nome of ['erro-rede', 'erro-rede-limitado']) {
    const r = ler(nome);
    assert.equal(r.m.fim, null, nome);
    assert.equal(r.m.semStream, false, 'tentando de novo: vale o limite curto');
    assert.equal(explicarErroCodex(r.m.desistir()), ERRO_REDE_CODEX, nome);
  }
});

test('sinal de vida: o que avança conta; das tentativas sem conexão, só a primeira (começa o prazo delas); a troca para HTTPS recomeça; erro e outro aviso não', () => {
  // erro-rede: início, turno, 4 tentativas do WebSocket, "Falling back… HTTPS" (recomeça), 2 tentativas pelo HTTPS (a 1ª começa o prazo curto).
  assert.deepEqual(ler('erro-rede').sinais, [true, true, true, false, false, false, true, true, false]);
  assert.deepEqual(ler('pesquisa').sinais, [true, true, true, true, true, true, true, true, false]);
});

test('limite curto só sem conexão, contado da primeira tentativa sem conexão; volta ao do pedido inteiro quando ele avança', () => {
  const m = new MontadorCodex();
  m.ultimoSinal = 1;
  assert.equal(m.semStream, true, 'calado enquanto escreve: o limite do pedido inteiro');
  // Queda no meio e WebSocket recusado (antes de ele cair para HTTPS): ele refaz o pedido, e a resposta refeita vem
  // calada como a primeira. Nem sinal de vida nem limite curto: o prazo do pedido inteiro segue do último sinal.
  m.receber({ tipo: 'reconexao', motivo: 'stream disconnected before completion: Transport error: network error: error decoding response body', semConexao: false });
  m.receber({ tipo: 'reconexao', motivo: 'unexpected status 404 Not Found: Unknown error, url: ws://SERVIDOR/v1/responses', semConexao: false });
  assert.deepEqual([m.semStream, m.ultimoSinal], [true, 1]);
  m.receber({ tipo: 'reconexao', motivo: 'Connection failed: error sending request', semConexao: true });
  const comeco = m.ultimoSinal;
  assert.ok(comeco > 1 && !m.semStream, 'sem conexão: limite curto, contado daqui');
  m.ultimoSinal = 5;
  m.receber({ tipo: 'reconexao', motivo: '', semConexao: true });
  assert.equal(m.ultimoSinal, 5, 'as outras tentativas não renovam o prazo');
  m.receber({ tipo: 'raciocinio' });
  assert.ok(m.ultimoSinal > 5 && m.semStream);
  assert.equal(explicarErroCodex(m.desistir()), ERRO_REDE_CODEX);
});

test('real: só as tentativas sem conexão ganham o limite curto; erro do servidor, login e queda no meio não', () => {
  for (const nome of ['erro-rede', 'erro-rede-limitado']) {
    const r = ler(nome);
    assert.ok(r.curtos.length >= 5 && r.curtos.every(Boolean), `${nome}: ${JSON.stringify(r.curtos)}`);
  }
  for (const nome of ['erro-401', 'erro-500', 'erro-falhou', 'erro-queda']) {
    const r = ler(nome);
    assert.ok(r.curtos.length >= 1 && !r.curtos.some(Boolean), `${nome}: ${JSON.stringify(r.curtos)}`);
  }
  const sem = (mensagem: string) => interpretarLinhaCodex(JSON.stringify({ type: 'error', message: mensagem }));
  assert.deepEqual(sem('Reconnecting... waiting for network'), [{ tipo: 'reconexao', motivo: '', semConexao: true }]);
  assert.deepEqual(sem('Reconnecting... 3/5 (stream disconnected before completion: recusou ativamente. (os error 10061))'),
    [{ tipo: 'reconexao', motivo: 'stream disconnected before completion: recusou ativamente. (os error 10061)', semConexao: true }]);
  assert.deepEqual(sem('Reconnecting... 2/5 (unexpected status 404 Not Found: Unknown error, url: ws://SERVIDOR/v1/responses)'),
    [{ tipo: 'reconexao', motivo: 'unexpected status 404 Not Found: Unknown error, url: ws://SERVIDOR/v1/responses', semConexao: false }]);
  // O aviso de troca para HTTPS vem como item de erro; outros avisos do mesmo jeito não recomeçam nada.
  const aviso = (message: string) => interpretarLinhaCodex(JSON.stringify({ type: 'item.completed', item: { id: 'item_0', type: 'error', message } }));
  assert.deepEqual(aviso('Falling back from WebSockets to HTTPS transport. stream disconnected before completion: cancelada (os error 10054)'), [{ tipo: 'nota', transporte: true }]);
  assert.deepEqual(aviso('Outro aviso do Codex.'), [{ tipo: 'nota', transporte: false }]);
});

test('troca para HTTPS depois de tentativas sem conexão: o prazo do pedido inteiro recomeça; sem tentativas antes, nada muda', () => {
  const m = new MontadorCodex();
  m.ultimoSinal = 1;
  m.receber({ tipo: 'reconexao', motivo: 'stream disconnected before completion: cancelada (os error 10054)', semConexao: true });
  assert.equal(m.semStream, false);
  m.ultimoSinal = 5;
  m.receber({ tipo: 'nota', transporte: true });
  assert.ok(m.semStream && m.ultimoSinal > 5, 'pelo HTTPS, a resposta vem calada: vale o prazo do pedido inteiro, daqui');
  const n = new MontadorCodex();
  n.ultimoSinal = 1;
  n.receber({ tipo: 'nota', transporte: true });
  n.receber({ tipo: 'nota', transporte: false });
  assert.deepEqual([n.semStream, n.ultimoSinal], [true, 1], 'sem tentativa sem conexão antes, a troca não é sinal de vida');
});

test('textos de erro: limite com e sem hora, outros como mensagem do Codex, demora sem motivo', () => {
  const de = (mensagem: string | null, demorou = false) =>
    explicarErroCodex({ ok: false, categoria: null, mensagem, status: null, renovaEm: null, recusada: false, demorou });
  assert.equal(de("You've hit your usage limit. Try again at 12:05 AM."), `${ERRO_LIMITE_CODEX} Tente de novo às 00:05.`);
  assert.equal(de('You’ve hit your usage limit. Try again in 3 days.'), ERRO_LIMITE_CODEX);
  assert.equal(de('Model gpt-x is not supported\nwhen using ChatGPT.'), 'Mensagem do Codex: Model gpt-x is not supported when using ChatGPT.');
  assert.equal(de('x'.repeat(2000)).length, 'Mensagem do Codex: '.length + 350);
  assert.equal(de(null, true), ERRO_DEMORA_CODEX);
  assert.equal(de(null), ERRO_GENERICO);
  assert.equal(erroDaSaidaCodex(true, null), ERRO_VERSAO_ANTIGA_CODEX);
  assert.equal(erroDaSaidaCodex(false, 'Error: Not logged in. Run codex login.'), ERRO_LOGIN_CODEX);
  assert.equal(erroDaSaidaCodex(false, 'Error: C:\\Users\\x\\.codex\\config.toml'), ERRO_GENERICO, 'o stderr nunca aparece');
});

test('linhas estranhas: JSON quebrado, tipos novos e campos de outro tipo são ignorados', () => {
  for (const l of ['', 'não é json', '[]', 'null', '{"type":"item.completed"}', '{"type":"novo.evento"}', '{"type":"error","message":5}']) {
    assert.ok(interpretarLinhaCodex(l).every((i) => i.tipo === 'erro' || i.tipo === 'nota'), l);
  }
  assert.deepEqual(interpretarLinhaCodex('{"type":"item.completed","item":{"type":"agent_message","text":7}}'), [{ tipo: 'mensagem', texto: '' }]);
  assert.deepEqual(interpretarLinhaCodex('{"type":"turn.failed"}'), [{ tipo: 'fim', ok: false, mensagem: null }]);
  assert.deepEqual(interpretarLinhaCodex('{"type":"error","message":"Reconnecting... 2/5"}'), [{ tipo: 'reconexao', motivo: '', semConexao: false }]);
  const m = new MontadorCodex();
  m.receber({ tipo: 'mensagem', texto: '   ' });
  m.receber({ tipo: 'fim', ok: true, mensagem: null });
  assert.equal(m.fim?.ok, false, 'turno sem texto não é resposta');
});

test('as linhas reais guardadas não têm caminho, conta, chave nem endereço deste computador', () => {
  const arquivos = readdirSync(PASTA);
  assert.equal(arquivos.length, 17);
  for (const f of arquivos) assert.doesNotMatch(readFileSync(new URL(f, PASTA), 'utf8'), /[a-z]:\\|users|appdata|sk-(?!FALSA)|127\.0\.0\.1|[0-9a-f]{8}-[0-9a-f]{4}-/i, f);
});
