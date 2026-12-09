import { app, Menu, nativeImage, Tray } from 'electron';
import path from 'node:path';
import type { GerenciadorPty } from './pty-manager.ts';

export function criarBandeja(gerenciador: GerenciadorPty, abrirJanela: () => void, aoSair: () => void): Tray | null {
  try {
    const icone = nativeImage.createFromPath(path.join(__dirname, '../renderer/assets/tray.png'));
    const tray = new Tray(icone);
    tray.setToolTip('Terminal IA');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir Terminal IA', click: () => abrirJanela() },
      { label: 'Sair', click: () => { aoSair(); gerenciador.encerrarTodos(); app.exit(); } },
    ]));
    tray.on('click', () => abrirJanela());
    return tray;
  } catch {
    return null;
  }
}
