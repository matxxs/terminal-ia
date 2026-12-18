// Os atalhos de pasta (junções do Windows) que levam a conta extra do Claude às pastas agents, skills e commands da .claude da pessoa.
// Tudo em pastas temporárias: a origem é uma .claude de mentira, nunca a da pessoa. Desligar nunca apaga nada da origem.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { desfazerAtalhos, desligarAtalhos, ligarAtalhos, mesmoCaminho } from '../src/main/contas/atalhos.ts';
import { criarServicoContas } from '../src/main/contas/servico.ts';
import { Banco } from '../src/main/db.ts';

/** Uma .claude de mentira com as três pastas (menos as de `sem`), cada uma com arquivos, e a pasta de uma conta extra, vazia. */
function montar(t: TestContext, sem: readonly string[] = []) {
  const base = mkdtempSync(path.join(tmpdir(), 'contas atalhos '));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const origem = path.join(base, '.claude');
  const conta = path.join(base, 'dados', 'contas', 'claude-x');
  mkdirSync(conta, { recursive: true });
  for (const item of ['agents', 'skills', 'commands'].filter((i) => !sem.includes(i))) mkdirSync(path.join(origem, item), { recursive: true });
  if (!sem.includes('agents')) writeFileSync(path.join(origem, 'agents', 'a.md'), 'agente a');
  if (!sem.includes('skills')) {
    mkdirSync(path.join(origem, 'skills', 'revisar'));
    writeFileSync(path.join(origem, 'skills', 'revisar', 'SKILL.md'), 'skill de revisar');
  }
  writeFileSync(path.join(origem, 'settings.json'), '{}');
  return { base, origem, conta };
}
/** Cada arquivo e pasta de dentro de `pasta`, com o conteúdo dos arquivos, sem entrar em atalho. */
function retrato(pasta: string): [string, string][] {
  return readdirSync(pasta, { recursive: true, withFileTypes: true })
    .map((d): [string, string] => {
      const p = path.join(d.parentPath, d.name);
      return [path.relative(pasta, p), d.isSymbolicLink() ? `atalho ${readlinkSync(p)}` : d.isFile() ? readFileSync(p, 'utf8') : 'pasta'];
    })
    .sort(([a], [b]) => a.localeCompare(b));
}
const ehAtalho = (p: string): boolean => lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink() === true;
const resultados = (feitos: readonly { item: string; resultado: string }[]): string[][] => feitos.map((f) => [f.item, f.resultado]);
const TODOS_LIGADOS = [['agents', 'ligado'], ['skills', 'ligado'], ['commands', 'ligado']];

test('ligar cria as três junções, que mostram o que está na origem; nada mais muda na origem nem fora da pasta da conta', (t) => {
  const { base, origem, conta } = montar(t);
  const antes = retrato(origem);
  assert.deepEqual(resultados(ligarAtalhos(origem, conta)), TODOS_LIGADOS);
  for (const item of ['agents', 'skills', 'commands']) {
    assert.ok(ehAtalho(path.join(conta, item)), item);
    assert.ok(mesmoCaminho(readlinkSync(path.join(conta, item)), path.join(origem, item)), item);
  }
  assert.equal(readFileSync(path.join(conta, 'agents', 'a.md'), 'utf8'), 'agente a');
  assert.equal(readFileSync(path.join(conta, 'skills', 'revisar', 'SKILL.md'), 'utf8'), 'skill de revisar');
  assert.deepEqual(readdirSync(conta).sort(), ['agents', 'commands', 'skills'], 'só os três atalhos: o settings.json e o resto da .claude não vêm');
  assert.deepEqual(retrato(origem), antes);
  assert.deepEqual(readdirSync(base).sort(), ['.claude', 'dados']);
});

