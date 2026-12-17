import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IPty } from '@lydell/node-pty';
import { Banco, type TerminalReg } from '../src/main/db.ts';
import { ESPERA_NOME_MS, NomesDoClaude, nomeDoTitulo } from '../src/main/nome-claude.ts';
import { GerenciadorPty } from '../src/main/pty-manager.ts';
import { eventoValido, type Evento, type TipoCli } from '../src/shared/eventos.ts';
import { MAX_NOME_CONVERSA } from '../src/shared/nome-terminal.ts';

// ---- o que cada título significa ----

test('nomeDoTitulo: as sequências medidas no Claude Code 2.1.341', () => {
  assert.deepEqual(['claude', 'Claude Code', '✳ Claude Code'].map(nomeDoTitulo), [undefined, null, null]);
  assert.deepEqual(['claude', 'Corrigir login do app', '✳ Corrigir login do app'].map(nomeDoTitulo),
    [undefined, 'Corrigir login do app', 'Corrigir login do app']);
});

test('nomeDoTitulo: um símbolo do começo sai, qualquer que seja, só ele e só seguido de espaço', () => {
  for (const s of [
    '◐', '◓', '◑', '◒', '●', '○', '✳', '✢', '✶', '✻', '✽', '·', '•', '*', '∗', '★', '⠂', '⠋', '⠐', '\u2800', '⣿', '✳\ufe0f', '◐\ufe0e',
  ]) {
    assert.equal(nomeDoTitulo(`${s} Corrigir login`), 'Corrigir login', s);
    assert.equal(nomeDoTitulo(`${s} Claude Code`), null, s);
    assert.equal(nomeDoTitulo(s), undefined, `${s} sozinho`);
    assert.equal(nomeDoTitulo(`${s} `), undefined, `${s} e espaço`);
  }
  assert.equal(nomeDoTitulo('*args no Python'), '*args no Python');
  assert.equal(nomeDoTitulo('Somar a * b'), 'Somar a * b');
  for (const n of ['✨ Nova tela', '🚀 Deploy', '❌ Erro no build', '- item', '# título', '#1 bug', '1. passo']) assert.equal(nomeDoTitulo(n), n);
  // só um: o emoji ou o símbolo que é do nome continua
  assert.equal(nomeDoTitulo('✳ 🚀 Deploy'), '🚀 Deploy');
  assert.equal(nomeDoTitulo('◐ ✓ Pronto'), '✓ Pronto');
  assert.equal(nomeDoTitulo('◐◑ Corrigir login'), '◐◑ Corrigir login');
});

test('nomeDoTitulo: nome do programa, caminho de programa ou vazio não dizem nada', () => {
  for (const t of [
    '', '   ', '\u200b', '\x07', '✳ claude', 'claude', 'Claude.EXE', 'claude.cmd', 'C:\\Users\\Ana\\.local\\bin\\claude.exe',
    'C:\\Users\\Ana Maria\\AppData\\Roaming\\npm\\claude.cmd', 'C:\\WINDOWS\\system32\\cmd.exe', 'c:/windows/system32/cmd.exe ',
    'C:\\WINDOWS\\system32\\cmd.exe - claude', '"C:\\Program Files\\nodejs\\node.exe" cli.js', 'Administrador: C:\\WINDOWS\\system32\\cmd.exe',
    '\\\\servidor\\apps\\claude.exe', '/usr/local/bin/claude', '~/.local/bin/claude', '.\\claude',
  ]) assert.equal(nomeDoTitulo(t), undefined, JSON.stringify(t));
  // parecidos que são nomes de verdade
  for (const n of ['CLAUDE.md', 'Claude Code no CI', 'Ajustar claude.exe no PATH', 'Erro em C:\\app\\x.exe', '/compact não funciona', 'src/main']) {
    assert.equal(nomeDoTitulo(n), n);
  }
});

