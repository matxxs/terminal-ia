// Cores por linguagem para a aba de leitura: qual linguagem é o arquivo (pelo nome, pela extensão ou pelo #!) e os pedaços
// coloridos de cada linha. Pura: testada em test/sintaxe.test.ts. O motor está em sintaxe-motor.ts e as linguagens, numa
// tabela, em linguagens.ts.
import { TABELA } from './linguagens.ts';
import { motor, type Linguagem, type Pedaco } from './sintaxe-motor.ts';

export type { Classe, Linguagem, Pedaco } from './sintaxe-motor.ts';

const lista = (s = ''): string[] => s.split(/\s+/).filter(Boolean);
const POR_EXTENSAO = new Map<string, Linguagem>();
const POR_NOME = new Map<string, Linguagem>();
const POR_INTERPRETE = new Map<string, Linguagem>();
for (const e of TABELA) {
  const ling: Linguagem = { nome: e.nome, colorir: typeof e.cfg === 'function' ? e.cfg : motor(e.cfg) };
  for (const x of lista(e.extensoes)) POR_EXTENSAO.set(x, ling);
  for (const x of lista(e.nomes)) POR_NOME.set(x, ling);
  for (const x of lista(e.interpretes)) POR_INTERPRETE.set(x, ling);
}

/** O programa que a primeira linha "#!" chama ("#!/usr/bin/env python3" → "python"). */
function interpreteDo(primeira: string): string | null {
  const m = /^#!\s*(\S+)(?:\s+(.*))?$/.exec(primeira.trim());
  if (!m) return null;
  let prog = m[1]!.split(/[\\/]/).pop()!;
  if (prog === 'env') prog = (m[2] ?? '').split(/\s+/).find((a) => a && !a.startsWith('-') && !a.includes('=')) ?? '';
  return prog.toLowerCase().replace(/\.exe$/, '').replace(/[\d.]+$/, '') || null;
}

/**
 * A linguagem do arquivo: pelo nome (Dockerfile, Makefile, .env.local), pela extensão ou, sem extensão conhecida, pelo
 * programa da primeira linha "#!". null: sem cor ("Texto simples"); o arquivo abre do mesmo jeito.
 */
export function linguagemDoArquivo(nome: string, primeiraLinha = ''): Linguagem | null {
  const n = nome.toLowerCase();
  const porNome = POR_NOME.get(n) ?? (n.startsWith('.env.') ? POR_NOME.get('.env') : undefined)
    ?? (/^(?:docker|container)file\./.test(n) ? POR_NOME.get('dockerfile') : undefined);
  if (porNome) return porNome;
  const ext = /\.([^.]+)$/.exec(n)?.[1];
  const porExtensao = ext === undefined ? undefined : POR_EXTENSAO.get(ext);
  if (porExtensao) return porExtensao;
  const prog = interpreteDo(primeiraLinha);
  return (prog && POR_INTERPRETE.get(prog)) || null;
}

/** As linguagens que o app colore, na ordem da tabela (para a documentação e os testes). */
export const LINGUAGENS: readonly string[] = [...new Set(TABELA.map((e) => e.nome))];

export const SEM_LINGUAGEM = 'Texto simples';

/** Pedaços de cada linha; sem linguagem, cada linha é um pedaço só, sem cor. */
export function colorir(linhas: readonly string[], ling: Linguagem | null): Pedaco[][] {
  return ling ? ling.colorir(linhas) : linhas.map((l): Pedaco[] => (l ? [['', l]] : []));
}
