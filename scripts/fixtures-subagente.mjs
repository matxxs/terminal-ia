// Gera test/fixtures/subagente/ a partir de dados reais (spike ou verificação), anonimizados. Uso:
// node scripts/fixtures-subagente.mjs --eventos <events.jsonl> --transcript <agent-*.jsonl>
//   [--meta <agent-*.meta.json>] [--tempos <watch3.jsonl>] [--saida test/fixtures/subagente]
// Falha se o nome do usuário, a pasta pessoal ou o cwd real sobrarem em qualquer arquivo gerado.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import path from 'node:path';

const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const EVENTOS = arg('eventos');
const TRANSCRIPT = arg('transcript');
const META = arg('meta');
const TEMPOS = arg('tempos');
const SAIDA = arg('saida') ?? 'test/fixtures/subagente';
if (!EVENTOS || !TRANSCRIPT) {
  console.error('uso: --eventos <arquivo> --transcript <arquivo> [--meta <arquivo>] [--tempos <arquivo>] [--saida <pasta>]');
  process.exit(2);
}

const NOMES = {
  SessionStart: 'hook-session-start.json', SubagentStart: 'hook-subagent-start.json',
  SubagentStop: 'hook-subagent-stop.json', SessionEnd: 'hook-session-end.json',
};
const CWD_DEMO = 'C:\\dev\\projeto-demo';
const ENC_DEMO = 'C--dev-projeto-demo';
const HOME_DEMO = 'C:\\Users\\usuario';
const MAX_TEXTO = 200;
const CHAVES_TEXTO = new Set(['content', 'text', 'thinking', 'last_assistant_message', 'prompt', 'description']);

