import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  caminhoTranscriptSubagente, criarFormatadorTranscript, formatarLinhaTranscript, MAX_RESULTADO, pastaClaudeDoUsuario, pastaProjetoClaude, raizProjetosClaude, resumoArgumentos,
  textoSeguro,
} from '../src/main/subagentes/transcript.ts';

const fx = (n: string) => readFileSync(new URL(`./fixtures/subagente/${n}`, import.meta.url), 'utf8');
const ini = JSON.parse(fx('hook-subagent-start.json'));
const fim = JSON.parse(fx('hook-subagent-stop.json'));
const RAIZ = 'C:\\Users\\usuario\\.claude\\projects';
const j = (o: unknown) => JSON.stringify(o);

test('raizProjetosClaude respeita CLAUDE_CONFIG_DIR', () => {
  assert.equal(raizProjetosClaude({ CLAUDE_CONFIG_DIR: path.join('x', 'cfg') }, 'h'), path.resolve('x', 'cfg', 'projects'));
  assert.equal(raizProjetosClaude({}, 'h'), path.join('h', '.claude', 'projects'));
  assert.equal(raizProjetosClaude({ CLAUDE_CONFIG_DIR: '  ' }, 'h'), path.join('h', '.claude', 'projects'));
  assert.equal(raizProjetosClaude({ CLAUDE_CONFIG_DIR: path.join('x', 'cfg') }, 'h', null), path.resolve('x', 'cfg', 'projects'));
  assert.equal(raizProjetosClaude({ CLAUDE_CONFIG_DIR: path.join('x', 'cfg') }, 'h', path.join('contas', 'claude-1')), path.join('contas', 'claude-1', 'projects'), 'a da conta extra do terminal vale mais');
});

test('pastaClaudeDoUsuario: CLAUDE_CONFIG_DIR vira caminho completo, sem perguntar a pasta da pessoa; sem ele, ~/.claude', () => {
  const semCasa = (): string => { throw new Error('não devia perguntar a pasta da pessoa'); };
  assert.equal(pastaClaudeDoUsuario({ CLAUDE_CONFIG_DIR: 'cfg' }, semCasa), path.resolve('cfg'));
  assert.equal(pastaClaudeDoUsuario({ CLAUDE_CONFIG_DIR: ' C:\\Dados\\claude ' }, semCasa), 'C:\\Dados\\claude');
  assert.ok(path.isAbsolute(pastaClaudeDoUsuario({ CLAUDE_CONFIG_DIR: path.join('..', 'cfg') }, semCasa)));
  assert.equal(pastaClaudeDoUsuario({}, () => 'C:\\Users\\Ana'), path.join('C:\\Users\\Ana', '.claude'));
  assert.equal(pastaClaudeDoUsuario({ CLAUDE_CONFIG_DIR: '  ' }, () => 'C:\\Users\\Ana'), path.join('C:\\Users\\Ana', '.claude'));
  assert.throws(() => pastaClaudeDoUsuario({}, semCasa), /não devia perguntar/, 'sem CLAUDE_CONFIG_DIR, a falha de saber a pasta da pessoa chega a quem chamou');
});

test('pastaProjetoClaude codifica o cwd como o Claude', () => {
  assert.equal(pastaProjetoClaude('R', 'C:\\dev\\projeto-demo'), path.join('R', 'C--dev-projeto-demo'));
});

test('caminho derivado no início é o que o Claude informa no fim (fixture real)', () => {
  assert.equal(caminhoTranscriptSubagente(ini.transcript_path, ini.session_id, ini.agent_id, RAIZ, 'win32'), fim.agent_transcript_path);
  assert.equal(caminhoTranscriptSubagente(ini.transcript_path, ini.session_id, ini.agent_id, RAIZ.toUpperCase(), 'win32'), fim.agent_transcript_path);
});

