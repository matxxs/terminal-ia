import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aceitaEntrada, anuncioDeTransicao, aposReproducao, avisoDeEncerrados, chaveDaOpcao, colaDoNavegador, criarRegistroEstados,
  deveRedimensionar, dicaDoTerminal, ehRespostaAutomatica, estadoAoMontar, notaDoEstado, opcoesNovoTerminal,
  PEDACO_REPRODUCAO, pedacosDaReproducao, precisaConfirmarFechar, textoRamo,
} from '../src/renderer/telas/terminais-logica.ts';
import { CORES_ANSI, temaXterm } from '../src/renderer/componentes/xterm-tema.ts';
import { lerTokenDe } from '../src/renderer/tema.ts';
import { TEMAS, razaoContraste } from '../src/shared/temas.ts';
import { mapaEfetivo } from '../src/shared/atalhos.ts';
import type { Evento } from '../src/shared/eventos.ts';
import type { Conta } from '../src/shared/contas.ts';

const estado = (terminalId: string, e: 'ocupado' | 'ocioso' | 'pergunta' | 'encerrado' | 'indisponivel'): Evento =>
  ({ tipo: 'terminal.estado', terminalId, estado: e, ts: 1 });

test('registro guarda o estado de ids que a tela ainda não montou e devolve só transições', () => {
  const r = criarRegistroEstados();
  assert.equal(r.obter('a'), null);
  assert.deepEqual(r.aplicar(estado('a', 'indisponivel')), { id: 'a', anterior: null, novo: 'indisponivel' });
  assert.equal(r.obter('a'), 'indisponivel');
  assert.equal(r.aplicar(estado('a', 'indisponivel')), null); // repetido não é transição
  assert.deepEqual(r.aplicar(estado('a', 'encerrado')), { id: 'a', anterior: 'indisponivel', novo: 'encerrado' });
  assert.equal(r.aplicar({ tipo: 'agente.tokens', terminalId: 'a', entrada: 1, saida: 2, ts: 1 }), null);
  r.esquecer('a');
  assert.equal(r.obter('a'), null);
});

test('registro ignora evento malformado sem lançar', () => {
  const r = criarRegistroEstados();
  assert.equal(r.aplicar({ tipo: 'terminal.estado', terminalId: '', estado: 'ocioso', ts: 1 } as Evento), null);
  assert.equal(r.aplicar(null as unknown as Evento), null);
  assert.equal(r.aplicar({ tipo: 'terminal.estado', terminalId: 'x', estado: 'zumbi', ts: 1 } as unknown as Evento), null);
});

test('aposReproducao descarta pedaços que já estão no fim da reprodução (ordem do IPC preservada)', () => {
  assert.deepEqual(aposReproducao('prompt> abc', ['ab', 'c']), []);
  assert.deepEqual(aposReproducao('prompt> abc', ['c']), []);
});

test('aposReproducao mantém, em ordem, os pedaços que a reprodução não contém', () => {
  assert.deepEqual(aposReproducao('', ['x', 'y']), ['x', 'y']);
  assert.deepEqual(aposReproducao('prompt>', ['x', 'y']), ['x', 'y']);
  // parte já incluída (a) e parte nova (b, c): só a parte nova é escrita
  assert.deepEqual(aposReproducao('...a', ['a', 'b', 'c']), ['b', 'c']);
  assert.deepEqual(aposReproducao('abc', []), []);
});

test('pedacosDaReproducao: em ordem, nenhum maior que o tamanho, e juntos são a reprodução inteira', () => {
  assert.equal(PEDACO_REPRODUCAO, 32 * 1024);
  assert.deepEqual(pedacosDaReproducao(''), []);
  assert.deepEqual(pedacosDaReproducao('abc'), ['abc']);
  assert.deepEqual(pedacosDaReproducao('abcdefg', 3), ['abc', 'def', 'g']);
  assert.deepEqual(pedacosDaReproducao('abcdef', 3), ['abc', 'def']);
  // 400 mil caracteres de saída de TUI (cor, cursor, apagar a linha): 13 pedaços de até 32 mil
  const tui = Array.from({ length: 12000 }, (_v, i) => `\x1b[${(i % 40) + 1};1H\x1b[38;5;${i % 256}mlinha ${i} ─────\x1b[0m\x1b[K\r\n`).join('').slice(0, 400_000);
  const p = pedacosDaReproducao(tui);
  assert.equal(p.length, Math.ceil(400_000 / PEDACO_REPRODUCAO));
  assert.ok(p.every((x) => x.length > 0 && x.length <= PEDACO_REPRODUCAO));
  assert.equal(p.join(''), tui);
});

