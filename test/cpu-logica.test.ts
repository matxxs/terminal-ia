import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LUGAR, textoCpu, type EstadoCpu } from '../src/renderer/telas/cpu-logica.ts';
import type { EstadoTerminal, TipoCli } from '../src/shared/eventos.ts';

const t = (id: string, tipo: TipoCli, titulo: string, estado: EstadoTerminal | null = 'ocioso') => ({ id, tipo, titulo, estado });
const CLAUDE = t('a', 'claude', 'Claude Code - Corrigir login');
const CODEX = t('b', 'codex', 'Codex');
const COMUM = t('c', 'comum', 'Terminal');
const ligada = (porTerminal: Record<string, number> = {}, indisponivel = false): EstadoCpu => ({ ligada: true, indisponivel, porTerminal });
/** Sem o que guarda, no começo, o lugar dos algarismos que faltam. */
const visto = (terminais: Parameters<typeof textoCpu>[0], e: EstadoCpu) => {
  const r = textoCpu(terminais, e);
  return r && [r.completa, r.soma].map((s) => s.slice(s.lastIndexOf('CPU')));
};

test('desligada, ou sem nenhum terminal rodando no projeto: nada no rodapé', () => {
  assert.equal(textoCpu([CLAUDE], { ligada: false, indisponivel: true, porTerminal: { a: 8 } }), null);
  assert.equal(textoCpu([], ligada({ a: 8 })), null);
  assert.equal(textoCpu([{ ...CLAUDE, estado: 'encerrado' }, { ...CODEX, estado: 'indisponivel' }], ligada({ a: 8, b: 4 })), null);
});

test('por CLI, a soma dos terminais do projeto, na mesma ordem sempre, com o terminal comum; estreito, a soma de tudo', () => {
  const outro = t('d', 'claude', 'Claude Code #2');
  assert.deepEqual(visto([COMUM, CODEX, CLAUDE, outro], ligada({ a: 5.2, b: 4, c: 2.4, d: 3, deOutroProjeto: 50 })),
    ['CPU: Claude Code 8% · Codex 4% · Terminal 2%', 'CPU 15%']);
});

test('dica e leitor de tela: o valor de cada terminal, pelo nome', () => {
  const r = textoCpu([CLAUDE, CODEX], ligada({ a: 7.9, b: 4 }))!;
  assert.equal(r.dica, 'Claude Code - Corrigir login: 7,9%\nCodex: 4%');
  assert.equal(r.leitor, 'CPU: Claude Code - Corrigir login: 7,9%; Codex: 4%');
});

test('até o primeiro valor: medindo, nunca 0%', () => {
  const r = textoCpu([CLAUDE, CODEX], ligada())!;
  assert.deepEqual([r.completa, r.soma], ['CPU: medindo…', 'CPU: medindo…']);
  assert.equal(r.dica, 'Claude Code - Corrigir login: medindo…\nCodex: medindo…');
});

