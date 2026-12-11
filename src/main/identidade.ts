// Identidade do app no Windows. O instalador (package.json, build.appId) usa o appId do Terminal IA 0.1, para tomar o
// lugar dele, e grava esse id nos atalhos que cria.

export const ID_DO_APP = 'com.altis.terminalia';

/**
 * AppUserModelID do processo: no app instalado, o appId, para a barra de tarefas agrupar a janela com os atalhos; no
 * `npm start`, o de desenvolvimento, para não se misturar com o instalado.
 */
export function idModeloUsuario(empacotado: boolean): string {
  return empacotado ? ID_DO_APP : 'terminal-ia-v2';
}
