// Os textos e as escolhas da tela "CLIs e modelos", sem a tela.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SituacaoConta } from '../src/shared/contas.ts';
import {
  abertosNaConta, avisoDeEntrar, erroDoModelo, opcoesDeModelo, perguntaSair, rotuloDoModelo, textoDaSituacao, textoInstalada,
} from '../src/renderer/telas/clis-logica.ts';

const situacao = (o: Partial<SituacaoConta>): SituacaoConta => ({ contaId: 'x', conexao: 'conectada', email: null, plano: null, mesmaQue: null, ...o });

test('instalada, com a versão quando ela chega; não instalada', () => {
  assert.equal(textoInstalada(false, null), 'Não instalada');
  assert.equal(textoInstalada(true, null), 'Instalada');
  assert.equal(textoInstalada(true, '2.1.348'), 'Instalada · versão 2.1.348');
});

test('situação da conta: o texto, quem está conectado e o que fazer quando não está', () => {
  assert.deepEqual(textoDaSituacao(null), { rotulo: 'Conferindo…', quem: '', mesma: '' });
  assert.deepEqual(textoDaSituacao(situacao({ email: 'ana@exemplo.com', plano: 'max' })), { rotulo: 'Conectada', quem: 'ana@exemplo.com · Max', mesma: '' });
  assert.equal(textoDaSituacao(situacao({ email: 'ana@exemplo.com' })).quem, 'ana@exemplo.com');
  assert.equal(textoDaSituacao(situacao({ plano: 'claude_max' })).quem, 'Claude max');
  assert.equal(textoDaSituacao(situacao({})).quem, '');
  assert.equal(textoDaSituacao(situacao({ mesmaQue: 'Principal' })).mesma, 'Esta é a mesma conta da Principal.');
  assert.deepEqual(textoDaSituacao(situacao({ conexao: 'falta-entrar' })), { rotulo: 'Falta entrar', quem: 'Use o botão Entrar para conectar esta conta.', mesma: '' });
  assert.deepEqual(textoDaSituacao(situacao({ conexao: 'desconhecida' })), { rotulo: 'Não deu para conferir', quem: 'Use o botão Atualizar para tentar de novo.', mesma: '' });
});

test('modelo: o padrão da IA, os da lista e o digitado, que continua na lista enquanto vale', () => {
  assert.deepEqual(opcoesDeModelo('claude', ['opus', 'sonnet'], null), [['', 'Padrão da IA'], ['opus', 'Opus'], ['sonnet', 'Sonnet']]);
  assert.deepEqual(opcoesDeModelo('claude', ['opus'], 'claude-opus-4-1[1m]'), [['', 'Padrão da IA'], ['opus', 'Opus'], ['claude-opus-4-1[1m]', 'claude-opus-4-1[1m]']]);
  assert.deepEqual(opcoesDeModelo('codex', [], 'gpt-a'), [['', 'Padrão da IA'], ['gpt-a', 'gpt-a']], 'a lista não veio: fica o que vale');
  assert.deepEqual(opcoesDeModelo('codex', ['gpt-a'], 'gpt-a'), [['', 'Padrão da IA'], ['gpt-a', 'gpt-a']]);
  assert.deepEqual([rotuloDoModelo('claude', 'fable'), rotuloDoModelo('codex', 'opus'), rotuloDoModelo('gemini', null)], ['Fable', 'opus', 'Padrão da IA']);
});

test('modelo digitado: diz o que falta em vez de "inválido"', () => {
  assert.equal(erroDoModelo('gpt-5.1-codex'), null);
  assert.equal(erroDoModelo('  openai/gpt-5.1 '), null);
  assert.equal(erroDoModelo('   '), 'Escreva o nome do modelo.');
  for (const ruim of ['gpt 5', '--yolo', 'ação', 'x'.repeat(101)]) {
    assert.equal(erroDoModelo(ruim), 'Escreva o nome como a IA usa, sem espaço nem acento (ex.: gpt-5.1-codex).', ruim);
  }
});

test('terminais abertos na conta: só os dela e com o processo vivo; a Principal é a que não tem conta gravada', () => {
  const t = (tipo: string, conta: string | null, estado: string | null) => ({ tipo, conta, estado });
  const lista = [t('claude', null, 'ocioso'), t('claude', null, 'encerrado'), t('claude', null, null), t('claude', 'a', 'ocupado'), t('claude', 'a', 'indisponivel'),
    t('codex', null, 'ocioso'), t('comum', null, 'ocioso')] as Parameters<typeof abertosNaConta>[1];
  assert.equal(abertosNaConta({ ia: 'claude', id: 'claude' }, lista), 2);
  assert.equal(abertosNaConta({ ia: 'claude', id: 'a' }, lista), 1);
  assert.equal(abertosNaConta({ ia: 'codex', id: 'codex' }, lista), 1);
  assert.equal(abertosNaConta({ ia: 'codex', id: 'b' }, lista), 0);
});

test('sair: na Principal, vale também fora do app; com terminal aberto, diz quantos; sem poder conferir, diz isso', () => {
  const extra = { ia: 'claude', id: 'a', nome: 'Trabalho', modelo: null, esforco: null } as const;
  const principal = { ia: 'codex', id: 'codex', nome: 'Principal', modelo: null, esforco: null } as const;
  assert.deepEqual(perguntaSair(extra, 0), { titulo: 'Sair da conta "Trabalho"?', texto: ['Para usar esta conta de novo, será preciso entrar outra vez.'] });
  assert.deepEqual(perguntaSair(principal, 0).texto, ['Isso vale também fora do app: o Codex deste computador sai desta conta.', 'Para usar esta conta de novo, será preciso entrar outra vez.']);
  assert.equal(perguntaSair(extra, 1).texto.at(-1), 'Há 1 terminal aberto nesta conta, que pode parar de responder.');
  assert.equal(perguntaSair(extra, 3).texto.at(-1), 'Há 3 terminais abertos nesta conta, que podem parar de responder.');
  assert.equal(perguntaSair(extra, null).texto.at(-1), 'Não foi possível conferir se há terminais abertos nesta conta.');
});

test('entrar: o aviso do navegador, palavra por palavra', () => {
  assert.deepEqual(avisoDeEntrar('Trabalho'), {
    titulo: 'Entrar na conta "Trabalho"',
    texto: ['O login abre numa aba de terminal do projeto aberto. Siga o que aparecer nela.',
      'O navegador pode entrar direto na conta que já está aberta nele. Para usar outra, saia dela no site ou copie o endereço para uma janela anônima.'],
  });
});