test('caminho derivado também vale em posix', () => {
  const sid = ini.session_id;
  assert.equal(
    caminhoTranscriptSubagente(`/home/u/.claude/projects/-dev-p/${sid}.jsonl`, sid, 'a1', '/home/u/.claude/projects/', 'linux'),
    `/home/u/.claude/projects/-dev-p/${sid}/subagents/agent-a1.jsonl`,
  );
  assert.equal(caminhoTranscriptSubagente(`/outra/-dev-p/${sid}.jsonl`, sid, 'a1', '/home/u/.claude/projects', 'linux'), null);
});

test('caminhoTranscriptSubagente recusa o que sai da raiz ou não bate com a sessão', () => {
  const sid = ini.session_id;
  const proj = `${RAIZ}\\C--dev-projeto-demo`;
  const casos: [string, string, string, string][] = [
    [`${proj}\\..\\..\\x\\${sid}.jsonl`, sid, 'a1', 'ponto-ponto'],
    [`${proj}\\outro.jsonl`, sid, 'a1', 'nome diferente da sessão'],
    [`C:\\outra\\raiz\\p\\${sid}.jsonl`, sid, 'a1', 'outra raiz'],
    [`${RAIZ}\\a\\b\\${sid}.jsonl`, sid, 'a1', 'fundo demais'],
    [`p\\${sid}.jsonl`, sid, 'a1', 'relativo'],
    [`${proj}\\${sid}.jsonl`, sid, 'a/1', 'agentId com barra'],
    [`${proj}\\x.jsonl`, 'x/..', 'a1', 'sessionId inválido'],
  ];
  for (const [tp, s, a, nome] of casos) assert.equal(caminhoTranscriptSubagente(tp, s, a, RAIZ, 'win32'), null, nome);
});

test('caminhoTranscriptSubagente recusa caminho longo, controle, UNC, dispositivo, fluxo alternativo e outra unidade', () => {
  const sid = ini.session_id;
  const proj = `${RAIZ}\\C--dev-projeto-demo`;
  const bom = `${proj}\\${sid}.jsonl`;
  assert.ok(caminhoTranscriptSubagente(bom, sid, 'a1', RAIZ, 'win32'), 'controle: o caminho bom passa');
  const casos: [string, string][] = [
    [`${RAIZ}\\${'x'.repeat(5000)}\\${sid}.jsonl`, 'longo demais'],
    [bom + '\0', 'NUL no fim'],
    [bom.replace('C--dev', 'C--\x1bdev'), 'ESC no meio'],
    [bom.replace('C--dev', 'C--\ndev'), 'quebra de linha'],
    [`\\\\servidor\\share\\.claude\\projects\\C--p\\${sid}.jsonl`, 'UNC'],
    [`\\\\?\\${bom}`, 'prefixo de dispositivo \\\\?\\'],
    [`\\\\.\\${bom}`, 'prefixo de dispositivo \\\\.\\'],
    [`//?/${bom}`, 'prefixo de dispositivo com barra normal'],
    [`${bom}:fluxo`, 'fluxo alternativo no arquivo'],
    [`${proj}:fluxo\\${sid}.jsonl`, 'fluxo alternativo na pasta'],
    [`${bom}::$DATA`, 'fluxo ::$DATA'],
    [`D:\\Users\\usuario\\.claude\\projects\\C--dev-projeto-demo\\${sid}.jsonl`, 'outra unidade'],
    [`\\Users\\usuario\\.claude\\projects\\C--dev-projeto-demo\\${sid}.jsonl`, 'sem unidade'],
    [`C:Users\\usuario\\.claude\\projects\\C--dev-projeto-demo\\${sid}.jsonl`, 'relativo à unidade'],
    [`${RAIZ}\\CON\\${sid}.jsonl`, 'nome reservado de dispositivo'],
    [`${RAIZ}\\nul.txt\\${sid}.jsonl`, 'nome reservado com extensão'],
    [`${RAIZ}\\proj.\\${sid}.jsonl`, 'pasta terminada em ponto'],
    [`${RAIZ}\\proj \\${sid}.jsonl`, 'pasta terminada em espaço'],
    [`${proj}\\*\\${sid}.jsonl`, 'curinga'],
    [`${proj}\\${sid}.jsonl `, 'nome com espaço no fim'],
    [`${proj}\\${sid}.jsonl.`, 'nome com ponto no fim'],
    [`${proj}\\..${'\\'}${sid}.jsonl`, 'ponto-ponto direto'],
    [`${proj}/../C--outra/${sid}.jsonl`, 'ponto-ponto com barra normal'],
  ];
  for (const [tp, nome] of casos) assert.equal(caminhoTranscriptSubagente(tp, sid, 'a1', RAIZ, 'win32'), null, nome);
  assert.equal(caminhoTranscriptSubagente(bom, sid, 'a1', 'projects', 'win32'), null, 'raiz relativa');
  assert.equal(caminhoTranscriptSubagente(bom, sid, 'a1', '\\\\servidor\\x\\projects', 'win32'), null, 'raiz UNC');
});

