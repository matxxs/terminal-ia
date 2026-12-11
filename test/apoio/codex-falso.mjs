// Codex simulado: fala o formato do `codex exec --json` (0.175.0), sem rede, sem conta e sem custo. Roda como processo de
// verdade, uma pergunta por processo, como o de verdade: lê a entrada até o fim, responde e sai.
// FALSO_PASTA: recebe args.json e entrada.txt. FALSO_VERSAO: resposta de --version. FALSO_AMOSTRAS: test/apoio/codex-real.
// FALSO_CANO: o cano nomeado do teste. Enquanto a ligação está aberta, o processo está vivo; se o teste a fecha, ele sai.
// A pergunta (o texto depois do contexto) escolhe o modo pela primeira palavra: "LENTO oi". Sem modo, ecoa a pergunta.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from 'node:net';

/** Só segue depois que o teste registrou a ligação. Em 40 s sai de qualquer jeito. Também é o programa inteiro do neto. */
const prender = (ligar) => new Promise((pronto) => {
  const s = ligar(process.env.FALSO_CANO);
  s.once('data', () => pronto(s));
  s.on('error', () => process.exit(9));
  s.on('close', () => process.exit(9));
  setTimeout(() => process.exit(8), 40_000);
});

const FIM_DO_CONTEXTO = 'Fim das mensagens anteriores. A pergunta nova é todo o texto a seguir.\n\n';
const pasta = process.env.FALSO_PASTA;
const args = process.argv.slice(2);
if (args[0] === '--version') {
  console.log(`codex-cli ${process.env.FALSO_VERSAO ?? '0.175.0'}`);
  process.exit(0);
}
const ligacao = await prender(connect);
const ver = ['CODEX_SQLITE_HOME', 'RUST_LOG', 'NoDefaultCurrentDirectoryInExePath', 'CODEX_SANDBOX', 'CLAUDECODE'];
writeFileSync(join(pasta, 'args.json'), JSON.stringify({
  args, cwd: process.cwd(), env: Object.keys(process.env), valores: Object.fromEntries(ver.map((k) => [k, process.env[k] ?? null])),
}));
if (process.env.FALSO_SEM_OPCAO) {
  console.error("error: unexpected argument '--disable' found\n\nUsage: codex exec [OPTIONS] [PROMPT]");
  process.exit(2);
}
const pedacos = [];
for await (const p of process.stdin) pedacos.push(p);
const entrada = Buffer.concat(pedacos).toString('utf8');
writeFileSync(join(pasta, 'entrada.txt'), entrada);
const fimContexto = entrada.lastIndexOf(FIM_DO_CONTEXTO);
const pergunta = fimContexto < 0 ? entrada : entrada.slice(fimContexto + FIM_DO_CONTEXTO.length);
const [modo] = pergunta.split(' ', 1);

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const linha = (o) => new Promise((r) => process.stdout.write(JSON.stringify(o) + '\n', r));
const amostra = async (nome, ms = 0) => {
  for (const l of readFileSync(join(process.env.FALSO_AMOSTRAS, `${nome}.jsonl`), 'utf8').split('\n')) {
    if (l.trim() === '') continue;
    process.stdout.write(l + '\n');
    if (ms) await espera(ms);
  }
};
const responder = async (texto) => {
  await linha({ type: 'thread.started', thread_id: 'id-1' });
  await linha({ type: 'turn.started' });
  await linha({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: texto } });
  await linha({ type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1, reasoning_output_tokens: 0 } });
};

switch (modo) {
  case 'PESQUISA': await amostra('pesquisa', 20); break;
  case 'QUEDA': await amostra('erro-queda'); break;
  case 'FALHA': await amostra('erro-falhou'); process.exitCode = 1; break;
  case 'LOGIN': await amostra('erro-401'); process.exitCode = 1; break;
  case 'OCUPADO': await amostra('erro-500'); process.exitCode = 1; break;
  case 'COTA': await amostra('erro-cota'); process.exitCode = 1; break;
  case 'LIMITE': await amostra('erro-limite-plano'); process.exitCode = 1; break;
  case 'FERRAMENTAS': await amostra('ferramentas'); break;
  case 'SEMREDE': // como o de verdade sem rede: tenta de novo sem fim
    await amostra('erro-rede');
    for (;;) { await espera(200); await linha({ type: 'error', message: 'Reconnecting... waiting for network (Connection failed: error sending request)' }); }
    // o laço acima nunca termina
  case 'LENTO': // pensa e fica calado, como enquanto o modelo escreve a resposta inteira
    await amostra('parar');
    await new Promise(() => {});
    break;
  case 'NETO': // um filho que também fica: só morre junto com a árvore
    spawn(process.execPath, ['-e', `(${prender})(require('net').connect)`], { stdio: 'ignore', windowsHide: true });
    await amostra('parar');
    await new Promise(() => {});
    break;
  case 'MUDO': await linha({ type: 'thread.started', thread_id: 'id-1' }); await new Promise(() => {}); break;
  case 'CAI': await linha({ type: 'turn.started' }); process.exit(3); break;
  case 'VAZIO': await linha({ type: 'turn.started' }); await linha({ type: 'turn.completed', usage: {} }); break;
  case 'CONTEXTO': await responder(JSON.stringify({ contexto: fimContexto < 0 ? null : entrada.slice(0, fimContexto + FIM_DO_CONTEXTO.length), pergunta })); break;
  default: await responder(`Codex disse: ${pergunta}`);
}
// Respondeu: sai, como o de verdade (a ligação com o teste, que o prendia, fecha junto).
await new Promise((r) => process.stdout.write('', r));
void ligacao;
process.exit(process.exitCode ?? 0);
