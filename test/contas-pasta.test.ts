// A pasta de cada conta, o ambiente em que a IA abre nela e o que é preciso para abrir um terminal. Tudo em pastas temporárias.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Banco } from '../src/main/db.ts';
import { ambienteDaConta, garantirPasta, pastaDaConta } from '../src/main/contas/pasta.ts';
import { criarServicoContas } from '../src/main/contas/servico.ts';
import { ESFORCOS } from '../src/shared/contas.ts';

const ID = '3f2b8c1a-5d4e-4f6a-9b7c-0123456789ab';
const PASTA = path.resolve('/dados/contas/claude-x');
const CONFIG = 'cli_auth_credentials_store = "file"\n';
const IDS_RUINS = ['', '.', '..', '../x', '..\\x', 'a/b', 'a\\b', `${ID}/..`, `${ID}\\..\\claude-y`, `${ID}\n`, ID.toUpperCase(), 'C:\\x', 'x'];

function raizTemp(t: TestContext): string {
  const d = mkdtempSync(path.join(tmpdir(), 'contas pasta '));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

test('pasta: a Principal não tem; a extra fica em contas/<ia>-<id>', () => {
  for (const ia of ['claude', 'codex', 'gemini', 'opencode'] as const) assert.equal(pastaDaConta('C:\\dados', { id: ia, ia }), null);
  assert.equal(pastaDaConta('C:\\dados', { id: ID, ia: 'claude' }), path.join('C:\\dados', 'contas', `claude-${ID}`));
  assert.equal(pastaDaConta('C:\\dados', { id: ID, ia: 'codex' }), path.join('C:\\dados', 'contas', `codex-${ID}`));
});

test('id com .., barra, vazio ou de outra IA: erro, sem tocar no disco', (t) => {
  const raiz = raizTemp(t);
  const ruins = [...IDS_RUINS.map((id) => ({ id, ia: 'claude' as const })), { id: 'codex', ia: 'claude' as const }, { id: ID, ia: 'gemini' as const }, { id: ID, ia: 'opencode' as const }];
  for (const c of ruins) {
    assert.throws(() => pastaDaConta(raiz, c), /Conta inválida/, JSON.stringify(c));
    assert.throws(() => garantirPasta(raiz, c), /Conta inválida/, JSON.stringify(c));
  }
  assert.deepEqual(readdirSync(raiz), []);
});

test('garantirPasta: cria a pasta; a do Codex com o login em arquivo, sem trocar o config.toml que já existe; a Principal não cria nada', (t) => {
  const raiz = raizTemp(t);
  assert.equal(garantirPasta(raiz, { id: 'codex', ia: 'codex' }), null);
  assert.deepEqual(readdirSync(raiz), []);
  const claude = garantirPasta(raiz, { id: ID, ia: 'claude' })!;
  assert.deepEqual(readdirSync(claude), []);
  const codex = garantirPasta(raiz, { id: ID, ia: 'codex' })!;
  assert.equal(readFileSync(path.join(codex, 'config.toml'), 'utf8'), CONFIG);
  writeFileSync(path.join(codex, 'config.toml'), 'model = "x"\n');
  assert.equal(garantirPasta(raiz, { id: ID, ia: 'codex' }), codex);
  assert.equal(readFileSync(path.join(codex, 'config.toml'), 'utf8'), 'model = "x"\n');
  rmSync(codex, { recursive: true }); // apagada por fora: volta na próxima abertura
  garantirPasta(raiz, { id: ID, ia: 'codex' });
  assert.equal(readFileSync(path.join(codex, 'config.toml'), 'utf8'), CONFIG);
});

// O que passaria na frente do login da conta, mandaria o uso para outro lugar ou juntaria as contas; e um nome inventado de cada família.
const DA_PESSOA = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_PROFILE', 'ANTHROPIC_CONFIG_DIR',
  'ANTHROPIC_FEDERATION_RULE_ID', 'ANTHROPIC_ORGANIZATION_ID', 'ANTHROPIC_IDENTITY_TOKEN', 'ANTHROPIC_IDENTITY_TOKEN_FILE', 'ANTHROPIC_INVENTADA',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD', 'CLAUDE_CODE_USE_MANTLE', 'CLAUDE_CODE_USE_INVENTADA',
  'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_OAUTH_INVENTADA', 'CLAUDE_CONFIG_DIR',
  'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_FEDERATION_RULE_ID', 'OPENAI_IDENTITY_TOKEN_FILE', 'OPENAI_INVENTADA',
  'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'CODEX_HOME', 'CODEX_SQLITE_HOME', 'CODEX_INVENTADA',
];
/** Sem relação com login. As duas primeiras são de famílias que saem. */
const FICAM = ['CODEX_CA_CERTIFICATE', 'CLAUDE_CODE_USE_POWERSHELL_TOOL', 'Path', 'HTTPS_PROXY', 'CLAUDE_CODE_MAX_OUTPUT_TOKENS', 'MINHA_OPENAI_API_KEY', 'CODEXTER'];
const CAIXAS: ((n: string) => string)[] = [(n) => n, (n) => n.toLowerCase(), (n) => n.replace(/[A-Z]/g, (l, i: number) => (i % 2 ? l.toLowerCase() : l))];
const comValor = (nomes: string[], caixa: (n: string) => string): Record<string, string> => Object.fromEntries(nomes.map((n) => [caixa(n), 'da-pessoa']));

