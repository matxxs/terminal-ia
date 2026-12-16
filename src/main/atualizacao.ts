// Atualização automática pelo electron-updater, como no Terminal IA 0.1: só no app instalado (no npm start e no portátil
// o módulo nem é carregado). Procura ao abrir e de 4 em 4 horas, baixa sozinho e só instala quando a pessoa pede
// ("Reiniciar agora"). Erro de procura automática vai só para o log; o da procura pedida pelo botão aparece na tela.
import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Resp } from '../shared/api.ts';
import {
  aplicarEvento, ERRO_INSTALAR, ERRO_PROCURAR, motivoDesligada,
  type EstadoAtualizacao, type EventoAtualizacao, type ModoAtualizacao, type ResultadoInstalar, type SituacaoAtualizacao,
} from '../shared/atualizacao.ts';
import { MAX_NAO_SALVOS } from './arquivos/nao-salvos.ts';

export const INTERVALO_MS = 4 * 60 * 60 * 1000;
export const SEM_ATUALIZACAO_PRONTA = 'Nenhuma atualização pronta para instalar.';

/** Só o que se usa do autoUpdater do electron-updater. */
export interface AutoUpdater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: unknown;
  /** Como no EventEmitter: cada evento tem os seus argumentos. */
  on(evento: string, ouvinte: (...args: any[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(silencioso?: boolean, abrirDepois?: boolean): void;
}

export interface LogAtualizacao { info(m: string): void; warn(m: string): void; error(m: string): void }

export interface OpcoesAtualizador {
  modo: ModoAtualizacao;
  versao: string;
  /** Carrega o electron-updater; só é chamado no app instalado. */
  carregar: () => AutoUpdater;
  enviar: (e: EventoAtualizacao) => void;
  log: LogAtualizacao;
  /**
   * A instalação não aconteceu (o quitAndInstall lançou, ou o electron-updater avisou do erro depois dele). Quem encerrou o
   * Chat para instalar o religa aqui: sem isso ele ficaria fora do ar até reabrir o app.
   */
  aoFalharInstalacao?: () => void;
  /** setInterval, nos testes um falso. */
  repetir?: (fn: () => void, ms: number) => { unref(): unknown };
}

export interface Atualizador {
  /** Uma vez, depois de a janela existir. */
  iniciar(): void;
  estado(): EstadoAtualizacao;
  /** O botão "Procurar atualização". */
  procurar(): Promise<Resp<SituacaoAtualizacao>>;
  /** Fecha o app e roda o instalador baixado em silêncio, que abre o app de novo no fim. */
  instalar(): Resp<null>;
}

const ok = <T>(dados: T): { ok: true; dados: T } => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const texto = (x: unknown): string => (x instanceof Error ? (x.stack ?? x.message) : String(x));

function versaoDe(info: unknown): string {
  const v = typeof info === 'object' && info !== null ? (info as { version?: unknown }).version : undefined;
  return typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : 'nova';
}

export function criarAtualizador(o: OpcoesAtualizador): Atualizador {
  let situacao: SituacaoAtualizacao = { fase: 'parada' };
  let updater: AutoUpdater | null = null;
  /** A procura em andamento foi pedida pelo botão: o erro dela aparece. Vale até o fim do ciclo (atualizado, pronta, erro). */
  let pedida = false;
  let baixando = 'nova';
  let ultimoPercentual = -1;
  let instalando = false;
  let iniciado = false;

  const emitir = (e: EventoAtualizacao): void => {
    situacao = aplicarEvento(situacao, e);
    try { o.enviar(e); } catch { /* a janela pode já ter fechado */ }
  };

  const falhouInstalacao = (): void => {
    try { o.aoFalharInstalacao?.(); } catch (erro) { o.log.error(`[atualizacao] ${texto(erro)}`); }
  };

  function obter(): AutoUpdater {
    if (updater) return updater;
    const u = o.carregar();
    u.logger = o.log;
    u.autoDownload = true;
    u.autoInstallOnAppQuit = false;
    u.on('checking-for-update', () => emitir({ tipo: 'procurando' }));
    u.on('update-not-available', () => { pedida = false; emitir({ tipo: 'atualizado' }); });
    u.on('update-available', (info: unknown) => {
      baixando = versaoDe(info);
      ultimoPercentual = -1;
      emitir({ tipo: 'baixando', versao: baixando });
    });
    u.on('download-progress', (p: { percent?: unknown } | null) => {
      const bruto = p?.percent;
      if (typeof bruto !== 'number' || !Number.isFinite(bruto)) return;
      const percentual = Math.min(100, Math.max(0, Math.round(bruto)));
      if (percentual === ultimoPercentual) return;
      ultimoPercentual = percentual;
      emitir({ tipo: 'progresso', versao: baixando, percentual });
    });
    u.on('update-downloaded', (info: unknown) => { pedida = false; emitir({ tipo: 'pronta', versao: versaoDe(info) }); });
    u.on('error', (erro: unknown) => {
      o.log.error(`[atualizacao] ${texto(erro)}`);
      // A instalação que falha depois do quitAndInstall também chega aqui (BaseUpdater.install → dispatchError): sem isto
      // "Reiniciar agora" não faria mais nada até reabrir o app. A versão baixada continua pronta.
      const eraInstalacao = instalando;
      instalando = false;
      if (eraInstalacao) falhouInstalacao();
      const mostrar = pedida;
      pedida = false;
      emitir({ tipo: 'erro', erro: mostrar ? ERRO_PROCURAR : null });
    });
    updater = u;
    return u;
  }

  /** Falha ao procurar chega pelo evento 'error' (o electron-updater emite e depois rejeita): aqui só não deixa vazar. */
  async function verificar(peloBotao: boolean): Promise<boolean> {
    let u: AutoUpdater;
    try {
      u = obter();
    } catch (erro) {
      o.log.error(`[atualizacao] não carregou o electron-updater: ${texto(erro)}`);
      if (peloBotao) emitir({ tipo: 'erro', erro: ERRO_PROCURAR });
      return false;
    }
    if (peloBotao) pedida = true;
    try {
      await u.checkForUpdates();
    } catch {
      /* já tratado no 'error' */
    }
    return true;
  }

  const automatica = (): void => {
    if (instalando || situacao.fase === 'baixando' || situacao.fase === 'pronta') return;
    void verificar(false);
  };

  return {
    iniciar() {
      if (o.modo !== 'instalado' || iniciado) return;
      iniciado = true;
      automatica();
      const repetir = o.repetir ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
      repetir(automatica, INTERVALO_MS).unref(); // o timer não segura o app aberto
    },
    estado: () => ({ versao: o.versao, modo: o.modo, situacao }),
    async procurar() {
      const motivo = motivoDesligada(o.modo);
      if (motivo) return falha(motivo);
      if (situacao.fase === 'baixando' || situacao.fase === 'pronta') return ok(situacao);
      if (!(await verificar(true))) return falha(ERRO_PROCURAR);
      return situacao.fase === 'erro' ? falha(situacao.erro) : ok(situacao);
    },
    instalar() {
      if (situacao.fase !== 'pronta' || !updater) return falha(SEM_ATUALIZACAO_PRONTA);
      if (instalando) return ok(null);
      instalando = true;
      o.log.info(`[atualizacao] instalando a versão ${situacao.versao}`);
      try {
        updater.quitAndInstall(true, true);
      } catch (erro) {
        instalando = false;
        o.log.error(`[atualizacao] ${texto(erro)}`);
        falhouInstalacao();
        return falha(ERRO_INSTALAR);
      }
      return ok(null);
    },
  };
}

/** Log em arquivo (logs/atualizacao.log na pasta de dados); falha ao gravar não atrapalha o app. */
export function criarLogEmArquivo(arquivo: string): LogAtualizacao {
  const gravar = (nivel: string, m: string): void => {
    try {
      mkdirSync(path.dirname(arquivo), { recursive: true });
      appendFileSync(arquivo, `${new Date().toISOString()} [${nivel}] ${m}\n`);
    } catch { /* sem log */ }
  };
  return { info: (m) => gravar('info', m), warn: (m) => gravar('warn', m), error: (m) => gravar('error', m) };
}

// ---- canais

export interface ReceptorIpc { handle(canal: string, fn: (e: { sender: unknown }, ...args: unknown[]) => unknown): void }
/** Só o que se usa da janela do Electron. */
export interface JanelaAtualizacao { isDestroyed(): boolean; webContents: unknown }

/**
 * Guarda de saída que pode segurar a instalação (ex.: arquivos não salvos): verdadeiro se segurou, e aí ela chama
 * `continuar` quando a pessoa deixar; falso se não há o que segurar. `naoSalvos`: quantos arquivos a página tem sem salvar.
 */
export type SegurarSaida = (continuar: () => void, naoSalvos: number) => boolean;

/**
 * atualizacao:estado e atualizacao:procurar, sem argumentos; atualizacao:instalar(confirmado, naoSalvos). Com terminais rodando
 * e sem a confirmação, instalar devolve quantos são, e a tela pergunta antes de chamar de novo com true. `naoSalvos` vem no
 * próprio pedido: um aviso de antes (arquivos:naoSalvos) pode não ter chegado, e o instalador levaria o texto.
 *
 * As guardas da saída rodam ANTES do quitAndInstall, nunca num before-quit: o instalador do NSIS que ele abre fecha o app
 * à força (taskkill em uns 2,6 s). Ordem: a pergunta dos terminais (na tela), depois `segurar`, depois `prepararSaida`
 * (o Chat encerra e grava o que falta; falha dele não impede), depois o instalador.
 */
export function registrarIpcAtualizacao(
  ipc: ReceptorIpc, a: Atualizador, janela: () => JanelaAtualizacao | null, vivos: () => number, segurar: SegurarSaida = () => false,
  prepararSaida: () => Promise<void> = async () => {},
): void {
  const instalarDepoisDoChat = async (): Promise<Resp<null>> => {
    try { await prepararSaida(); } catch { /* como na saída do app: segue */ }
    return a.instalar();
  };
  const canal = (nome: string, erro: string, fn: (...args: unknown[]) => Resp<unknown> | Promise<Resp<unknown>>): void => {
    ipc.handle(`atualizacao:${nome}`, async (e, ...args) => {
      try {
        const j = janela();
        if (!j || j.isDestroyed() || j.webContents !== e.sender) return falha('Janela inválida.');
        return await fn(...args);
      } catch {
        return falha(erro);
      }
    });
  };
  canal('estado', 'Não foi possível ler a situação da atualização.', (...args) => (args.length > 0 ? falha('Pedido inválido.') : ok(a.estado())));
  canal('procurar', ERRO_PROCURAR, (...args) => (args.length > 0 ? falha('Pedido inválido.') : a.procurar()));
  canal('instalar', ERRO_INSTALAR, async (...args): Promise<Resp<ResultadoInstalar>> => {
    const [confirmado, naoSalvos] = args;
    if (args.length !== 2 || typeof confirmado !== 'boolean') return falha('Pedido inválido.');
    if (typeof naoSalvos !== 'number' || !Number.isSafeInteger(naoSalvos) || naoSalvos < 0 || naoSalvos > MAX_NAO_SALVOS) return falha('Pedido inválido.');
    if (a.estado().situacao.fase !== 'pronta') return falha(SEM_ATUALIZACAO_PRONTA);
    if (!confirmado) {
      const n = vivos();
      if (n > 0) return ok({ terminaisVivos: n });
    }
    if (segurar(() => { void instalarDepoisDoChat(); }, naoSalvos)) return ok({ segurado: true }); // o erro, se houver, fica no log
    const r = await instalarDepoisDoChat();
    return r.ok ? ok({ instalando: true }) : r;
  });
}
