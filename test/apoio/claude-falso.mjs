// Claude simulado: fala o formato de mensagens do Claude Code, sem rede, sem conta e sem custo. Roda como processo de verdade.
// FALSO_PASTA: recebe args.json e entrada.jsonl. FALSO_VERSAO: resposta de --version.
// FALSO_CANO: o cano nomeado do teste. Enquanto a ligação está aberta, o processo está vivo; se o teste a fecha, ele sai.
// A pergunta escolhe o modo pela primeira palavra: "LENTO oi", "PESQUISA x"... Sem modo, ecoa a pergunta.
import { spawn } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { connect } from 'node:net';

/** Só segue depois que o teste registrou a ligação. Em 40 s sai de qualquer jeito. Também é o programa inteiro do neto. */
const prender = (ligar) => new Promise((pronto) => {
  const s = ligar(process.env.FALSO_CANO);
  s.once('data', pronto);
  s.on('error', () => process.exit(9));
  s.on('close', () => process.exit(9));
  setTimeout(() => process.exit(8), 40_000);
});

const pasta = process.env.FALSO_PASTA;
const args = process.argv.slice(2);
if (args[0] === '--version') {
  if (process.env.FALSO_VERSAO === 'travada') await prender(connect);
  else { console.log(`${process.env.FALSO_VERSAO ?? '2.1.341'} (Claude Code)`); process.exit(0); }
} else {
  await prender(connect);
  writeFileSync(join(pasta, 'args.json'), JSON.stringify({ args, cwd: process.cwd(), env: Object.keys(process.env) }));
  if (process.env.FALSO_SEM_OPCAO) { console.error("error: unknown option '--safe-mode'"); process.exit(1); }
  // --tools pede um valor (vazio desliga todas): só a forma documentada, `--tools ""`, em dois argumentos.
  const iTools = args.indexOf('--tools');
  if (args.some((a) => a.startsWith('--tools=')) || (iTools >= 0 && (iTools + 1 >= args.length || /^-/.test(args[iTools + 1])))) {
    console.error("error: option '--tools <tools...>' argument missing");
    process.exit(1);
  }
  conversar();
}