test('ambiente da Principal: cópia igual, com as chaves e a pasta da pessoa', () => {
  const base = { ...comValor(DA_PESSOA, CAIXAS[0]!), ...comValor(FICAM, CAIXAS[2]!), openai_api_key: 'outra caixa' };
  for (const ia of ['claude', 'codex', 'gemini', 'opencode', 'comum'] as const) {
    const env = ambienteDaConta(base, ia, null);
    assert.deepEqual(env, base, ia);
    assert.notEqual(env, base);
  }
});

test('ambiente da conta extra: nada do que pode decidir a conta passa, em qualquer caixa; fica o que não tem a ver com login, e entra só a pasta da IA', () => {
  for (const caixa of CAIXAS) {
    const fica = comValor(FICAM, caixa);
    const base = { ...comValor(DA_PESSOA, caixa), ...fica };
    const antes = { ...base };
    assert.deepEqual(ambienteDaConta(base, 'claude', PASTA), { ...fica, CLAUDE_CONFIG_DIR: PASTA, ANTHROPIC_CONFIG_DIR: path.join(PASTA, 'anthropic') });
    assert.deepEqual(ambienteDaConta(base, 'codex', PASTA), { ...fica, CODEX_HOME: PASTA });
    assert.deepEqual(base, antes, 'o ambiente de quem chama não muda');
  }
});

test('a pasta de perfis da Anthropic é outra em cada conta do Claude, também sem nada no ambiente da pessoa; o Codex não a recebe', () => {
  const [a, b] = [path.resolve('/dados/contas/claude-a'), path.resolve('/dados/contas/claude-b')];
  assert.deepEqual([a, b].map((p) => ambienteDaConta({}, 'claude', p).ANTHROPIC_CONFIG_DIR), [path.join(a, 'anthropic'), path.join(b, 'anthropic')]);
  assert.deepEqual(ambienteDaConta({}, 'codex', a), { CODEX_HOME: a });
  assert.deepEqual(ambienteDaConta({}, 'claude', null), {}, 'na Principal, a de sempre');
});

test('pasta vazia ou relativa, ou IA sem contas extras: erro, em vez de abrir a Principal', () => {
  for (const p of ['', 'contas', '.\\x']) assert.throws(() => ambienteDaConta({}, 'claude', p), /Conta inválida/, p);
  for (const ia of ['gemini', 'opencode', 'comum'] as const) assert.throws(() => ambienteDaConta({}, ia, PASTA), /Conta inválida/, ia);
});

function comServico(t: TestContext) {
  const raiz = raizTemp(t);
  const b = new Banco(':memory:');
  t.after(() => b.fechar());
  const p = b.adicionarProjeto('C:\\dev\\x', 1).id;
  const nova = (ia: 'claude' | 'codex', nome: string): string => b.contas.criar({ id: randomUUID(), ia, nome }).id;
  return { raiz, b, p, nova, s: criarServicoContas(b, raiz) };
}
const SUMIU = { ok: false, erro: 'Esta conta não existe mais.' };

