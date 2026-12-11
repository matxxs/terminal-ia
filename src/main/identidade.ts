// Identidade do app no Windows. O instalador (package.json, build.appId) usa o appId do Terminal IA 0.1, para tomar o
// lugar dele, e grava esse id nos atalhos que cria.
import path from 'node:path';
import type { ModoAtualizacao } from '../shared/atualizacao.ts';
import { NOME_VISIVEL } from '../shared/marca.ts';

export const ID_DO_APP = 'com.altis.terminalia';

export interface Identidade {
  /** AppUserModelID do processo: agrupa a janela na barra de tarefas com os atalhos que têm o mesmo id. */
  idModelo: string;
  /** Nome na barra de título, na bandeja, na notificação e na caixa de erro ao iniciar. */
  nome: string;
  /** Ícone da janela; sem ele, o Electron usa o do exe. */
  icone?: string;
  /** Só o app do instalador se atualiza sozinho. */
  atualizacao: ModoAtualizacao;
}

/**
 * No app instalado, o appId e o nome que o Windows mostra (o productName), e o ícone do exe, que é o .ico com o desenho
 * de 16 px feito à mão. No `npm start`, os de desenvolvimento, para não se misturar com o instalado, e o mesmo .ico, que
 * fora do pacote está em build/. `pastaMain`: a pasta do main.cjs (dist/main). O portátil do electron-builder é empacotado
 * também, e se reconhece pela PORTABLE_EXECUTABLE_DIR que ele põe no ambiente.
 */
export function identidade(empacotado: boolean, pastaMain: string, env: NodeJS.ProcessEnv): Identidade {
  if (empacotado) return { idModelo: ID_DO_APP, nome: 'Terminal IA', atualizacao: env.PORTABLE_EXECUTABLE_DIR ? 'portatil' : 'instalado' };
  return { idModelo: 'terminal-ia-v2', nome: NOME_VISIVEL, icone: path.join(pastaMain, '..', '..', 'build', 'icon.ico'), atualizacao: 'desenvolvimento' };
}