test('caminhoTranscriptSubagente aceita barras normais e raiz com barra final', () => {
  const sid = ini.session_id;
  const r = caminhoTranscriptSubagente(`C:/Users/usuario/.claude/projects/C--dev-projeto-demo/${sid}.jsonl`, sid, 'a1', `${RAIZ}\\`, 'win32');
  assert.equal(r, `${RAIZ}\\C--dev-projeto-demo\\${sid}\\subagents\\agent-a1.jsonl`);
});

test('textoSeguro tira sequências de escape e controles e normaliza quebras', () => {
  assert.equal(textoSeguro('a\x1b[2Jb\x07c\x1b]0;titulo\x07d'), 'abcd');
  assert.equal(textoSeguro('l1\nl2\r\nl3\rl4'), 'l1\r\nl2\r\nl3\r\nl4');
  assert.equal(textoSeguro('x'.repeat(10), 4), 'xxxx…');
});

test('textoSeguro não deixa passar ESC, C1, controles nem marcas de direção', () => {
  const ataques = [
    '\x1b[31mvermelho\x1b[0m', '\x1b]52;c;ZXZpbA==\x1b\\', '\x1bPqdados\x1b\\', '\x1b[\x1b[2J', '\x9b2J', '\x9d0;t\x9c', '\x08\x08\x08', '\x00\x7f\x0b\x0c',
    '\x1b\x1b[2Jx', '\x1b(0', '\x1bc', '\u202egnp.exe', '\u2066x\u2069', '\u2028\u2029',
  ];
  for (const a of ataques) {
    const s = textoSeguro(`antes ${a} depois`);
    assert.equal(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(s.replace(/\r\n/g, '')), false, JSON.stringify(a));
    assert.ok(s.startsWith('antes ') && s.includes('depois'), JSON.stringify(a));
  }
  assert.equal(textoSeguro('a\tb'), 'a\tb');
});

test('resumoArgumentos escolhe o campo mais útil e cabe numa linha', () => {
  assert.equal(resumoArgumentos({ pattern: '*' }), '*');
  assert.equal(resumoArgumentos({ file_path: 'C:\\a\\b.ts', limit: 3 }), 'C:\\a\\b.ts');
  assert.equal(resumoArgumentos({ command: 'git status\ngit log' }), 'git status git log');
  assert.equal(resumoArgumentos({ outro: 1 }), '{"outro":1}');
  assert.equal(resumoArgumentos('x'.repeat(200)).length, 121);
  assert.equal(resumoArgumentos(undefined), '');
});

test('resumoArgumentos não deixa escape passar nem quebra de linha', () => {
  const r = resumoArgumentos({ command: 'echo \x1b[2J\x1b]0;x\x07\r\nrm' });
  assert.equal(r.includes('\x1b'), false);
  assert.equal(/[\r\n\x07]/.test(r), false);
  assert.equal(resumoArgumentos({ outro: '\x1b[31m' }).includes('\x1b'), false);
});