test('pedacosDaReproducao não parte um caractere fora do plano básico (par substituto) entre dois pedaços', () => {
  const emoji = '😀'; // dois code units
  assert.deepEqual(pedacosDaReproducao(`ab${emoji}cd`, 3), ['ab', `${emoji}c`, 'd']);
  assert.deepEqual(pedacosDaReproducao(emoji.repeat(3), 3), [emoji, emoji, emoji]);
  const longo = `x${emoji.repeat(40_000)}`;
  const p = pedacosDaReproducao(longo);
  assert.equal(p.join(''), longo);
  assert.ok(p.every((x) => !/[\uD800-\uDBFF]$/.test(x) && !/^[\uDC00-\uDFFF]/.test(x)), 'nenhum pedaço começa ou termina no meio de um par');
});

test('avisoDeEncerrados: um aviso só, com os nomes ou, se forem muitos, a quantidade', () => {
  assert.equal(avisoDeEncerrados([]), null);
  assert.equal(avisoDeEncerrados(['Claude Code - Corrigir login do app']), 'Claude Code - Corrigir login do app foi encerrado');
  assert.equal(avisoDeEncerrados(['Claude Code #1', 'Codex - testes']), 'Claude Code #1 e Codex - testes foram encerrados');
  assert.equal(avisoDeEncerrados(['Codex #1', 'Codex #2', 'Codex #3']), 'Codex #1, Codex #2 e Codex #3 foram encerrados');
  assert.equal(avisoDeEncerrados(['Codex #1', 'Codex #2', 'Codex #3', 'Codex #4']), '4 terminais foram encerrados');
});

test('dicaDoTerminal: vivo explica a digitação; encerrado ou indisponível avisa que é só leitura', () => {
  const padrao = mapaEfetivo({});
  assert.equal(dicaDoTerminal(true, padrao),
    'Digite direto no terminal. F6 sai do terminal para a aba dele. Control mais Shift mais C copia a seleção e Control mais Shift mais V cola.');
  assert.equal(dicaDoTerminal(false, padrao), // nada a colar num terminal que não recebe entrada
    'Terminal somente leitura: a digitação é ignorada. F6 sai do terminal para a aba dele. Control mais Shift mais C copia a seleção.');
});

test('dicaDoTerminal: com painéis de subagente, diz que a tecla passa por eles antes da aba', () => {
  assert.equal(dicaDoTerminal(true, mapaEfetivo({ 'terminal.sairProximo': 'F8' }), true),
    'Digite direto no terminal. F8 vai aos painéis de subagente e, depois deles, à aba do terminal. Control mais Shift mais C copia a seleção e Control mais Shift mais V cola.');
});

test('dicaDoTerminal: diz as teclas configuradas, e não fala de copiar ou colar quando a ação não tem tecla', () => {
  const inicio = 'Digite direto no terminal. Control mais vírgula sai do terminal para a aba dele.';
  const dica = (salvo: object, vivo = true): string => dicaDoTerminal(vivo, mapaEfetivo({ 'terminal.sairProximo': 'Ctrl+,', ...salvo }));
  assert.equal(dica({ 'terminal.copiar': 'Ctrl+C', 'terminal.colar': 'F9' }), `${inicio} Control mais C copia a seleção e F9 cola.`);
  assert.equal(dica({ 'terminal.copiar': null }), `${inicio} Control mais Shift mais V cola.`);
  assert.equal(dica({ 'terminal.colar': null }), `${inicio} Control mais Shift mais C copia a seleção.`);
  assert.equal(dica({ 'terminal.copiar': null, 'terminal.colar': null }), inicio);
  assert.equal(dica({ 'terminal.copiar': null }, false), 'Terminal somente leitura: a digitação é ignorada. Control mais vírgula sai do terminal para a aba dele.');
});

test('anuncioDeTransicao só fala de pergunta e indisponível, e só na transição', () => {
  const codex = { tipo: 'codex', titulo: 'Codex #1' } as const;
  assert.equal(anuncioDeTransicao(codex, 'ocupado', 'pergunta'), 'Codex #1 precisa da sua resposta');
  assert.equal(anuncioDeTransicao(codex, null, 'pergunta'), 'Codex #1 precisa da sua resposta');
  assert.equal(anuncioDeTransicao(codex, 'pergunta', 'pergunta'), null);
  assert.equal(anuncioDeTransicao(codex, null, 'indisponivel'), 'Não foi possível iniciar Codex #1.');
  assert.equal(anuncioDeTransicao(codex, 'ocioso', 'ocupado'), null);
  assert.equal(anuncioDeTransicao(codex, 'ocupado', 'encerrado'), null);
});

