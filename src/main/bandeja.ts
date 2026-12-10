import { Menu, nativeImage, Tray } from 'electron';
import path from 'node:path';
import { NOME_VISIVEL } from '../shared/marca.ts';

export function criarBandeja(abrirJanela: () => void, sair: () => void): Tray | null {
  try {
    const icone = nativeImage.createFromPath(path.join(__dirname, '../renderer/assets/tray.png'));
    if (icone.isEmpty()) return null;
    const tray = new Tray(icone);
    tray.setToolTip(NOME_VISIVEL);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: `Abrir ${NOME_VISIVEL}`, click: () => abrirJanela() },
      { label: 'Sair', click: () => sair() },
    ]));
    tray.on('click', () => abrirJanela());
    return tray;
  } catch {
    return null;
  }
}
