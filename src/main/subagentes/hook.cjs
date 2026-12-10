'use strict';
// Hook do Terminal IA v2 para o Claude Code: SessionStart, SubagentStart, SubagentStop e SessionEnd.
// O Claude o chama como `node "<userData>/hooks/hook.cjs" <Evento>` (assíncrono) e manda o JSON do evento
// no stdin. Guardamos só os campos permitidos e acrescentamos UMA linha em fila/<terminalId>.jsonl.
// Não escreve em stdout/stderr e sempre sai com 0: um erro aqui nunca pode atrapalhar o Claude do usuário.
// Sem dependências: roda com o node do PATH do usuário, fora do Electron.
const fs = require('node:fs');
const path = require('node:path');

// Mesmo padrão de ID_TERMINAL em src/shared/eventos.ts.
const ID_TERMINAL = /^[A-Za-z0-9-]{1,64}$/;
const EVENTOS = ['SessionStart', 'SubagentStart', 'SubagentStop', 'SessionEnd'];
const CAMPOS = [
  'session_id', 'transcript_path', 'cwd', 'hook_event_name', 'agent_id', 'agent_type',
  'agent_transcript_path', 'last_assistant_message', 'stop_hook_active', 'source', 'reason',
];
const CAMPOS_BOOLEANOS = ['stop_hook_active'];
const MAX_ENTRADA = 16 * 1024 * 1024;
const MAX_MENSAGEM = 4096;
const ESPERA_MS = 3000;

let feito = false;
const partes = [];
let tamanho = 0;

function gravar() {
  try {
    const id = process.env.TERMINAL_IA_TERMINAL_ID;
    const evento = process.argv[2];
    if (!id || !ID_TERMINAL.test(id) || !EVENTOS.includes(evento)) return;
    const dados = JSON.parse(Buffer.concat(partes).toString('utf8'));
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return;
    const linha = { evento, ts: Date.now() };
    for (const campo of CAMPOS) {
      const valor = dados[campo];
      if (CAMPOS_BOOLEANOS.includes(campo)) { if (typeof valor === 'boolean') linha[campo] = valor; continue; }
      if (typeof valor !== 'string' || valor.length > MAX_MENSAGEM) continue;
      if (campo === 'last_assistant_message' && Buffer.byteLength(valor) > MAX_MENSAGEM) continue;
      linha[campo] = valor;
    }
    const pasta = path.join(__dirname, 'fila');
    fs.mkdirSync(pasta, { recursive: true });
    fs.appendFileSync(path.join(pasta, `${id}.jsonl`), JSON.stringify(linha) + '\n');
  } catch {
    // nunca atrapalha o Claude
  }
}

function terminar(comGravacao) {
  if (feito) return;
  feito = true;
  clearTimeout(limite);
  if (comGravacao) gravar();
  process.exit(0);
}

const limite = setTimeout(() => terminar(true), ESPERA_MS);
process.stdin.on('data', (d) => {
  tamanho += d.length;
  if (tamanho > MAX_ENTRADA) { terminar(false); return; }
  partes.push(d);
});
process.stdin.on('end', () => terminar(true));
process.stdin.on('error', () => terminar(false));
