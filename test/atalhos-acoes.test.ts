import { test } from 'node:test';
import assert from 'node:assert/strict';
import { efeitoDoAtalho, ligarAcoes, type Efeito, type Situacao, type SituacaoTerminais } from '../src/renderer/atalhos-acoes.ts';
import { ACOES, type IdAcao } from '../src/shared/atalhos.ts';
import { TIPOS_CLI } from '../src/shared/eventos.ts';
import type { Tela } from '../src/renderer/roteador.ts';

const naTela = (t: Partial<SituacaoTerminais> = {}): Situacao =>
  ({ tela: 'terminais', projeto: true, copiaComCtrlC: false, terminais: { vista: 'codex', foco: 'xterm', vivo: true, selecao: true, selecaoAoLado: false, ...t } });
const todos = (s: Situacao): Partial<Record<IdAcao, Efeito>> =>
  Object.fromEntries(ACOES.map((a) => [a.id, efeitoDoAtalho(a.id, s)]).filter(([, e]) => e !== null));

const DO_APP = { 'app.abrirPasta': 'abrirPasta', 'app.novaConversa': 'novaConversa', 'app.lateral': 'alternarLateral', 'app.configuracoes': 'abrirConfiguracoes' };

test('tela de terminais, com o foco no terminal: todas as ações agem', () => {
  assert.deepEqual(todos(naTela()), {
    ...DO_APP, 'terminal.novo': 'abrirMenuNovo', 'terminal.novoMesmaCli': 'criarIgual', 'terminal.fechar': 'fechar', 'terminal.renomear': 'renomear',
    'aba.proxima': 'proximaAba', 'aba.anterior': 'abaAnterior', 'terminal.sairProximo': 'sairProximo', 'terminal.sairAnterior': 'sairAnterior',
    'terminal.copiar': 'copiar', 'terminal.colar': 'colar',
  });
});

test('aba de arquivo: Ctrl+setas andam pelas mudanças só com o foco nela e com mudanças; fora dela, a tecla segue', () => {
  const ids = ['arquivo.proximaMudanca', 'arquivo.mudancaAnterior'] as const;
  assert.deepEqual(ids.map((id) => efeitoDoAtalho(id, naTela({ vista: 'comum', foco: 'tela', mudancas: true }))), ['proximaMudanca', 'mudancaAnterior']);
  for (const t of [{}, { mudancas: false }, { foco: 'xterm', mudancas: false }] satisfies Partial<SituacaoTerminais>[]) {
    assert.deepEqual(ids.map((id) => efeitoDoAtalho(id, naTela(t))), [null, null], JSON.stringify(t));
  }
  assert.deepEqual(ids.map((id) => efeitoDoAtalho(id, { tela: 'inicio', projeto: true, copiaComCtrlC: false, terminais: null })), [null, null]);
});

test('outras telas: só novo terminal, que vai à tela de terminais, e as ações do app; as outras teclas seguem', () => {
  for (const tela of ['inicio', 'chat'] satisfies Tela[]) {
    assert.deepEqual(todos({ tela, projeto: true, copiaComCtrlC: false, terminais: null }), { ...DO_APP, 'terminal.novo': 'irParaNovo' }, tela);
  }
});

test('em Configurações, o atalho dela não recomeça a tela (o nome que se digita ficaria perdido)', () => {
  assert.equal(efeitoDoAtalho('app.configuracoes', { tela: 'configuracoes', projeto: true, copiaComCtrlC: false, terminais: null }), 'nada');
});

test('nova conversa no Chat: em qualquer tela, com ou sem projeto, e com o foco no terminal', () => {
  for (const tela of ['inicio', 'chat', 'configuracoes', 'terminais'] satisfies Tela[]) {
    for (const projeto of [true, false]) assert.equal(efeitoDoAtalho('app.novaConversa', { tela, projeto, copiaComCtrlC: false, terminais: null }), 'novaConversa', tela);
  }
  assert.equal(efeitoDoAtalho('app.novaConversa', naTela()), 'novaConversa');
});

test('sem projeto aberto: novo terminal avisa, em qualquer tela; o da mesma CLI também, na tela de terminais', () => {
  for (const tela of ['inicio', 'configuracoes', 'terminais'] satisfies Tela[]) {
    const s: Situacao = { tela, projeto: false, copiaComCtrlC: false, terminais: null };
    assert.equal(efeitoDoAtalho('terminal.novo', s), 'avisarSemProjeto', tela);
    assert.equal(efeitoDoAtalho('terminal.novoMesmaCli', s), tela === 'terminais' ? 'avisarSemProjeto' : null, tela);
  }
});

