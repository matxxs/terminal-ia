// Git de mentira preso num gancho que não termina (git-executor.test.ts). Uso: node git-preso.mjs <args do git>: abre o gancho
// (este mesmo arquivo, com "gancho") como o git abre o dele, num processo à parte que não morre junto (detached), com a mesma
// saída. GIT_PRESO_SOLTO=1: quem abre o gancho é um processo do meio, que sai logo, e o gancho fica sem pai, como o segundo sh
// de um gancho que chama outro sh. GIT_PRESO_CREDENCIAL=<executável>: em vez do gancho, abre a janela de login (esse executável, com
// "credencial"), que abre o navegador (GIT_PRESO_NODE). Cada um liga no cano do teste (GIT_PRESO_CANO), diz quem é e sai quando o teste desliga.
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';

const quem = ['gancho', 'meio', 'credencial', 'navegador'].includes(process.argv[2]) ? process.argv[2] : 'git';
const abrir = (papel, programa = process.execPath) => spawn(programa, [fileURLToPath(import.meta.url), papel], { stdio: 'inherit', detached: true, windowsHide: true });
if (quem === 'meio') abrir('gancho').once('spawn', () => { process.exit(0); });
else {
  if (quem === 'git' && process.env.GIT_PRESO_CREDENCIAL) abrir('credencial', process.env.GIT_PRESO_CREDENCIAL);
  else if (quem === 'git') abrir(process.env.GIT_PRESO_SOLTO === '1' ? 'meio' : 'gancho');
  else if (quem === 'credencial') abrir('navegador', process.env.GIT_PRESO_NODE);
  else if (quem === 'gancho') process.stderr.write('checagens do projeto rodando\n');
  const cano = connect(process.env.GIT_PRESO_CANO, () => { cano.write(quem); });
  cano.on('error', () => {});
  cano.on('close', () => { process.exit(0); });
}
