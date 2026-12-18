// Os textos e as escolhas da tela "CLIs e modelos", sem a tela.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CliInfo } from '../src/shared/api.ts';
import { ehExtraDoClaude, type Conta, type IaDaTela, type SituacaoConta } from '../src/shared/contas.ts';
import {
  abertosNaConta, ajudaDoClaudeDoUsuario, AVISO_DO_NAVEGADOR, avisosDosAtalhos, erroDoModelo, INSTALAR, ondeAdicionar, opcoesDeEsforco, opcoesDeModelo, partirCaminho,
  perguntaSair, porQueNaoAdicionar, ROTULO_CLAUDE_DO_USUARIO, rotuloDoModelo, textoDaVersao, textoDoGravado, verCartao, type DadosDaConta,
} from '../src/renderer/telas/clis-logica.ts';

const situacao = (o: Partial<SituacaoConta>): SituacaoConta => ({ contaId: 'x', conexao: 'conectada', email: null, plano: null, mesmaQue: null, ...o });
const conta = (ia: IaDaTela, o: Partial<Conta> = {}): Conta => ({ id: ia, ia, nome: 'Principal', modelo: null, esforco: null, ...o });
const cli = (tipo: IaDaTela, caminho: string | null = 'C:\\npm\\x.cmd', emDuvida = false): CliInfo => ({ tipo, nome: tipo, caminho, emDuvida });
const dados = (ia: IaDaTela, o: Partial<DadosDaConta> = {}): DadosDaConta =>
  ({ conta: conta(ia), varias: false, cli: cli(ia), versao: '1.2.3', situacao: situacao({}), modelos: [], andamento: null, noChat: false, ...o });
/** Como o cartão se lê: nome, selo, caminho, quem está conectado, aviso e botão. */
const cartao = (d: DadosDaConta): string[] => {
  const c = verCartao(d);
  return [c.ia + c.conta, c.selo.texto, c.caminho, c.quem + c.plano, c.mesma, c.botao];
};

test('"Usar no chat": só no Claude e no Codex com duas ou mais contas, marcada na conta do Chat', () => {
  assert.deepEqual(['claude', 'codex', 'gemini', 'opencode'].map((ia) => verCartao(dados(ia as IaDaTela, { varias: true, noChat: true })).chat), [true, true, null, null]);
  assert.equal(verCartao(dados('claude', { varias: true })).chat, false);
  assert.equal(verCartao(dados('claude', { noChat: true })).chat, null, 'com uma conta só, não há o que escolher');
  assert.equal(verCartao(dados('codex', { varias: true, noChat: true, cli: cli('codex', null) })).chat, true, 'a escolha vale mesmo sem a IA instalada');
  assert.equal(verCartao(dados('claude', { varias: true, noChat: null })).chat, null, 'sem ler a conta do Chat, a caixa não aparece');
});

test('cartão: o nome da IA, o selo, onde ela está, quem está conectado e o botão, como no desenho', () => {
  const c = 'C:\\npm\\x.cmd';
  assert.deepEqual(cartao(dados('claude', { situacao: situacao({ email: 'ana@exemplo.com', plano: 'max' }) })), ['Claude Code', 'Conectado', c, 'ana@exemplo.com · plano Max', '', 'Gerenciar']);
  assert.deepEqual(cartao(dados('codex')), ['Codex', 'Conectado', c, 'Principal', '', 'Gerenciar'], 'o Codex não diz quem é: fica o nome da conta');
  assert.deepEqual(cartao(dados('gemini', { situacao: null })), ['Gemini CLI', 'Instalado', c, 'Usa a conta do próprio Gemini CLI', '', 'Gerenciar']);
  assert.deepEqual(cartao(dados('opencode', { cli: cli('opencode', null) })), ['OpenCode', 'Não instalado', 'Não encontrado no PATH', 'Instale para usar neste app', '', 'Como instalar']);
  assert.deepEqual(['claude', 'gemini', 'opencode'].map((ia) => verCartao(dados(ia as IaDaTela, { cli: cli(ia as IaDaTela, ia === 'opencode' ? null : 'x') })).selo.tom), ['ok', 'ok', 'neutro']);
});

test('cartão: com duas ou mais contas da IA, o nome da conta vem junto; a mesma conta duas vezes é avisada', () => {
  const trabalho = conta('claude', { id: 't', nome: 'Trabalho' });
  assert.deepEqual(cartao(dados('claude', { conta: trabalho, varias: true, situacao: situacao({ email: 'a@a.com', mesmaQue: 'Principal' }) })),
    ['Claude Code · Trabalho', 'Conectado', 'C:\\npm\\x.cmd', 'a@a.com', 'Esta é a mesma conta da Principal.', 'Gerenciar']);
  assert.deepEqual(cartao(dados('claude', { conta: trabalho, varias: true, cli: cli('claude', null) })).slice(0, 2), ['Claude Code · Trabalho', 'Não instalado'], 'a conta extra continua aparecendo');
});

