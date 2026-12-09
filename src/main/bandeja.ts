import { Menu, nativeImage, Tray } from 'electron';
import path from 'node:path';

export function criarBandeja(abrirJanela: () => void, sair: () => void): Tray | null {
  try {
    const icone = nativeImage.createFromPath(path.join(__dirname, '../renderer/assets/tray.png'));
    if (icone.isEmpty()) return null;
    const tray = new Tray(icone);
    tray.setToolTip('Terminal IA');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir Terminal IA', click: () => abrirJanela() },
      { label: 'Sair', click: () => sair() },
    ]));
    tray.on('click', () => abrirJanela());
    return tray;
  } catch {
    return null;
  }
}
