import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chavePainel, focoNaFila, modeloPaineis, ordemDoPainel, restoDaFila, rolagemDaFila, rotuloDoTitulo, rotuloNaFila, vistaAposFechar,
} from '../src/renderer/telas/paineis-logica.ts';
import type { TerminalReg } from '../src/main/db.ts';
import { TIPOS_CLI, type EstadoTerminal, type TipoCli } from '../src/shared/eventos.ts';
import { ROTULO_CLI } from '../src/shared/nome-terminal.ts';

const reg = (id: string, tipo: TipoCli, n: number, nome: string | null = null): TerminalReg =>
  ({ id, projetoId: 1, tipo, titulo: `${n} · ${ROTULO_CLI[tipo]}`, criadoEm: n, nome });
const semEstado = () => null;
const semLembranca = () => undefined;

test('um painel por CLI com terminal, na ordem fixa das CLIs, com os terminais na ordem de criação', () => {
  const m = modeloPaineis([reg('a', 'comum', 1), reg('c', 'claude', 3), reg('x', 'codex', 4), reg('b', 'claude', 2)], semEstado, semLembranca);
  assert.deepEqual(m.map((p) => [p.tipo, p.rotulo, p.itens.map((i) => i.id)]), [
    ['claude', 'Claude Code', ['b', 'c']], ['codex', 'Codex', ['x']], ['comum', 'Terminal', ['a']],
  ]);
  assert.deepEqual(modeloPaineis([], semEstado, semLembranca), []);
  const todos = modeloPaineis([...TIPOS_CLI].reverse().map((t, i) => reg(t, t, i + 1)), semEstado, semLembranca);
  assert.deepEqual(todos.map((p) => p.tipo), TIPOS_CLI);
});

test('terminal à vista: o último visto, se ainda existe; senão o criado por último', () => {
  const regs = [reg('a', 'claude', 1), reg('b', 'claude', 2), reg('c', 'claude', 3), reg('x', 'codex', 4)];
  const vista = (lembrado?: string): string => modeloPaineis(regs, semEstado, (t) => (t === 'claude' ? lembrado : undefined))[0]!.vista.id;
  assert.equal(vista('a'), 'a');
  assert.equal(vista('fechado'), 'c');
  assert.equal(vista(undefined), 'c');
  assert.equal(vista('x'), 'c'); // de outra CLI: não vale neste painel
  // criados no mesmo instante: a ordem recebida (a do banco), e à vista o último dela
  const juntos = [{ ...reg('p', 'codex', 1), criadoEm: 9 }, { ...reg('q', 'codex', 2), criadoEm: 9 }];
  const [m] = modeloPaineis(juntos, semEstado, semLembranca);
  assert.deepEqual(m!.itens.map((i) => i.id), ['p', 'q']);
  assert.equal(m!.vista.id, 'q');
});

test('terminal no painel: número e nome próprio (o da CLI já está no título do painel) e o nome completo', () => {
  const vista = (t: TerminalReg) => modeloPaineis([t], () => 'ocioso', semLembranca)[0]!.vista;
  assert.deepEqual(vista(reg('a', 'claude', 2)), { id: 'a', numero: '2', nome: null, titulo: 'Claude Code', estado: 'ocioso' });
  assert.deepEqual(vista(reg('a', 'claude', 2, 'Corrigir login')), { id: 'a', numero: '2', nome: 'Corrigir login', titulo: 'Claude Code - Corrigir login', estado: 'ocioso' });
  // título gravado sem número: o título é o nome
  assert.deepEqual(vista({ ...reg('a', 'comum', 1), titulo: 'Meu terminal' }), { id: 'a', numero: null, nome: 'Meu terminal', titulo: 'Terminal - Meu terminal', estado: 'ocioso' });
});

test('nome completo: o número só entra com mais de um terminal da mesma CLI', () => {
  const titulos = (regs: TerminalReg[]): string[] => modeloPaineis(regs, semEstado, semLembranca).flatMap((p) => p.itens.map((i) => i.titulo));
  const a = reg('a', 'claude', 1, 'Ajustar relatório');
  const x = reg('x', 'codex', 2, 'revisor');
  assert.deepEqual(titulos([a, x]), ['Claude Code - Ajustar relatório', 'Codex - revisor']);
  assert.deepEqual(titulos([a, x, reg('b', 'claude', 3)]), ['Claude Code #1 - Ajustar relatório', 'Claude Code #3', 'Codex - revisor']);
});

test('pedindo: só conta quem precisa de resposta fora da vista; o da vista já mostra o próprio status', () => {
  const regs = [reg('a', 'claude', 1), reg('b', 'claude', 2), reg('c', 'claude', 3), reg('x', 'codex', 4)];
  const com = (pergunta: string[], vista = 'a'): number[] =>
    modeloPaineis(regs, (id) => (pergunta.includes(id) ? 'pergunta' : 'ocioso'), () => vista).map((p) => p.pedindo);
  assert.deepEqual(com([]), [0, 0]);
  assert.deepEqual(com(['a']), [0, 0]);
  assert.deepEqual(com(['b']), [1, 0]);
  assert.deepEqual(com(['a', 'b', 'c']), [2, 0]);
  assert.deepEqual(com(['x']), [0, 0]); // outro painel, e ele mesmo está à vista
});