test('sem abas: o da mesma CLI faz o mesmo que novo terminal, e não há o que fechar, renomear ou trocar', () => {
  assert.deepEqual(todos(naTela({ vista: null, foco: 'tela', vivo: false, selecao: false })), {
    ...DO_APP, 'terminal.novo': 'abrirMenuNovo', 'terminal.novoMesmaCli': 'abrirMenuNovo', 'terminal.sairProximo': 'sairProximo', 'terminal.sairAnterior': 'sairAnterior',
  });
});

test('renomear: no Claude a tecla fica com o app, que explica; nas outras CLIs abre a janela', () => {
  for (const vista of TIPOS_CLI) assert.equal(efeitoDoAtalho('terminal.renomear', naTela({ vista })), vista === 'claude' ? 'avisarNomeAutomatico' : 'renomear', vista);
});

test('copiar só com o foco no terminal e uma seleção: sem ela, a tecla chega à CLI (Ctrl+C continua interrompendo)', () => {
  assert.equal(efeitoDoAtalho('terminal.copiar', naTela({ selecao: false })), null);
  assert.equal(efeitoDoAtalho('terminal.copiar', naTela({ foco: 'tela' })), null);
  assert.equal(efeitoDoAtalho('terminal.copiar', naTela({ vivo: false })), 'copiar'); // num terminal encerrado também se copia
});

test('copiar sem seleção onde está o foco: vale a que está à vista do outro lado, menos se a tecla é Ctrl+C no terminal', () => {
  const copiar = (t: Partial<SituacaoTerminais>, copiaComCtrlC = false) => efeitoDoAtalho('terminal.copiar', { ...naTela({ selecao: false, selecaoAoLado: true, ...t }), copiaComCtrlC });
  for (const foco of ['xterm', 'painel'] as const) assert.equal(copiar({ foco }), 'copiar', foco);
  for (const foco of ['tela', 'fora'] as const) assert.equal(copiar({ foco }), null, foco);
  assert.equal(copiar({ foco: 'xterm' }, true), null, 'Ctrl+C interrompe o Claude, qualquer que seja a seleção num painel');
  assert.equal(copiar({ foco: 'xterm', selecao: true }, true), 'copiar');
  assert.equal(copiar({ foco: 'painel' }, true), 'copiar');
});

test('texto marcado no aviso da conversa que não voltou: o foco fica na tela, e a tecla de copiar segue para o navegador (nunca copia uma seleção velha do xterm)', () => {
  for (const copiaComCtrlC of [false, true]) {
    const s = { ...naTela({ foco: 'tela', selecao: true, selecaoAoLado: true }), copiaComCtrlC };
    assert.equal(efeitoDoAtalho('terminal.copiar', s), null, `Ctrl+C: ${copiaComCtrlC}`);
  }
});

test('colar só com o foco num terminal que ainda roda', () => {
  assert.equal(efeitoDoAtalho('terminal.colar', naTela({ selecao: false })), 'colar');
  for (const t of [{ vivo: false }, { foco: 'tela' }, { foco: 'fora' }] as const) assert.equal(efeitoDoAtalho('terminal.colar', naTela(t)), null, JSON.stringify(t));
});

test('com o foco no texto de um painel de subagente, tudo age como no terminal, menos colar, que não faz nada', () => {
  const { 'terminal.colar': colar, ...resto } = todos(naTela({ foco: 'painel' }));
  const { 'terminal.colar': _, ...noTerminal } = todos(naTela());
  assert.deepEqual([resto, colar], [noTerminal, 'nada'], 'a tecla de colar para no painel: se ele fechasse, o texto iria para o Claude');
  assert.equal(efeitoDoAtalho('terminal.copiar', naTela({ foco: 'painel', selecao: false })), null);
});

test('foco na barra lateral: sair do terminal não se aplica; as ações da aba à vista, sim', () => {
  const s = naTela({ foco: 'fora' });
  for (const id of ['terminal.sairProximo', 'terminal.sairAnterior', 'terminal.copiar', 'terminal.colar'] as const) assert.equal(efeitoDoAtalho(id, s), null, id);
  for (const id of ['terminal.fechar', 'terminal.renomear', 'aba.proxima', 'terminal.novoMesmaCli'] as const) assert.notEqual(efeitoDoAtalho(id, s), null, id);
});

