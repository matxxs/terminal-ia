// Verificação 1 do spec dos painéis de subagente, sem login e sem custo: os hooks de --settings somam aos
// hooks do usuário ou os substituem? O Claude roda com CLAUDE_CONFIG_DIR numa pasta temporária (settings.json
// dela = hook "usuario") e com o hook "app" por --settings, num caminho com espaço, lançado pelo node-pty
// como o app faz. Sem credenciais, `claude -p` sai com "Not logged in", mas dispara SessionStart,
// UserPromptSubmit e SessionEnd, o que basta para ver se as duas origens disparam.
// Defesa em profundidade: --model haiku --max-budget-usd 0.01. Se a saída não trouxer "Not logged in", o resultado
// é LOGIN-INESPERADO (a premissa de zero custo não vale). Todas as variáveis ANTHROPIC*, CLAUDE*, AWS_* e GOOGLE_* são removidas do ambiente: nunca chega a API paga.
// Uso: node scripts/verificar-hooks-claude.mjs
// Saída: resumo JSON no console e em %TEMP%\terminal-ia-v2-verificacao\resultado.json. Sempre sai com 0.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { createRequire } from 'node:module';
import { acharNoPath } from '../src/main/clis.ts';

const require = createRequire(import.meta.url);
const pty = require('@lydell/node-pty');

const BASE = join(tmpdir(), 'terminal-ia-v2-verificacao');
const COM_ESPACO = join(BASE, 'pasta com espaco');
const TRABALHO = join(COM_ESPACO, 'trabalho');
const CONFIG = join(BASE, 'config-claude');
const LOGS = join(BASE, 'logs');
const MARCA = join(COM_ESPACO, 'marca.cjs');
const APP_SETTINGS = join(COM_ESPACO, 'app-settings.json');
const EVENTOS = ['SessionStart', 'UserPromptSubmit', 'SessionEnd'];

rmSync(BASE, { recursive: true, force: true });
for (const d of [TRABALHO, CONFIG, LOGS]) mkdirSync(d, { recursive: true });
writeFileSync(MARCA, [
  "const fs = require('node:fs'); const path = require('node:path');",
  "let s = ''; process.stdin.setEncoding('utf8');",
  "process.stdin.on('data', (d) => { s += d; });",
  `process.stdin.on('end', () => { fs.appendFileSync(path.join(${JSON.stringify(LOGS)}, process.argv[2] + '.jsonl'), JSON.stringify({ ts: Date.now(), origem: process.argv[2], evento: process.argv[3], stdin: s }) + '\\n'); });`,
].join('\n'));
const config = (origem) => ({
  hooks: Object.fromEntries(EVENTOS.map((ev) => [ev, [{ hooks: [{ type: 'command', command: `node "${MARCA.replaceAll('\\', '/')}" ${origem} ${ev}` }] }]])),
});
writeFileSync(join(CONFIG, 'settings.json'), JSON.stringify(config('usuario'), null, 2));
writeFileSync(APP_SETTINGS, JSON.stringify(config('app'), null, 2));

const claude = acharNoPath('claude', process.env, process.platform);
if (!claude) {
  console.log(JSON.stringify({ resultado: 'SEM-CLAUDE' }));
  process.exit(0);
}

// Ambiente sem credenciais: remove tudo que comece com ANTHROPIC, CLAUDE, AWS_ ou GOOGLE_.
const env = {};
for (const [k, v] of Object.entries(process.env)) {
  if (/^(ANTHROPIC|CLAUDE|AWS_|GOOGLE_)/i.test(k)) continue;
  env[k] = v;
}
env.CLAUDE_CONFIG_DIR = CONFIG;

let saida = '';
const p = pty.spawn(claude, ['-p', 'ok', '--settings', APP_SETTINGS, '--model', 'haiku', '--max-budget-usd', '0.01'], { name: 'xterm-256color', cols: 200, rows: 50, cwd: TRABALHO, env });
p.onData((d) => { saida += d; });
const codigo = await new Promise((resolve) => {
  const t = setTimeout(() => { try { p.kill(); } catch { /* já saiu */ } resolve('timeout'); }, 60000);
  p.onExit((e) => { clearTimeout(t); resolve(e.exitCode); });
});
await new Promise((r) => setTimeout(r, 4000)); // hooks terminam depois do processo

const ler = (origem) => {
  const f = join(LOGS, `${origem}.jsonl`);
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
};
const app = ler('app').map((x) => x.evento);
const usuario = ler('usuario').map((x) => x.evento);
const limpa = saida.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');

const ambos = EVENTOS.every((ev) => app.includes(ev) && usuario.includes(ev));
const soApp = app.length > 0 && usuario.length === 0 && EVENTOS.every((ev) => app.includes(ev));
// Só vale como "sem login e sem custo" se o Claude de fato disse que não está logado.
const semLogin = /Not\s*logged\s*in/i.test(limpa);
const resultado = !semLogin ? 'LOGIN-INESPERADO' : ambos ? 'MERGE' : soApp ? 'REPLACE' : 'INCONCLUSIVO';

const resumo = {
  resultado, claude, extensao: extname(claude).toLowerCase(), codigo, settingsComEspaco: APP_SETTINGS,
  eventosTestados: EVENTOS, eventos: { app, usuario }, fimDaSaida: limpa.slice(-300),
};
writeFileSync(join(BASE, 'resultado.json'), JSON.stringify(resumo, null, 2));
console.log(JSON.stringify(resumo, null, 2));
process.exit(0); // o node-pty deixa alças do ConPTY abertas
