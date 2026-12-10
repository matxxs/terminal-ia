// Ramo git do projeto lido direto dos arquivos (<pasta>/.git/HEAD), sem executar o git.
// Leitura assíncrona: um disco lento nunca trava o processo principal.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i; // SHA-1 ou SHA-256
const LIMITE_BYTES = 64 * 1024; // HEAD e o arquivo .git têm poucas dezenas de bytes
export const LIMITE_NOME_RAMO = 80;

/**
 * Caminho de rede (\\servidor\pasta, //servidor/pasta) ou de dispositivo (\\?\, \\.\): nunca é lido.
 * Acessá-lo pode esperar o tempo limite da rede e enviar as credenciais do Windows (NTLM) ao servidor.
 * Mesma regra de pasta-projeto.ts.
 */
export function caminhoDeRede(p: string): boolean {
  return /^[\\/]{2}/.test(p);
}

function limitar(nome: string): string {
  const letras = Array.from(nome);
  return letras.length > LIMITE_NOME_RAMO ? letras.slice(0, LIMITE_NOME_RAMO).join('') + '…' : nome;
}

/** Conteúdo do HEAD -> nome do ramo (sem refs/heads/, até 80 caracteres), SHA curto de 7 se destacado, ou null. */
export function interpretarHead(conteudo: string): string | null {
  const t = conteudo.trim();
  const ref = /^ref:\s*(\S+)$/.exec(t);
  if (ref) {
    const r = ref[1]!;
    const nome = r.startsWith('refs/heads/') ? r.slice('refs/heads/'.length) : r;
    return nome ? limitar(nome) : null;
  }
  return SHA.test(t) ? t.slice(0, 7).toLowerCase() : null;
}

async function lerPequeno(arquivo: string): Promise<string | null> {
  const st = await stat(arquivo);
  if (!st.isFile() || st.size > LIMITE_BYTES) return null;
  return readFile(arquivo, 'utf8');
}

/**
 * Ramo atual de `pasta`. `.git` pasta: lê `.git/HEAD`; `.git` arquivo (worktree ou submódulo): segue a
 * linha `gitdir:` (relativa à pasta do projeto ou absoluta, só local). Sem git, gitdir de rede ou de
 * dispositivo, ou qualquer falha de leitura: null ("sem git").
 */
export async function lerRamoGit(pasta: string): Promise<string | null> {
  try {
    if (caminhoDeRede(pasta)) return null;
    const dotGit = path.join(pasta, '.git');
    const st = await stat(dotGit);
    let dirGit: string;
    if (st.isDirectory()) {
      dirGit = dotGit;
    } else {
      const m = /^gitdir:\s*(.+)$/m.exec((await lerPequeno(dotGit)) ?? '');
      if (!m) return null;
      const bruto = m[1]!.trim();
      if (caminhoDeRede(bruto)) return null;
      dirGit = path.resolve(pasta, bruto);
      if (caminhoDeRede(dirGit)) return null;
    }
    const head = await lerPequeno(path.join(dirGit, 'HEAD'));
    return head === null ? null : interpretarHead(head);
  } catch {
    return null;
  }
}
