// Apoio dos testes das contas: um Claude e um Codex de mentira (ia-falsa.mjs) numa pasta temporária, chamados direto (como um .exe) ou
// por um atalho .cmd. Nunca as IAs nem as pastas da pessoa.
import { randomUUID } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestContext } from 'node:test';
import { montarComando, type Ambiente, type Comando } from '../../src/main/chat/comando.ts';
import { espera, type Jeito } from './chat.ts';

const FALSA = fileURLToPath(new URL('./ia-falsa.mjs', import.meta.url));

export interface Resposta { saida?: string; erro?: string; codigo?: number; preso?: boolean; demora?: number; neto?: boolean }
export interface Chamada { ia: string; pedido: string; cwd: string; pasta: string; env: string[] }
export interface Ias {
  base: string;
  /** A pasta de dados do app. */
  raiz: string;
  /** A pasta da conta Principal de mentira. */
  principal: string;
  /** Só as IAs de mentira, o node e o Windows no PATH. */
  env: Ambiente;
  montar: (caminho: string, args: readonly string[], env: Ambiente) => Comando;
  /** O que a conta que abre nesta pasta responde; sem `pasta`, a Principal. */
  responder: (ia: 'claude' | 'codex', respostas: Record<string, Resposta>, pasta?: string) => void;
  chamadas: () => Chamada[];
  /** Quantos programas presos (e netos) estão vivos agora, e quantos já abriram. */
  vivos: () => number;
  abertos: () => number;
}

export const conectada = (email: string, org: string, plano: string = 'max'): Resposta =>
  ({ saida: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email, orgId: org, orgName: 'Empresa de mentira', subscriptionType: plano }) });

export function montarIas(t: TestContext, jeito: Jeito, instaladas: readonly string[] = ['claude', 'codex']): Ias {
  const base = mkdtempSync(path.join(tmpdir(), 'tia-contas-'));
  const pasta = (...p: string[]): string => { const d = path.join(base, ...p); mkdirSync(d, { recursive: true }); return d; };
  const bin = pasta('João (100%TEMP%) x');
  const principal = pasta('principal');
  const raiz = pasta('dados do app');
  for (const ia of instaladas) {
    if (jeito === 'cmd') writeFileSync(path.join(bin, `${ia}.cmd`), `@echo off\r\nnode "${FALSA}" ${ia} %*\r\n`);
    else writeFileSync(path.join(bin, `${ia}.exe`), '');
  }
  const cano = process.platform === 'win32' ? `\\\\.\\pipe\\tia-contas-${randomUUID()}` : path.join(base, 'cano');
  const ligacoes = new Set<Socket>();
  let abertos = 0;
  const servidor = createServer((s) => {
    abertos++;
    ligacoes.add(s);
    s.on('error', () => {});
    s.on('close', () => { ligacoes.delete(s); });
    s.resume();
  }).listen(cano);
  t.after(async () => {
    for (const s of ligacoes) s.destroy(); // quem ainda estiver vivo sai sozinho
    await new Promise((r) => { servidor.close(r); });
    await espera(50);
    rmSync(base, { recursive: true, force: true, maxRetries: 100, retryDelay: 100 });
  });
  const daPessoa = /^(PATH|CLAUDE.*|ANTHROPIC.*|NODE_.*|CODEX.*|OPENAI.*)$/i;
  const registro = path.join(base, 'chamadas.jsonl');
  return {
    base, raiz, principal,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !daPessoa.test(k))),
      PATH: [bin, path.dirname(process.execPath), path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')].join(path.delimiter),
      FALSO_PRINCIPAL: principal, FALSO_CHAMADAS: registro, FALSO_CANO: cano,
    },
    // O .exe de mentira é o próprio node com o roteiro na frente; o resto do comando é o de produção.
    montar: (caminho, args, env) => {
      if (path.dirname(caminho) !== bin) throw new Error('só abre programa da pasta do teste');
      const c = montarComando(caminho, args, env);
      return jeito === 'cmd' ? c : { ...c, arquivo: process.execPath, args: [FALSA, path.basename(caminho, '.exe'), ...c.args] };
    },
    responder: (ia, respostas, onde = principal) => { mkdirSync(onde, { recursive: true }); writeFileSync(path.join(onde, `${ia}.json`), JSON.stringify(respostas)); },
    chamadas: () => (existsSync(registro) ? readFileSync(registro, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Chamada) : []),
    vivos: () => ligacoes.size, abertos: () => abertos,
  };
}
