// Git de mentira para os testes: nenhum teste roda o git de verdade nem toca num repositório da pessoa.
// Uso: node git-falso.mjs <args do git>. GIT_FALSO aponta para um JSON { respostas: [{ args, saida?, base64?, codigo?, demora? }],
// log? }: a primeira resposta com os mesmos argumentos (depois dos ARGS_SEGUROS, que precisam vir) sai em stdout. Sem resposta,
// sai com 128, como o git fora de um repositório. Cada chamada vai para o log (fora da pasta do projeto).
import { appendFileSync, readFileSync } from 'node:fs';

const SEGUROS = ['--no-optional-locks', '-c', 'core.fsmonitor=false'];
const cenario = JSON.parse(readFileSync(process.env.GIT_FALSO, 'utf8'));
const args = process.argv.slice(2);
if (cenario.log) appendFileSync(cenario.log, JSON.stringify({ args, pasta: process.cwd(), env: process.env.GIT_OPTIONAL_LOCKS }) + '\n');
if (SEGUROS.some((a, i) => args[i] !== a)) process.exit(99);
const pedido = JSON.stringify(args.slice(SEGUROS.length));
const r = cenario.respostas.find((x) => JSON.stringify(x.args) === pedido);
if (!r) process.exit(128);
if (r.demora) await new Promise((f) => { setTimeout(f, r.demora); });
process.stdout.write(r.base64 !== undefined ? Buffer.from(r.base64, 'base64') : (r.saida ?? ''), () => { process.exit(r.codigo ?? 0); });
