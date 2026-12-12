import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { caminhoSeguroParaComando, EVENTOS_HOOK, montarConfigHooks, prepararHooks } from '../src/main/subagentes/hooks-config.ts';

test('caminhoSeguroParaComando troca \\ por / e recusa caracteres que o cmd interpreta', () => {
  assert.equal(caminhoSeguroParaComando('C:\\Users\\Ana Souza\\AppData\\hook.cjs'), 'C:/Users/Ana Souza/AppData/hook.cjs');
  for (const ruim of ['C:\\a"b\\h.cjs', 'C:\\100%\\h.cjs', 'C:\\a&b\\h.cjs', 'C:\\a|b', 'C:\\a<b', 'C:\\a>b', 'C:\\a^b', 'C:\\a$b\\h.cjs', 'C:\\a`b\\h.cjs', 'C:\\a\nb', '']) {
    assert.equal(caminhoSeguroParaComando(ruim), null, JSON.stringify(ruim));
  }
});

test('montarConfigHooks: os 4 eventos, assíncronos, com o caminho entre aspas', () => {
  const cfg = JSON.parse(montarConfigHooks('C:/a b/hook.cjs'));
  assert.deepEqual(Object.keys(cfg.hooks), [...EVENTOS_HOOK]);
  for (const ev of EVENTOS_HOOK) {
    assert.deepEqual(cfg.hooks[ev], [{ hooks: [{ type: 'command', command: `node "C:/a b/hook.cjs" ${ev}`, async: true }] }]);
  }
  assert.equal(montarConfigHooks('C:/a b/hook.cjs'), montarConfigHooks('C:/a b/hook.cjs'));
});

test('prepararHooks cria hook.cjs, claude-settings.json e fila/ e não regrava o que não mudou', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dados com espaco '));
  try {
    const fonte = join(dir, 'fonte-hook.cjs');
    writeFileSync(fonte, '// hook\n');
    const r = prepararHooks({ pastaUserData: dir, fonteHook: fonte, nodeDisponivel: true });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.arquivoHook, join(dir, 'hooks', 'hook.cjs'));
    assert.equal(r.arquivoSettings, join(dir, 'hooks', 'claude-settings.json'));
    assert.equal(r.pastaFila, join(dir, 'hooks', 'fila'));
    assert.equal(readFileSync(r.arquivoHook, 'utf8'), '// hook\n');
    assert.ok(statSync(r.pastaFila).isDirectory());
    const cfg = JSON.parse(readFileSync(r.arquivoSettings, 'utf8'));
    assert.equal(cfg.hooks.SubagentStart[0].hooks[0].command, `node "${r.arquivoHook.replaceAll('\\', '/')}" SubagentStart`);
    const antes = statSync(r.arquivoSettings).mtimeMs;
    await new Promise((res) => setTimeout(res, 30));
    prepararHooks({ pastaUserData: dir, fonteHook: fonte, nodeDisponivel: true });
    assert.equal(statSync(r.arquivoSettings).mtimeMs, antes);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('prepararHooks recusa sem node no PATH e com caminho inseguro', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dados-'));
  try {
    const fonte = join(dir, 'h.cjs');
    writeFileSync(fonte, '');
    const semNode = prepararHooks({ pastaUserData: dir, fonteHook: fonte, nodeDisponivel: false });
    assert.equal(semNode.ok, false);
    if (!semNode.ok) assert.match(semNode.motivo, /Node\.js/);
    const ruim = prepararHooks({ pastaUserData: join(dir, '100%'), fonteHook: fonte, nodeDisponivel: true });
    assert.equal(ruim.ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('prepararHooks devolve ok:false (sem lançar) se a fonte do hook não existe', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dados-'));
  try {
    const r = prepararHooks({ pastaUserData: dir, fonteHook: join(dir, 'nao-existe.cjs'), nodeDisponivel: true });
    assert.equal(r.ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('caminhoSeguroParaComando aceita apóstrofo, acento e espaço', () => {
  assert.equal(caminhoSeguroParaComando("C:\\Users\\José d'Ávila\\h.cjs"), "C:/Users/José d'Ávila/h.cjs");
});

test('prepararHooks recusa pasta com $ ou crase', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dados-'));
  try {
    const fonte = join(dir, 'h.cjs');
    writeFileSync(fonte, '');
    for (const nome of ['a$b', 'a`b']) {
      assert.equal(prepararHooks({ pastaUserData: join(dir, nome), fonteHook: fonte, nodeDisponivel: true }).ok, false, nome);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('prepararHooks troca hook.cjs velho, não toca no igual e não deixa temporário', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dados-'));
  try {
    const fonte = join(dir, 'fonte.cjs');
    writeFileSync(fonte, '// v1\n');
    const r = prepararHooks({ pastaUserData: dir, fonteHook: fonte, nodeDisponivel: true });
    if (!r.ok) throw new Error(r.motivo);
    writeFileSync(fonte, '// v2\n');
    prepararHooks({ pastaUserData: dir, fonteHook: fonte, nodeDisponivel: true });
    assert.equal(readFileSync(r.arquivoHook, 'utf8'), '// v2\n');
    const antes = statSync(r.arquivoHook).mtimeMs;
    await new Promise((res) => setTimeout(res, 30));
    prepararHooks({ pastaUserData: dir, fonteHook: fonte, nodeDisponivel: true });
    assert.equal(statSync(r.arquivoHook).mtimeMs, antes);
    assert.deepEqual(readdirSync(r.pastaHooks).filter((n) => n.endsWith('.tmp')), []);
    assert.equal(existsSync(r.arquivoSettings), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
