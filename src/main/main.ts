import { app, BrowserWindow } from 'electron';
import path from 'node:path';

app.setName('terminal-ia-v2');
app.setPath('userData', path.join(app.getPath('appData'), 'terminal-ia-v2'));
if (!app.requestSingleInstanceLock()) app.quit();

function criarJanela() {
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, backgroundColor: '#1e1f23',
    webPreferences: { preload: path.join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  void win.loadFile(path.join(__dirname, '../renderer/index.html'));
  return win;
}
app.whenReady().then(criarJanela);
app.on('window-all-closed', () => app.quit());
