import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, session, shell } from 'electron';
import type { Tray } from 'electron';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHAVE_PAINEIS, paineisLigados } from '../shared/opcao-paineis.ts';
import { TEMA_PADRAO } from '../shared/temas.ts';
import { acharNoPath } from './clis.ts';
import { Banco } from './db.ts';
import { mensagemFalhaInicio, tituloFalhaInicio } from './falha-inicio.ts';
import { identidade } from './identidade.ts';
import { GerenciadorPty } from './pty-manager.ts';
import { NomesDoClaude } from './nome-claude.ts';
import { registrarIpcContas } from './contas/contas-ipc.ts';
import { pastaDaConta } from './contas/pasta.ts';
import { criarServicoContas } from './contas/servico.ts';
import { criarLeitorDeIas, type LeitorDeIas } from './contas/situacao.ts';
import { criarCallbacks, criarTerminal, registrarIpc } from './ipc.ts';
import { criarRodarGit, type RodarGit } from './git/executor.ts';
import { registrarIpcGit } from './git/ipc.ts';
import { criarServicoGit, type ServicoGit } from './git/servico.ts';
import { criarBandeja } from './bandeja.ts';
import { acabarNoQuit, criarEncerramento, criarSaida } from './saida.ts';
import { registrarIpcChat, registrarIpcIasChat } from './chat/ipc.ts';
import { CHAVE_IA_CHAT, iaDoChat } from '../shared/chat.ts';
import { CHAVE_COMANDO_AGENTE, comandoDoAgente } from '../shared/git.ts';
import { ServicoChat } from './chat/servico.ts';
import { registrarCpu } from './cpu/ipc-cpu.ts';
import type { JanelaCpu } from './cpu/ipc-cpu.ts';
import { criarServicoSubagentes, type ServicoSubagentes } from './subagentes/servico.ts';
import { pastaClaudeDoUsuario, raizProjetosClaude } from './subagentes/transcript.ts';
import { acharGit, criarExecutorGit, type ExecutorGit } from './arquivos/git-status.ts';
import { registrarIpcArquivos } from './arquivos/ipc.ts';
import { CANAL_ANTES_DE_SAIR, aoFimDaSessao, aoPaginaImpedir, criarGuardaNaoSalvos } from './arquivos/nao-salvos.ts';
import { registrarIpcAdm } from './terminal-adm.ts';
import { criarServicoArquivos, type ServicoArquivos } from './arquivos/servico.ts';
import { criarAtualizador, criarLogEmArquivo, registrarIpcAtualizacao } from './atualizacao.ts';
import { importarPastas01, registrarIpcImportacao } from './importacao-01.ts';

// Instalado, portátil ou npm start: id na barra de tarefas, nome fora da página, ícone da janela e se ele se atualiza sozinho.
const marca = identidade(app.isPackaged, __dirname, process.env);
// Nome e pasta de dados fixos: não dependem do name do package.json, que é terminal-ia, o mesmo do 0.1.
app.setName('terminal-ia-v2');
app.setAppUserModelId(marca.idModelo);
// Também no app instalado: a pasta do Terminal IA 0.1 (%APPDATA%\terminal-ia) não é tocada.
app.setPath('userData', path.join(app.getPath('appData'), 'terminal-ia-v2'));

let win: BrowserWindow | null = null;
let bandeja: Tray | null = null; // referência forte: senão o ícone some por coleta de lixo
let saindo = false;
let avisou = false;
/** Arquivos editados e não salvos na página: fechar a janela de verdade ou sair espera a pessoa decidir (Salvar, Descartar, Voltar). */
const naoSalvos = criarGuardaNaoSalvos(() => {
  const w = win;
  if (!w || w.isDestroyed() || w.webContents.isDestroyed()) return false; // a página que caiu já zerou a contagem (ipc.ts)
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
  w.webContents.send(CANAL_ANTES_DE_SAIR);
  return true;
});

