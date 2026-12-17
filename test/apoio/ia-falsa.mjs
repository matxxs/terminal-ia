// Claude e Codex de mentira para as contas: a situação, a lista de modelos, a saída da conta e a versão. Sem rede, sem conta e sem custo.
// Cada conta responde o que estiver em <pasta dela>/<ia>.json: { "<argumentos>": { saida, erro, codigo, preso, demora, neto } }. Sem o arquivo, ela
// não está conectada, como as de verdade numa pasta vazia. "demora": quantos ms ela leva para responder. "neto": responde e
// acaba, e deixa um programa dela rodando, com a saída aberta. A Principal é FALSO_PRINCIPAL. FALSO_CHAMADAS: uma linha por chamada.
// FALSO_CANO: o cano nomeado do teste; com "preso", o programa (e um neto) só sai quando o teste fecha a ligação, ou em 40 s.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';

const [ia, ...args] = process.argv.slice(2);
const pasta = (ia === 'claude' ? process.env.CLAUDE_CONFIG_DIR : process.env.CODEX_HOME) ?? process.env.FALSO_PRINCIPAL;
const pedido = args.join(' ');
appendFileSync(process.env.FALSO_CHAMADAS, `${JSON.stringify({ ia, pedido, cwd: process.cwd(), pasta, env: Object.keys(process.env) })}\n`);

const arquivo = join(pasta, `${ia}.json`);
const SEM_ARQUIVO = {
  'auth status': { saida: '{"loggedIn":false,"authMethod":"none"}', codigo: 1 },
  'login status': { erro: 'WARNING: algo\nNot logged in', codigo: 1 },
  '--version': { saida: ia === 'claude' ? '2.1.348 (Claude Code)' : 'codex-cli 0.177.4' },
  'auth logout': { saida: 'ok' },
  logout: { saida: 'ok' },
};
const r = { ...SEM_ARQUIVO, ...(existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) : {}) }[pedido] ?? { erro: `comando desconhecido: ${pedido}`, codigo: 2 };
if (r.demora) await new Promise((pronto) => { setTimeout(pronto, r.demora); });
if (r.saida) process.stdout.write(r.saida);
if (r.erro) process.stderr.write(r.erro);
process.exitCode = r.codigo ?? 0;
if ((pedido === 'logout' || pedido === 'auth logout') && !r.codigo) rmSync(arquivo, { force: true });

const prender = (ligar, sair) => {
  const s = ligar(process.env.FALSO_CANO);
  s.resume();
  s.on('error', () => sair(9));
  s.on('close', () => sair(9));
  setTimeout(() => sair(8), 40_000);
};
const preso = ['-e', `const { connect } = require('node:net'); (${prender})(connect, (c) => process.exit(c));`];
if (r.preso) {
  prender(connect, (c) => process.exit(c));
  spawn(process.execPath, preso, { stdio: 'inherit' });
}
if (r.neto) spawn(process.execPath, preso, { stdio: 'inherit', detached: true }).unref();
