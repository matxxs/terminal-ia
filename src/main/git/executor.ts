// O git do painel Commit e do menu do ramo: o do PATH (acharGit, de arquivos/git-status.ts), com o login e a configuração da
// pessoa. Sem shell, com tempo limite, só listas que permitido() aceita. GIT_TERMINAL_PROMPT=0: o git nunca espera uma
// pergunta que ninguém vê (o Git Credential Manager ainda pode abrir a janela dele). LC_ALL=C: as mensagens vêm em inglês, e
// erros.ts as resume em português. GIT_EDITOR=true: nenhum editor abre e prende o comando.
import { execFile } from 'node:child_process';
import { ARGS_GLOBAIS, permitido } from './comandos.ts';

export interface RespostaGit {
  ok: boolean;
  /** Código de saída; null: nem rodou, ou foi parado. */
  codigo: number | null;
  saida: string;
  /** O que o git (e os ganchos do projeto) escreveram no stderr. */
  erro: string;
  demorou: boolean;
}
export interface OpcoesRodar { tempoMs?: number; maxBytes?: number }
export type RodarGit = (args: readonly string[], pasta: string, o?: OpcoesRodar) => Promise<RespostaGit>;

/** Ler (status, ramos, diferença). */
export const TEMPO_LEITURA_MS = 30_000;
/** Falar com o servidor: buscar, puxar, enviar. */
export const TEMPO_REDE_MS = 180_000;
/** Commit e junção: as checagens do projeto (ganchos) podem rodar testes demorados. */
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

/** `programa`: o git.exe; `prefixo`: argumentos antes dos do git (nos testes, nada). */
export function criarRodarGit(programa: string, env: Env = process.env, prefixo: readonly string[] = []): RodarGit {
  const ambiente = ambienteGit(env);
  return (args, pasta, o = {}) => new Promise((resolver) => {
    if (!permitido(args)) {
      resolver({ ok: false, codigo: null, saida: '', erro: 'Comando do git recusado pelo app.', demorou: false });
      return;
    }
    try {
      execFile(programa, [...prefixo, ...ARGS_GLOBAIS, ...args], {
        cwd: pasta, timeout: o.tempoMs ?? TEMPO_LEITURA_MS, maxBuffer: o.maxBytes ?? MAX_BYTES, encoding: 'buffer',
        windowsHide: true, shell: false, env: ambiente,
      }, (e, saida, erro) => {
        const falha = e as (Error & { code?: unknown; killed?: boolean }) | null;
        const texto = { saida: Buffer.from(saida ?? '').toString('utf8'), erro: Buffer.from(erro ?? '').toString('utf8') };
        if (!falha) { resolver({ ok: true, codigo: 0, ...texto, demorou: false }); return; }
        const demorou = Boolean(falha.killed) && falha.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
        resolver({ ok: false, codigo: typeof falha.code === 'number' ? falha.code : null, ...texto, demorou });
      });
    } catch {
      resolver({ ok: false, codigo: null, saida: '', erro: '', demorou: false });
    }
  });
}
