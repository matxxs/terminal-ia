// Git de mentira preso num gancho que não termina (git-executor.test.ts). Uso: node git-preso.mjs <args do git>: abre o gancho
// (este mesmo arquivo, com "gancho") como o git abre o dele, num processo à parte que não morre junto (detached), com a mesma
// saída. GIT_PRESO_SOLTO=1: quem abre o gancho é um processo do meio, que sai logo, e o gancho fica sem pai, como o segundo sh
// de um gancho que chama outro sh. Cada um liga no cano do teste (GIT_PRESO_CANO), diz quem é e sai quando o teste desliga.
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';

const quem = ['gancho', 'meio'].includes(process.argv[2]) ? process.argv[2] : 'git';
const abrir = (papel) => spawn(process.execPath, [fileURLToPath(import.meta.url), papel], { stdio: 'inherit', detached: true, windowsHide: true });
if (quem === 'meio') abrir('gancho').once('spawn', () => { process.exit(0); });
else {
  if (quem === 'git') abrir(process.env.GIT_PRESO_SOLTO === '1' ? 'meio' : 'gancho');
  else process.stderr.write('checagens do projeto rodando\n');
  const cano = connect(process.env.GIT_PRESO_CANO, () => { cano.write(quem); });
  cano.on('error', () => {});
  cano.on('close', () => { process.exit(0); });
}
