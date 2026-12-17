import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  abaVizinha, contagensDoRodape, modeloAbas, restoDasAbas, rotuloDaAba, situacaoDaAba, temStatus, vistaAposFechar, vistaLembrada,
} from '../src/renderer/telas/abas-logica.ts';
import type { TerminalReg } from '../src/main/db.ts';
import { TIPOS_CLI, type EstadoTerminal, type TipoCli } from '../src/shared/eventos.ts';
import { ROTULO_CLI } from '../src/shared/nome-terminal.ts';

const reg = (id: string, tipo: TipoCli, n: number, nome: string | null = null): TerminalReg =>
  ({ id, projetoId: 1, tipo, titulo: `${n} · ${ROTULO_CLI[tipo]}`, criadoEm: n, nome, conta: null });
const abas = (regs: TerminalReg[], estado: EstadoTerminal | null = 'ocioso') => modeloAbas(regs, () => estado);
const textos = (regs: TerminalReg[]): string[] => abas(regs).map((a) => a.texto.inicio + a.texto.nome + a.texto.numero);
const titulos = (regs: TerminalReg[]): string[] => abas(regs).map((a) => a.titulo);

test('uma aba por terminal, de qualquer CLI, na ordem de criação', () => {
  const m = abas([reg('a', 'comum', 1), reg('c', 'claude', 3), reg('x', 'codex', 4), reg('b', 'claude', 2)]);
  assert.deepEqual(m.map((a) => a.id), ['a', 'b', 'c', 'x']);
  assert.deepEqual(abas([]), []);
  // criados no mesmo instante: a ordem recebida, que é a do banco
  const juntos = [{ ...reg('p', 'codex', 1), criadoEm: 9 }, { ...reg('q', 'gemini', 2), criadoEm: 9 }];
  assert.deepEqual(abas(juntos).map((a) => a.id), ['p', 'q']);
});

test('texto da aba: "Claude - nome"; nas outras CLIs o nome digitado; sem nome, a CLI', () => {
  assert.deepEqual(textos([
    reg('a', 'claude', 1, 'Corrigir login do app'), reg('b', 'claude', 2), reg('c', 'codex', 3), reg('d', 'gemini', 4, 'revisor de PR'), reg('e', 'comum', 5),
  ]), ['Claude - Corrigir login do app', 'Claude Code', 'Codex', 'revisor de PR', 'Terminal']);
  // título gravado sem número: o título é o nome
  assert.deepEqual(textos([{ ...reg('a', 'comum', 1), titulo: 'Meu terminal' }]), ['Meu terminal']);
});

test('próxima aba e aba anterior dão a volta', () => {
  const ids = ['a', 'b', 'c'];
  assert.deepEqual(ids.map((id) => abaVizinha(ids, id, 1)), ['b', 'c', 'a']);
  assert.deepEqual(ids.map((id) => abaVizinha(ids, id, -1)), ['c', 'a', 'b']);
  assert.equal(abaVizinha(['a'], 'a', 1), 'a');
});

test('nome completo, da dica, do leitor de tela, dos avisos e das perguntas: sempre com a CLI inteira', () => {
  assert.deepEqual(titulos([reg('a', 'claude', 1, 'Corrigir login do app'), reg('b', 'codex', 2, 'revisor'), reg('c', 'comum', 3)]),
    ['Claude Code - Corrigir login do app', 'Codex - revisor', 'Terminal']);
});

