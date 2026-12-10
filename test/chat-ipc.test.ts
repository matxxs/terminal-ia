import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linkSeguro, registrarIpcChat } from '../src/main/chat/ipc.ts';
import type { ServicoChat } from '../src/main/chat/servico.ts';
import { MAX_PERGUNTA, MAX_TITULO_CONVERSA } from '../src/shared/chat.ts';

type Resposta = { ok: boolean; dados?: unknown; erro?: string };
const ID = '3b99e208-cc27-48a4-8882-31ee5703efbc';

const pagina = {};
const janelaBoa = { isDestroyed: () => false, webContents: pagina as unknown };

function montar(chat: Record<string, unknown> = {}, abrir: (u: string) => Promise<void> = async () => {}, janela: typeof janelaBoa | null = janelaBoa) {
  const canais = new Map<string, (e: { sender: unknown }, ...a: unknown[]) => unknown>();
  const chamadas: unknown[][] = [];
  const servico = new Proxy({}, { get: (_o, nome: string) => chat[nome] ?? ((...a: unknown[]) => { chamadas.push([nome, ...a]); return { ok: true, dados: null }; }) });
  registrarIpcChat({ handle: (canal, fn) => { canais.set(canal, fn); } }, servico as ServicoChat, abrir, () => janela);
  return { canais, chamadas, chamar: async (canal: string, ...a: unknown[]) => (await canais.get(canal)!({ sender: pagina }, ...a)) as Resposta };
}