test('formatarLinhaTranscript: prompt, ferramenta, resultado, erro e texto', () => {
  assert.equal(formatarLinhaTranscript(j({ type: 'user', message: { role: 'user', content: 'Conte os arquivos' } })),
    '\x1b[1mTarefa\x1b[22m\r\nConte os arquivos\r\n\r\n');
  assert.equal(formatarLinhaTranscript(j({ type: 'assistant', message: { role: 'assistant', content: [
    { type: 'thinking', thinking: 'hum' }, { type: 'tool_use', id: 'x', name: 'Glob', input: { pattern: '*' } },
  ] } })), '\x1b[36mFerramenta Glob\x1b[39m: *\r\n');
  assert.equal(formatarLinhaTranscript(j({ type: 'user', message: { role: 'user', content: [
    { type: 'tool_result', tool_use_id: 'x', content: 'No files found' },
  ] } })), '\x1b[90m  Resultado: No files found\x1b[39m\r\n');
  assert.equal(formatarLinhaTranscript(j({ type: 'user', message: { role: 'user', content: [
    { type: 'tool_result', tool_use_id: 'x', content: [{ type: 'text', text: 'falhou' }], is_error: true },
  ] } })), '\x1b[31m  Erro: falhou\x1b[39m\r\n');
  assert.equal(formatarLinhaTranscript(j({ type: 'assistant', message: { role: 'assistant', content: [
    { type: 'text', text: 'Encontrei 3 arquivos.' },
  ] } })), 'Encontrei 3 arquivos.\r\n');
});

test('formatarLinhaTranscript esconde o que não é do subagente', () => {
  const ocultas = [
    j({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'x' }] } }),
    j({ type: 'user', message: { content: [{ type: 'text', text: '<system-reminder>CLAUDE.md…</system-reminder>' }] } }),
    j({ type: 'user', message: { content: '<system-reminder>x</system-reminder>' } }),
    j({ type: 'api-request-blob', message: { role: 'user', content: [{ type: 'text', text: 'segredo do CLAUDE.md' }] } }),
    j({ type: 'attachment', attachment: { type: 'x' } }),
    j({ type: 'data-flow-records' }),
    '{quebrado',
    '',
    'null',
    '[1,2]',
    '"texto"',
    j({ type: 'user' }),
    j({ type: 'user', message: null }),
    j({ type: 'assistant', message: { content: 5 } }),
    j({ type: 'assistant', message: { content: [null, 3, 'x', { type: 'imagem' }] } }),
  ];
  for (const l of ocultas) assert.equal(formatarLinhaTranscript(l), '', l);
});