test('nomeDoTitulo: mesma limpeza do nome digitado (controle, direção de texto, invisíveis, espaços)', () => {
  assert.equal(nomeDoTitulo('✳  Corrigir\t login\x00 \u202edo\u2066 app\u200b '), 'Corrigir login do app');
  assert.equal(nomeDoTitulo('ok\ud83d'), 'ok');
  assert.equal(nomeDoTitulo('✳ \u3164'), undefined);
  assert.equal(nomeDoTitulo('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>'); // texto: quem pinta usa textContent
  assert.equal(nomeDoTitulo('إصلاح تسجيل الدخول'), 'إصلاح تسجيل الدخول');
});

test('nomeDoTitulo: comprido é cortado em 80 caracteres, sem partir emoji nem recusar', () => {
  assert.equal(MAX_NOME_CONVERSA, 80);
  assert.equal(nomeDoTitulo('x'.repeat(80)), 'x'.repeat(80));
  assert.equal(nomeDoTitulo('x'.repeat(200)), 'x'.repeat(80));
  assert.equal(nomeDoTitulo('😀'.repeat(81)), '😀'.repeat(80));
  // 👩‍💻 tem 3 caracteres (com a junção), a bandeira 2: ou entram inteiros ou ficam de fora
  assert.equal(nomeDoTitulo('x'.repeat(78) + '👩‍💻 fim'), 'x'.repeat(78));
  assert.equal(nomeDoTitulo('x'.repeat(77) + '👩‍💻 fim'), 'x'.repeat(77) + '👩‍💻');
  assert.equal(nomeDoTitulo('x'.repeat(79) + '🇧🇷'), 'x'.repeat(79));
  assert.equal(nomeDoTitulo('x'.repeat(79) + ' y'), 'x'.repeat(79)); // sem espaço sobrando no fim
  assert.equal(Array.from(nomeDoTitulo('a' + '\u0301'.repeat(500))!).length, 80); // um caractere só, maior que o limite
});

// ---- gravar e avisar ----

const osc = (t: string): string => `\x1b]0;${t}\x07`;

function montar(t: { mock: { timers: { enable(o: { apis: ['setTimeout'] }): void; tick(ms: number): void } } }) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gravados: [string, string | null][] = [];
  const avisos: Evento[] = [];
  const falha = { banco: false, tela: false };
  const nomes = new NomesDoClaude({
    gravar: (id, nome) => { if (falha.banco) throw new Error('database is locked'); gravados.push([id, nome]); },
    avisar: (e) => { if (falha.tela) throw new Error('janela fechada'); avisos.push(e); },
  });
  const passar = (ms = ESPERA_NOME_MS): void => t.mock.timers.tick(ms);
  const nomesAvisados = (): (string | null)[] => avisos.map((e) => (e.tipo === 'terminal.nome' ? e.nome : '?'));
  return { nomes, gravados, avisos, nomesAvisados, falha, passar };
}
const reg = (id: string, nome: string | null = null, tipo: TipoCli = 'claude'): TerminalReg =>
  ({ id, projetoId: 1, tipo, titulo: '1 · Claude Code', criadoEm: 1, nome, conta: null });

test('nome novo: uma gravação e um evento válido; o símbolo girando não repete nada', (t) => {
  const { nomes, gravados, avisos, passar } = montar(t);
  nomes.abrir('a');
  nomes.receber('a', osc('claude') + osc('Claude Code') + osc('✳ Claude Code'));
  passar();
  assert.deepEqual([gravados, avisos], [[], []]); // continua sem nome: nada mudou
  nomes.receber('a', osc('✳ Corrigir login'));
  passar();
  for (let i = 0; i < 200; i++) { nomes.receber('a', osc(`${'✢✳✶✻✽·⠋⠙'[i % 8]} Corrigir login`)); passar(50); }
  assert.deepEqual(gravados, [['a', 'Corrigir login']]);
  assert.equal(avisos.length, 1);
  assert.ok(eventoValido(avisos[0]));
  assert.deepEqual({ ...avisos[0], ts: 0 }, { tipo: 'terminal.nome', terminalId: 'a', nome: 'Corrigir login', ts: 0 });
});

test('sequência medida no Claude 2.1.341, do nome à saída: um nome, uma gravação e um evento', (t) => {
  const { nomes, gravados, nomesAvisados, passar } = montar(t);
  const nome = 'Corrigir login do app';
  nomes.abrir('a');
  // abre com nome, recebe um pedido, /clear e /exit, que apaga o título
  for (const x of ['claude', nome, `✳ ${nome}`, `◐ ${nome}`, `✳ ${nome}`, `◐ ${nome}`, `✳ ${nome}`, '']) {
    nomes.receber('a', osc(x));
    passar();
  }
  nomes.encerrar('a');
  passar();
  assert.deepEqual([gravados, nomesAvisados()], [[['a', nome]], [nome]]);
  assert.equal(nomes.atualizado(reg('a')).nome, nome);
});

test('trocas muito seguidas viram uma gravação por intervalo, com a última; e não esperam o fim das trocas', (t) => {
  const { nomes, gravados, nomesAvisados, passar } = montar(t);
  nomes.abrir('a');
  for (let i = 1; i <= 50; i++) nomes.receber('a', osc(`nome ${i}`));
  passar();
  assert.deepEqual(gravados, [['a', 'nome 50']]);
  for (let i = 0; i < 40; i++) { nomes.receber('a', osc(`n${i}`)); passar(ESPERA_NOME_MS / 10); }
  assert.ok(gravados.length >= 4 && gravados.length <= 6, String(gravados.length));
  assert.equal(nomesAvisados().length, gravados.length);
  // vai e volta dentro do intervalo: nada mudou
  passar();
  const n = gravados.length;
  const atual = gravados.at(-1)![1]!;
  nomes.receber('a', osc('outro') + osc(atual));
  passar();
  assert.equal(gravados.length, n);
});

