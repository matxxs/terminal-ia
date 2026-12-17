'use strict';
// Simula o Claude Code para o teste ponta a ponta (Task 8): lê --settings, roda os hooks configurados como o
// Claude faz (shell, JSON no stdin) e escreve um transcript de subagente aos poucos, com as linhas reais
// anonimizadas. Pasta de projetos: FAKE_RAIZ_PROJETOS (nunca o ~/.claude real). O subagente só termina depois que
// FAKE_PAINEL_ABERTO existe (o teste o cria ao receber "iniciado"), ou depois de 20 s. Com FAKE_SEM_FIM, o processo sai nesse
// ponto sem nenhum hook (na saída, o SessionEnd real se perdeu em 5 de 5 vezes). Com FAKE_PASSOS, anota nesse arquivo
// a hora de cada passo: num arquivo, e não na saída, para valer mesmo que a saída do terminal seja o que parou.
// Com FAKE_RAIZ_DA_CONTA, os registros vão para CLAUDE_CONFIG_DIR, como no Claude: só em teste que define essa pasta.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const passo = (nome, quando = Date.now()) => { if (process.env.FAKE_PASSOS) fs.appendFileSync(process.env.FAKE_PASSOS, `${Math.round(quando)} ${nome}\n`); };
passo('processo criado', performance.timeOrigin);
passo(`argumentos ${JSON.stringify(process.argv.slice(2))} variável ${JSON.stringify(process.env.TERMINAL_IA_TERMINAL_ID ?? null)}`);
passo(`conta ${JSON.stringify({ terminal: process.env.TERMINAL_IA_TERMINAL_ID, pasta: process.env.CLAUDE_CONFIG_DIR ?? null, chave: process.env.ANTHROPIC_API_KEY ?? null })}`);
// O login de mentira: entrar e sair mudam um arquivo na pasta da conta (na Principal, ao lado da pasta de projetos), e a situação o lê. Como
// um programa qualquer, o login põe um título na janela, e aqui ele tem o e-mail.
if (process.argv[2] === 'auth') {
  const pasta = process.env.CLAUDE_CONFIG_DIR ?? path.dirname(process.env.FAKE_RAIZ_PROJETOS);
  const arquivo = path.join(pasta, 'login-de-mentira.json');
  const pedido = process.argv[3];
  if (pedido === 'login') {
    fs.writeFileSync(arquivo, JSON.stringify({ loggedIn: true, email: 'ana@exemplo.com', orgId: 'org-secreta', subscriptionType: 'max' }));
    process.stdout.write('\x1b]0;ana@exemplo.com\x07Login concluído\r\n');
  } else if (pedido === 'logout') fs.rmSync(arquivo, { force: true });
  else if (process.env.FAKE_LEITURA_PRESA) { passo(`presa ${process.pid}`); setTimeout(() => {}, 30_000); } // uma leitura que não acaba
  else process.stdout.write(fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8') : '{"loggedIn":false}');
  return;
}
// Conversas que voltam ao reabrir o app: outro Claude falso, que finge abrir, retomar e trocar de conversa.
if (process.env.FAKE_MODO === 'sessao') { require('./claude-sessao.cjs'); return; }
const settings = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8'));
const raiz = process.env.FAKE_RAIZ_DA_CONTA ? path.join(process.env.CLAUDE_CONFIG_DIR, 'projects') : process.env.FAKE_RAIZ_PROJETOS;
const fx = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, n), 'utf8'));
const inicio = fx('hook-subagent-start.json');
const sid = inicio.session_id;
const agente = inicio.agent_id;
const pastaProjeto = path.join(raiz, 'C--dev-projeto-demo');
const transcriptPai = path.join(pastaProjeto, `${sid}.jsonl`);
const pastaSub = path.join(pastaProjeto, sid, 'subagents');
const transcriptSub = path.join(pastaSub, `agent-${agente}.jsonl`);
const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function hook(evento, fixture) {
  const payload = { ...fx(fixture), transcript_path: transcriptPai, cwd: process.cwd() };
  if (payload.agent_transcript_path) payload.agent_transcript_path = transcriptSub;
  const cmd = settings.hooks[evento][0].hooks[0].command;
  passo(`hook ${evento} começa`);
  const r = spawnSync(cmd, { shell: true, input: JSON.stringify(payload), encoding: 'utf8' });
  passo(`hook ${evento} voltou (${r.status})`);
  process.stdout.write(`hook ${evento}: ${r.status}\r\n`);
}

process.stdout.write('\x1b]0;✳ Conversa falsa\x07claude falso\r\n');
fs.mkdirSync(pastaSub, { recursive: true });
fs.writeFileSync(transcriptPai, '');
const linhas = fs.readFileSync(path.join(__dirname, 'transcript-agente.jsonl'), 'utf8').split('\n').filter(Boolean);
fs.writeFileSync(transcriptSub, linhas.slice(0, 2).join('\n') + '\n'); // o 1º bloco chega antes do hook
dormir(50);
hook('SubagentStart', 'hook-subagent-start.json');
for (let i = 2; i < linhas.length; i += 5) {
  dormir(150);
  fs.appendFileSync(transcriptSub, linhas.slice(i, i + 5).join('\n') + '\n');
}
passo('transcript escrito; espera o painel');
const limite = Date.now() + 20000;
while (!fs.existsSync(process.env.FAKE_PAINEL_ABERTO) && Date.now() < limite) dormir(20);
passo('fim da espera pelo painel');
process.stdout.write(`painel aberto antes do fim: ${fs.existsSync(process.env.FAKE_PAINEL_ABERTO) ? 'sim' : 'nao'}\r\n`);
if (process.env.FAKE_SEM_FIM) process.exit(0);
hook('SubagentStop', 'hook-subagent-stop.json');
fs.writeFileSync(path.join(pastaSub, `agent-${agente}.meta.json`), JSON.stringify({ agentType: inicio.agent_type, finished: true }));
hook('SessionEnd', 'hook-session-end.json');
process.stdout.write('fim\r\n');
passo('fim');