/**
 * As conversas do Claude na conta extra desta pasta, ou na Principal (null). Vazia se o sistema não diz qual é a pasta da pessoa
 * (homedir() lança): só os painéis de subagente ficam indisponíveis.
 */
function raizDoClaude(pastaConta: string | null): string {
  try {
    return raizProjetosClaude(process.env, homedir(), pastaConta);
  } catch {
    return '';
  }
}

/**
 * Os atalhos das contas extras do Claude levam a esta .claude, a da Principal. Sem CLAUDE_CONFIG_DIR, lança se o sistema não diz qual é a
 * pasta da pessoa.
 */
const claudeDoUsuario = (): string => pastaClaudeDoUsuario(process.env, homedir);

function criarJanela(gerenciador: GerenciadorPty): BrowserWindow {
  const w = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, backgroundColor: TEMA_PADRAO.fundo, title: marca.nome,
    ...(marca.icone ? { icon: marca.icone } : {}),
    webPreferences: { preload: path.join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  w.on('page-title-updated', (ev) => ev.preventDefault()); // o <title> da página não troca o nome da janela
  const pagina = pathToFileURL(path.join(__dirname, '../renderer/index.html')).href;
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (ev, url) => {
    if (url.split('#')[0] !== pagina) ev.preventDefault();
  });
  void w.loadFile(path.join(__dirname, '../renderer/index.html'));
  w.on('close', (ev) => {
    if (saindo || !bandeja || gerenciador.quantosVivos() === 0) {
      // a janela vai fechar de verdade: com arquivo não salvo, a página pergunta antes e, liberada, fecha de novo
      if (naoSalvos.segurar(() => { if (!w.isDestroyed()) w.close(); })) ev.preventDefault();
      return;
    }
    ev.preventDefault(); // para a bandeja: a página continua viva, com o que não foi salvo
    w.hide();
    if (avisou) return;
    avisou = true;
    try {
      new Notification({ title: marca.nome, body: 'Os terminais continuam rodando em segundo plano.' }).show();
    } catch {
      /* notificação é opcional */
    }
  });
  // a janela ia fechar, mas a página ainda tem arquivo não salvo e o aviso dela não chegou aqui: o app não está saindo, e pergunta
  w.webContents.on('will-prevent-unload', () => {
    const sair = saindo;
    saindo = false;
    gerenciador.marcarSaidaDoApp(false);
    aoPaginaImpedir(naoSalvos, () => { if (sair) { saindo = true; app.quit(); } else if (!w.isDestroyed()) w.close(); });
  });
  // o Windows vai desligar ou sair da conta: com arquivo não salvo, o fim da sessão espera a pergunta (o Windows diz que o app
  // está impedindo); resolvido, o app sai
  w.on('query-session-end', (ev) => { aoFimDaSessao(naoSalvos, ev, () => { saindo = true; app.quit(); }); });
  w.on('closed', () => { if (win === w) win = null; });
  // Windows desligando ou reiniciando: o fim dos terminais é do app, e a conversa de cada aba fica guardada para voltar.
  w.on('session-end', () => { gerenciador.marcarSaidaDoApp(true); });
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
  let cpu: { parar(): void } | null = null;
  let subagentes: ServicoSubagentes | null = null; // só na instância única: ao iniciar ele apaga todas as filas
  let chat: ServicoChat | null = null; // só na instância única: ao iniciar ele dá por paradas as respostas em andamento
  let arquivos: ServicoArquivos | null = null; // as vigias das pastas dos projetos
  let painelGit: ServicoGit | null = null;
  let ias: LeitorDeIas | null = null; // as perguntas às IAs sobre as contas
  /** O Chat e as leituras das contas. */
  const encerramento = criarEncerramento(() => [chat?.encerrar(), ias?.parar()]);
  // Todo pedido de saída passa por aqui. Nesta ordem: fechar os terminais encerra os subagentes deles, o que ainda vai
  // para o banco e apaga as filas.
  const saida = criarSaida({
    chat: () => chat && encerramento,
    depois: [() => arquivos?.parar(), () => cpu?.parar(), () => gerenciador?.encerrarTodos(), () => subagentes?.parar(), () => { banco?.fechar(); banco = null; },
      () => acabarNoQuit({
        app, plataforma: process.platform, gravando: () => arquivos?.gravando() === true || painelGit?.gravando() === true,
        tirarIcone: () => bandeja?.destroy(),
        matar: () => {
          // Senão, quem abrisse o app logo depois não veria nada até o Windows terminar de encerrar este processo.
          try { app.releaseSingleInstanceLock(); } catch { /* acaba do mesmo jeito */ }
          process.kill(process.pid, 'SIGKILL');
        },
      })],
    sair: () => app.quit(), reabrir: () => app.relaunch(),
  });
  const abrir = (): void => { if (!saida.reabrir() && gerenciador) mostrar(gerenciador); };
  app.on('second-instance', abrir);
  const caminhoBanco = (): string => path.join(app.getPath('userData'), 'terminal-ia.db');
  app.whenReady().then(() => {
    // Sem menu (nenhum atalho de menu, como Ctrl+Shift+I, chega ao renderer) e nenhuma permissão web
    // concedida (câmera, microfone, notificações da página, área de transferência via API etc.).
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_wc, _permissao, responder) => responder(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    const b = new Banco(caminhoBanco());
    banco = b;
    // Antes de a tela listar: só ficam as abas cuja conversa da IA volta (src/shared/retomada.ts). O Codex e o terminal comum saem.
    try { b.limparAoAbrir(); } catch { console.warn('[retomada] não foi possível limpar as abas que não voltam'); }
    // Antes de a tela listar as pastas. Uma vez só; se o banco do 0.1 não abrir agora, tenta na próxima abertura.
    let importadas = importarPastas01(b, path.join(app.getPath('appData'), 'terminal-ia', 'terminal-ia.db'), Date.now(),
      (m) => console.warn(`[importacao] ${m}`))?.importadas ?? 0;
    const cb = criarCallbacks(b, () => win);
    const logContas = (m: string): void => { console.warn(`[contas] ${m}`); };
    const contas = criarServicoContas(b, app.getPath('userData'), { origem: claudeDoUsuario, log: logContas });
    const nomes = new NomesDoClaude({ gravar: (id, nome) => { b.renomearTerminal(id, nome); }, avisar: cb.aoEvento });
    // Painéis de subagente do Claude: se algo faltar (ex.: node fora do PATH), o app segue sem eles.
    const sub = criarServicoSubagentes({
      pastaUserData: app.getPath('userData'), fonteHook: path.join(__dirname, 'hook.cjs'),
      raizProjetos: raizDoClaude(null), raizDoTerminal: (id) => raizDoClaude(contas.pastaDoTerminal(id)),
      nodeDisponivel: acharNoPath('node', process.env, process.platform) !== null,
      ligado: () => paineisLigados(b.obterConfig<unknown>(CHAVE_PAINEIS, true)),
      aoEvento: cb.aoEvento, aoDados: cb.aoDadosSubagente, log: (m) => console.warn(`[subagentes] ${m}`),
      logRetomada: (m) => console.warn(`[retomada] ${m}`),
      // Só de um terminal desta execução que ainda roda: a linha atrasada de um processo que já terminou não traz a conversa de
      // volta. gravarConversa é só UPDATE: a linha de uma aba fechada (fora do banco) não cria nada.
      aoConversa: (id, conversa) => { if (gerenciador?.estaVivo(id)) b.gravarConversa(id, conversa); },
    });
    subagentes = sub;
    const g = new GerenciadorPty(cb.aoEvento, cb.aoDados, {
      nomes, extrasClaude: sub.extrasClaude, aoTerminalEncerrado: sub.aoTerminalEncerrado,
      // A pergunta vai pelo leitor das IAs: o mesmo ambiente do terminal, numa pasta do app, e encerrada se o app sair no meio.
      codexSemTelaCheia: () => ias?.codexSemTelaCheia() ?? Promise.resolve(null),
      // A IA terminou dentro da aba com o app aberto (código 0): a conversa dela não volta mais.
      aoSairSozinho: (id) => { b.gravarConversa(id, null); },
      aoPronto: cb.aoPronto, aoRetomadaFalhou: cb.aoRetomadaFalhou,
    });
    gerenciador = g;
    // Painel Arquivos: só leitura. O git é procurado no PATH na primeira vez que faz falta (sem ele, sem marcas).
    let git: ExecutorGit | null | undefined;
    const arq = criarServicoArquivos({
      caminhoDoProjeto: (id) => b.listarProjetos().find((p) => p.id === id)?.caminho ?? null,
      git: () => {
        if (git === undefined) { const c = acharGit(); git = c ? criarExecutorGit(c) : null; }
        return git;
      },
      mostrarNaPasta: (c) => { shell.showItemInFolder(c); },
      abrirPasta: (c) => shell.openPath(c),
      pastaCopias: path.join(app.getPath('userData'), 'copias-ao-salvar'),
    });
    arquivos = arq;
    registrarIpc(b, g, contas, nomes, () => win, sub, (id) => { arq.esquecerProjeto(id); });
    registrarIpcArquivos(ipcMain, arq, () => win, naoSalvos);
    const leitor = criarLeitorDeIas(b.contas, { raiz: app.getPath('userData'), aoPreparar: (conta) => { contas.prepararClaude(conta); } });
    ias = leitor;
    void g.prepararCodex(); // já ao abrir: o primeiro Codex não espera a ajuda dele (sem o Codex instalado, nada abre)
    registrarIpcContas(ipcMain, b.contas, leitor, () => win, { raiz: app.getPath('userData'), origem: claudeDoUsuario, log: logContas });
    registrarIpcAdm(ipcMain, () => b.listarProjetos(), () => win);
    // Painel Commit e menu do ramo: o mesmo git do PATH, com o login da pessoa; a sugestão e o "Resolver" usam a IA do Chat.
    let rodarGit: RodarGit | null | undefined;
    const servicoGit = criarServicoGit({
      rodar: () => {
        if (rodarGit === undefined) { const c = acharGit(); rodarGit = c ? criarRodarGit(c) : null; }
        return rodarGit;
      },
      pastaDoProjeto: (id) => b.listarProjetos().find((p) => p.id === id)?.caminho ?? null,
      aoMudar: (id) => { arq.gitMudou(id); },
      aoMudarRede: (projetoId, operacao) => { const w = win; if (w && !w.isDestroyed()) w.webContents.send('git:rede', { projetoId, operacao }); },
      perguntarIa: (texto) => (chat ? chat.perguntarAvulso(texto) : Promise.resolve({ ok: false, erro: 'O Chat ainda não está pronto.' })),
      cancelarIa: () => { chat?.cancelarAvulso(); },
    });
    painelGit = servicoGit;
    registrarIpcGit(ipcMain, servicoGit, () => win, {
      iaDoChat: () => iaDoChat(b.obterConfig<unknown>(CHAVE_IA_CHAT, 'claude')),
      comandoAgente: () => comandoDoAgente(b.obterConfig<unknown>(CHAVE_COMANDO_AGENTE, '')),
      abrirTerminal: (id, tipo, pedido) => criarTerminal(b, g, contas, id, tipo, { pedido }),
    });
    cpu = registrarCpu({ ipcMain, gerenciador: g, janela: () => win as unknown as JanelaCpu | null,
      projetoDe: (id) => b.obterTerminal(id)?.projetoId ?? null });
    const c = new ServicoChat({
      historico: b.chat, pasta: path.join(app.getPath('userData'), 'chat'), emitir: cb.aoEventoChat,
      pastaCodex: path.join(app.getPath('userData'), 'chat-codex'),
      escolha: { ler: () => iaDoChat(b.obterConfig<unknown>(CHAVE_IA_CHAT, 'claude')), gravar: (ia) => { b.salvarConfig(CHAVE_IA_CHAT, ia); } },
      conta: (ia) => {
        const conta = b.contas.obter(b.contas.doChat(ia));
        if (!conta || conta.ia !== ia) throw new Error('Conta do Chat inválida'); // o Chat recusa: nunca vira a Principal
        contas.prepararClaude(conta);
        return { pasta: pastaDaConta(app.getPath('userData'), conta), nome: conta.nome, modelo: conta.modelo, esforco: conta.esforco };
      },
    });
    chat = c;
    registrarIpcChat(ipcMain, c, (url) => shell.openExternal(url), () => win);
    registrarIpcIasChat(ipcMain, c, () => win);
    registrarIpcImportacao(ipcMain, () => win, () => { const n = importadas; importadas = 0; return n; });
    const atualizador = criarAtualizador({
      modo: marca.atualizacao, versao: app.getVersion(),
      carregar: () => require('electron-updater').autoUpdater,
      enviar: (e) => { const w = win; if (w && !w.isDestroyed()) w.webContents.send('atualizacao:evento', e); },
      log: criarLogEmArquivo(path.join(app.getPath('userData'), 'logs', 'atualizacao.log')),
      // O instalador que falhou depois de o Chat e as leituras das contas encerrarem: eles voltam sem reabrir o app, e o app não está
      // mais saindo (a IA que termina sozinha volta a apagar a conversa).
      aoFalharInstalacao: () => { encerramento.retomar(); c.retomar(); leitor.retomar(); g.marcarSaidaDoApp(false); },
    });
    // O 5º argumento são as guardas da saída: com arquivo editado e não salvo, a página pergunta antes ("Salvar as alterações
    // em…?"), e só depois de liberar o instalador abre (ele fecha o app à força). O 6º, depois das guardas e antes do
    // instalador: marca a saída do app (o fim dos terminais é do instalador, e a conversa de cada aba fica guardada) e encerra
    // o Chat (com o limite de tempo dele), para o taskkill não o cortar, e as leituras das contas.
    registrarIpcAtualizacao(ipcMain, atualizador, () => win, () => g.quantosVivos(), (continuar, quantos) => { naoSalvos.definir(quantos); return naoSalvos.segurar(continuar); }, () => { g.marcarSaidaDoApp(true); return encerramento.encerrar(); });
    bandeja = criarBandeja(marca.nome, abrir, () => { saindo = true; app.quit(); });
    win = criarJanela(g);
    atualizador.iniciar();
  }).catch((erro: unknown) => {
    // Sem esta caixa o app só sumiria (ex.: banco corrompido ou travado por outro processo).
    try {
      dialog.showErrorBox(tituloFalhaInicio(marca.nome), mensagemFalhaInicio(erro, caminhoBanco()));
    } catch {
      /* sem como avisar: sai mesmo assim */
    }
    app.exit(1);
  });
  app.on('before-quit', (ev) => {
    // sair (bandeja, janela fechada): com arquivo não salvo, espera a página perguntar e pede de novo quando ela liberar
    if (naoSalvos.segurar(() => { saindo = true; app.quit(); })) { ev.preventDefault(); saindo = false; return; }
    saindo = true;
    // Só a saída que segue: daqui em diante o fim dos terminais é do app, e a conversa de cada aba fica guardada para voltar
    // na próxima abertura. A segurada acima não marca nada.
    gerenciador?.marcarSaidaDoApp(true);
  });
  app.on('will-quit', (ev) => saida.aoSair(ev));
  // Oculta na bandeja o app segue vivo; sem bandeja ou sem terminais vivos, sai ao fechar a janela.
  app.on('window-all-closed', () => { if (!bandeja || !gerenciador || gerenciador.quantosVivos() === 0) app.quit(); });
}
