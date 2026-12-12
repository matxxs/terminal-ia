// Banco na versão 4: a IA de cada resposta. As antigas são do Claude, e o código da versão 3 continua abrindo o arquivo.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Banco, VERSAO_SCHEMA } from '../src/main/db.ts';
import { SCHEMA_CHAT } from '../src/main/chat/historico.ts';
import { montarContexto } from '../src/main/chat/contexto.ts';
import type { MensagemChat } from '../src/shared/chat.ts';
import { iaDaMensagem } from '../src/shared/chat.ts';

function arquivoTemp(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'tia-chat-ias-db-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return join(dir, 'teste.db');
}
const versaoDe = (db: DatabaseSync): number => Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
const msg = (id: string, papel: 'pessoa' | 'claude', texto: string, resto: Partial<MensagemChat> = {}): MensagemChat =>
  ({ id, conversaId: 'a', papel, texto, estado: 'completa', erro: null, criadaEm: 1, ...resto });

/** O banco como o app da versão 3 o deixava, com uma conversa. */
const V3 = `
  CREATE TABLE config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
  CREATE TABLE projetos(id INTEGER PRIMARY KEY AUTOINCREMENT, caminho TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, ultimo_uso INTEGER NOT NULL);
  CREATE TABLE terminais(id TEXT PRIMARY KEY, projeto_id INTEGER NOT NULL REFERENCES projetos(id) ON DELETE CASCADE, tipo TEXT NOT NULL, titulo TEXT NOT NULL, criado_em INTEGER NOT NULL, nome TEXT);
  CREATE TABLE eventos(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, terminal_id TEXT NOT NULL REFERENCES terminais(id) ON DELETE CASCADE, tipo TEXT NOT NULL, payload_json TEXT NOT NULL);
  ${SCHEMA_CHAT}
  INSERT INTO chat_conversas VALUES('a', 'Antiga', 1, 2);
  INSERT INTO chat_mensagens(id, conversa_id, papel, texto, estado, erro, criada_em) VALUES('p1', 'a', 'pessoa', 'oi', 'completa', NULL, 1);
  INSERT INTO chat_mensagens(id, conversa_id, papel, texto, estado, erro, criada_em) VALUES('r1', 'a', 'claude', 'olá', 'completa', NULL, 2);
  PRAGMA user_version = 3;`;

/**
 * O que o código da versão 3 (9516179: src/main/db.ts e src/main/chat/historico.ts) faz no banco, palavra por palavra: abrir
 * (nada a migrar quando a versão do arquivo é igual ou maior que a dele), gravar e ler o Chat.
 */
const DA_VERSAO_3 = {
  migra: (versaoDoArquivo: number) => !(versaoDoArquivo >= 3),
  inserir: 'INSERT INTO chat_mensagens(id, conversa_id, papel, texto, estado, erro, criada_em) VALUES(?, ?, ?, ?, ?, ?, ?)',
  gravar: 'UPDATE chat_mensagens SET texto = ?, estado = ?, erro = ?, criada_em = ? WHERE id = ?',
  ler: `SELECT id, conversa_id AS conversaId, papel, texto, estado, erro, criada_em AS criadaEm
        FROM chat_mensagens WHERE conversa_id = ? ORDER BY ordem`,
  parar: "UPDATE chat_mensagens SET estado = 'parada' WHERE estado = 'escrevendo'",
};

test('banco da versão 3 vai para a 4: as respostas antigas são do Claude, e nada se perde', (t) => {
  const arq = arquivoTemp(t);
  const cru = new DatabaseSync(arq);
  cru.exec(V3);
  cru.close();
  const b = new Banco(arq);
  assert.ok(VERSAO_SCHEMA >= 4);
  assert.deepEqual(b.chat.mensagens('a'), [msg('p1', 'pessoa', 'oi'), msg('r1', 'claude', 'olá', { criadaEm: 2 })]);
  assert.equal(iaDaMensagem(b.chat.mensagens('a')[1]!), 'claude');
  b.fechar();
  const v = new DatabaseSync(arq);
  assert.equal(versaoDe(v), VERSAO_SCHEMA);
  assert.deepEqual((v.prepare('PRAGMA table_info(chat_mensagens)').all() as { name: string }[]).map((c) => c.name).at(-1), 'ia');
  v.close();
});