test('anuncioDeTransicao: o terminal comum não pede resposta; a falha ao iniciar é erro, não status', () => {
  const comum = { tipo: 'comum', titulo: 'Terminal' } as const;
  assert.equal(anuncioDeTransicao(comum, 'ocupado', 'pergunta'), null);
  assert.equal(anuncioDeTransicao(comum, null, 'indisponivel'), 'Não foi possível iniciar Terminal.');
});

test('confirmar ao fechar só quando o terminal pode estar vivo', () => {
  assert.equal(precisaConfirmarFechar('ocupado'), true);
  assert.equal(precisaConfirmarFechar('ocioso'), true);
  assert.equal(precisaConfirmarFechar('pergunta'), true);
  assert.equal(precisaConfirmarFechar(null), true);
  assert.equal(precisaConfirmarFechar('encerrado'), false);
  assert.equal(precisaConfirmarFechar('indisponivel'), false);
});

test('notaDoEstado explica só terminal encerrado ou indisponível', () => {
  assert.match(notaDoEstado('indisponivel') ?? '', /CLI está instalada.*feche este terminal e crie outro/);
  assert.match(notaDoEstado('encerrado') ?? '', /processo terminou ou o app foi fechado/);
  assert.match(notaDoEstado('encerrado') ?? '', /Abra um novo terminal/);
  for (const e of ['ocupado', 'ocioso', 'pergunta', null] as const) assert.equal(notaDoEstado(e), null);
});

test('opcoesNovoTerminal: quatro CLIs na ordem fixa, ausentes indisponíveis, terminal comum sempre disponível no fim', () => {
  const o = opcoesNovoTerminal([
    { tipo: 'claude', nome: 'Claude Code', caminho: 'C:/c', emDuvida: false },
    { tipo: 'gemini', nome: 'Gemini', caminho: null, emDuvida: false },
  ]);
  assert.deepEqual(o.map((x) => x.tipo), ['claude', 'codex', 'gemini', 'opencode', 'comum']);
  assert.deepEqual(o.map((x) => x.disponivel), [true, false, false, false, true]);
  assert.equal(o[1]!.situacao, 'não encontrada');
  assert.equal(o[0]!.situacao, null);
  assert.equal(o[4]!.nome, 'Terminal');
});

test('opcoesNovoTerminal com a procura incompleta: a que ficou em dúvida pode ser escolhida e diz que não deu para conferir', () => {
  const o = opcoesNovoTerminal([
    { tipo: 'claude', nome: 'Claude Code', caminho: 'C:/c', emDuvida: false },
    { tipo: 'codex', nome: 'Codex', caminho: null, emDuvida: true },
    { tipo: 'gemini', nome: 'Gemini', caminho: null, emDuvida: false },
  ]);
  assert.deepEqual(o.slice(0, 3).map((x) => [x.disponivel, x.situacao]), [[true, null], [true, 'não deu para conferir'], [false, 'não encontrada']]);
});

test('opcoesNovoTerminal antes de a procura pelas CLIs terminar: todas podem ser escolhidas', () => {
  const o = opcoesNovoTerminal(null);
  assert.deepEqual(o.map((x) => x.tipo), ['claude', 'codex', 'gemini', 'opencode', 'comum']);
  assert.ok(o.every((x) => x.disponivel && x.situacao === null));
});

const conta = (id: string, nome: string, ia: Conta['ia'] = 'claude'): Conta => ({ id, ia, nome, modelo: null, esforco: null });
const TRABALHO = 'aaaaaaaa-0000-4000-8000-000000000001';
const PESSOAL = 'aaaaaaaa-0000-4000-8000-000000000002';
const NO_CODEX = 'bbbbbbbb-0000-4000-8000-000000000001';

