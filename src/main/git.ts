// Ramo git do projeto lido direto dos arquivos (<pasta>/.git/HEAD), sem executar o git.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i; // SHA-1 ou SHA-256
const LIMITE_BYTES = 64 * 1024; // HEAD e o arquivo .git têm poucas dezenas de bytes

/** Conteúdo do HEAD -> nome do ramo (sem refs/heads/), SHA curto de 7 se destacado, ou null. */
export function interpretarHead(conteudo: string): string | null {
  const t = conteudo.trim();
  const ref = /^ref:\s*(\S+)$/.exec(t);
  if (ref) {
    const r = ref[1]!;
    return r.startsWith('refs/heads/') ? r.slice('refs/heads/'.length) || null : r;
  }
  return SHA.test(t) ? t.slice(0, 7).toLowerCase() : null;
}

function lerPequeno(arquivo: string): string | null {
  const st = statSync(arquivo);
  if (!st.isFile() || st.size > LIMITE_BYTES) return null;
  return readFileSync(arquivo, 'utf8');
}

/**
 * Ramo atual de `pasta`. `.git` pasta: lê `.git/HEAD`; `.git` arquivo (worktree ou submódulo): segue a
 * linha `gitdir:` (relativa à pasta do projeto ou absoluta). Sem git ou qualquer falha de leitura: null.
 */
export function lerRamoGit(pasta: string): string | null {
  try {
    const dotGit = path.join(pasta, '.git');
    const st = statSync(dotGit);
    let dirGit: string;
    if (st.isDirectory()) {
      dirGit = dotGit;
    } else {
      const m = /^gitdir:\s*(.+)$/m.exec(lerPequeno(dotGit) ?? '');
      if (!m) return null;
      dirGit = path.resolve(pasta, m[1]!.trim());
    }
    const head = lerPequeno(path.join(dirGit, 'HEAD'));
    return head === null ? null : interpretarHead(head);
  } catch {
    return null;
  }
}