// 1. Payloads: o primeiro de cada evento (spike: {ts, argv:[ev], stdin}; verificação: {ts, origem, evento, stdin}).
const registros = readFileSync(EVENTOS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const payloads = {};
for (const r of registros) {
  const ev = r.argv?.[0] ?? r.evento;
  if (NOMES[ev] && !payloads[ev]) payloads[ev] = JSON.parse(r.stdin);
}
for (const ev of Object.keys(NOMES)) if (!payloads[ev]) throw new Error(`evento ausente na fonte: ${ev}`);

// 2. Trocas de caminho (mais longas primeiro), nas formas com \ e com /.
const ref = payloads.SubagentStart;
const cwdOrig = ref.cwd;
const pastaProj = path.win32.dirname(ref.transcript_path);
const encOrig = path.win32.basename(pastaProj);
const projetosOrig = path.win32.dirname(pastaProj);
const homeOrig = homedir();
const usuario = userInfo().username;
const variantes = (de, para) => [[de, para], [de.replaceAll('\\', '/'), para.replaceAll('\\', '/')]];
const trocas = [
  ...variantes(cwdOrig, CWD_DEMO),
  [encOrig, ENC_DEMO],
  ...variantes(projetosOrig, `${HOME_DEMO}\\.claude\\projects`),
  ...variantes(homeOrig, HOME_DEMO),
].sort((a, b) => b[0].length - a[0].length);
// Nome curto ou comum ("user", "admin") estragaria valores como "type":"user": aí só os caminhos são trocados.
const trocarNome = usuario.length >= 4 && !/^(user|users|admin|assistant|tool|text|type)$/i.test(usuario);
const reUsuario = new RegExp(usuario.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');

function limparTexto(s) {
  let t = s;
  for (const [de, para] of trocas) t = t.split(de).join(para);
  t = t.replace(/([A-Za-z]:[\\/]+Users[\\/]+)(?!usuario\b)[^\\/\s"'`]+/gi, '$1usuario');
  return trocarNome ? t.replace(reUsuario, 'usuario') : t;
}
function anonimizar(v, chave) {
  if (typeof v === 'string') {
    const t = limparTexto(v);
    return CHAVES_TEXTO.has(chave) && t.length > MAX_TEXTO ? t.slice(0, MAX_TEXTO) + '…' : t;
  }
  if (Array.isArray(v)) return v.map((x) => anonimizar(x, chave));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, anonimizar(x, k)]));
  return v;
}

// 3. Transcript reduzido: user/assistant com as chaves que importam; linhas internas só com o tipo.
const LINHA_CHAVES = ['parentUuid', 'isSidechain', 'promptId', 'agentId', 'type', 'message', 'uuid', 'timestamp', 'cwd', 'sessionId', 'version', 'gitBranch'];
const MSG_CHAVES = ['role', 'content', 'model', 'stop_reason'];
const pegar = (o, chaves) => Object.fromEntries(chaves.filter((k) => k in o).map((k) => [k, o[k]]));
const bloco = (b) => {
  if (b?.type === 'thinking') return { type: 'thinking', thinking: '…' };
  if (b?.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
  if (b?.type === 'tool_result') return { type: 'tool_result', tool_use_id: b.tool_use_id, content: b.content, ...(b.is_error ? { is_error: true } : {}) };
  if (b?.type === 'text') return { type: 'text', text: b.text };
  return { type: b?.type ?? 'desconhecido' };
};
const porTipo = new Map();
const linhas = [];
for (const o of readFileSync(TRANSCRIPT, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) {
  if (o.type === 'user' || o.type === 'assistant') {
    const msg = pegar(o.message ?? {}, MSG_CHAVES);
    if (Array.isArray(msg.content)) msg.content = msg.content.map(bloco);
    linhas.push({ ...pegar(o, LINHA_CHAVES), message: msg });
    continue;
  }
  const n = porTipo.get(o.type) ?? 0;
  if (n >= 2) continue;
  porTipo.set(o.type, n + 1);
  const minima = { type: o.type, uuid: o.uuid, timestamp: o.timestamp };
  if (o.type === 'attachment') minima.attachment = { type: o.attachment?.type ?? 'desconhecido' };
  if (o.message?.role) minima.message = { role: o.message.role, content: [{ type: 'text', text: '<system-reminder>conteúdo removido da fixture</system-reminder>' }] };
  linhas.push(minima);
}

// 4. Arquivos de saída.
const arquivos = {};
for (const [ev, nome] of Object.entries(NOMES)) arquivos[nome] = JSON.stringify(anonimizar(payloads[ev], ''), null, 2) + '\n';
arquivos['transcript-agente.jsonl'] = linhas.map((o) => JSON.stringify(anonimizar(o, ''))).join('\n') + '\n';
if (META) arquivos['agente.meta.json'] = JSON.stringify(anonimizar(JSON.parse(readFileSync(META, 'utf8')), ''), null, 2) + '\n';
if (TEMPOS && existsSync(TEMPOS)) {
  const t = readFileSync(TEMPOS, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const base = t[0].mtimeMs;
  const hookInicio = registros.find((r) => (r.argv?.[0] ?? r.evento) === 'SubagentStart')?.ts;
  arquivos['tempos.json'] = JSON.stringify({
    fonte: 'spike claude 2.1.341, amostragem de 300 ms do agent-*.jsonl',
    crescimentosMs: t.map((x) => Math.round(x.mtimeMs - base)),
    tamanhos: t.map((x) => x.size),
    primeiroBlocoAntesDoHookMs: hookInicio ? Math.round(hookInicio - base) : null,
  }, null, 2) + '\n';
}

// 5. Guarda: nada pessoal sobra (forma literal e forma com \ escapada do JSON).
const proibidos = [homeOrig, homeOrig.replaceAll('\\', '/'), cwdOrig, encOrig, ...(trocarNome ? [usuario] : [])].map((s) => s.toLowerCase());
mkdirSync(SAIDA, { recursive: true });
for (const [nome, conteudo] of Object.entries(arquivos)) {
  const baixo = conteudo.toLowerCase();
  for (const p of proibidos) {
    if (baixo.includes(p) || baixo.includes(JSON.stringify(p).slice(1, -1))) throw new Error(`${nome} ainda contém dado pessoal`);
  }
  writeFileSync(path.join(SAIDA, nome), conteudo);
}
console.log('fixtures geradas em', SAIDA, Object.keys(arquivos));