test('opcoesNovoTerminal com contas: uma opção por conta, a da pasta primeiro e marcada; com uma conta só, como antes', () => {
  const contas = [conta('claude', 'Principal'), conta(TRABALHO, 'Trabalho'), conta(PESSOAL, 'Pessoal'), conta('codex', 'Principal', 'codex')];
  const daIa = (ia: string): Conta[] => contas.filter((c) => c.ia === ia);
  const o = opcoesNovoTerminal(null, daIa, (ia) => (ia === 'claude' ? PESSOAL : ia));
  assert.deepEqual(o.map((x) => [x.tipo, x.conta, x.nome, x.daPasta]), [
    ['claude', PESSOAL, 'Claude Code · Pessoal', true], ['claude', 'claude', 'Claude Code · Principal', false], ['claude', TRABALHO, 'Claude Code · Trabalho', false],
    ['codex', null, 'Codex', false], ['gemini', null, 'Gemini', false], ['opencode', null, 'OpenCode', false], ['comum', null, 'Terminal', false],
  ]);
  // A situação da CLI vale para todas as contas dela.
  const sem = opcoesNovoTerminal([{ tipo: 'codex', nome: 'Codex', caminho: 'C:/x', emDuvida: false }], daIa, (ia) => ia);
  assert.deepEqual(sem.filter((x) => x.tipo === 'claude').map((x) => [x.nome, x.disponivel, x.situacao, x.daPasta]), [
    ['Claude Code · Principal', false, 'não encontrada', true], ['Claude Code · Trabalho', false, 'não encontrada', false], ['Claude Code · Pessoal', false, 'não encontrada', false],
  ]);
  // A conta da pasta que não está entre as lidas (saiu agora): nenhuma marcada, na ordem da tela.
  assert.deepEqual(opcoesNovoTerminal(null, daIa, () => 'cccccccc-0000-4000-8000-000000000009').filter((x) => x.tipo === 'claude').map((x) => [x.conta, x.daPasta]),
    [['claude', false], [TRABALHO, false], [PESSOAL, false]]);
  // Duas contas no Codex também; a IA sem contas, nunca.
  const comCodex = [...contas, conta(NO_CODEX, 'Casa', 'codex'), conta('gemini', 'Principal', 'gemini')];
  const o2 = opcoesNovoTerminal(null, (ia) => comCodex.filter((c) => c.ia === ia), (ia) => ia);
  assert.deepEqual(o2.filter((x) => x.tipo === 'codex' || x.tipo === 'gemini').map((x) => x.nome), ['Codex · Principal', 'Codex · Casa', 'Gemini']);
  // Sem contas lidas: como antes das contas.
  assert.deepEqual(opcoesNovoTerminal(null).map((x) => [x.tipo, x.conta, x.daPasta]), [
    ['claude', null, false], ['codex', null, false], ['gemini', null, false], ['opencode', null, false], ['comum', null, false],
  ]);
});

test('chaveDaOpcao: a CLI e a conta; sem conta, só a CLI', () => {
  assert.equal(chaveDaOpcao({ tipo: 'claude', conta: TRABALHO }), `claude:${TRABALHO}`);
  assert.equal(chaveDaOpcao({ tipo: 'claude', conta: null }), 'claude:');
  assert.notEqual(chaveDaOpcao({ tipo: 'claude', conta: 'claude' }), chaveDaOpcao({ tipo: 'claude', conta: null }));
});

test('deveRedimensionar nunca manda tamanho zero, inválido ou repetido', () => {
  assert.equal(deveRedimensionar(null, { cols: 80, rows: 24 }), true);
  assert.equal(deveRedimensionar({ cols: 80, rows: 24 }, { cols: 80, rows: 24 }), false);
  assert.equal(deveRedimensionar({ cols: 80, rows: 24 }, { cols: 100, rows: 24 }), true);
  assert.equal(deveRedimensionar(null, { cols: 0, rows: 24 }), false);
  assert.equal(deveRedimensionar(null, { cols: 80, rows: 0 }), false);
  assert.equal(deveRedimensionar(null, { cols: Number.NaN, rows: 24 }), false);
});

test('temaXterm usa os tokens do tema e corrige branco/preto em tema claro', () => {
  const tokens: Record<string, string> = {
    '--fundo': '#111111', '--texto': '#eeeeee', '--suave': '#aaaaaa', '--acento': '#5865f2', '--acento-texto': '#a5adff',
    '--verde': '#00ff00', '--amarelo': '#ffff00', '--vermelho': '#ff0000', '--borda': '#444444', '--azul': '#5eb7f3', '--magenta': '#e39bdd',
  };
  const ler = (t: string): string => tokens[t] ?? '';
  const escuro = temaXterm(ler, false);
  assert.equal(escuro.background, '#111111');
  assert.equal(escuro.foreground, '#eeeeee');
  assert.equal(escuro.cursor, '#eeeeee');
  assert.equal(escuro.red, '#ff0000');
  assert.equal(escuro.green, '#00ff00');
  assert.equal(escuro.yellow, '#ffff00');
  assert.equal(escuro.blue, '#5eb7f3');
  assert.equal(escuro.magenta, '#e39bdd');
  assert.equal(escuro.selectionBackground, '#5865f266');
  assert.equal(escuro.white, undefined); // escuro: mantém o branco padrão do xterm
  const claro = temaXterm(ler, true);
  assert.equal(claro.white, '#aaaaaa');
  assert.equal(claro.brightWhite, '#eeeeee');
  assert.equal(claro.black, '#eeeeee');
  // token ausente não vira cor inválida
  const vazio = temaXterm(() => '', false);
  assert.equal(vazio.background, undefined);
  assert.equal(vazio.selectionBackground, undefined);
});