test('lançamento: a Principal sem pasta, com o modelo e o esforço dela; a extra com a pasta criada; o terminal comum sem nada', (t) => {
  const { raiz, b, nova, s } = comServico(t);
  const [a, x] = [nova('claude', 'Trabalho'), nova('codex', 'Trabalho')];
  assert.deepEqual(s.lancamento('claude', null), { ok: true, dados: { pasta: null, modelo: null, esforco: null } });
  b.contas.definirModelo('claude', 'opus', ESFORCOS);
  b.contas.definirEsforco('claude', 'max');
  b.contas.definirModelo('gemini', 'gemini-3-pro', []);
  b.contas.definirModelo(a, 'haiku', ESFORCOS);
  b.contas.definirEsforco(x, 'low');
  assert.deepEqual(s.lancamento('claude', null), { ok: true, dados: { pasta: null, modelo: 'opus', esforco: 'max' } });
  assert.deepEqual(s.lancamento('claude', 'claude'), { ok: true, dados: { pasta: null, modelo: 'opus', esforco: 'max' } });
  assert.deepEqual(s.lancamento('gemini', null), { ok: true, dados: { pasta: null, modelo: 'gemini-3-pro', esforco: null } });
  assert.deepEqual(s.lancamento('comum', null), { ok: true, dados: { pasta: null, modelo: null, esforco: null } });
  assert.deepEqual(readdirSync(raiz), [], 'nada no disco sem conta extra');
  const pasta = path.join(raiz, 'contas', `claude-${a}`);
  assert.deepEqual(s.lancamento('claude', a), { ok: true, dados: { pasta, modelo: 'haiku', esforco: null } });
  assert.deepEqual(s.lancamento('codex', x), { ok: true, dados: { pasta: path.join(raiz, 'contas', `codex-${x}`), modelo: null, esforco: 'low' } });
  assert.ok(existsSync(pasta));
});

test('lançamento: conta apagada, de outra IA ou com id que não vale falha, sem virar a Principal e sem tocar no disco', (t) => {
  const { raiz, b, nova, s } = comServico(t);
  const a = nova('claude', 'Trabalho');
  assert.deepEqual([s.lancamento('codex', a), s.lancamento('claude', 'codex'), s.lancamento('comum', 'claude'), s.lancamento('comum', a)], [SUMIU, SUMIU, SUMIU, SUMIU]);
  b.contas.remover(a);
  assert.deepEqual(s.lancamento('claude', a), SUMIU);
  for (const id of IDS_RUINS) assert.deepEqual(s.lancamento('claude', id), SUMIU, JSON.stringify(id));
  assert.deepEqual(readdirSync(raiz), []);
});

test('lançamento: a pasta que não dá para criar (um arquivo no lugar) vira mensagem, sem caminho', (t) => {
  const { raiz, nova, s } = comServico(t);
  const a = nova('claude', 'Trabalho');
  writeFileSync(path.join(raiz, 'contas'), '');
  assert.deepEqual(s.lancamento('claude', a), { ok: false, erro: 'Não foi possível preparar a pasta desta conta.' });
});

test('pastaDoTerminal: a da conta em que a aba abriu, mesmo com a conta já apagada; null na Principal; conta que não vale lança', (t) => {
  const { raiz, b, p, nova, s } = comServico(t);
  const a = nova('claude', 'Trabalho');
  const aba = (id: string, conta?: string): void => { b.criarTerminal({ id, projetoId: p, tipo: 'claude', titulo: id, ...(conta === undefined ? {} : { conta }) }); };
  aba('t1', a);
  aba('t2');
  aba('t3', '../fora');
  const pasta = path.join(raiz, 'contas', `claude-${a}`);
  assert.deepEqual([s.pastaDoTerminal('t1'), s.pastaDoTerminal('t2'), s.pastaDoTerminal('nao-existe')], [pasta, null, null]);
  b.contas.remover(a);
  assert.equal(s.pastaDoTerminal('t1'), pasta);
  assert.throws(() => s.pastaDoTerminal('t3'), /Conta inválida/);
  assert.deepEqual(readdirSync(raiz), []);
});