test('ir para o outro projeto: só com dois à vista na tela de terminais, de qualquer foco; sem eles, a tecla segue o caminho normal', () => {
  for (const foco of ['xterm', 'painel', 'tela', 'fora'] as const) {
    assert.equal(efeitoDoAtalho('projeto.outro', { ...naTela({ foco }), doisLados: true }), 'irAoOutroLado', foco);
    assert.equal(efeitoDoAtalho('projeto.outro', naTela({ foco })), null, foco);
  }
  assert.equal(efeitoDoAtalho('projeto.outro', { ...naTela({ vista: null, vivo: false }), doisLados: true }), 'irAoOutroLado', 'lado sem terminais');
  for (const tela of ['inicio', 'configuracoes', 'chat'] satisfies Tela[]) {
    assert.equal(efeitoDoAtalho('projeto.outro', { tela, projeto: true, copiaComCtrlC: false, terminais: null, doisLados: true }), null, tela);
  }
});

test('expandir (Ctrl+Shift+Enter): só com a tela dividida e um terminal à vista nela, de qualquer foco; sem ela, a tecla segue para o terminal', () => {
  for (const foco of ['xterm', 'painel', 'tela', 'fora'] as const) {
    assert.equal(efeitoDoAtalho('terminal.expandir', naTela({ foco, grade: true })), 'expandir', foco);
    assert.equal(efeitoDoAtalho('terminal.expandir', naTela({ foco, grade: false })), null, foco);
    assert.equal(efeitoDoAtalho('terminal.expandir', naTela({ foco })), null, foco);
  }
  for (const tela of ['inicio', 'configuracoes', 'chat'] satisfies Tela[]) {
    assert.equal(efeitoDoAtalho('terminal.expandir', { tela, projeto: true, copiaComCtrlC: false, terminais: null }), null, tela);
  }
});

test('recolher (Ctrl+Shift+M): só com 2 ou mais terminais na tela, de qualquer foco; com 1 só, sem a grade ou em outra tela, a tecla segue o caminho normal', () => {
  for (const foco of ['xterm', 'painel', 'tela', 'fora'] as const) {
    assert.equal(efeitoDoAtalho('terminal.recolher', naTela({ foco, grade: true, podeRecolher: true })), 'recolher', foco);
    assert.equal(efeitoDoAtalho('terminal.recolher', naTela({ foco, grade: true, podeRecolher: false })), null, `${foco}: 1 só na tela (ou o expandido)`);
    assert.equal(efeitoDoAtalho('terminal.recolher', naTela({ foco })), null, `${foco}: sem a grade`);
  }
  for (const tela of ['inicio', 'configuracoes', 'chat'] satisfies Tela[]) {
    assert.equal(efeitoDoAtalho('terminal.recolher', { tela, projeto: true, copiaComCtrlC: false, terminais: null }), null, tela);
  }
});

test('ligarAcoes: toda ação é registrada, a condição segue a situação da hora, e só o efeito dela roda', () => {
  let s: Situacao = naTela();
  const registradas = new Map<IdAcao, { agir: (e: KeyboardEvent) => void; quando: () => boolean }>();
  const feitos: Efeito[] = [];
  ligarAcoes((id, agir, quando) => { registradas.set(id, { agir, quando: quando! }); return () => {}; }, () => s, (e) => { feitos.push(e); });
  assert.deepEqual([...registradas.keys()], ACOES.map((a) => a.id));
  const copiar = registradas.get('terminal.copiar')!;
  assert.equal(copiar.quando(), true);
  copiar.agir({ repeat: false } as KeyboardEvent);
  s = naTela({ selecao: false });
  assert.equal(copiar.quando(), false);
  assert.deepEqual(feitos, ['copiar']);
});

test('ligarAcoes: o efeito sabe se veio da tecla segurada (repetição) ou de um aperto novo', () => {
  const s = naTela({ mudancas: true });
  const registradas = new Map<IdAcao, (e: KeyboardEvent) => void>();
  const feitos: [Efeito, boolean][] = [];
  ligarAcoes((id, agir) => { registradas.set(id, agir); return () => {}; }, () => s, (e, repetida) => { feitos.push([e, repetida]); });
  const proxima = registradas.get('arquivo.proximaMudanca')!;
  proxima({ repeat: false } as KeyboardEvent);
  proxima({ repeat: true } as KeyboardEvent);
  assert.deepEqual(feitos, [['proximaMudanca', false], ['proximaMudanca', true]]);
});