test('"Claude Code" depois de um nome volta ao nome da CLI; os títulos que não dizem nada mantêm o nome', (t) => {
  const { nomes, gravados, nomesAvisados, passar } = montar(t);
  nomes.abrir('a');
  nomes.receber('a', osc('Corrigir login')); passar();
  for (const x of ['claude', '', 'C:\\WINDOWS\\system32\\cmd.exe']) { nomes.receber('a', osc(x)); passar(); }
  assert.deepEqual(nomesAvisados(), ['Corrigir login']);
  nomes.receber('a', osc('✳ Claude Code')); passar();
  assert.deepEqual(nomesAvisados(), ['Corrigir login', null]);
  assert.deepEqual(gravados.at(-1), ['a', null]);
});

test('nome digitado antes aparece até o Claude mandar o primeiro nome', (t) => {
  const { nomes, gravados, passar } = montar(t);
  nomes.abrir('a');
  assert.equal(nomes.atualizado(reg('a', 'digitado')).nome, 'digitado');
  nomes.receber('a', osc('claude') + osc('✳ Claude Code')); passar();
  assert.equal(nomes.atualizado(reg('a', 'digitado')).nome, 'digitado');
  assert.deepEqual(gravados, []);
  nomes.receber('a', osc('✳ Ajustar relatório')); passar();
  assert.equal(nomes.atualizado(reg('a', 'digitado')).nome, 'Ajustar relatório');
  nomes.receber('a', osc('✳ Claude Code')); passar();
  assert.equal(nomes.atualizado(reg('a', 'digitado')).nome, null); // já houve um nome: conversa nova
});

test('banco indisponível: a tela recebe o nome, a listagem também, e a gravação é tentada de novo', (t) => {
  const { nomes, gravados, nomesAvisados, falha, passar } = montar(t);
  nomes.abrir('a');
  falha.banco = true;
  nomes.receber('a', osc('✳ Corrigir login'));
  assert.doesNotThrow(() => passar());
  assert.deepEqual([gravados, nomesAvisados()], [[], ['Corrigir login']]);
  assert.equal(nomes.atualizado(reg('a')).nome, 'Corrigir login');
  falha.banco = false;
  nomes.receber('a', osc('✶ Corrigir login')); passar(); // mesmo nome: grava, sem avisar de novo
  nomes.receber('a', osc('✻ Corrigir login')); passar();
  assert.deepEqual([gravados, nomesAvisados()], [[['a', 'Corrigir login']], ['Corrigir login']]);
});

test('banco fora até o processo terminar: tenta uma última vez no fim', (t) => {
  const { nomes, gravados, falha, passar } = montar(t);
  nomes.abrir('a');
  falha.banco = true;
  nomes.receber('a', osc('Corrigir login')); passar();
  falha.banco = false;
  nomes.encerrar('a');
  assert.deepEqual(gravados, [['a', 'Corrigir login']]);
});

test('falha ao avisar a tela não derruba nem impede a gravação', (t) => {
  const { nomes, gravados, falha, passar } = montar(t);
  nomes.abrir('a');
  falha.tela = true;
  nomes.receber('a', osc('Corrigir login'));
  assert.doesNotThrow(() => passar());
  assert.deepEqual(gravados, [['a', 'Corrigir login']]);
});

test('processo terminou: o último nome fica, inclusive o que ainda esperava o intervalo', (t) => {
  const { nomes, gravados, nomesAvisados, passar } = montar(t);
  nomes.abrir('a');
  nomes.receber('a', osc('Corrigir login')); passar();
  nomes.receber('a', osc('Ajustar relatório'));
  nomes.encerrar('a');
  assert.deepEqual(nomesAvisados(), ['Corrigir login', 'Ajustar relatório']);
  // a volta ao título da CLI na saída do processo não apaga o nome
  nomes.receber('a', osc('Claude Code')); passar();
  assert.deepEqual(nomesAvisados(), ['Corrigir login', 'Ajustar relatório']);
  assert.equal(nomes.atualizado(reg('a')).nome, 'Ajustar relatório');
  nomes.abrir('b');
  nomes.receber('b', osc('Nome b')); passar();
  nomes.receber('b', osc('Claude Code'));
  nomes.encerrar('b'); passar();
  assert.deepEqual(gravados.at(-1), ['b', 'Nome b']);
});