test('rotuloDoTitulo: CLI, quantidade e quantos precisam de resposta, com singular e plural', () => {
  assert.equal(rotuloDoTitulo('Claude Code', 2, 0), 'Claude Code, 2 terminais');
  assert.equal(rotuloDoTitulo('Claude Code', 2, 1), 'Claude Code, 2 terminais, 1 precisa da sua resposta');
  assert.equal(rotuloDoTitulo('Codex', 5, 3), 'Codex, 5 terminais, 3 precisam da sua resposta');
});

test('rotuloNaFila: nome completo e status em texto (na fila o status é só um ponto)', () => {
  const item = (estado: EstadoTerminal | null, nome: string | null = null) =>
    modeloPaineis([reg('z', 'claude', 1), reg('a', 'claude', 2, nome)], () => estado, () => 'a')[0]!.vista;
  assert.equal(rotuloNaFila(item('ocioso', 'Corrigir login')), 'Claude Code #2 - Corrigir login, Aguardando');
  assert.equal(rotuloNaFila(item('pergunta')), 'Claude Code #2, Precisa da sua resposta');
  assert.equal(rotuloNaFila(item(null)), 'Claude Code #2, Sem status ainda');
});

test('vistaAposFechar: o da vista dá lugar ao seguinte, senão ao anterior; fechar outro não troca a vista', () => {
  assert.equal(vistaAposFechar(['a', 'b', 'c'], 'b', 'b'), 'c');
  assert.equal(vistaAposFechar(['a', 'b', 'c'], 'c', 'c'), 'b');
  assert.equal(vistaAposFechar(['a'], 'a', 'a'), null);
  assert.equal(vistaAposFechar(['a', 'b', 'c'], 'b', 'a'), 'b');
});

test('ordemDoPainel: a das CLIs; o que não é painel de CLI nunca conta como posterior', () => {
  const ordens = TIPOS_CLI.map(ordemDoPainel);
  assert.deepEqual(ordens, [...ordens].sort((a, b) => a - b));
  for (const k of [undefined, '', 'subagente-1']) assert.ok(ordemDoPainel(k) < ordemDoPainel('claude'), String(k));
});

test('chavePainel separa projetos e CLIs', () => {
  assert.equal(new Set([chavePainel(1, 'claude'), chavePainel(2, 'claude'), chavePainel(1, 'codex')]).size, 3);
  assert.equal(chavePainel(1, 'claude'), chavePainel(1, 'claude'));
});

test('focoNaFila: item que continua mantém o foco; o removido passa ao seguinte, senão ao anterior', () => {
  assert.equal(focoNaFila(['a', 'b', 'c'], ['a', 'b', 'c', 'd'], 'b'), 'b');
  assert.equal(focoNaFila(['a', 'b', 'c'], ['a', 'c'], 'b'), 'c');
  assert.equal(focoNaFila(['a', 'b', 'c'], ['a', 'b'], 'c'), 'b');
  assert.equal(focoNaFila(['a', 'b', 'c', 'd'], ['a', 'd'], 'b'), 'd'); // dois saíram de uma vez
  assert.equal(focoNaFila(['a', 'b', 'c'], ['a'], 'c'), 'a');
  assert.equal(focoNaFila(['a'], [], 'a'), null);
});

test('rolagemDaFila: não mexe se o item já está à vista; senão rola o mínimo, com o vizinho aparecendo', () => {
  const em = (rolagem: number, inicio: number, fim: number, largura = 200): number => rolagemDaFila({ rolagem, largura }, { inicio, fim });
  assert.equal(em(0, 50, 100), 0);
  assert.equal(em(0, 300, 350), 350 + 22 - 200); // à direita
  assert.equal(em(400, 300, 350), 300 - 22); // à esquerda
  assert.equal(em(40, 0, 50), 0); // o primeiro: até o começo
  // fila estreita: a folga encolhe para o item caber inteiro
  assert.equal(em(0, 100, 150, 60), 95);
  // item maior que a fila: o começo (onde está o número), venha de que lado vier
  assert.equal(em(0, 100, 300, 60), 100);
  assert.equal(em(500, 100, 300, 60), 100);
});

test('rolagemDaFila: em qualquer largura e posição o item fica inteiro à vista, se couber', () => {
  for (const largura of [46, 63, 106, 200, 600]) for (const item of [32, 46, 66, 92]) for (let n = 0; n < 12; n++) for (const rolagem of [0, 37, 250, 900]) {
    const r = rolagemDaFila({ rolagem, largura }, { inicio: n * item, fim: (n + 1) * item });
    assert.ok(r <= n * item, 'começo à vista');
    if (item <= largura) assert.ok((n + 1) * item <= r + largura + 1e-9, `fim à vista ${largura} ${item} ${n}`);
    assert.equal(rolagemDaFila({ rolagem: r, largura }, { inicio: n * item, fim: (n + 1) * item }), r, 'estável');
  }
});

test('restoDaFila: avisa o lado que tem terminais escondidos', () => {
  assert.deepEqual(restoDaFila({ rolagem: 0, largura: 200, total: 200 }), { antes: false, depois: false });
  assert.deepEqual(restoDaFila({ rolagem: 0, largura: 200, total: 500 }), { antes: false, depois: true });
  assert.deepEqual(restoDaFila({ rolagem: 100, largura: 200, total: 500 }), { antes: true, depois: true });
  assert.deepEqual(restoDaFila({ rolagem: 300, largura: 200, total: 500 }), { antes: true, depois: false });
  assert.deepEqual(restoDaFila({ rolagem: 299.5, largura: 200, total: 500 }), { antes: true, depois: false }); // zoom fracionário
});