test('cartão: o que a IA disser do plano, e o que aparece quando ela não diz nem o e-mail', () => {
  const quem = (o: Partial<SituacaoConta>): string => cartao(dados('claude', { situacao: situacao(o) }))[3]!;
  assert.deepEqual([quem({ email: 'a@a.com', plano: 'team_premium' }), quem({ plano: 'pro' }), quem({})], ['a@a.com · plano Team premium', 'Plano Pro', 'Principal']);
});

test('cartão: lendo, falta entrar, saindo e sem resposta', () => {
  const ver = (o: Partial<DadosDaConta>) => { const c = verCartao(dados('claude', o)); return [c.selo.texto, c.selo.tom, c.quem, c.botao]; };
  assert.deepEqual(ver({ situacao: null }), ['Conferindo…', 'neutro', '', 'Gerenciar']);
  assert.deepEqual(ver({ situacao: situacao({ conexao: 'falta-entrar' }) }), ['Falta entrar', 'atencao', 'Use "Gerenciar" para entrar.', 'Gerenciar']);
  assert.deepEqual(ver({ situacao: situacao({ conexao: 'desconhecida' }) }), ['Não deu para conferir', 'neutro', 'Use "Atualizar" para tentar de novo.', 'Gerenciar']);
  assert.deepEqual(ver({ andamento: 'saindo' }), ['Saindo…', 'neutro', '', 'Gerenciar']);
  assert.equal(ver({ andamento: 'abrindo', situacao: situacao({ conexao: 'falta-entrar' }) })[0], 'Falta entrar');
});

test('procura: andando, a conta já aparece; incompleta, a IA que faltou nunca vira "Não instalado"', () => {
  assert.deepEqual(cartao(dados('codex', { cli: null, situacao: null })), ['Codex', 'Conferindo…', 'Procurando…', '', '', 'Gerenciar']);
  for (const ia of ['codex', 'gemini'] as const) {
    assert.deepEqual(cartao(dados(ia, { cli: cli(ia, null, true), situacao: null })).slice(1), ['Não deu para conferir', 'Uma pasta do PATH não respondeu', 'Use "Atualizar" para tentar de novo.', '', 'Gerenciar']);
  }
  assert.equal(verCartao(dados('claude', { cli: cli('claude', 'C:\\a.exe', true) })).selo.texto, 'Conectado', 'a achada vale, mesmo com a procura incompleta');
});

test('versão: lendo, lida e sem resposta', () => {
  assert.deepEqual([textoDaVersao(dados('claude', { versao: undefined })), textoDaVersao(dados('claude')), textoDaVersao(dados('claude', { versao: null })),
    textoDaVersao(dados('claude', { versao: undefined, cli: cli('claude', null, true) })), textoDaVersao(dados('claude', { versao: undefined, cli: cli('claude', null) }))],
  ['Conferindo…', '1.2.3', 'Não deu para conferir', 'Não deu para conferir', 'Não instalado']);
});

test('caminho comprido: o que se corta é a pasta, e o nome do programa fica', () => {
  assert.deepEqual(partirCaminho('C:\\Users\\ana\\npm\\claude.cmd'), ['C:\\Users\\ana\\npm', '\\claude.cmd']);
  assert.deepEqual(partirCaminho('Não encontrado no PATH'), ['Não encontrado no PATH', '']);
});

test('modelo: o padrão da IA, os da lista e o digitado, que continua na lista enquanto vale', () => {
  assert.deepEqual(opcoesDeModelo('claude', ['opus', 'sonnet'], null), [['', 'Padrão da IA'], ['opus', 'Opus'], ['sonnet', 'Sonnet']]);
  assert.deepEqual(opcoesDeModelo('claude', ['opus'], 'claude-opus-4-1[1m]'), [['', 'Padrão da IA'], ['opus', 'Opus'], ['claude-opus-4-1[1m]', 'claude-opus-4-1[1m]']]);
  assert.deepEqual(opcoesDeModelo('codex', [], 'gpt-a'), [['', 'Padrão da IA'], ['gpt-a', 'gpt-a']], 'a lista não veio: fica o que vale');
  assert.deepEqual(opcoesDeModelo('codex', ['gpt-a'], 'gpt-a'), [['', 'Padrão da IA'], ['gpt-a', 'gpt-a']]);
  assert.deepEqual([rotuloDoModelo('claude', 'fable'), rotuloDoModelo('codex', 'opus'), rotuloDoModelo('gemini', null)], ['Fable', 'opus', 'Padrão da IA']);
});

test('esforço: os níveis em português, do menor para o maior; o que vale agora não some quando a lista do Codex ainda não chegou', () => {
  const PADRAO = ['', 'Padrão da IA'];
  assert.deepEqual(opcoesDeEsforco(['low', 'medium', 'high', 'xhigh', 'max'], null), [PADRAO, ['low', 'Baixo'], ['medium', 'Médio'], ['high', 'Alto'], ['xhigh', 'Muito alto'], ['max', 'Máximo']]);
  assert.deepEqual(opcoesDeEsforco(['low', 'high'], null), [PADRAO, ['low', 'Baixo'], ['high', 'Alto']]);
  assert.deepEqual(opcoesDeEsforco(['low', 'high'], 'medium'), [PADRAO, ['low', 'Baixo'], ['medium', 'Médio'], ['high', 'Alto']]);
});

