import { Menu, nativeImage, Tray } from 'electron';
import path from 'node:path';

/** `nome`: o do app, que muda entre o instalado e o `npm start` (src/main/identidade.ts). */
export function criarBandeja(nome: string, abrirJanela: () => void, sair: () => void): Tray | null {
  try {
    const icone = nativeImage.createFromPath(path.join(__dirname, '../renderer/assets/tray.png'));
    if (icone.isEmpty()) return null;
    const tray = new Tray(icone);
    tray.setToolTip(nome);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: `Abrir ${nome}`, click: () => abrirJanela() },
      { label: 'Sair', click: () => sair() },
    ]));
    tray.on('click', () => abrirJanela());
    return tray;
  } catch {
    return null;
  }
}