test('origem sem skills: sem-origem, nada criado no lugar dela, e as outras ligam', (t) => {
  const { origem, conta } = montar(t, ['skills']);
  assert.deepEqual(resultados(ligarAtalhos(origem, conta)), [['agents', 'ligado'], ['skills', 'sem-origem'], ['commands', 'ligado']]);
  assert.equal(existsSync(path.join(conta, 'skills')), false);
  assert.equal(lstatSync(path.join(conta, 'skills'), { throwIfNoEntry: false }), undefined);
  // A pasta criada depois na origem liga na próxima vez.
  mkdirSync(path.join(origem, 'skills'));
  assert.deepEqual(resultados(ligarAtalhos(origem, conta)), TODOS_LIGADOS);
  assert.ok(ehAtalho(path.join(conta, 'skills')));
});

test('um arquivo com o nome da pasta na origem não é pasta: sem-origem', (t) => {
  const { origem, conta } = montar(t, ['commands']);
  writeFileSync(path.join(origem, 'commands'), 'não é pasta');
  assert.deepEqual(resultados(ligarAtalhos(origem, conta)).at(-1), ['commands', 'sem-origem']);
  assert.equal(existsSync(path.join(conta, 'commands')), false);
});

test('ligar duas vezes não muda nada, nem com a origem escrita de outro jeito (maiúsculas, barra no fim)', (t) => {
  const { origem, conta } = montar(t);
  ligarAtalhos(origem, conta);
  const antes = retrato(conta);
  assert.deepEqual(resultados(ligarAtalhos(origem, conta)), TODOS_LIGADOS);
  assert.deepEqual(resultados(ligarAtalhos(`${origem.toUpperCase()}${path.sep}`, conta)), TODOS_LIGADOS);
  assert.deepEqual(retrato(conta), antes);
});

test('a conta com a pasta própria: conflito, e a pasta dela fica intacta; um atalho para outro lugar também fica', (t) => {
  const { base, origem, conta } = montar(t);
  mkdirSync(path.join(conta, 'agents'));
  writeFileSync(path.join(conta, 'agents', 'meu.md'), 'agente da conta');
  const outro = path.join(base, 'outro lugar');
  mkdirSync(outro);
  writeFileSync(path.join(outro, 'x.md'), 'de outro lugar');
  symlinkSync(outro, path.join(conta, 'commands'), 'junction');
  const antes = retrato(conta);
  assert.deepEqual(resultados(ligarAtalhos(origem, conta)), [['agents', 'conflito'], ['skills', 'ligado'], ['commands', 'conflito']]);
  assert.equal(ehAtalho(path.join(conta, 'agents')), false);
  assert.deepEqual(readdirSync(path.join(conta, 'agents')), ['meu.md']);
  assert.ok(mesmoCaminho(readlinkSync(path.join(conta, 'commands')), outro));
  assert.deepEqual(retrato(conta).filter(([p]) => !p.startsWith('skills')), antes);
});

test('desligar remove só os atalhos; os arquivos da origem continuam lá, inteiros', (t) => {
  const { origem, conta } = montar(t);
  const antes = retrato(origem);
  ligarAtalhos(origem, conta);
  assert.deepEqual(resultados(desligarAtalhos(origem, conta)), [['agents', 'desligado'], ['skills', 'desligado'], ['commands', 'desligado']]);
  assert.deepEqual(readdirSync(conta), []);
  assert.equal(readFileSync(path.join(origem, 'agents', 'a.md'), 'utf8'), 'agente a');
  assert.equal(readFileSync(path.join(origem, 'skills', 'revisar', 'SKILL.md'), 'utf8'), 'skill de revisar');
  assert.deepEqual(retrato(origem), antes);
  // De novo: não há o que desligar, e nada muda.
  assert.deepEqual(resultados(desligarAtalhos(origem, conta)), [['agents', 'intocado'], ['skills', 'intocado'], ['commands', 'intocado']]);
  assert.deepEqual(retrato(origem), antes);
});