test('gravado: diz a partir de quando vale e, se o modelo novo não aceita o esforço que havia, que ele voltou ao padrão', () => {
  const c = conta('codex', { modelo: 'gpt-a', esforco: 'max' });
  assert.equal(textoDoGravado(c, { ...c, esforco: 'high' }, false), 'Salvo. Vale para os próximos terminais.');
  assert.equal(textoDoGravado(c, { ...c, esforco: null }, true), 'Salvo. Vale para os próximos terminais.', 'foi a pessoa que escolheu o padrão');
  assert.equal(textoDoGravado(c, { ...c, modelo: 'gpt-b', esforco: null }, false), 'Salvo. O esforço "Máximo" não vale para este modelo e voltou para "Padrão da IA".');
});

test('adicionar: a IA cheia ou que não está instalada não pode ser escolhida, e o motivo aparece; a que está em dúvida pode', () => {
  const quatro = ['claude', 'a', 'b', 'c'].map((id) => conta('claude', { id }));
  const onde = (contas: Conta[], clis: CliInfo[] | null) => ondeAdicionar(contas, clis).map((o) => [o.ia, o.rotulo, o.motivo]);
  assert.deepEqual(onde([conta('claude'), conta('codex')], [cli('claude'), cli('codex')]), [['claude', 'Claude Code', null], ['codex', 'Codex', null]]);
  assert.deepEqual(onde([...quatro, conta('codex')], [cli('claude'), cli('codex', null)]), [['claude', 'Claude Code', 'já tem 4 contas'], ['codex', 'Codex', 'não instalado']]);
  assert.deepEqual(onde([conta('claude'), conta('codex')], [cli('claude', null, true), cli('codex', null, true)]).map((o) => o[2]), [null, null]);
  assert.deepEqual(onde([conta('claude'), conta('codex')], null).map((o) => o[2]), [null, null], 'ainda procurando');
  assert.equal(porQueNaoAdicionar(ondeAdicionar([conta('claude')], [cli('claude')])), null);
  assert.equal(porQueNaoAdicionar(ondeAdicionar(quatro, [cli('claude'), cli('codex', null)])), 'Claude Code: já tem 4 contas. Codex: não instalado.');
});

test('como instalar: um comando oficial e a página oficial para cada IA', () => {
  assert.deepEqual(Object.entries(INSTALAR).map(([ia, i]) => [ia, i.comando, i.node, new URL(i.pagina).protocol]), [
    ['claude', 'irm https://claude.ai/install.ps1 | iex', false, 'https:'],
    ['codex', 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"', false, 'https:'],
    ['gemini', 'npm install -g @google/gemini-cli', true, 'https:'],
    ['opencode', 'npm install -g opencode-ai', true, 'https:'],
  ]);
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
  assert.equal(AVISO_DO_NAVEGADOR, 'O navegador pode entrar direto na conta que já está aberta nele. Para usar outra, saia dela no site ou copie o endereço para uma janela anônima.');
});

test('.claude da pessoa: a caixa só na conta extra do Claude; o texto, a ajuda com a pasta de verdade e um aviso por pasta própria da conta', () => {
  assert.deepEqual([conta('claude'), conta('claude', { id: 'x' }), conta('codex', { id: 'x' }), conta('codex'), conta('gemini'), conta('opencode')].map(ehExtraDoClaude),
    [false, true, false, false, false, false]);
  assert.equal(ROTULO_CLAUDE_DO_USUARIO, 'Usar meus agentes, skills e comandos da .claude');
  assert.equal(ajudaDoClaudeDoUsuario('C:\\Users\\Ana\\.claude'),
    'Os terminais novos desta conta passam a ver as pastas agents, skills e commands de C:\\Users\\Ana\\.claude. O login e as conversas continuam separados. '
    + 'O que esta conta mudar nessas pastas muda também na sua .claude.');
  assert.deepEqual(avisosDosAtalhos([{ item: 'agents', resultado: 'conflito' }, { item: 'skills', resultado: 'sem-origem' }, { item: 'commands', resultado: 'conflito' }]), [
    'A conta já tem a pasta agents própria; ela não foi trocada.', 'A conta já tem a pasta commands própria; ela não foi trocada.',
  ]);
  assert.deepEqual(avisosDosAtalhos([{ item: 'agents', resultado: 'outro-lugar' }, { item: 'skills', resultado: 'desligado' }, { item: 'commands', resultado: 'outro-lugar' }]), [
    'A pasta agents aponta para outro lugar e não foi tirada.', 'A pasta commands aponta para outro lugar e não foi tirada.',
  ]);
  assert.deepEqual(avisosDosAtalhos([{ item: 'agents', resultado: 'ligado' }, { item: 'skills', resultado: 'sem-origem' }, { item: 'commands', resultado: 'desligado' }]), []);
  assert.deepEqual(avisosDosAtalhos([{ item: 'agents', resultado: 'intocado' }]), []);
});