test('resposta do Codex guarda quem respondeu; a do Claude e a pergunta, não; refazer pela outra IA troca', () => {
  const b = new Banco(':memory:');
  b.chat.criar({ id: 'a', titulo: 'A', criadaEm: 1, atualizadaEm: 1 }, msg('p', 'pessoa', 'oi'), msg('r', 'claude', '', { estado: 'escrevendo', ia: 'codex' }));
  assert.deepEqual(b.chat.mensagens('a'), [msg('p', 'pessoa', 'oi'), msg('r', 'claude', '', { estado: 'escrevendo', ia: 'codex' })]);
  b.chat.gravarResposta(msg('r', 'claude', 'do Codex', { ia: 'codex' }));
  assert.deepEqual(b.chat.mensagens('a')[1], msg('r', 'claude', 'do Codex', { ia: 'codex' }));
  b.chat.refazer(msg('r', 'claude', '', { estado: 'escrevendo', criadaEm: 5 })); // tentar de novo, agora com o Claude
  assert.deepEqual(b.chat.mensagens('a')[1], msg('r', 'claude', '', { estado: 'escrevendo', criadaEm: 5 }));
  b.chat.acrescentar(msg('p2', 'pessoa', 'e agora?'), msg('r2', 'claude', 'Codex de novo', { ia: 'codex' }));
  assert.deepEqual(b.chat.mensagens('a').map((m) => [m.papel, iaDaMensagem(m), 'ia' in m]), [
    ['pessoa', 'claude', false], ['claude', 'claude', false], ['pessoa', 'claude', false], ['claude', 'codex', true],
  ]);
});

test('o código da versão 3 abre o banco da 4, grava e lê como antes; de volta à 4, o que ele gravou é do Claude', (t) => {
  const arq = arquivoTemp(t);
  const b = new Banco(arq);
  b.chat.criar({ id: 'a', titulo: 'A', criadaEm: 1, atualizadaEm: 1 }, msg('p', 'pessoa', 'oi'), msg('r', 'claude', 'pelo Codex', { ia: 'codex' }));
  b.fechar();

  const v3 = new DatabaseSync(arq);
  v3.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  assert.equal(DA_VERSAO_3.migra(versaoDe(v3)), false, 'a versão 3 não mexe no esquema de um banco mais novo');
  v3.prepare(DA_VERSAO_3.inserir).run('p3', 'a', 'pessoa', 'pergunta da versão 3', 'completa', null, 3);
  v3.prepare(DA_VERSAO_3.inserir).run('r3', 'a', 'claude', '', 'escrevendo', null, 3);
  v3.prepare(DA_VERSAO_3.gravar).run('resposta da versão 3', 'completa', null, 4, 'r3');
  v3.prepare(DA_VERSAO_3.parar).run();
  assert.deepEqual((v3.prepare(DA_VERSAO_3.ler).all('a') as { texto: string }[]).map((m) => m.texto), ['oi', 'pelo Codex', 'pergunta da versão 3', 'resposta da versão 3']);
  v3.prepare('DELETE FROM chat_conversas WHERE id = ?').run('nenhuma');
  v3.close();

  const c = new Banco(arq);
  assert.deepEqual(c.chat.mensagens('a').map((m) => [m.texto, iaDaMensagem(m)]), [
    ['oi', 'claude'], ['pelo Codex', 'codex'], ['pergunta da versão 3', 'claude'], ['resposta da versão 3', 'claude'],
  ]);
  c.fechar();
});

test('contexto para a IA nova diz quem respondeu; só com o Claude, é o mesmo texto de antes', () => {
  const soClaude = [msg('p', 'pessoa', 'um'), msg('r', 'claude', 'R(um)')];
  assert.equal(montarContexto(soClaude), 'Esta conversa já começou. Cada linha abaixo é uma mensagem anterior, em JSON e em ordem. Use-as como contexto e '
    + 'responda só à pergunta nova, que vem depois delas.\n{"autor":"pessoa","texto":"um"}\n{"autor":"claude","texto":"R(um)"}\n'
    + 'Fim das mensagens anteriores. A pergunta nova é todo o texto a seguir.\n\n');
  const misto = montarContexto([...soClaude, msg('p2', 'pessoa', 'dois'), msg('r2', 'claude', 'R(dois)', { ia: 'codex', estado: 'parada' })])!;
  assert.match(misto, /\{"autor":"claude","texto":"R\(um\)"\}\n\{"autor":"pessoa","texto":"dois"\}\n\{"autor":"codex","texto":"R\(dois\)","interrompida":true\}\n/);
});