test('desligar com a origem escrita de outro jeito reconhece os atalhos do app e não apaga a origem', (t) => {
  const { origem, conta } = montar(t);
  const antes = retrato(origem);
  ligarAtalhos(origem, conta);
  assert.deepEqual(resultados(desligarAtalhos(`${origem.toUpperCase()}${path.sep}`, conta)).map(([, r]) => r), ['desligado', 'desligado', 'desligado']);
  assert.deepEqual([readdirSync(conta), retrato(origem)], [[], antes]);
});

test('desligar não mexe na pasta própria da conta nem no atalho para outro lugar', (t) => {
  const { base, origem, conta } = montar(t);
  mkdirSync(path.join(conta, 'agents'));
  writeFileSync(path.join(conta, 'agents', 'meu.md'), 'agente da conta');
  mkdirSync(path.join(conta, 'skills')); // vazia: nem assim sai
  const outro = path.join(base, 'outro lugar');
  mkdirSync(outro);
  writeFileSync(path.join(outro, 'x.md'), 'de outro lugar');
  symlinkSync(outro, path.join(conta, 'commands'), 'junction');
  const [daConta, deOutro, daOrigem] = [retrato(conta), retrato(outro), retrato(origem)];
  assert.deepEqual(resultados(desligarAtalhos(origem, conta)), [['agents', 'intocado'], ['skills', 'intocado'], ['commands', 'outro-lugar']]);
  assert.deepEqual([retrato(conta), retrato(outro), retrato(origem)], [daConta, deOutro, daOrigem]);
});

test('ligado com uma origem e desligado com outra (a pessoa passou a usar CLAUDE_CONFIG_DIR): os atalhos ficam e cada um diz outro-lugar', (t) => {
  const { base, origem, conta } = montar(t);
  ligarAtalhos(origem, conta);
  const nova = path.join(base, 'outra .claude');
  for (const item of ['agents', 'skills', 'commands']) mkdirSync(path.join(nova, item), { recursive: true });
  const [daConta, daOrigem, daNova] = [retrato(conta), retrato(origem), retrato(nova)];
  assert.deepEqual(resultados(desligarAtalhos(nova, conta)), [['agents', 'outro-lugar'], ['skills', 'outro-lugar'], ['commands', 'outro-lugar']]);
  assert.deepEqual([retrato(conta), retrato(origem), retrato(nova)], [daConta, daOrigem, daNova]);
});

test('origem relativa (CLAUDE_CONFIG_DIR=cfg): o atalho aponta para ela a partir de onde o app roda, nunca para dentro da pasta da conta', (t) => {
  const { origem, conta } = montar(t);
  const relativa = path.relative(process.cwd(), origem);
  assert.ok(!path.isAbsolute(relativa), relativa);
  assert.deepEqual(resultados(ligarAtalhos(relativa, conta)), TODOS_LIGADOS);
  for (const item of ['agents', 'skills', 'commands']) {
    assert.ok(path.isAbsolute(readlinkSync(path.join(conta, item))), item);
    assert.ok(mesmoCaminho(readlinkSync(path.join(conta, item)), path.join(origem, item)), item);
  }
  assert.equal(readFileSync(path.join(conta, 'agents', 'a.md'), 'utf8'), 'agente a');
  assert.deepEqual(resultados(ligarAtalhos(relativa, conta)), TODOS_LIGADOS, 'na segunda vez reconhece os atalhos');
  assert.deepEqual(resultados(desligarAtalhos(relativa, conta)), [['agents', 'desligado'], ['skills', 'desligado'], ['commands', 'desligado']]);
  assert.deepEqual(readdirSync(conta), []);
});

