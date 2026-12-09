import { app, BrowserWindow, Notification } from 'electron';
import path from 'node:path';
import { Banco } from './db.ts';
import { GerenciadorPty } from './pty-manager.ts';
import { criarCallbacks, registrarIpc } from './ipc.ts';
import { criarBandeja } from './bandeja.ts';

app.setName('terminal-ia-v2');
app.setPath('userData', path.join(app.getPath('appData'), 'terminal-ia-v2'));

let win: BrowserWindow | null = null;
let saindo = false;

function criarJanela(gerenciador: GerenciadorPty): BrowserWindow {
  const w = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, backgroundColor: '#1e1f23',
    webPreferences: { preload: path.join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  void w.loadFile(path.join(__dirname, '../renderer/index.html'));
  w.on('close', (ev) => {
    if (saindo || gerenciador.quantosVivos() === 0) return;
    ev.preventDefault();
    w.hide();
    try {
      new Notification({ title: 'Terminal IA', body: 'Os terminais continuam rodando em segundo plano.' }).show();
    } catch {
      /* notificação é opcional */
    }
  });
  w.on('closed', () => { if (win === w) win = null; });
  return w;
}

function mostrar(gerenciador: GerenciadorPty): void {
  if (!win || win.isDestroyed()) win = criarJanela(gerenciador);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let banco: Banco | null = null;
  let gerenciador: GerenciadorPty | null = null;
  app.on('second-instance', () => { if (gerenciador) mostrar(gerenciador); });
  app.whenReady().then(() => {
    banco = new Banco(path.join(app.getPath('userData'), 'terminal-ia.db'));
    const cb = criarCallbacks(banco, () => win);
    const g = new GerenciadorPty(cb.aoEvento, cb.aoDados);
    gerenciador = g;
    registrarIpc(banco, g);
    criarBandeja(g, () => mostrar(g), () => { saindo = true; });
    win = criarJanela(g);
  }).catch(() => app.exit(1));
  app.on('before-quit', () => { saindo = true; });
  app.on('will-quit', () => {
    try { gerenciador?.encerrarTodos(); } catch { /* ignora */ }
    try { banco?.fechar(); } catch { /* ignora */ }
  });
  // Com a janela oculta na bandeja o app continua vivo; só sai pelo menu "Sair" ou sem terminais.
  app.on('window-all-closed', () => { if (!gerenciador || gerenciador.quantosVivos() === 0) app.quit(); });
}
