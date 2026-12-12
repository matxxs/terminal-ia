// Abre o main e o preload do app, já construídos, dentro do teste, com um "electron" falso: sem janela nem Electron.
// O resto é de verdade (banco, PTY, hooks, auxiliar da CPU). Enquanto o app está aberto, process.env só tem o que está em `ambiente`:
// as pastas da pessoa apontam para uma temporária e o PATH só tem o Claude falso, o node e o Windows.
//
// Para cobrir um serviço novo: abra com abrirApp(), use app.api como a tela usaria, e confira depois de app.sair() o que
// o passo dele no will-quit deveria ter feito.
import assert from 'node:assert/strict';
import childProcess, { type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import Module, { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { construirMain } from '../../scripts/build.mjs';
import type { Api } from '../../src/shared/api.ts';

const CLAUDE_FALSO = fileURLToPath(new URL('../fixtures/subagente/claude-falso.cjs', import.meta.url));
const requireDoRepo = createRequire(import.meta.url);
const TEMPORARIAS = tmpdir(); // lida antes de trocar o ambiente
const VERSAO = (requireDoRepo('../../package.json') as { version: string }).version;

type Carregar = (pedido: string, pai: { filename?: string } | undefined, ...resto: unknown[]) => unknown;
const modulo = Module as unknown as { _load: Carregar };

/** Só o que liberarPtyTerminado usa do agente do node-pty no Windows (campos internos dele, por isso todos opcionais). */
interface AgentePty {
  exitCode?: number;
  _pty?: number;
  _useConptyDll?: boolean;
  _ptyNative?: { kill(pty: number | undefined, dll: boolean | undefined): void };
  _conoutSocketWorker?: { _isDisposed?: boolean; dispose(): void };
  _inSocket?: { destroy(): void };
  _outSocket?: { destroy(): void };
}

/**
 * node-pty no Windows: o PTY cujo processo terminou sozinho continua com o ConPTY (um conhost), um Worker e os pipes até alguém
 * chamar kill(), e o main só chama kill() no terminal vivo (pty-manager.ts); sem isto o processo do teste nunca termina.
 * Depois de o app sair, fecha o ConPTY desse PTY como o kill() do node-pty fecha, sem a parte que encerra processos pela lista
 * de pids do console: o processo já terminou, e nenhum pid é encerrado aqui.
 */
function liberarPtyTerminado(p: unknown): void {
  const a = (p as { _agent?: AgentePty } | null)?._agent;
  if (!a || a.exitCode === undefined || a._conoutSocketWorker?._isDisposed !== false) return; // vivo, ou o kill() já limpou
  const passos = [() => a._ptyNative?.kill(a._pty, a._useConptyDll), () => a._conoutSocketWorker?.dispose(),
    () => a._inSocket?.destroy(), () => a._outSocket?.destroy()];
  for (const passo of passos) try { passo(); } catch { /* já fechado */ }
}

export interface Construido { pasta: string; apagar(): Promise<void> }
export async function construirApp(): Promise<Construido> {
  const pasta = realpathSync(mkdtempSync(path.join(TEMPORARIAS, 'ligacao build '))); // o require usa o caminho real
  const apagar = (): Promise<void> => rm(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  try {
    await construirMain(pasta);
  } catch (e) {
    await apagar().catch(() => {}); // não esconde o erro do build
    throw e;
  }
  return { pasta, apagar };
}

export interface OpcoesApp {
  /** Por cima do ambiente padrão. */
  env?: Record<string, string>;
  /** Já há outra instância do app aberta. */
  segundaInstancia?: boolean;
  /** Roda antes de o main carregar (ex.: deixar arquivos de uma execução anterior). */
  antes?: (pastas: Pastas) => void;
  /** app.isPackaged: o app instalado, que se atualiza sozinho com o electron-updater de `autoUpdater`. */
  empacotado?: boolean;
  /** O autoUpdater que o main recebe ao carregar o electron-updater; sem ele, carregar é erro do teste. */
  autoUpdater?: unknown;
}
export interface Pastas { raiz: string; dados: string; fila: string; projeto: string; projetosClaude: string; painelAberto: string; passos: string; conversas: string }

export async function abrirApp(t: { after(f: () => void | Promise<void>): void }, construido: Construido, o: OpcoesApp = {}) {
  const raiz = mkdtempSync(path.join(TEMPORARIAS, 'ligacao app '));
  const criar = (...p: string[]): string => { const c = path.join(raiz, ...p); mkdirSync(c, { recursive: true }); return c; };
  const casa = criar('casa');
  const appData = criar('appdata');
  const dados = path.join(appData, 'terminal-ia-v2');
  const pastas: Pastas = {
    raiz, dados, fila: path.join(dados, 'hooks', 'fila'), projeto: criar('projeto demo'),
    projetosClaude: path.join(casa, '.claude', 'projects'), painelAberto: path.join(raiz, 'painel-aberto'),
    passos: path.join(raiz, 'passos'),
    conversas: path.join(raiz, 'conversas'),
  };
  const bin = criar('bin com espaco');
  writeFileSync(path.join(bin, 'claude.cmd'), `@echo off\r\nnode "${CLAUDE_FALSO}" %*\r\n`);
  const windows = process.env.SystemRoot ?? 'C:\\Windows';
  const ambiente: Record<string, string> = {
    SystemRoot: windows, windir: windows, ComSpec: path.join(windows, 'System32', 'cmd.exe'), PATHEXT: '.COM;.EXE;.BAT;.CMD',
    // Termina em ';': o node-pty não procura na última pasta se não houver um depois dela.
    PATH: [bin, path.dirname(process.execPath), path.join(windows, 'System32'), path.join(windows, 'System32', 'WindowsPowerShell', 'v1.0'), ''].join(';'),
    USERPROFILE: casa, HOME: casa, APPDATA: appData, LOCALAPPDATA: criar('local'), TEMP: criar('temp'), TMP: criar('temp'),
    FAKE_RAIZ_PROJETOS: pastas.projetosClaude, FAKE_PAINEL_ABERTO: pastas.painelAberto, FAKE_PASSOS: pastas.passos, FAKE_CONVERSAS: pastas.conversas, ...o.env,
  };
  const daPasta = (p: string): boolean => path.resolve(p).toLowerCase().startsWith(raiz.toLowerCase() + path.sep);

  // ---- electron falso ----
  const canais = new Map<string, (evento: unknown, ...args: unknown[]) => unknown>();
  const recebidos = new EventEmitter(); // ipcMain.on
  const pagina = new EventEmitter(); // ipcRenderer.on
  const avisos: string[] = [];
  const caixasDeErro: string[] = [];
  const processos: ChildProcess[] = [];
  const caminhos: Record<string, string> = { appData };
  let janela: JanelaFalsa | null = null;
  let aberto = true;
  let saiu = false;
  let marcarSaida = (): void => {};
  const saida = new Promise<void>((r) => { marcarSaida = r; });
  let reaberto = 0;
  let api: Api | null = null;
  // Como no Electron, tudo o que passa entre main e página é copiado.
  const copiar = <T>(v: T): T => structuredClone(v);

  class JanelaFalsa extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), {
      setWindowOpenHandler() {}, isDestroyed: () => !aberto,
      send: (canal: string, ...args: unknown[]) => { pagina.emit(canal, {}, ...copiar(args)); },
    });
    constructor() { super(); janela = this; }
    loadFile() { return Promise.resolve(); }
    isDestroyed() { return !aberto; }
    isVisible() { return true; }
    isMinimized() { return false; }
    show() {} focus() {} hide() {} restore() {}
  }
  const app = Object.assign(new EventEmitter(), {
    setName() {}, setAppUserModelId() {}, isPackaged: o.empacotado === true, getVersion: () => VERSAO,
    setPath(nome: string, p: string) {
      assert.ok(daPasta(p), `pasta fora do teste: ${nome}`);
      mkdirSync(p, { recursive: true }); // o Electron cria a userData
      caminhos[nome] = p;
    },
    getPath(nome: string) { const p = caminhos[nome]; assert.ok(p, `app.getPath('${nome}') não existe no electron falso`); return p; },
    requestSingleInstanceLock: () => !o.segundaInstancia,
    whenReady: () => Promise.resolve(),
    // Como no Electron: quem ouve o before-quit ou o will-quit pode adiar a saída; ela vem no próximo quit() que ninguém adiar.
    quit() {
      if (saiu) return;
      for (const nome of ['before-quit', 'will-quit']) {
        let adiado = false;
        app.emit(nome, { preventDefault: () => { adiado = true; } });
        if (adiado) return;
      }
      saiu = true;
      aberto = false;
      marcarSaida();
    },
    relaunch() { reaberto++; },
    exit() { aberto = false; }, // falha ao abrir; o quit() da limpeza ainda fecha o que o processo, ao morrer, fecharia
  });
  const electron = {
    app, BrowserWindow: JanelaFalsa, Tray: EventEmitter, Notification: class { show() {} },
    dialog: { showErrorBox: (_titulo: string, texto: string) => { caixasDeErro.push(texto); } },
    Menu: { setApplicationMenu() {}, buildFromTemplate: () => ({}) },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) }, // sem ícone, sem bandeja
    session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } },
    ipcMain: {
      handle(canal: string, f: (evento: unknown, ...args: unknown[]) => unknown) { assert.ok(!canais.has(canal), `canal repetido: ${canal}`); canais.set(canal, f); },
      on: (canal: string, f: (...args: unknown[]) => void) => { recebidos.on(canal, f); },
    },
    ipcRenderer: {
      async invoke(canal: string, ...args: unknown[]) {
        const f = canais.get(canal);
        if (!f) throw new Error(`No handler registered for '${canal}'`);
        return copiar(await f({ sender: janela?.webContents }, ...copiar(args)));
      },
      send: (canal: string, ...args: unknown[]) => { assert.ok(recebidos.emit(canal, { sender: janela?.webContents }, ...copiar(args)), `ninguém ouve ${canal}`); },
      on: (canal: string, f: (...args: unknown[]) => void) => { pagina.on(canal, f); },
      removeListener: (canal: string, f: (...args: unknown[]) => void) => { pagina.removeListener(canal, f); },
    },
    contextBridge: { exposeInMainWorld: (_nome: string, a: Api) => { api = a; } },
    webUtils: { getPathForFile: () => '' },
  };

  const abrirProcesso = ((...a: Parameters<typeof childProcess.spawn>) => {
    const p = childProcess.spawn(...a);
    processos.push(p);
    return p;
  }) as typeof childProcess.spawn;
  // Cada PTY que o main abre, para a limpeza do fim (liberarPtyTerminado).
  const ptys: unknown[] = [];
  const nodePty = requireDoRepo('@lydell/node-pty') as { spawn: (...a: unknown[]) => unknown };
  const ptyAnotado = Object.defineProperty({
    ...nodePty, spawn: (...a: unknown[]) => { const p = nodePty.spawn(...a); ptys.push(p); return p; },
  }, '__esModule', { value: true });

  // ---- troca do ambiente e carga ----
  const envAntes = { ...process.env };
  const warnAntes = console.warn;
  const carregarAntes = modulo._load;
  const trocarEnv = (novo: NodeJS.ProcessEnv): void => {
    Object.assign(process.env, novo); // primeiro põe: USERPROFILE nunca fica ausente (o Windows responderia a pasta real)
    const ficam = new Set(Object.keys(novo).map((k) => k.toUpperCase()));
    for (const k of Object.keys(process.env)) if (!ficam.has(k.toUpperCase())) delete process.env[k];
  };
  const carregar = (arquivo: string): void => {
    const completo = path.join(construido.pasta, arquivo);
    delete requireDoRepo.cache[completo]; // cada app e cada página começam do zero
    requireDoRepo(completo);
  };
  /** A página recarregou: os ouvintes dela somem e o preload roda de novo. */
  const recarregar = (): Api => {
    pagina.removeAllListeners();
    janela?.webContents.emit('did-navigate');
    carregar('preload/preload.cjs');
    assert.ok(api, 'o preload não expôs a api');
    return api;
  };
  t.after(async () => {
    try {
      writeFileSync(pastas.painelAberto, ''); // solta um Claude falso que ainda espere
      app.quit();
      await Promise.race([saida, new Promise((r) => setTimeout(r, 15_000))]); // o Chat encerra antes dos outros passos
      await new Promise((r) => setTimeout(r, 100)); // a saída dos processos chega depois do banco fechado e não pode lançar
    } finally {
      for (const p of ptys) liberarPtyTerminado(p);
      modulo._load = carregarAntes;
      console.warn = warnAntes;
      trocarEnv(envAntes);
      // Um processo do terminal que ainda termina prende a pasta. Não use rmSync: com EPERM ele não repete (Node 24.18).
      await rm(raiz, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
    }
  });
  o.antes?.(pastas);
  trocarEnv(ambiente);
  console.warn = (...a: unknown[]) => { avisos.push(a.join(' ')); };
  modulo._load = function (this: unknown, pedido, pai, ...resto) {
    if (pai?.filename?.startsWith(construido.pasta)) {
      if (pedido === 'electron') return electron;
      if (pedido === 'node:child_process') return { ...childProcess, spawn: abrirProcesso };
      if (pedido === 'electron-updater') {
        assert.ok(o.autoUpdater, 'o main carregou o electron-updater sem ser o app instalado');
        return { autoUpdater: o.autoUpdater };
      }
      if (pedido === '@lydell/node-pty') return ptyAnotado;
      // Os pacotes externos ao bundle estão no repositório, e não ao lado da pasta temporária.
      if (pedido.startsWith('@')) return requireDoRepo(requireDoRepo.resolve(pedido));
    }
    return carregarAntes.call(this, pedido, pai, ...resto);
  };
  carregar('main/main.cjs');
  await new Promise((r) => setImmediate(r)); // whenReady().then(…)
  assert.deepEqual(caixasDeErro, [], 'o app não abriu');
  if (!o.segundaInstancia) recarregar();

  return {
    pastas, avisos, canais, recarregar,
    /** O que o main abriu com spawn: só o auxiliar da CPU (os terminais abrem pelo node-pty). */
    processos,
    get api(): Api { assert.ok(api, 'sem página'); return api; },
    /** O que o main mandaria à página, sem passar pelo main. */
    enviarAPagina: (canal: string, ...args: unknown[]): void => { pagina.emit(canal, {}, ...copiar(args)); },
    ouvintesDaPagina: (canal: string): number => pagina.listenerCount(canal),
    /** Pedido da página sem passar pelo preload. */
    pedir: (canal: string, ...args: unknown[]): Promise<unknown> => electron.ipcRenderer.invoke(canal, ...args),
    caminhoBanco: path.join(dados, 'terminal-ia.db'),
    /** Pede para sair e espera o app sair de fato (o Chat encerra antes, sem pressa). */
    sair: (): Promise<void> => { app.quit(); return saida; },
    /** A última janela fechou (aqui não há bandeja). */
    fecharJanela: (): void => { app.emit('window-all-closed'); },
    /**
     * Um evento do app sozinho, sem o resto da saída: o before-quit chega bem antes de os terminais fecharem (o Chat encerra
     * no meio). true: quem ouve o segurou (preventDefault).
     */
    emitirNoApp: (evento: string): boolean => {
      let segurou = false;
      app.emit(evento, { preventDefault: () => { segurou = true; } });
      return segurou;
    },
    /** Um evento da janela, como o session-end do Windows desligando ou saindo da conta. */
    emitirNaJanela: (evento: string): void => { assert.ok(janela, 'sem janela'); janela.emit(evento, { preventDefault() {} }); },
    /** Quantas vezes o main pediu para abrir o app de novo depois de sair. */
    get reaberto(): number { return reaberto; },
    get saiu(): boolean { return saiu; },
  };
}
export type AppFalso = Awaited<ReturnType<typeof abrirApp>>;