function conversar() {
  const sessao = randomUUID();
  let resto = '';
  let surdo = false; // ignora a interrupção e o fechamento da entrada
  let atual = null; // pergunta em andamento: { parada }
  let perguntas = 0;
  const bruto = (b) => new Promise((r) => process.stdout.write(b, r));
  const linha = (o) => bruto(JSON.stringify({ session_id: sessao, uuid: randomUUID(), ...o }) + '\n');
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const ev = (event) => linha({ parent_tool_use_id: null, event, type: 'stream_event' });
  const completa = (id, content) => linha({ type: 'assistant', message: { id, type: 'message', role: 'assistant', model: 'claude-falso', content }, parent_tool_use_id: null });
  const fim = (o = {}) => linha({ duration_api_ms: 1, total_cost_usd: 0, stop_reason: 'end_turn', terminal_reason: 'completed', is_error: false, subtype: 'success', result: '', type: 'result', ...o });
  const aviso = async (error, texto, status = null) => {
    await linha({ type: 'assistant', error, parent_tool_use_id: null, message: { id: randomUUID(), model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text: texto }] } });
    await fim({ is_error: true, terminal_reason: 'api_error', api_error_status: status, result: texto });
  };
  const escrever = async (t, pedacos, ms = 0, id = randomUUID()) => {
    await ev({ type: 'message_start', message: { id, role: 'assistant', content: [] } });
    await ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    for (const p of pedacos) {
      if (t.parada && !surdo) { // como o de verdade: confirma o pedaço que já escreveu
        await completa(id, [{ type: 'text', text: pedacos.slice(0, pedacos.indexOf(p)).join('') }]);
        return false;
      }
      await ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } });
      if (ms) await espera(ms);
    }
    await completa(id, [{ type: 'text', text: pedacos.join('') }]);
    await ev({ type: 'content_block_stop', index: 0 });
    await ev({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null } });
    await ev({ type: 'message_stop' });
    return true;
  };

  async function responder(blocos) {
    const t = { parada: false };
    atual = t;
    perguntas++;
    const pergunta = blocos.at(-1);
    const [modo] = pergunta.split(' ', 1);
    await linha({ type: 'system', subtype: 'init', tools: ['WebSearch'], mcp_servers: [], model: 'claude-falso', claude_code_version: '2.1.341' });
    await linha({ type: 'system', subtype: 'status', status: 'requesting' });
    switch (modo) {
      case 'LENTO': await escrever(t, Array.from({ length: 200 }, (_, i) => `p${i} `), 25); break;
      case 'SURDO': surdo = true; await escrever(t, Array.from({ length: 2000 }, (_, i) => `s${i} `), 25); break;
      case 'MUDO': // o servidor se cala no meio: o de verdade não imprime nada nos primeiros 30 s
        await ev({ type: 'message_start', message: { id: 'mudo', role: 'assistant', content: [] } });
        await ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'até aqui' } });
        while (!t.parada) await espera(50);
        break;
      case 'SOBRECARGA': // interrompida; a resposta inteira vem depois, de um pedido sem stream, com pings inventados no meio
        await ev({ type: 'message_start', message: { id: 's1', role: 'assistant', content: [] } });
        await ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        await ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Antes da sobre' } });
        await ev({ type: 'content_block_stop', index: 0 });
        await ev({ type: 'message_stop' });
        for (let i = 0; i < 5; i++) { await espera(400); await ev({ type: 'ping' }); }
        await completa('s2', [{ type: 'text', text: 'Resposta inteira.' }]);
        break;
      case 'QUEDA':
        await ev({ type: 'message_start', message: { id: 'q1', role: 'assistant', content: [] } });
        await ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        await ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Versão antiga que caiu no mei' } });
        await ev({ type: 'content_block_stop', index: 0 });
        await ev({ type: 'message_stop' });
        await linha({ type: 'system', subtype: 'api_retry', attempt: 1, max_retries: 3, retry_delay_ms: 50, error_status: null, error: 'unknown' });
        await escrever(t, ['Versão ', 'nova.']);
        break;
      case 'CALADO': surdo = true; await new Promise(() => {}); break;
      case 'HERDEIRO': { // sai e deixa um filho com a mesma saída, que escreve 300 ms depois que ele sai (detached: senão o Windows o encerra junto)
        await escrever(t, ['antes de sair']);
        const resto = JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: ' e depois' } }, parent_tool_use_id: null });
        // O canal com o pai fecha quando ele sai. 300 ms depois disso: dentro do 1 s de folga mesmo com a máquina carregada,
        // e fora de uma folga de 200 ms ou nenhuma (o teste pega quem encurtar a folga).
        const neto = spawn(process.execPath, ['-e', `(${prender})(require('net').connect).then(() => { process.once('disconnect', () => setTimeout(() => console.log(process.argv[1]), 300)); process.send('pronto'); })`, resto], { stdio: ['ignore', 'inherit', 'ignore', 'ipc'], windowsHide: true, detached: true });
        await new Promise((r) => neto.once('message', r));
        process.exit(0);
        break;
      }
      case 'NETO': { // um filho que também ignora tudo: só morre junto com a árvore
        surdo = true;
        spawn(process.execPath, ['-e', `(${prender})(require('net').connect)`], { stdio: 'ignore', windowsHide: true });
        await escrever(t, ['com neto']);
        await new Promise(() => {});
        break;
      }
      case 'TEIMOSO': surdo = true; await escrever(t, ['respondi']); break; // responde, mas não sai quando a entrada fecha
      case 'PESQUISA': {
        const id = randomUUID();
        const input = { query: pergunta.slice(9) };
        await ev({ type: 'message_start', message: { id, role: 'assistant', content: [] } });
        await ev({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't1', name: 'WebSearch', input: {} } });
        const j = JSON.stringify(input);
        for (const p of [j.slice(0, 5), j.slice(5)]) await ev({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: p } });
        await completa(id, [{ type: 'tool_use', id: 't1', name: 'WebSearch', input }]);
        await ev({ type: 'content_block_stop', index: 0 });
        await linha({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x'.repeat(5 * 1024 * 1024) }] } });
        await escrever(t, ['Achei: ', input.query]);
        break;
      }
      case 'SEMLOGIN': await aviso('authentication_failed', 'Not logged in · Please run /login'); atual = null; return;
      case 'LIMITE':
        await linha({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1796940000 } });
        await aviso('rate_limit', "You've hit your session limit · resets 3:45pm", 429);
        atual = null;
        return;
      case 'ERRO': await escrever(t, ['começo']); await aviso('server_error', 'API Error: 500', 500); atual = null; return;
      case 'CAI': await escrever({ parada: false }, ['metade da ', 'resposta']); process.exit(3); break;
      case 'CAIJA': process.exit(4); break;
      case 'FECHAENTRADA': process.stdin.destroy(); await escrever(t, ['sem entrada']); break;
      case 'LIXO': {
        await bruto(Buffer.from([0xff, 0xfe, 0x0a, 0xc3, 0x28, 0x0a]));
        await bruto('nada de JSON\n{"type":"stream_event","event":\n[]\nnull\n{"type":"novidade","x":{}}\n\n');
        const b = Buffer.from(JSON.stringify({ type: 'assistant', message: { id: 'g', model: 'm', role: 'assistant', content: [{ type: 'text', text: 'ação 👩‍💻 ok' }] } }) + '\n');
        for (let i = 0; i < b.length; i += 7) { await bruto(b.subarray(i, i + 7)); await espera(1); }
        break;
      }
      case 'SEMLINHA': // o último resultado sai sem fim de linha, e o processo termina
        await escrever(t, ['fim sem linha']);
        await bruto(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'fim sem linha' }));
        process.exit(0);
        break;
      case 'CONTEXTO': await escrever(t, [JSON.stringify({ blocos, perguntas })]); break;
      default: await escrever(t, ['Você disse: ', pergunta, '.']);
    }
    atual = null;
    if (t.parada && !surdo) {
      await linha({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] }, parent_tool_use_id: null });
      await fim({ subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_streaming', result: undefined, errors: ['x'] });
    } else await fim();
  }

  process.stdin.on('data', (d) => {
    resto += d;
    const linhas = resto.split('\n');
    resto = linhas.pop();
    for (const l of linhas) {
      appendFileSync(join(pasta, 'entrada.jsonl'), l + '\n');
      const m = JSON.parse(l);
      if (m.type === 'user') void responder(m.message.content.map((b) => b.text));
      else if (m.type === 'control_request' && m.request.subtype === 'interrupt' && !surdo) {
        if (atual) atual.parada = true;
        void linha({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { still_queued: [] } } });
      }
    }
  });
  process.stdin.on('end', () => { if (!surdo) process.exit(1); });
  process.stdin.on('error', () => {});
  process.stdout.on('error', () => process.exit(5));
  setInterval(() => {}, 1000);
}