test('processo terminou com um nome esperando: o temporizador não fica para trás', () => {
  const temporizadores = (): number => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
  const nomes = new NomesDoClaude({ gravar: () => {}, avisar: () => {} });
  const antes = temporizadores();
  nomes.abrir('a');
  nomes.receber('a', osc('Corrigir login'));
  assert.equal(temporizadores(), antes + 1);
  nomes.encerrar('a');
  assert.equal(temporizadores(), antes);
});

test('terminal fechado no meio: nada é gravado nem avisado depois, e ele não volta ao banco', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const b = new Banco(':memory:');
  const p = b.adicionarProjeto('/x/p');
  b.criarTerminal({ id: 'a', projetoId: p.id, tipo: 'claude', titulo: '1 · Claude Code' });
  const avisos: Evento[] = [];
  const nomes = new NomesDoClaude({ gravar: (id, nome) => { b.renomearTerminal(id, nome); }, avisar: (e) => avisos.push(e) });
  nomes.abrir('a');
  nomes.receber('a', osc('Corrigir login'));
  nomes.esquecer('a');
  b.removerTerminal('a');
  nomes.receber('a', osc('Outro')); // saída que ainda chega depois do kill
  nomes.encerrar('a');
  t.mock.timers.tick(ESPERA_NOME_MS * 3);
  assert.deepEqual([b.listarTerminais(p.id), avisos], [[], []]);
  b.renomearTerminal('a', 'Corrigir login');
  assert.deepEqual(b.listarTerminais(p.id), []);
});

test('atualizado só mexe em terminal acompanhado que já teve nome', (t) => {
  const { nomes } = montar(t);
  const r = reg('x', 'revisor', 'codex');
  assert.equal(nomes.atualizado(r), r);
  nomes.receber('x', osc('invasor')); // nunca aberto: outra CLI
  assert.equal(nomes.atualizado(r), r);
});

// ---- no gerenciador de PTYs ----

function gerenciador(t: { after(f: () => void): void }) {
  const pasta = mkdtempSync(join(tmpdir(), 'nome-claude-')); // pasta nova: não há sessão do Claude dela para observar
  const saida: string[] = [];
  const gravados: [string, string | null][] = [];
  const avisos: Evento[] = [];
  const ptys: { dados(d: string): void; sair(): void }[] = [];
  const nomes = new NomesDoClaude({ gravar: (id, nome) => gravados.push([id, nome]), avisar: (e) => avisos.push(e) });
  const g = new GerenciadorPty(() => {}, (_id, d) => saida.push(d), {
    nomes,
    resolverComando: (tipo: TipoCli) => `${tipo}.cmd`,
    spawn: (() => {
      let aoDados = (_d: string): void => {};
      let aoSair = (): void => {};
      ptys.push({ dados: (d) => aoDados(d), sair: () => aoSair() });
      return {
        onData(cb: typeof aoDados) { aoDados = cb; return { dispose() {} }; },
        onExit(cb: typeof aoSair) { aoSair = cb; return { dispose() {} }; },
        write() {}, resize() {}, kill() {},
      } as unknown as IPty;
    }) as never,
  });
  const criar = (id: string, tipo: TipoCli): void => g.criar({ id, tipo, cwd: pasta, cols: 80, rows: 24 });
  t.after(() => { g.encerrarTodos(); rmdirSync(pasta); }); // mesmo se falhar: um terminal vivo prenderia o processo
  return { g, nomes, saida, gravados, avisos, ptys, criar };
}

test('gerenciador: lê o nome só de terminais do Claude, sem mudar a saída enviada à tela', (t) => {
  const { g, saida, gravados, ptys, criar } = gerenciador(t);
  criar('c', 'claude');
  criar('x', 'codex');
  const blocos = ['abc\x1b]0;✳ Corri', 'gir login\x07def'];
  for (const b of blocos) { ptys[0]!.dados(b); ptys[1]!.dados(b); }
  assert.deepEqual(saida, blocos.flatMap((b) => [b, b]));
  ptys[0]!.sair();
  ptys[1]!.sair();
  assert.deepEqual(gravados, [['c', 'Corrigir login']]);
  assert.equal(g.reproduzir('c').dados, blocos.join(''));
});

test('gerenciador: fechar descarta o nome que esperava; sair do app grava', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { g, nomes, gravados, avisos, ptys, criar } = gerenciador(t);
  criar('a', 'claude');
  criar('b', 'claude');
  ptys[0]!.dados(osc('Nome a'));
  g.fechar('a');
  ptys[0]!.dados(osc('Tarde demais'));
  ptys[0]!.sair();
  t.mock.timers.tick(ESPERA_NOME_MS * 2);
  assert.deepEqual([gravados, avisos], [[], []]);
  assert.equal(nomes.atualizado(reg('a')).nome, null);
  ptys[1]!.dados(osc('Nome b'));
  g.encerrarTodos();
  assert.deepEqual(gravados, [['b', 'Nome b']]);
});
