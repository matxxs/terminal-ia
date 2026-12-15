// O cano em que os processos dos testes do git ligam (git-preso.mjs, lento.mjs): quem está vivo se sabe pela ligação de cada um
// com o teste, nunca por número de processo (o Windows os reaproveita); ao fim, o teste desliga e todos saem.
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';

export interface Cano {
  env: { GIT_PRESO_CANO: string };
  /** Espera `quem` ligar (a última ligação dele é a que vale). */
  ligou(quem: string): Promise<void>;
  vivo(quem: string): boolean;
  /** Espera `quem` sair. */
  saiu(quem: string): Promise<void>;
  /** Deixa `quem` seguir (lento.mjs). */
  seguir(quem: string): void;
}

export async function abrirCano(t: TestContext): Promise<Cano> {
  const nome = process.platform === 'win32' ? `\\\\.\\pipe\\tia-git-${randomUUID()}` : path.join(tmpdir(), `tia-git-${randomUUID()}`);
  const ligados = new Map<string, Socket>();
  const esperando = new Map<string, () => void>();
  const servidor = createServer((s) => {
    s.on('error', () => {});
    s.once('data', (d) => { ligados.set(String(d), s); esperando.get(String(d))?.(); });
  });
  servidor.listen(nome);
  await once(servidor, 'listening');
  t.after(() => { for (const s of ligados.values()) s.destroy(); servidor.close(); });
  return {
    env: { GIT_PRESO_CANO: nome },
    ligou: (quem) => new Promise((f) => { if (ligados.has(quem) && !ligados.get(quem)!.closed) f(); else esperando.set(quem, f); }),
    vivo: (quem) => ligados.get(quem)?.closed === false,
    saiu: async (quem) => { const s = ligados.get(quem)!; if (!s.closed) await once(s, 'close'); },
    seguir: (quem) => { ligados.get(quem)!.write('siga'); },
  };
}