test('estadoAoMontar: o instantâneo do main vence; null (ainda sem estado) mantém o atual', () => {
  assert.equal(estadoAoMontar(null, 'encerrado'), 'encerrado');
  assert.equal(estadoAoMontar('ocupado', 'pergunta'), 'pergunta');
  assert.equal(estadoAoMontar('ocupado', null), 'ocupado');
  assert.equal(estadoAoMontar(null, null), null);
});

test('terminal sem PTY (encerrado) fecha sem confirmar e explica como continuar', () => {
  const e = estadoAoMontar(null, 'encerrado');
  assert.equal(precisaConfirmarFechar(e), false);
  assert.match(notaDoEstado(e) ?? '', /novo terminal/);
});

test('colaDoNavegador: só Ctrl+Shift+V, que o navegador colaria por conta própria; Ctrl+V continua indo para a CLI', () => {
  const t = (keyCode: number, mods: string) =>
    ({ keyCode, ctrlKey: mods.includes('c'), shiftKey: mods.includes('s'), altKey: mods.includes('a'), metaKey: mods.includes('w') });
  assert.equal(colaDoNavegador(t(86, 'cs')), true);
  for (const [codigo, mods] of [[86, 'c'], [86, 's'], [86, ''], [86, 'csa'], [86, 'csw'], [67, 'cs'], [78, 'cs']] as const) assert.equal(colaDoNavegador(t(codigo, mods)), false, `${codigo} ${mods}`);
});

test('textoRamo: ramo lido, sem git e qualquer falha silenciosa como "sem git"', () => {
  assert.equal(textoRamo({ ok: true, dados: 'main' }), 'ramo main');
  assert.equal(textoRamo({ ok: true, dados: '0123456' }), 'ramo 0123456');
  assert.equal(textoRamo({ ok: true, dados: null }), 'sem git');
  assert.equal(textoRamo({ ok: false, erro: 'Projeto não encontrado.' }), 'sem git');
  assert.equal(textoRamo(null), 'sem git');
});

test('ehRespostaAutomatica reconhece só respostas do terminal, não digitação', () => {
  for (const r of ['\x1b[24;1R', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[0n', '\x1b[?2004;2$y', '\x1b[?0u',
    '\x1b]11;rgb:1e1e/1f1f/2323\x1b\\', '\x1b]10;rgb:ffff/ffff/ffff\x07', '\x1b[24;1R\x1b[?1;2c']) {
    assert.equal(ehRespostaAutomatica(r), true, JSON.stringify(r));
  }
  for (const d of ['', 'a', '\r', 'ls\r', '\x1b', '\x1b[A', '\x1b[15~', '\x1b[24;1Rx', '\x1b[200~colado\x1b[201~']) {
    assert.equal(ehRespostaAutomatica(d), false, JSON.stringify(d));
  }
});

test('aceitaEntrada: terminal encerrado ou indisponível não recebe digitação', () => {
  for (const e of ['ocupado', 'ocioso', 'pergunta', null] as const) assert.equal(aceitaEntrada(e), true, String(e));
  assert.equal(aceitaEntrada('encerrado'), false);
  assert.equal(aceitaEntrada('indisponivel'), false);
});

test('cores ANSI definidas pelo app têm contraste >= 4,5:1 sobre o fundo do terminal nos 13 temas', () => {
  for (const t of TEMAS) {
    const tema = temaXterm(lerTokenDe(t), !t.escuro) as Record<string, string | undefined>;
    assert.equal(tema.background, t.fundo, t.id);
    assert.ok(razaoContraste(tema.foreground!, t.fundo) >= 4.5, `${t.id} foreground`);
    const definidas = CORES_ANSI.filter((k) => tema[k] !== undefined);
    // claro: as 16 cores; escuro: todas menos preto/branco/branco-claro (padrão do xterm, feitas para fundo escuro)
    assert.equal(definidas.length, t.escuro ? 13 : 16, `${t.id}: ${definidas.join(',')}`);
    for (const k of definidas) {
      const r = razaoContraste(tema[k]!, t.fundo);
      assert.ok(r >= 4.5, `${t.id} ${k} ${tema[k]} ${r.toFixed(2)}`);
    }
  }
});
