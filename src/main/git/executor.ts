// O git do painel Commit e do menu do ramo: o do PATH (acharGit, de arquivos/git-status.ts), com o login e a configuração da
// pessoa. Sem shell, com tempo limite, só listas que permitido() aceita. GIT_TERMINAL_PROMPT=0: o git nunca espera uma
// pergunta que ninguém vê (o Git Credential Manager ainda pode abrir a janela dele). LC_ALL=C: as mensagens vêm em inglês, e
// erros.ts as resume em português. GIT_EDITOR=true: nenhum editor abre e prende o comando.
import { execFile, type ExecFileException } from 'node:child_process';
import { matarArvore } from '../chat/filho.ts';
import { ARGS_GLOBAIS, permitido } from './comandos.ts';
import { soltarRede } from './soltar.ts';

export interface RespostaGit {
  ok: boolean;
  /** Código de saída; null: nem rodou, ou foi parado. */
  codigo: number | null;
  saida: string;
  /** O que o git (e os ganchos do projeto) escreveram no stderr. */
  erro: string;
  demorou: boolean;
}
export interface OpcoesRodar {
  tempoMs?: number;
  maxBytes?: number;
  /** A pessoa cancelou: o git perde a rede, limpa o que é dele e sai (soltar.ts); não é `demorou`. */
  sinal?: AbortSignal;
  /** Variáveis a mais do app; a da pessoa, com o mesmo nome, vale mais. */
  env?: Readonly<Record<string, string>>;
}
export type RodarGit = (args: readonly string[], pasta: string, o?: OpcoesRodar) => Promise<RespostaGit>;

/** Ler (status, ramos, diferença). */
export const TEMPO_LEITURA_MS = 30_000;
/** Buscar do servidor, que também roda sozinho quando o painel abre. */
export const TEMPO_REDE_MS = 180_000;
/** Commit, junção e a segunda parte do puxar, que grava os arquivos: parado no meio, deixaria a pasta pela metade, com a trava do
 * git. As checagens do projeto (ganchos) podem rodar testes demorados, também no enviar. E a parte de rede do puxar: um download
 * grande pode passar de 3 minutos, e dá para cancelar. */
export const TEMPO_ESCRITA_MS = 600_000;
const MAX_BYTES = 64 * 1024 * 1024;

type Env = Record<string, string | undefined>;

/** Apontam o git para outro repositório, índice ou pasta: com elas (de um terminal de onde o app foi aberto), o app mexeria
 * num repositório que não é o do projeto. */
const OUTRO_REPOSITORIO = /^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|PREFIX)$/i;

/**
 * O ambiente do git: o da pessoa, sem prompt de terminal nem editor, com as mensagens em inglês e sempre no repositório da
 * pasta do projeto. Os ganchos do projeto (pre-commit e companhia) herdam este ambiente: rodam com LC_ALL=C e GIT_EDITOR=true.
 */
export function ambienteGit(env: Env): Env {
  const limpo = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(LC_ALL|LANGUAGE|GIT_EDITOR|GIT_TERMINAL_PROMPT|GIT_OPTIONAL_LOCKS)$/i.test(k)
    && !OUTRO_REPOSITORIO.test(k)));
  return { ...limpo, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', LANGUAGE: 'C', GIT_EDITOR: 'true' };
}

/**
 * O execFile do git (deste painel e do painel Arquivos), com o tempo limite feito aqui: no Windows, o `timeout` do execFile encerra
 * só o git, e o gancho do projeto continuaria rodando. `demorou`: foi parado pelo tempo limite. Não há como achar quem já perdeu o pai
 * (num gancho sh que chama outro sh, o Git for Windows troca o processo do meio): ele fica, mas não prende a resposta.
 */
export function execGit(programa: string, args: readonly string[], o: { pasta: string; tempoMs: number; maxBytes: number; env: Env; sinal?: AbortSignal },
  pronto: (falha: ExecFileException | null, saida: Uint8Array, erro: Uint8Array, demorou: boolean) => void): void {
  let estourou = false;
  const desde = new Date();
  const filho = execFile(programa, args, {
    cwd: o.pasta, maxBuffer: o.maxBytes, encoding: 'buffer', windowsHide: true, shell: false, env: o.env,
  }, (falha, saida, erro) => {
    clearTimeout(relogio);
    o.sinal?.removeEventListener('abort', cancelar);
    // a saída grande demais também para o git, e não é demora
    pronto(falha, saida, erro, estourou && falha !== null && falha.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER');
  });
  const largar = (): void => { filho.stdout?.destroy(); filho.stderr?.destroy(); };
  const relogio = setTimeout(() => { estourou = true; void matarArvore(filho).then(largar); }, o.tempoMs);
  const cancelar = (): void => { void soltarRede(filho, desde).then(largar); };
  if (o.sinal?.aborted) cancelar(); else o.sinal?.addEventListener('abort', cancelar, { once: true });
}

/** `programa`: o git.exe; `prefixo`: argumentos antes dos do git (nos testes, nada). */
export function criarRodarGit(programa: string, env: Env = process.env, prefixo: readonly string[] = []): RodarGit {
  const ambiente = ambienteGit(env);
  return (args, pasta, o = {}) => new Promise((resolver) => {
    if (!permitido(args)) {
      resolver({ ok: false, codigo: null, saida: '', erro: 'Comando do git recusado pelo app.', demorou: false });
      return;
    }
    try {
      execGit(programa, [...prefixo, ...ARGS_GLOBAIS, ...args], {
        pasta, tempoMs: o.tempoMs ?? TEMPO_LEITURA_MS, maxBytes: o.maxBytes ?? MAX_BYTES, env: o.env ? { ...o.env, ...ambiente } : ambiente, sinal: o.sinal,
      }, (falha, saida, erro, demorou) => {
        const texto = { saida: Buffer.from(saida ?? '').toString('utf8'), erro: Buffer.from(erro ?? '').toString('utf8') };
        if (!falha) { resolver({ ok: true, codigo: 0, ...texto, demorou: false }); return; }
        resolver({ ok: false, codigo: typeof falha.code === 'number' && !demorou ? falha.code : null, ...texto, demorou });
      });
    } catch {
      resolver({ ok: false, codigo: null, saida: '', erro: '', demorou: false });
    }
  });
}