test('desfazer tira só os atalhos que aquele ligar criou: o que já estava ligado e a pasta própria da conta ficam', (t) => {
  const { origem, conta } = montar(t);
  symlinkSync(path.join(origem, 'agents'), path.join(conta, 'agents'), 'junction'); // de antes deste pedido
  mkdirSync(path.join(conta, 'commands'));
  const feitos = ligarAtalhos(origem, conta);
  assert.deepEqual(resultados(feitos), [['agents', 'ligado'], ['skills', 'ligado'], ['commands', 'conflito']]);
  const daOrigem = retrato(origem);
  assert.deepEqual(resultados(desfazerAtalhos(origem, conta, feitos)), [['agents', 'intocado'], ['skills', 'desligado'], ['commands', 'intocado']]);
  assert.deepEqual([ehAtalho(path.join(conta, 'agents')), existsSync(path.join(conta, 'skills')), lstatSync(path.join(conta, 'commands')).isDirectory()], [true, false, true]);
  assert.deepEqual(retrato(origem), daOrigem);
  // De novo, o atalho já saiu: nada a fazer.
  assert.deepEqual(resultados(desfazerAtalhos(origem, conta, feitos)).map(([, r]) => r), ['intocado', 'intocado', 'intocado']);
});

test('a chamada que tira o atalho recusa uma pasta de verdade: nem trocada no meio a pasta da conta sairia', { skip: process.platform !== 'win32' }, (t) => {
  const { conta } = montar(t);
  mkdirSync(path.join(conta, 'agents'));
  assert.throws(() => unlinkSync(path.join(conta, 'agents')), { code: 'EPERM' });
  assert.ok(lstatSync(path.join(conta, 'agents')).isDirectory());
});

test('o atalho do app para uma pasta que sumiu da origem também sai ao desligar', (t) => {
  const { origem, conta } = montar(t);
  ligarAtalhos(origem, conta);
  rmSync(path.join(origem, 'commands'), { recursive: true });
  assert.deepEqual(resultados(desligarAtalhos(origem, conta)).at(-1), ['commands', 'desligado']);
  assert.equal(lstatSync(path.join(conta, 'commands'), { throwIfNoEntry: false }), undefined);
});

test('pasta da conta que não existe: ligar dá erro em cada pasta, sem lançar e sem criar nada; desligar não faz nada', (t) => {
  const { base, origem } = montar(t);
  const sumida = path.join(base, 'dados', 'contas', 'claude-sumida');
  const antes = retrato(base);
  const feitos = ligarAtalhos(origem, sumida);
  assert.deepEqual(feitos.map((f) => [f.item, f.resultado, 'mensagem' in f && f.mensagem.length > 0, 'codigo' in f && f.codigo]),
    [['agents', 'erro', true, 'ENOENT'], ['skills', 'erro', true, 'ENOENT'], ['commands', 'erro', true, 'ENOENT']], 'com o código do sistema, para a tela');
  assert.deepEqual(resultados(desligarAtalhos(origem, sumida)).map(([, r]) => r), ['intocado', 'intocado', 'intocado']);
  assert.deepEqual(retrato(base), antes);
});

test('mesmoCaminho: o alvo como o Windows devolve (\\\\?\\, barra no fim, maiúsculas) é o mesmo; outro caminho não', () => {
  const alvo = path.resolve('C:\\Users\\Ana\\.claude\\agents');
  for (const lido of [alvo, `${alvo}\\`, `\\\\?\\${alvo}`, `\\\\?\\${alvo}\\`, `\\??\\${alvo}`, alvo.toUpperCase(), 'c:/users/ana/.claude/agents/']) {
    assert.equal(mesmoCaminho(lido, alvo), true, lido);
  }
  for (const lido of ['C:\\Users\\Ana\\.claude\\agentsX', 'C:\\Users\\Ana\\.claude', 'C:\\Users\\Ana\\.claude\\agents\\sub', 'D:\\Users\\Ana\\.claude\\agents']) {
    assert.equal(mesmoCaminho(lido, alvo), false, lido);
  }
});

// ---------- ao abrir: o lançamento do terminal refaz os atalhos que faltam, e a falha nunca impede abrir ----------

