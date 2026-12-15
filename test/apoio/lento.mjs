// Quem o git espera, nos testes de cancelar (git-cancelar.test.ts). Uso: node lento.mjs <papel> [pasta]:
//   upload-pack, receive-pack: o servidor (de puxar e de enviar), posto na configuração do remoto no repositório do teste;
//   filtro: grava um arquivo da pasta (filter.<nome>.smudge), no meio da junção.
// Liga no cano do teste (GIT_PRESO_CANO), diz o papel ("servidor" ou "filtro") e fica calado, como uma conexão morta, até o teste
// mandar "siga": aí faz o de verdade. Quando o teste desliga sem mandar, sai.
import { spawn } from 'node:child_process';
import { connect } from 'node:net';

const [papel, pasta] = process.argv.slice(2);
let seguiu = false;
const cano = connect(process.env.GIT_PRESO_CANO, () => { cano.write(papel === 'filtro' ? 'filtro' : 'servidor'); });
cano.on('error', () => {});
cano.on('close', () => { if (!seguiu) process.exit(1); });
cano.once('data', () => {
  seguiu = true;
  if (papel === 'filtro') {
    const partes = [];
    process.stdin.on('data', (d) => { partes.push(d); });
    process.stdin.on('end', () => { process.stdout.write(Buffer.concat(partes), () => { process.exit(0); }); });
    return;
  }
  spawn('git', [papel, pasta], { stdio: 'inherit', windowsHide: true }).once('exit', (codigo) => { process.exit(codigo ?? 1); });
});
