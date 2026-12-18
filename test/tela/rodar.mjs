// npm run test:tela: as telas num Electron de verdade, com window.api falsa (sem PTY, banco nem área de
// transferência), janela oculta e tudo numa pasta temporária. Fica fora do `npm test` porque o binário do Electron
// não está instalado em toda cópia de trabalho; TERMINAL_IA_ELECTRON aponta para outro.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { construirRenderer } from '../../scripts/build.mjs';

// 420 s antes dos painéis de subagente (+180 s), do Chat (+480 s), de lado a lado (+160 s: os 19 cenários levam 82 s)
// das IAs do Chat (+50 s: os 10 cenários levam uns 20 s), de organizar e remover pastas (+170 s: os 13 levam uns 85 s)
// do menu interno de Configurações (+40 s: os 8 levam uns 25 s), do painel Arquivos (+90 s: os 12 levam uns 55 s), do terminal de
// administrador (+30 s: os 4 levam uns 15 s), da edição de arquivos (+270 s: os 14 levam uns 140 s, com a construção), da
// atualização automática (+60 s: os 7 levam uns 40 s), das teclas do editor como no VS Code (+40 s: os 2 levam uns 20 s),
// do painel Commit (+150 s: os 16 levam uns 80 s, quase tudo nos 13 temas) e do Ctrl+Z dos outros campos, das teclas de apagar,
// colar e recortar e do conflito lendo e editando (+80 s: os 4 levam uns 40 s, mais o editor do conflito nos 13 temas) e
// da busca aberta enquanto se digita (+20 s: leva uns 8 s) e das pastas com mudança e do "Só alterados" (+60 s: os 4 levam uns 30 s),
// da falha ao listar e da pasta que não responde (+60 s: os 9 levam uns 30 s) e das correções da 0.2.4 na edição, no painel
// Arquivos e na pasta que não responde (+120 s: os 9 levam uns 60 s) e da gravação que não responde, do clique duplo na pergunta
// do texto não salvo e do commit por fora com o foco no desfazer (+90 s: os 4 levam uns 50 s, quase tudo nos 5 s de espera) e das
// correções da 0.2.5 no painel Commit, com o cancelar de puxar e enviar (+100 s: os 6 levam uns 50 s) e da seleção e da rolagem do
// terminal (+220 s: os 16 levam uns 110 s) e das correções da 0.2.7 na saída do app, na pasta sumida, no conflito, no terminal e nos
// avisos da gravação (+100 s: são 7) e da tela "CLIs e modelos" (+110 s: os 16 levam uns 50 s) e da grade de terminais, com o
// recolher e o expandir nas abas (+420 s: são 40, e o do contraste dos botões da aba abre os 13 temas).
const LIMITE_MS = 3_520_000;
const aqui = (p) => fileURLToPath(new URL(p, import.meta.url));

// Sem require('electron'): ele baixaria o binário que falta.
const electron = process.env.TERMINAL_IA_ELECTRON
  || aqui('../../node_modules/electron/dist/' + (process.platform === 'win32' ? 'electron.exe' : 'electron'));
if (!existsSync(electron)) {
  console.error(`O teste da tela NÃO rodou: não há Electron em ${electron}\n`
    + 'Instale-o (npx install-electron) ou aponte TERMINAL_IA_ELECTRON para o electron.exe de outra cópia.');
  process.exit(2);
}

const pasta = mkdtempSync(join(tmpdir(), 'terminal-ia-tela-'));
let codigo = 1;
try {
  await construirRenderer(join(pasta, 'renderer'));
  mkdirSync(join(pasta, 'dados'));
  const saida = join(pasta, 'saida.txt'); // o electron.exe nem sempre escreve no console de quem o chamou
  const env = { ...process.env, TELA_PASTA: pasta, TELA_SAIDA: saida };
  delete env.ELECTRON_RUN_AS_NODE;
  // Nada aqui chama uma CLI, e nem por engano chamaria o Claude ou o Codex de verdade: as pastas deles saem do PATH.
  const clis = ['claude', 'claude.exe', 'claude.cmd', 'codex', 'codex.exe', 'codex.cmd'];
  for (const k of Object.keys(env).filter((x) => x.toUpperCase() === 'PATH')) {
    env[k] = env[k].split(delimiter).filter((p) => !clis.some((n) => existsSync(join(p, n)))).join(delimiter);
  }
  const filho = spawn(electron, [aqui('janela.cjs')], { env, stdio: 'ignore', windowsHide: true });
  let estourou = false;
  const limite = setTimeout(() => { estourou = true; filho.kill(); }, LIMITE_MS);
  const fim = await new Promise((resolver) => {
    filho.once('error', (e) => resolver(String(e)));
    filho.once('exit', (c) => resolver(c));
  });
  clearTimeout(limite);
  const texto = existsSync(saida) ? readFileSync(saida, 'utf8') : '';
  console.log(texto);
  // Só passa se o roteiro chegou ao fim: sair com 0 sem a linha final também é falha.
  if (estourou) console.error(`Parado depois de ${LIMITE_MS / 1000} s.`);
  else if (fim === 0 && /^fim: \d+ de \d+ passaram$/m.test(texto)) codigo = 0;
  else console.error(`Falhou (saída do Electron: ${fim}).`);
} finally {
  await rm(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(codigo);