function comServico(t: TestContext, origem: () => string) {
  const { base, origem: daPessoa } = montar(t);
  const raiz = path.join(base, 'dados do app');
  const b = new Banco(':memory:');
  t.after(() => b.fechar());
  const registro: string[] = [];
  const id = b.contas.criar({ id: randomUUID(), ia: 'claude', nome: 'Trabalho' }).id;
  const s = criarServicoContas(b, raiz, { origem, log: (m) => { registro.push(m); } });
  return { b, s, id, raiz, daPessoa, registro, pasta: path.join(raiz, 'contas', `claude-${id}`) };
}

test('lançamento: com a opção desligada, a pasta da conta nasce vazia; ligada, com os atalhos, e a pasta nova da origem entra na próxima abertura', (t) => {
  let origem = '';
  const { b, s, id, daPessoa, pasta, registro } = comServico(t, () => origem);
  origem = daPessoa;
  assert.ok(s.lancamento('claude', id).ok);
  assert.deepEqual(readdirSync(pasta), []);
  b.contas.definirClaudeDoUsuario(id, true);
  rmSync(path.join(daPessoa, 'commands'), { recursive: true });
  assert.deepEqual(s.lancamento('claude', id), { ok: true, dados: { pasta, modelo: null, esforco: null } });
  assert.deepEqual(readdirSync(pasta).sort(), ['agents', 'skills']);
  mkdirSync(path.join(daPessoa, 'commands'));
  assert.ok(s.lancamento('claude', id).ok);
  assert.deepEqual(readdirSync(pasta).sort(), ['agents', 'commands', 'skills']);
  assert.ok(ehAtalho(path.join(pasta, 'commands')));
  assert.deepEqual(registro, []);
});

test('lançamento: sem dar para saber a origem ou criar o atalho, o terminal abre do mesmo jeito e a falha vai para o registro', (t) => {
  let falhar = true;
  const { b, s, id, daPessoa, pasta, registro } = comServico(t, () => { if (falhar) throw new Error('sem pasta da pessoa'); return daPessoa; });
  b.contas.definirClaudeDoUsuario(id, true);
  assert.deepEqual(s.lancamento('claude', id), { ok: true, dados: { pasta, modelo: null, esforco: null } });
  assert.equal(registro.length, 1);
  assert.match(registro[0]!, /sem pasta da pessoa/);
  falhar = false;
  mkdirSync(path.join(pasta, 'agents')); // a pasta própria da conta: conflito não é falha
  assert.ok(s.lancamento('claude', id).ok);
  assert.equal(registro.length, 1);
  assert.deepEqual([ehAtalho(path.join(pasta, 'agents')), ehAtalho(path.join(pasta, 'skills')), ehAtalho(path.join(pasta, 'commands'))], [false, true, true]);
});

test('lançamento: a Principal, o Codex e o terminal comum nunca ganham atalhos', (t) => {
  const { b, s, raiz, daPessoa, registro } = comServico(t, () => { throw new Error('não deve perguntar a origem'); });
  const codex = b.contas.criar({ id: randomUUID(), ia: 'codex', nome: 'Trabalho' }).id;
  for (const [tipo, conta] of [['claude', null], ['claude', 'claude'], ['codex', codex], ['comum', null]] as const) assert.ok(s.lancamento(tipo, conta).ok, `${tipo} ${conta}`);
  for (const conta of [{ id: 'claude', ia: 'claude' }, { id: codex, ia: 'codex' }] as const) s.prepararClaude(conta);
  assert.deepEqual(readdirSync(path.join(raiz, 'contas')), [`codex-${codex}`]);
  assert.deepEqual(readdirSync(path.join(raiz, 'contas', `codex-${codex}`)), ['config.toml']);
  assert.ok(existsSync(path.join(daPessoa, 'agents', 'a.md')));
  assert.deepEqual(registro, [], 'nem perguntou a origem: ela lançaria, e o erro iria para o registro');
});
