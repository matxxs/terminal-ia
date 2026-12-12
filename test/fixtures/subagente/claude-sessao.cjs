'use strict';
// Claude falso das conversas que voltam ao reabrir o app (FAKE_MODO=sessao, chamado por claude-falso.cjs). Finge abrir,
// retomar e trocar de conversa como o Claude Code e roda o gancho SessionStart do --settings como ele (shell, JSON no stdin).
// FAKE_CONVERSAS: arquivo com os códigos que "existem", um por linha. --resume com um código fora dele: a mensagem do Claude
// e sai com 1, na hora. Digitado na aba: /clear começa outra conversa; /exit sai com 0; /cair sai com 3 (a CLI que cai depois
// de a pessoa digitar). Nunca roda uma CLI de verdade.
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const passo = (nome) => { if (process.env.FAKE_PASSOS) fs.appendFileSync(process.env.FAKE_PASSOS, `${Date.now()} ${nome}\n`); };
const arquivo = process.env.FAKE_CONVERSAS;
const existentes = () => { try { return fs.readFileSync(arquivo, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const settings = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8'));

/** Como o Claude: o gancho SessionStart recebe o código da conversa e de onde ela veio. */
function inicio(conversa, source) {
  const cmd = settings.hooks?.SessionStart?.[0]?.hooks?.[0]?.command;
  if (!cmd) { passo(`SessionStart ${source} ${conversa} (sem gancho)`); return; }
  const payload = {
    session_id: conversa, cwd: process.cwd(), hook_event_name: 'SessionStart', source,
    transcript_path: path.join(process.env.FAKE_RAIZ_PROJETOS ?? '', 'C--dev-projeto-demo', `${conversa}.jsonl`),
  };
  const r = spawnSync(cmd, { shell: true, input: JSON.stringify(payload), encoding: 'utf8' });
  passo(`SessionStart ${source} ${conversa} (${r.status})`);
}

function nova(source) {
  const conversa = randomUUID();
  fs.appendFileSync(arquivo, `${conversa}\n`);
  process.stdout.write(`conversa nova ${conversa}\r\n`);
  inicio(conversa, source);
  process.stdout.write('> ');
}

function ouvirTeclado() {
  let linha = '';
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    for (const c of d) {
      if (c !== '\r' && c !== '\n') { linha += c; continue; }
      const comando = linha.trim();
      linha = '';
      if (comando === '/exit') { passo('fim pelo /exit'); process.exit(0); }
      if (comando === '/cair') { passo('fim pelo /cair'); process.exit(3); }
      if (comando === '/clear') { process.stdout.write('\r\n'); nova('clear'); }
    }
  });
}

const retomar = arg('--resume');
if (retomar !== undefined && !existentes().includes(retomar)) {
  passo(`conversa ${retomar} não existe`);
  process.stdout.write(`No conversation found with session ID: ${retomar}\r\n`, () => { process.exit(1); });
} else if (retomar !== undefined) {
  for (let i = 1; i <= 3; i++) process.stdout.write(`mensagem ${i} da conversa ${retomar}\r\n`);
  inicio(retomar, 'resume');
  process.stdout.write('> ');
  ouvirTeclado();
} else {
  nova('startup');
  ouvirTeclado();
}
