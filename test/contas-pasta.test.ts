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

test('ambiente da Principal: cópia igual, com as chaves e a pasta da pessoa', () => {
  const base = {
    Path: 'x', anthropic_api_key: 'k', OPENAI_API_KEY: 'o', CLAUDE_CONFIG_DIR: 'D:\\claude', CODEX_HOME: 'D:\\codex',
    CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CODE_USE_VERTEX: '1', CLAUDE_CODE_USE_FOUNDRY: '1', ANTHROPIC_BASE_URL: 'https://a', OPENAI_BASE_URL: 'https://o',
  };
  for (const ia of ['claude', 'codex', 'gemini', 'opencode', 'comum'] as const) {
    const env = ambienteDaConta(base, ia, null);
    assert.deepEqual(env, base, ia);
    assert.notEqual(env, base);
  }
});

test('ambiente da conta extra: sai tudo o que passaria na frente do login ou mandaria o uso para outro lugar, em qualquer caixa; entra só a pasta da IA', () => {
  const base = {
    Path: 'x', HTTPS_PROXY: 'p', anthropic_api_key: 'k', Anthropic_Auth_Token: 't', claude_code_oauth_token: 'c', OpenAI_Api_Key: 'o', CODEX_API_KEY: 'd',
    Claude_Config_Dir: 'D:\\de-fora', codex_home: 'D:\\de-fora',
    claude_code_use_bedrock: '1', Claude_Code_Use_Vertex: '1', CLAUDE_CODE_USE_FOUNDRY: '1', anthropic_base_url: 'https://a', OpenAI_Base_Url: 'https://o',
  };
  const antes = { ...base };
  assert.deepEqual(ambienteDaConta(base, 'claude', PASTA), { Path: 'x', HTTPS_PROXY: 'p', CLAUDE_CONFIG_DIR: PASTA });
  assert.deepEqual(ambienteDaConta(base, 'codex', PASTA), { Path: 'x', HTTPS_PROXY: 'p', CODEX_HOME: PASTA });
  assert.deepEqual(base, antes, 'o ambiente de quem chama não muda');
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

test('lançamento: a Principal sem pasta, com o modelo dela; a extra com a pasta criada; o terminal comum sem nada', (t) => {
  const { raiz, b, nova, s } = comServico(t);
  const [a, x] = [nova('claude', 'Trabalho'), nova('codex', 'Trabalho')];
  assert.deepEqual(s.lancamento('claude', null), { ok: true, dados: { pasta: null, modelo: null } });
  b.contas.definirModelo('claude', 'opus');
  b.contas.definirModelo('gemini', 'gemini-3-pro');
  b.contas.definirModelo(a, 'haiku');
  assert.deepEqual(s.lancamento('claude', null), { ok: true, dados: { pasta: null, modelo: 'opus' } });
  assert.deepEqual(s.lancamento('claude', 'claude'), { ok: true, dados: { pasta: null, modelo: 'opus' } });
  assert.deepEqual(s.lancamento('gemini', null), { ok: true, dados: { pasta: null, modelo: 'gemini-3-pro' } });
  assert.deepEqual(s.lancamento('comum', null), { ok: true, dados: { pasta: null, modelo: null } });
  assert.deepEqual(readdirSync(raiz), [], 'nada no disco sem conta extra');
  const pasta = path.join(raiz, 'contas', `claude-${a}`);
  assert.deepEqual(s.lancamento('claude', a), { ok: true, dados: { pasta, modelo: 'haiku' } });
  assert.deepEqual(s.lancamento('codex', x), { ok: true, dados: { pasta: path.join(raiz, 'contas', `codex-${x}`), modelo: null } });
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