test('terminal que ainda não veio na medida: fica fora da soma; se a CLI não tem nenhum valor, medindo', () => {
  const novo = t('d', 'claude', 'Claude Code #2');
  assert.deepEqual(visto([CLAUDE, novo, CODEX], ligada({ a: 8 })), ['CPU: Claude Code 8% · Codex medindo…', 'CPU 8%']);
  assert.match(textoCpu([CLAUDE, novo], ligada({ a: 8 }))!.dica, /Claude Code #2: medindo…$/);
  assert.deepEqual(visto([CLAUDE], ligada({ a: 0 })), ['CPU: Claude Code 0%', 'CPU 0%']); // medido e parado é 0
});

test('terminal que terminou sai da conta, mesmo com um valor antigo', () => {
  assert.deepEqual(visto([CLAUDE, { ...CODEX, estado: 'encerrado' }], ligada({ a: 8, b: 4 })), ['CPU: Claude Code 8%', 'CPU 8%']);
});

test('nenhuma soma passa de 100%', () => {
  const outro = t('d', 'claude', 'Claude Code #2');
  assert.deepEqual(visto([CLAUDE, outro, CODEX], ligada({ a: 70, d: 60, b: 30 })), ['CPU: Claude Code 100% · Codex 30%', 'CPU 100%']);
});

test('indisponível: diz isso, e a dica explica como tentar de novo', () => {
  for (const terminais of [[CLAUDE], []]) {
    const r = textoCpu(terminais, ligada({}, true))!;
    assert.deepEqual([r.completa, r.soma], ['CPU indisponível', 'CPU indisponível']);
    assert.match(r.dica, /Configurações/);
    assert.equal(r.leitor, `CPU indisponível. ${r.dica}`);
  }
});

const GB = 1024 ** 3;
const COMPUTADOR = { cpu: 71.4, ramUsada: 13.44 * GB, ramTotal: 16 * GB };
const sem = (s: string): string => s.replaceAll(LUGAR, '');

test('com o computador medido: à direita, CPU e RAM do computador; a CPU por IA do projeto vai para a dica, com o total da pasta', () => {
  const r = textoCpu([CLAUDE, CODEX, COMUM], ligada({ a: 5.2, b: 4, c: 2.4 }), COMPUTADOR)!;
  assert.deepEqual([sem(r.completa), sem(r.soma), r.foco], ['Computador: CPU 71% · RAM 84%', 'CPU 71% · RAM 84%', true]);
  assert.equal(r.dica, [
    'Computador inteiro: CPU 71% · memória em uso 13,4 GB de 16,0 GB',
    'CPU neste projeto: 12% (Claude Code 5% · Codex 4% · Terminal 2%)',
    'Claude Code - Corrigir login: 5,2%', 'Codex: 4%', 'Terminal: 2,4%',
  ].join('\n'));
  assert.equal(r.leitor, 'Computador inteiro: CPU 71%, RAM 84%, 13,4 GB de 16,0 GB. CPU neste projeto: 12%; Claude Code - Corrigir login: 5,2%; Codex: 4%; Terminal: 2,4%');
  const medindo = textoCpu([CLAUDE], ligada(), { cpu: 3 })!;
  assert.equal(medindo.dica, 'Computador inteiro: CPU 3% · memória medindo…\nCPU neste projeto: medindo…\nClaude Code - Corrigir login: medindo…');
});

test('a dica do Computador traz o total do projeto, igual ao da faixa da pasta, mesmo quando as partes arredondadas não somam', () => {
  const r = textoCpu([CLAUDE, CODEX, COMUM], ligada({ a: 10.4, b: 10.4, c: 10.4 }), COMPUTADOR)!;
  assert.equal(r.dica.split('\n')[1], 'CPU neste projeto: 31% (Claude Code 10% · Codex 10% · Terminal 10%)');
  // Somar em décimos, como a faixa: 0,1 + 4,1 + 0,3 em ponto flutuante daria 4,4999… (4%); o certo é 4,5 (5%). E nunca passa de 100%.
  assert.match(textoCpu([CLAUDE, CODEX, COMUM], ligada({ a: 0.1, b: 4.1, c: 0.3 }), COMPUTADOR)!.dica, /^CPU neste projeto: 5% /m);
  assert.match(textoCpu([CLAUDE, CODEX], ligada({ a: 70, b: 50 }), COMPUTADOR)!.dica, /^CPU neste projeto: 100% /m);
});

test('computador sem a CPU (só há uma leitura) ou sem a RAM: reticências, nunca 0%; sem o computador (null), a barra de antes', () => {
  assert.equal(sem(textoCpu([CLAUDE], ligada({ a: 3 }), { ramUsada: 4 * GB, ramTotal: 16 * GB })!.completa), 'Computador: CPU … · RAM 25%');
  assert.equal(sem(textoCpu([CLAUDE], ligada({ a: 3 }), { cpu: 7 })!.soma), 'CPU 7% · RAM …');
  const r = textoCpu([CLAUDE, CODEX], ligada({ a: 8, b: 4 }), null)!;
  assert.deepEqual([sem(r.completa), r.foco], ['CPU: Claude Code 8% · Codex 4%', false]);
});

test('medindo o computador (ao abrir, depois de mexer numa caixa ou com os números velhos): a forma do Computador, com reticências, e o foco fica', () => {
  for (const porTerminal of [{}, { a: 8 }] as Record<string, number>[]) {
    const r = textoCpu([CLAUDE, CODEX], ligada(porTerminal), {})!;
    assert.deepEqual([r.completa, r.soma, r.foco], ['Computador: CPU … · RAM …', 'CPU … · RAM …', true], JSON.stringify(porTerminal));
    assert.equal(r.dica.split('\n')[0], 'Computador inteiro: CPU medindo… · memória medindo…');
  }
  const r = textoCpu([CLAUDE, CODEX], ligada(), {})!;
  assert.deepEqual(r.dica.split('\n'), ['Computador inteiro: CPU medindo… · memória medindo…', 'CPU neste projeto: medindo…',
    'Claude Code - Corrigir login: medindo…', 'Codex: medindo…']);
  assert.equal(r.leitor, 'Computador inteiro: CPU medindo…, RAM medindo…. CPU neste projeto: medindo…; Claude Code - Corrigir login: medindo…; Codex: medindo…');
  assert.ok(!/\d/.test(r.soma), 'nenhum número velho');
});

test('com o computador: indisponível e "nenhum terminal rodando" continuam como antes', () => {
  assert.equal(textoCpu([CLAUDE], ligada({ a: 8 }, true), COMPUTADOR)!.completa, 'CPU indisponível');
  assert.equal(textoCpu([{ ...CLAUDE, estado: 'encerrado' }], ligada({ a: 8 }), COMPUTADOR), null);
  assert.equal(textoCpu([CLAUDE], { ligada: false, indisponivel: false, porTerminal: { a: 8 } }, COMPUTADOR), null);
});

test('o texto do computador ocupa o mesmo espaço de 0% a 99%', () => {
  const tamanho = (cpu: number, ram: number): number[] => {
    const r = textoCpu([CLAUDE], ligada({ a: 1 }), { cpu, ramUsada: ram * GB, ramTotal: 100 * GB })!;
    return [r.completa.length, r.soma.length];
  };
  assert.deepEqual(tamanho(3, 5), tamanho(30, 50));
  assert.deepEqual(tamanho(3, 50), tamanho(30, 5));
});

test('de 0% a 99% o texto ocupa o mesmo espaço; o dos algarismos que faltam fica antes de "CPU", sem abrir buracos', () => {
  const r = textoCpu([CLAUDE, CODEX, COMUM], ligada({ a: 11, b: 4, c: 2 }))!;
  assert.deepEqual([r.completa, r.soma], [`${LUGAR}${LUGAR}CPU: Claude Code 11% · Codex 4% · Terminal 2%`, 'CPU 17%']);
  assert.equal(textoCpu([CLAUDE], ligada({ a: 4 }))!.soma, `${LUGAR}CPU 4%`);
  const tamanho = (v: number): number[] => { const r = textoCpu([CLAUDE, CODEX], ligada({ a: v, b: v / 2 }))!; return [r.completa.length, r.soma.length]; };
  assert.deepEqual(tamanho(3), tamanho(20));
  assert.ok(!textoCpu([CLAUDE], ligada({ a: 3 }))!.leitor.includes(LUGAR));
});
