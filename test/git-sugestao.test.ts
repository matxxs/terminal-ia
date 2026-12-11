// "Sugerir a mensagem com a IA": vai a IA escolhida para o Chat, pelo mesmo caminho do Chat (ServicoChat, processo de verdade
// com o Claude e o Codex simulados), só com as mudanças marcadas e com limite de tamanho. Nada vai para o commit.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { ServicoChat } from '../src/main/chat/servico.ts';
import { criarServicoGit } from '../src/main/git/servico.ts';
import { LIMITE_SUGESTAO } from '../src/shared/git.ts';
import type { IaChat } from '../src/shared/chat.ts';
import { montarCena } from './apoio/chat.ts';
import type { Programa } from './apoio/chat.ts';
import { GIT, montarRepos } from './apoio/git-real.ts';

const SEM_GIT = { skip: GIT ? false : 'sem git no PATH', timeout: 120_000 };
const TEMPOS = { ocioso: 60_000, parar: 400, gravar: 50, fechar: 400, silencio: 10_000, pesquisa: 10_000, semStream: 10_000, saida: 10_000 };

function montar(t: TestContext, programa: Programa) {
  const r = montarRepos(t);
  const cena = montarCena(t, 'exe', {}, programa);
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
    assert.ok(!recebido.includes('FIM_DO_GRANDE'), 'o fim do arquivo enorme foi cortado');
    assert.ok(recebido.length < LIMITE_SUGESTAO + 4000, `${recebido.length} caracteres`);
    // A resposta do simulado ecoa a pergunta: é ela que vem como sugestão, sem ir para o commit.
    assert.match(r.dados.mensagem, programa === 'claude' ? /^Você disse: Escreva a mensagem/ : /Escreva a mensagem/);
    assert.equal(c.git(c.pasta, 'rev-parse', 'HEAD'), antes);
    assert.match(c.git(c.pasta, 'status', '--porcelain'), /src\/a\.ts/);
  });
}

test('sugestão: sem nada marcado, nem pergunta', SEM_GIT, async (t) => {
  const c = montar(t, 'claude');
  const r = await c.s.sugerir(1, []);
  assert.equal(r.ok, false);
  assert.equal(c.cena.abertos(), 0);
});
