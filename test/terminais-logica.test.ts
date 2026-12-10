import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aceitaEntrada, anuncioDeTransicao, aposReproducao, atalhoAreaTransferencia, avisoDeEncerrados, criarRegistroEstados,
  deveRedimensionar, dicaDoTerminal, ehRespostaAutomatica, estadoAoMontar, notaDoEstado, opcoesNovoTerminal,
  precisaConfirmarFechar, textoRamo,
} from '../src/renderer/telas/terminais-logica.ts';
import { CORES_ANSI, temaXterm } from '../src/renderer/componentes/xterm-tema.ts';
import { TEMAS, razaoContraste } from '../src/shared/temas.ts';
import type { Evento } from '../src/shared/eventos.ts';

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

test('avisoDeEncerrados: um aviso só, com os nomes ou, se forem muitos, a quantidade', () => {
  assert.equal(avisoDeEncerrados([]), null);
  assert.equal(avisoDeEncerrados(['Claude Code - Corrigir login do app']), 'Claude Code - Corrigir login do app foi encerrado');
  assert.equal(avisoDeEncerrados(['Claude Code #1', 'Codex - testes']), 'Claude Code #1 e Codex - testes foram encerrados');
  assert.equal(avisoDeEncerrados(['Codex #1', 'Codex #2', 'Codex #3']), 'Codex #1, Codex #2 e Codex #3 foram encerrados');
  assert.equal(avisoDeEncerrados(['Codex #1', 'Codex #2', 'Codex #3', 'Codex #4']), '4 terminais foram encerrados');
});

test('dicaDoTerminal: vivo explica a digitação; encerrado ou indisponível avisa que é só leitura', () => {
  const vivo = dicaDoTerminal(true);
  assert.match(vivo, /^Digite direto no terminal\./);
  assert.match(vivo, /F6 sai do terminal para a aba dele/); // a única saída pelo teclado, e só é dita aqui
  assert.match(vivo, /Ctrl\+Shift\+V cola/);
  const morto = dicaDoTerminal(false);
  assert.match(morto, /^Terminal somente leitura: a digitação é ignorada\./);
  assert.doesNotMatch(morto, /Digite direto/);
  assert.doesNotMatch(morto, /cola/); // nada a colar num terminal que não recebe entrada
  assert.match(morto, /F6 sai do terminal/);
  assert.match(morto, /Ctrl\+Shift\+C copia/);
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
    { tipo: 'claude', nome: 'Claude Code', caminho: 'C:/c' },
    { tipo: 'gemini', nome: 'Gemini', caminho: null },
  ]);
  assert.deepEqual(o.map((x) => x.tipo), ['claude', 'codex', 'gemini', 'opencode', 'comum']);
  assert.deepEqual(o.map((x) => x.disponivel), [true, false, false, false, true]);
  assert.equal(o[1]!.situacao, 'não encontrada');
  assert.equal(o[0]!.situacao, null);
  assert.equal(o[4]!.nome, 'Terminal');
});

test('opcoesNovoTerminal antes de a procura pelas CLIs terminar: todas podem ser escolhidas', () => {
  const o = opcoesNovoTerminal(null);
  assert.deepEqual(o.map((x) => x.tipo), ['claude', 'codex', 'gemini', 'opencode', 'comum']);
  assert.ok(o.every((x) => x.disponivel && x.situacao === null));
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
    '--verde': '#00ff00', '--amarelo': '#ffff00', '--vermelho': '#ff0000', '--borda': '#444444',
  };
  const ler = (t: string): string => tokens[t] ?? '';
  const escuro = temaXterm(ler, false);
  assert.equal(escuro.background, '#111111');
  assert.equal(escuro.foreground, '#eeeeee');
  assert.equal(escuro.cursor, '#eeeeee');
  assert.equal(escuro.red, '#ff0000');
  assert.equal(escuro.green, '#00ff00');
  assert.equal(escuro.yellow, '#ffff00');
  assert.equal(escuro.blue, '#a5adff');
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

test('atalhoAreaTransferencia: Ctrl+Shift+C copia e Ctrl+Shift+V cola; o resto segue para a CLI', () => {
  const t = (key: string, code: string, mod: { ctrl?: boolean; shift?: boolean; alt?: boolean; meta?: boolean } = {}) => ({
    type: 'keydown', key, code, ctrlKey: !!mod.ctrl, shiftKey: !!mod.shift, altKey: !!mod.alt, metaKey: !!mod.meta,
  });
  assert.equal(atalhoAreaTransferencia(t('C', 'KeyC', { ctrl: true, shift: true })), 'copiar');
  assert.equal(atalhoAreaTransferencia(t('V', 'KeyV', { ctrl: true, shift: true })), 'colar');
  // layout que muda a letra: vale a tecla física
  assert.equal(atalhoAreaTransferencia(t('с', 'KeyC', { ctrl: true, shift: true })), 'copiar');
  assert.equal(atalhoAreaTransferencia({ ...t('V', 'KeyV', { ctrl: true, shift: true }), type: 'keyup' }), 'colar');
  // Ctrl+C (interromper), Ctrl+V, Ctrl+Alt+Shift+C, F6 e letras soltas não são atalhos do app
  assert.equal(atalhoAreaTransferencia(t('c', 'KeyC', { ctrl: true })), null);
  assert.equal(atalhoAreaTransferencia(t('v', 'KeyV', { ctrl: true })), null);
  assert.equal(atalhoAreaTransferencia(t('C', 'KeyC', { ctrl: true, shift: true, alt: true })), null);
  assert.equal(atalhoAreaTransferencia(t('C', 'KeyC', { ctrl: true, shift: true, meta: true })), null);
  assert.equal(atalhoAreaTransferencia(t('F6', 'F6')), null);
  assert.equal(atalhoAreaTransferencia(t('C', 'KeyC', { shift: true })), null);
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

const kebab = (s: string): string => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

test('cores ANSI definidas pelo app têm contraste >= 4,5:1 sobre o fundo do terminal nos 10 temas', () => {
  for (const t of TEMAS) {
    const valores = t as unknown as Record<string, string>;
    const ler = (token: string): string => {
      const chave = Object.keys(valores).find((k) => '--' + kebab(k) === token);
      return chave ? valores[chave]! : '';
    };
    const tema = temaXterm(ler, !t.escuro) as Record<string, string | undefined>;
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