test('número: só quando dois terminais teriam o mesmo nome, e sempre o do próprio terminal', () => {
  const a = reg('a', 'claude', 1);
  const c = reg('c', 'claude', 3);
  assert.deepEqual(textos([a, reg('x', 'codex', 2)]), ['Claude Code', 'Codex']);
  assert.deepEqual(textos([a, reg('x', 'codex', 2), c]), ['Claude Code #1', 'Codex', 'Claude Code #3']);
  assert.deepEqual(titulos([a, c]), ['Claude Code #1', 'Claude Code #3']);
  assert.deepEqual(textos([reg('p', 'comum', 4), reg('q', 'comum', 7)]), ['Terminal #4', 'Terminal #7']);
  // um ganhou nome: o outro é o único "Claude Code"
  assert.deepEqual(textos([{ ...a, nome: 'Ajustar relatório' }, c]), ['Claude - Ajustar relatório', 'Claude Code']);
  // a mesma conversa aberta duas vezes: sem o número não se saberia qual fechar
  const iguais = [{ ...a, nome: 'Ajustar relatório' }, { ...c, nome: 'Ajustar relatório' }];
  assert.deepEqual(textos(iguais), ['Claude - Ajustar relatório #1', 'Claude - Ajustar relatório #3']);
  assert.deepEqual(titulos(iguais), ['Claude Code #1 - Ajustar relatório', 'Claude Code #3 - Ajustar relatório']);
  // mesmo nome em CLIs diferentes: o logo e o nome completo já separam
  assert.deepEqual(titulos([reg('m', 'codex', 1, 'testes'), reg('n', 'gemini', 2, 'testes')]), ['Codex - testes', 'Gemini - testes']);
});

test('só as CLIs de IA têm status', () => {
  assert.deepEqual(TIPOS_CLI.filter((t) => !temStatus(t)), ['comum']);
});

test('a conta na aba: vem de quem monta, entra no rótulo depois do nome e antes do status; sem ela, como antes', () => {
  const regs = [reg('a', 'claude', 1, 'Corrigir login'), reg('b', 'claude', 2), reg('c', 'comum', 3)];
  const m = modeloAbas(regs, () => 'pergunta', () => null, (t) => (t.tipo === 'claude' ? (t.id === 'a' ? 'Trabalho' : 'Principal') : null));
  assert.deepEqual(m.map((a) => a.conta), ['Trabalho', 'Principal', null]);
  assert.deepEqual(m.map(rotuloDaAba), [
    'Claude Code - Corrigir login, conta Trabalho, Precisa da sua resposta', 'Claude Code, conta Principal, Precisa da sua resposta', 'Terminal',
  ]);
  // O texto da aba não muda: a conta vai num pedaço à parte.
  assert.deepEqual(m.map((a) => a.texto.inicio + a.texto.nome + a.texto.numero), ['Claude - Corrigir login', 'Claude Code', 'Terminal']);
  // Pausada: a conta também.
  const pausada = modeloAbas([reg('a', 'claude', 1)], () => null, () => 'pausada', () => 'Pessoal');
  assert.match(rotuloDaAba(pausada[0]!), /^Claude Code, conta Pessoal, /);
  assert.deepEqual(abas(regs).map((a) => a.conta), [null, null, null]);
});

test('recolhido (grade): vem de quem monta e entra no fim do rótulo, depois do status; sem ele, como antes', () => {
  const regs = [reg('a', 'claude', 1, 'Corrigir login'), reg('b', 'claude', 2), reg('c', 'comum', 3)];
  const m = modeloAbas(regs, () => 'ocioso', () => null, (t) => (t.id === 'b' ? 'Trabalho' : null), (id) => id !== 'a');
  assert.deepEqual(m.map((a) => a.recolhido), [false, true, true]);
  assert.deepEqual(m.map(rotuloDaAba), [
    'Claude Code - Corrigir login, Aguardando', 'Claude Code, conta Trabalho, Aguardando, recolhido', 'Terminal, recolhido',
  ]);
  assert.deepEqual(abas(regs).map((a) => a.recolhido), [false, false, false]);
});

test('rotuloDaAba: nome completo e status; o terminal comum, só o nome', () => {
  const rotulo = (t: TerminalReg, e: EstadoTerminal | null): string => rotuloDaAba(abas([t], e)[0]!);
  const claude = reg('a', 'claude', 2, 'Corrigir login');
  assert.equal(rotulo(claude, 'ocioso'), 'Claude Code - Corrigir login, Aguardando');
  assert.equal(rotulo(claude, 'pergunta'), 'Claude Code - Corrigir login, Precisa da sua resposta');
  assert.equal(rotulo(claude, null), 'Claude Code - Corrigir login, Sem status ainda');
  for (const e of ['ocupado', 'ocioso', 'pergunta', 'encerrado', 'indisponivel', null] as const) assert.equal(rotulo(reg('t', 'comum', 1), e), 'Terminal');
});