test('formatarLinhaTranscript não deixa escape do transcript chegar ao terminal', () => {
  const mal = '\x1b[2J\x1b]0;pwn\x07\x9b31m';
  const linhas = [
    j({ type: 'user', message: { content: `tarefa ${mal}` } }),
    j({ type: 'assistant', message: { content: [{ type: 'text', text: `texto ${mal}` }, { type: 'tool_use', name: `Fer${mal}`, input: { command: mal } }] } }),
    j({ type: 'user', message: { content: [{ type: 'tool_result', content: mal }, { type: 'tool_result', content: [{ type: 'text', text: mal }], is_error: true }] } }),
  ];
  for (const l of linhas) {
    const s = formatarLinhaTranscript(l);
    assert.ok(s.length > 0);
    assert.equal(s.replace(/\x1b\[(1|22|36|90|31|39)m/g, '').includes('\x1b'), false, l);
    assert.equal(/[\u0007\u009b\u009d]/.test(s), false, l);
  }
});

test('resultado longo é cortado em MAX_RESULTADO', () => {
  const s = formatarLinhaTranscript(j({ type: 'user', message: { content: [{ type: 'tool_result', content: 'y'.repeat(2000) }] } }));
  assert.ok(s.includes('y'.repeat(MAX_RESULTADO) + '…'));
  assert.ok(!s.includes('y'.repeat(MAX_RESULTADO + 1)));
});

test('lembrete do sistema dentro de um tool_result não aparece', () => {
  const s = formatarLinhaTranscript(j({ type: 'user', message: { content: [{ type: 'tool_result', content: 'ok <system-reminder>segredo' }] } }));
  assert.equal(s.includes('segredo'), false);
  assert.ok(s.includes('Resultado: ok'));
});

test('transcript real (fixture): mostra tarefa, ferramenta, resultado e nada interno', () => {
  const saida = fx('transcript-agente.jsonl').split('\n').map(formatarLinhaTranscript).join('');
  assert.match(saida, /Tarefa/);
  assert.match(saida, /Ferramenta /);
  assert.match(saida, /Resultado: |Erro: /);
  assert.doesNotMatch(saida, /system-reminder|conteúdo removido da fixture/);
  const semSgrPermitido = saida.replace(/\x1b\[(1|22|36|90|31|39)m/g, '');
  assert.equal(semSgrPermitido.includes('\x1b'), false);
});

// ---- rodada de correção 1 ----

test('mensagem interna (isMeta) não aparece, exceto a do Claude principal, com título próprio', () => {
  const meta = j({ type: 'user', isMeta: true, message: { content: 'aviso interno inventado' } });
  assert.equal(formatarLinhaTranscript(meta), '');
  assert.equal(formatarLinhaTranscript(j({ type: 'user', isMeta: true, message: { content: [{ type: 'text', text: 'outro aviso' }] } })), '');
  assert.equal(formatarLinhaTranscript(j({ type: 'user', isMeta: true, origin: { kind: 'outro' }, message: { content: 'x' } })), '');
  assert.equal(formatarLinhaTranscript(j({ type: 'user', isMeta: false, message: { content: 'normal' } })), '\x1b[1mTarefa\x1b[22m\r\nnormal\r\n\r\n');
  assert.equal(formatarLinhaTranscript(j({ type: 'user', isMeta: true, origin: { kind: 'coordinator' }, message: { content: 'olhe o diretório X' } })),
    '\x1b[1mMensagem do Claude principal\x1b[22m\r\nolhe o diretório X\r\n\r\n');
});

test('Tarefa só no primeiro pedido; depois, Mensagem; a do coordenador não gasta a Tarefa', () => {
  const f = criarFormatadorTranscript();
  const u = (t: unknown) => j({ type: 'user', message: { content: t } });
  const coord = j({ type: 'user', isMeta: true, origin: { kind: 'coordinator' }, message: { content: 'recado' } });
  assert.match(f(coord), /Mensagem do Claude principal/);
  assert.match(f(u('primeiro')), /Tarefa/);
  assert.match(f(u('segundo')), /^\x1b\[1mMensagem\x1b\[22m\r\nsegundo/);
  assert.match(f(u([{ type: 'text', text: 'terceiro' }])), /^\x1b\[1mMensagem\x1b\[22m\r\nterceiro/);
  assert.equal(f(u([{ type: 'tool_result', content: 'r' }])), '\x1b[90m  Resultado: r\x1b[39m\r\n');
  assert.match(f(u('<system-reminder>x</system-reminder>')) + 'ok', /^ok$/);
  assert.match(criarFormatadorTranscript()(u('outro transcript')), /Tarefa/);
});

test('texto do assistente dado como string é mostrado; do usuário em assistant não vira Tarefa', () => {
  assert.equal(formatarLinhaTranscript(j({ type: 'assistant', message: { content: 'resposta direta' } })), 'resposta direta\r\n');
});

test('OSC sem terminador não engole as linhas seguintes', () => {
  assert.equal(textoSeguro('a\x1b]0;titulo sem fim\nlinha 2\nlinha 3'), 'a\r\nlinha 2\r\nlinha 3');
});

test('resultado enorme é cortado antes de limpar e continua sendo uma linha', () => {
  const s = formatarLinhaTranscript(j({ type: 'user', message: { content: [{ type: 'tool_result', content: 'q'.repeat(5_000_000) }] } }));
  assert.ok(s.length < 800);
  const sem = formatarLinhaTranscript(j({ type: 'user', message: { content: [{ type: 'tool_result', content: 'a'.repeat(70000) + '<system-reminder>segredo' }] } }));
  assert.equal(sem.includes('segredo'), false);
});

test('corte nunca parte um par substituto', () => {
  const s = textoSeguro('a😀b', 2);
  assert.equal(s, 'a…');
  const r = formatarLinhaTranscript(j({ type: 'user', message: { content: [{ type: 'tool_result', content: '😀'.repeat(400) }] } }));
  assert.equal(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(r), false);
  assert.equal(resumoArgumentos('😀'.repeat(100)).length > 0, true);
  assert.equal(/[\ud800-\udbff]…/.test(resumoArgumentos('😀'.repeat(100))), false);
});

test('sessionId com nome reservado do Windows é recusado', () => {
  for (const sid of ['con', 'NUL', 'com1', 'lpt9']) {
    assert.equal(caminhoTranscriptSubagente(`${RAIZ}\\C--p\\${sid}.jsonl`, sid, 'a1', RAIZ, 'win32'), null, sid);
  }
  assert.ok(caminhoTranscriptSubagente(`${RAIZ}\\C--p\\console.jsonl`, 'console', 'a1', RAIZ, 'win32'));
  assert.ok(caminhoTranscriptSubagente(`/r/p/con.jsonl`, 'con', 'a1', '/r', 'linux'));
});

// ---- rodada de correção 2 ----

test('raiz com sinal Kelvin (U+212A) no lugar de "k" não é a mesma raiz', () => {
  const sid = ini.session_id;
  const raiz = 'C:\\Users\\kelvin\\.claude\\projects';
  assert.ok(caminhoTranscriptSubagente(`${raiz}\\C--p\\${sid}.jsonl`, sid, 'a1', raiz, 'win32'));
  assert.equal(caminhoTranscriptSubagente(`C:\\Users\\\u212Aelvin\\.claude\\projects\\C--p\\${sid}.jsonl`, sid, 'a1', raiz, 'win32'), null);
});

test('Tarefa não é gasta por uma linha que se perde no meio', () => {
  const f = criarFormatadorTranscript();
  const ruim = j({ type: 'user', message: { content: [{ type: 'text', text: 'pedido' }, { type: 'tool_result', content: [{ type: 'text', text: { toString: 0, valueOf: 0 } }] }] } });
  assert.throws(() => f(ruim));
  assert.match(f(j({ type: 'user', message: { content: 'o pedido de verdade' } })), /^\x1b\[1mTarefa/);
  assert.match(f(j({ type: 'user', message: { content: 'outro' } })), /^\x1b\[1mMensagem/);
});

test('mensagem do Claude principal que só existe como anexo aparece; os outros anexos não', () => {
  const anexo = (a: unknown) => j({ type: 'attachment', attachment: a });
  const ok = anexo({ type: 'queued_command', origin: { kind: 'coordinator' }, prompt: 'confira a pasta Y \x1b[2J' });
  assert.equal(formatarLinhaTranscript(ok), '\x1b[1mMensagem do Claude principal\x1b[22m\r\nconfira a pasta Y \r\n\r\n');
  const f = criarFormatadorTranscript();
  assert.match(f(ok), /Mensagem do Claude principal/);
  assert.match(f(j({ type: 'user', message: { content: 'tarefa' } })), /^\x1b\[1mTarefa/);
  for (const a of [
    { type: 'queued_command', origin: { kind: 'outro' }, prompt: 'x' }, { type: 'queued_command', prompt: 'x' },
    { type: 'queued_command', origin: { kind: 'coordinator' }, prompt: 5 }, { type: 'queued_command', origin: { kind: 'coordinator' } },
    { type: 'queued_command', origin: { kind: 'coordinator' }, prompt: '<system-reminder>x</system-reminder>' },
    { type: 'hook_success', origin: { kind: 'coordinator' }, prompt: 'x' }, null, 'texto',
  ]) assert.equal(formatarLinhaTranscript(anexo(a)), '', JSON.stringify(a));
});