test('todo canal do Chat que o preload usa existe no main', () => {
  const preload = readFileSync(new URL('../src/preload/preload.ts', import.meta.url), 'utf8');
  const usados = [...preload.matchAll(/invoke\('(chat:\w+)'/g)].map((m) => m[1]!);
  assert.equal(usados.length, 9);
  assert.deepEqual([...montar().canais.keys()].sort(), usados.sort());
});

test('argumentos válidos chegam ao serviço', async () => {
  const c = montar();
  for (const [canal, ...a] of [['chat:disponivel'], ['chat:listar', 'café'], ['chat:listar'], ['chat:abrir', ID], ['chat:enviar', null, 'oi'], ['chat:enviar', ID, ' a\n b '],
    ['chat:tentarDeNovo', ID], ['chat:parar', ID], ['chat:renomear', ID, '  Nome\n novo '], ['chat:apagar', ID]] as [string, ...unknown[]][]) {
    assert.deepEqual(await c.chamar(canal, ...a), { ok: true, dados: null }, canal);
  }
  assert.deepEqual(c.chamadas, [['disponivel'], ['listar', 'café'], ['listar', ''], ['abrir', ID], ['enviar', null, 'oi'], ['enviar', ID, ' a\n b '],
    ['tentarDeNovo', ID], ['parar', ID], ['renomear', ID, 'Nome novo'], ['apagar', ID]]);
});

test('id que não é UUID é recusado em todos os canais', async () => {
  const c = montar();
  for (const id of [undefined, null, '', 'x', 7, {}, [ID], `${ID}x`, ` ${ID}`, `${ID}\n`, "' OR 1=1 --"]) {
    for (const canal of ['chat:abrir', 'chat:tentarDeNovo', 'chat:parar', 'chat:renomear', 'chat:apagar', ...(id === null ? [] : ['chat:enviar'])]) {
      assert.deepEqual(await c.chamar(canal, id, 'texto'), { ok: false, erro: 'Conversa inválida.' }, `${canal} ${JSON.stringify(id)}`);
    }
  }
  assert.deepEqual(c.chamadas, []);
});

test('pergunta, nome e busca têm tipo e tamanho conferidos', async () => {
  const c = montar();
  for (const t of [undefined, null, 5, {}, '', ' \n\t', '\u200b']) assert.equal((await c.chamar('chat:enviar', null, t)).erro, 'Escreva a pergunta.');
  assert.match((await c.chamar('chat:enviar', null, 'a'.repeat(MAX_PERGUNTA + 1))).erro!, /50\.000 caracteres/);
  for (const t of [undefined, 5, '', ' ', '\u200b']) assert.equal((await c.chamar('chat:renomear', ID, t)).erro, 'Digite um nome para a conversa.');
  assert.match((await c.chamar('chat:renomear', ID, 'a'.repeat(MAX_TITULO_CONVERSA + 1))).erro!, /60 caracteres/);
  for (const t of [5, {}, null, 'a'.repeat(1001)]) assert.equal((await c.chamar('chat:listar', t)).ok, false);
  assert.deepEqual(c.chamadas, []);
  assert.equal((await c.chamar('chat:enviar', null, 'a'.repeat(MAX_PERGUNTA))).ok, true);
  assert.equal((await c.chamar('chat:renomear', ID, '👩‍💻'.repeat(20))).ok, true, '60 caracteres com emoji');
});

test('falha do serviço vira resposta em português, sem detalhe técnico', async () => {
  const quebra = () => { throw new Error('SQLITE_CORRUPT segredo'); };
  const rejeita = async () => quebra();
  const c = montar({ listar: quebra, abrir: quebra, apagar: quebra, renomear: quebra, parar: quebra, enviar: rejeita, tentarDeNovo: rejeita, disponivel: rejeita });
  for (const [canal, ...a] of [['chat:listar', ''], ['chat:abrir', ID], ['chat:apagar', ID], ['chat:renomear', ID, 'x'], ['chat:parar', ID], ['chat:enviar', null, 'x'], ['chat:tentarDeNovo', ID], ['chat:disponivel']] as [string, ...unknown[]][]) {
    const r = await c.chamar(canal, ...a);
    assert.equal(r.ok, false, canal);
    assert.match(r.erro!, /^Não foi possível [^]*\.$/, canal);
    assert.doesNotMatch(r.erro!, /SQLITE|segredo/);
  }
});

test('link: só http e https, sem usuário e senha; abre o endereço normalizado', async () => {
  assert.equal(linkSeguro('https://nodejs.org/pt?a=1#b'), 'https://nodejs.org/pt?a=1#b');
  assert.equal(linkSeguro('HTTP://Exemplo.com/ação b'), 'http://exemplo.com/a%C3%A7%C3%A3o%20b');
  for (const u of [undefined, null, 5, {}, '', 'nodejs.org', '/x', 'file:///C:/Windows', 'C:\\Windows\\system32\\calc.exe', 'javascript:alert(1)', 'data:text/html,x', 'ms-settings:', 'mailto:a@b.c', 'ftp://a.b',
    '\\\\servidor\\pasta', 'vbscript:x', 'https://', 'https://usuario@exemplo.com', 'https://usuario:senha@exemplo.com', 'https://:senha@exemplo.com', 'https://exemplo.com\n.mau.com', 'java\tscript:alert(1)', `https://a.b/${'x'.repeat(3000)}`]) {
    assert.equal(linkSeguro(u), null, JSON.stringify(u)?.slice(0, 60));
  }
  const abertos: string[] = [];
  const c = montar({}, async (u) => { abertos.push(u); });
  assert.deepEqual(await c.chamar('chat:abrirLink', 'https://nodejs.org'), { ok: true, dados: null });
  assert.equal((await c.chamar('chat:abrirLink', 'file:///C:/x')).ok, false);
  assert.deepEqual(abertos, ['https://nodejs.org/']);
  assert.deepEqual(await montar({}, async () => { throw new Error('x'); }).chamar('chat:abrirLink', 'https://nodejs.org'), { ok: false, erro: 'Não foi possível abrir o link.' });
});

test('conversas não vão para log: nenhum console no código do Chat', () => {
  for (const f of ['comando', 'contexto', 'erros', 'filho', 'historico', 'ipc', 'linhas', 'montador', 'processo', 'protocolo', 'servico']) {
    assert.doesNotMatch(readFileSync(new URL(`../src/main/chat/${f}.ts`, import.meta.url), 'utf8'), /console\.|appendFile|writeFile|createWriteStream/, f);
  }
});

test('só a página da janela do app usa os canais do Chat', async () => {
  const abertos: string[] = [];
  for (const janela of [null, { ...janelaBoa, isDestroyed: () => true }, { ...janelaBoa, webContents: {} }]) {
    const c = montar({}, async (u) => { abertos.push(u); }, janela);
    for (const canal of c.canais.keys()) {
      const a = canal === 'chat:enviar' ? [null, 'oi'] : canal === 'chat:abrirLink' ? ['https://exemplo.com'] : [ID, 'nome'];
      assert.deepEqual(await c.chamar(canal, ...a), { ok: false, erro: 'Janela inválida.' }, canal);
    }
    assert.deepEqual(c.chamadas, []);
  }
  assert.deepEqual(abertos, []);
});