test('situacaoDaAba: o que a aba (e a faixa da grade) diz depois do nome; o terminal comum não tem', () => {
  const de = (t: TerminalReg, e: EstadoTerminal | null): string | null => situacaoDaAba(abas([t], e)[0]!);
  const claude = reg('a', 'claude', 2, 'Corrigir login');
  assert.equal(de(claude, 'ocioso'), 'Aguardando');
  assert.equal(de(claude, 'pergunta'), 'Precisa da sua resposta');
  assert.equal(de(claude, null), 'Sem status ainda');
  assert.equal(de(reg('t', 'comum', 1), 'ocupado'), null);
  assert.equal(situacaoDaAba({ ...abas([claude], null)[0]!, retomada: 'pausada' }), 'pausada, retoma ao abrir');
});

test('vistaLembrada: a última à vista no projeto, se ainda existe; senão o terminal criado por último', () => {
  const ids = ['a', 'b', 'c'];
  assert.equal(vistaLembrada(ids, 'a'), 'a');
  assert.equal(vistaLembrada(ids, 'fechado'), 'c');
  assert.equal(vistaLembrada(ids, undefined), 'c');
  assert.equal(vistaLembrada([], 'a'), null);
});

test('vistaAposFechar: a da direita, senão a da esquerda; fechar outra não troca a vista', () => {
  assert.equal(vistaAposFechar(['a', 'b', 'c'], 'b', 'b'), 'c');
  assert.equal(vistaAposFechar(['a', 'b', 'c'], 'c', 'c'), 'b');
  assert.equal(vistaAposFechar(['a'], 'a', 'a'), null);
  assert.equal(vistaAposFechar(['a', 'b', 'c'], 'b', 'a'), 'b');
  assert.equal(vistaAposFechar(['a', 'b', 'c'], 'b', 'c'), 'b');
});

test('contagensDoRodape: total, e só o que não é zero de trabalhando e precisando de resposta', () => {
  const com = (...ts: [TipoCli, EstadoTerminal | null][]) => contagensDoRodape(ts.map(([tipo, estado]) => ({ tipo, estado })));
  assert.deepEqual(com(), { total: 'Nenhum terminal', trabalhando: null, pedindo: null });
  assert.deepEqual(com(['claude', 'ocioso']), { total: '1 terminal', trabalhando: null, pedindo: null });
  assert.deepEqual(com(['claude', 'ocupado'], ['codex', 'pergunta'], ['gemini', 'encerrado'], ['opencode', null]),
    { total: '4 terminais', trabalhando: '1 trabalhando', pedindo: '1 precisa da sua resposta' });
  assert.deepEqual(com(['claude', 'ocupado'], ['codex', 'ocupado'], ['claude', 'pergunta'], ['claude', 'pergunta']),
    { total: '4 terminais', trabalhando: '2 trabalhando', pedindo: '2 precisam da sua resposta' });
  // o terminal comum conta como terminal, mas não tem status
  assert.deepEqual(com(['comum', 'ocupado'], ['comum', 'pergunta']), { total: '2 terminais', trabalhando: null, pedindo: null });
});

test('restoDasAbas: avisa o lado que tem abas escondidas', () => {
  assert.deepEqual(restoDasAbas({ rolagem: 0, largura: 200, total: 200 }), { antes: false, depois: false });
  assert.deepEqual(restoDasAbas({ rolagem: 0, largura: 200, total: 500 }), { antes: false, depois: true });
  assert.deepEqual(restoDasAbas({ rolagem: 100, largura: 200, total: 500 }), { antes: true, depois: true });
  assert.deepEqual(restoDasAbas({ rolagem: 300, largura: 200, total: 500 }), { antes: true, depois: false });
  assert.deepEqual(restoDasAbas({ rolagem: 299.5, largura: 200, total: 500 }), { antes: true, depois: false }); // zoom fracionário
});
