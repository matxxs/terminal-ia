// Os atalhos de pasta (junções do Windows, que não pedem administrador) que levam a conta extra do Claude às pastas agents, skills e
// commands da .claude da pessoa. Só a pasta da conta muda: a origem nunca é criada, mudada nem apagada. Nenhuma função aqui lança.
import { lstatSync, readlinkSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { ITENS_DA_CLAUDE, type AtalhoDaClaude, type ItemDaClaude } from '../../shared/contas.ts';

export const ITENS = ITENS_DA_CLAUDE;
/** 'erro': o atalho não pôde ser criado ou tirado; `mensagem` diz por quê. */
export type FeitoNoAtalho = AtalhoDaClaude | { item: ItemDaClaude; resultado: 'erro'; mensagem: string };

/** O Windows devolve o alvo da junção com \\?\ (ou \??\) na frente e barra no fim, e não diferencia maiúsculas. */
const PREFIXO_LONGO = /^(\\\\\?\\|\\\?\?\\)/;
function normalizar(caminho: string): string {
  const sem = path.resolve(caminho.replace(PREFIXO_LONGO, ''));
  return sem.replace(/[\\/]+$/, '').toLowerCase();
}
/** Os dois caminhos são o mesmo lugar, como o Windows os escreve. */
export const mesmoCaminho = (a: string, b: string): boolean => normalizar(a) === normalizar(b);

/**
 * O que há no lugar do atalho: nada, o atalho para `alvo` ou outra coisa (pasta ou arquivo da conta, atalho para outro lugar). Pelo
 * lstat, que não entra no atalho.
 */
function oQueHa(lugar: string, alvo: string): 'nada' | 'atalho' | 'outra' {
  const st = lstatSync(lugar, { throwIfNoEntry: false });
  if (st === undefined) return 'nada';
  if (!st.isSymbolicLink()) return 'outra';
  return mesmoCaminho(path.resolve(path.dirname(lugar), readlinkSync(lugar)), alvo) ? 'atalho' : 'outra';
}

const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));
function cadaItem(fazer: (item: ItemDaClaude) => AtalhoDaClaude): FeitoNoAtalho[] {
  return ITENS.map((item) => {
    try { return fazer(item); } catch (e) { return { item, resultado: 'erro', mensagem: mensagemDe(e) }; }
  });
}

/**
 * Em cada item: a origem sem a pasta, nada ('sem-origem'); o lugar vazio, cria o atalho; o atalho já lá, nada ('ligado'); qualquer
 * outra coisa no lugar fica como está ('conflito'). Pode rodar de novo: só cria o que falta.
 */
export function ligarAtalhos(origem: string, pastaConta: string): FeitoNoAtalho[] {
  return cadaItem((item) => {
    const alvo = path.join(origem, item);
    if (statSync(alvo, { throwIfNoEntry: false })?.isDirectory() !== true) return { item, resultado: 'sem-origem' };
    const lugar = path.join(pastaConta, item);
    const ha = oQueHa(lugar, alvo);
    if (ha === 'outra') return { item, resultado: 'conflito' };
    if (ha === 'nada') symlinkSync(alvo, lugar, 'junction');
    return { item, resultado: 'ligado' };
  });
}

/**
 * Tira só os atalhos que apontam para a origem ('desligado'); o resto fica ('intocado'). O unlink apaga só a entrada do atalho, sem entrar
 * nele, e no Windows recusa uma pasta de verdade: nunca rm/rmdir, que poderiam levar a pasta ou o que está dentro dela.
 */
export function desligarAtalhos(origem: string, pastaConta: string): FeitoNoAtalho[] {
  return cadaItem((item) => {
    const lugar = path.join(pastaConta, item);
    if (oQueHa(lugar, path.join(origem, item)) !== 'atalho') return { item, resultado: 'intocado' };
    unlinkSync(lugar);
    return { item, resultado: 'desligado' };
  });
}
