// Na primeira abertura depois de vir do Terminal IA 0.1.9, traz as pastas de projeto dele (só as pastas: anotações,
// perfis, sessões, cor e arquivadas ficam lá). O banco do 0.1 é lido de uma cópia temporária, aberta só para leitura:
// mesmo aberto só para leitura, o SQLite cria e deixa -wal e -shm ao lado do arquivo, e a pasta do 0.1 não deve mudar.
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Resp } from '../shared/api.ts';
import { temTextoVisivel } from '../shared/nome.ts';
import type { Banco } from './db.ts';
import { verificarPastaProjeto } from './pasta-projeto.ts';

export const CHAVE_IMPORTACAO = 'importacao_0_1';

/** A marca gravada em config: a importação já foi feita, quando e com quantas. */
export interface ResultadoImportacao { quando: number; importadas: number; ignoradas: number }

interface Linha01 { name: unknown; path: unknown }

const NOME_MAX = 200;
const nomeDaPasta = (caminho: string): string => path.basename(caminho) || caminho;

/** As pastas não arquivadas do 0.1, na ordem dele. Lança se o banco não abre. */
function lerProjetos01(arquivo: string): Linha01[] {
  const pasta = mkdtempSync(path.join(tmpdir(), 'terminal-ia-importacao-'));
  try {
    const copia = path.join(pasta, 'terminal-ia.db');
    copyFileSync(arquivo, copia);
    // O que o 0.1 gravou e ainda não passou para o arquivo principal está no -wal. O -shm é só índice: o SQLite refaz.
    if (existsSync(`${arquivo}-wal`)) copyFileSync(`${arquivo}-wal`, `${copia}-wal`);
    const db = new DatabaseSync(copia, { readOnly: true });
    try {
      return db.prepare('SELECT name, path FROM projects WHERE archived = 0 ORDER BY sort_order, name').all() as unknown as Linha01[];
    } finally {
      db.close();
    }
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

/**
 * Roda uma vez: só sem a marca `importacao_0_1`. Sem banco do 0.1, grava a marca com zero. Banco que existe mas não abre
 * (travado, estragado): não grava a marca e tenta de novo na próxima abertura. Pasta que já está no v2 (a mesma, sem
 * olhar maiúsculas) fica como está e não conta; a que não passa em verificarPastaProjeto conta como ignorada. O v2 ordena
 * por último uso: a primeira pasta do 0.1 fica com o mais recente. Devolve a marca gravada, ou null se nada foi feito.
 */
export function importarPastas01(banco: Banco, arquivo01: string, agora: number, log: (m: string) => void): ResultadoImportacao | null {
  try {
    if (banco.obterConfig<unknown>(CHAVE_IMPORTACAO, null) !== null) return null;
    const linhas = existsSync(arquivo01) ? lerProjetos01(arquivo01) : [];
    return banco.emTransacao(() => {
      const ja = new Set(banco.listarProjetos().map((p) => p.caminho.toLowerCase()));
      let importadas = 0;
      let ignoradas = 0;
      for (const l of linhas) {
        const v = verificarPastaProjeto(l.path);
        if (!v.ok) { ignoradas++; continue; }
        if (ja.has(v.caminho.toLowerCase())) continue;
        ja.add(v.caminho.toLowerCase());
        const nome = typeof l.name === 'string' && temTextoVisivel(l.name) ? l.name.trim().slice(0, NOME_MAX) : nomeDaPasta(v.caminho);
        if (banco.inserirProjetoSeNovo(v.caminho, nome, agora - importadas)) importadas++;
      }
      const marca: ResultadoImportacao = { quando: agora, importadas, ignoradas };
      banco.salvarConfig(CHAVE_IMPORTACAO, marca);
      return marca;
    });
  } catch (erro) {
    log(`Não foi possível trazer as pastas do Terminal IA 0.1 (${arquivo01}): ${erro instanceof Error ? erro.message : String(erro)}`);
    return null;
  }
}

export interface ReceptorIpc { handle(canal: string, fn: (e: { sender: unknown }, ...args: unknown[]) => unknown): void }
export interface JanelaImportacao { isDestroyed(): boolean; webContents: unknown }

/** importacao:pendente: quantas pastas vieram nesta abertura, para o aviso; a tela pergunta uma vez ao abrir. */
export function registrarIpcImportacao(ipc: ReceptorIpc, janela: () => JanelaImportacao | null, pendente: () => number): void {
  ipc.handle('importacao:pendente', (e, ...args): Resp<number> => {
    const j = janela();
    if (!j || j.isDestroyed() || j.webContents !== e.sender) return { ok: false, erro: 'Janela inválida.' };
    if (args.length > 0) return { ok: false, erro: 'Pedido inválido.' };
    return { ok: true, dados: pendente() };
  });
}
