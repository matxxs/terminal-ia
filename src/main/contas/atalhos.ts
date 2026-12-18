// Os atalhos de pasta (junções do Windows, que não pedem administrador) que levam a conta extra do Claude às pastas agents, skills e
// commands da .claude da pessoa. Só a pasta da conta muda: a origem nunca é criada, mudada nem apagada. Nenhuma função aqui lança.
// O "apagar tudo" do desinstalador tira estes atalhos antes de apagar a pasta de dados (build/installer.nsh).
import { lstatSync, readlinkSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { ITENS_DA_CLAUDE, type AtalhoDaClaude, type ItemDaClaude } from '../../shared/contas.ts';

export const ITENS = ITENS_DA_CLAUDE;
/**
 * `criado`: o atalho nasceu nesta chamada (só no ligar; desfazerAtalhos tira só esses). 'erro': o atalho não pôde ser criado ou tirado;
 * `codigo` é o do sistema (EPERM, ENOENT…; null: sem código) e `mensagem`, o texto dele, em inglês e com caminhos: só para o registro.
 */
export type FeitoNoAtalho = (AtalhoDaClaude & { criado?: boolean }) | { item: ItemDaClaude; resultado: 'erro'; codigo: string | null; mensagem: string };

/** O Windows devolve o alvo da junção com \\?\ (ou \??\) na frente e barra no fim, e não diferencia maiúsculas. */
const PREFIXO_LONGO = /^(\\\\\?\\|\\\?\?\\)/;
function normalizar(caminho: string): string {
  const sem = path.resolve(caminho.replace(PREFIXO_LONGO, ''));
  return sem.replace(/[\\/]+$/, '').toLowerCase();
}
/** Os dois caminhos são o mesmo lugar, como o Windows os escreve. */
export const mesmoCaminho = (a: string, b: string): boolean => normalizar(a) === normalizar(b);

/**
 * O que há no lugar do atalho: nada, o atalho para `alvo`, um atalho para outro lugar, ou outra coisa (pasta ou arquivo da conta). Pelo
 * lstat, que não entra no atalho.
 */
function oQueHa(lugar: string, alvo: string): 'nada' | 'atalho' | 'outro-lugar' | 'da-conta' {
  const st = lstatSync(lugar, { throwIfNoEntry: false });
  if (st === undefined) return 'nada';
  if (!st.isSymbolicLink()) return 'da-conta';
  return mesmoCaminho(path.resolve(path.dirname(lugar), readlinkSync(lugar)), alvo) ? 'atalho' : 'outro-lugar';
}

const codigoDe = (e: unknown): string | null => {
  const c = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  return typeof c === 'string' ? c : null;
};
const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));
function cadaItem(fazer: (item: ItemDaClaude) => FeitoNoAtalho): FeitoNoAtalho[] {
  return ITENS.map((item) => {
    try { return fazer(item); } catch (e) { return { item, resultado: 'erro', codigo: codigoDe(e), mensagem: mensagemDe(e) }; }
  });
}

/**
 * Em cada item: a origem sem a pasta, nada ('sem-origem'); o lugar vazio, cria o atalho; o atalho já lá, nada ('ligado'); qualquer
 * outra coisa no lugar fica como está ('conflito'). Pode rodar de novo: só cria o que falta. A origem relativa (CLAUDE_CONFIG_DIR=cfg)
 * vale a partir de onde o app roda: o atalho sempre recebe o caminho completo, que o Windows leria a partir da pasta da conta.
 */
export function ligarAtalhos(origem: string, pastaConta: string): FeitoNoAtalho[] {
  return cadaItem((item) => {
    const alvo = path.resolve(origem, item);
    if (statSync(alvo, { throwIfNoEntry: false })?.isDirectory() !== true) return { item, resultado: 'sem-origem' };
    const lugar = path.join(pastaConta, item);
    const ha = oQueHa(lugar, alvo);
    if (ha === 'da-conta' || ha === 'outro-lugar') return { item, resultado: 'conflito' };
    if (ha === 'nada') symlinkSync(alvo, lugar, 'junction');
    return { item, resultado: 'ligado', criado: ha === 'nada' };
  });
}

/**
 * Tira o atalho do item se ele aponta para a origem ('desligado'); o que aponta para outro lugar fica ('outro-lugar'), e o resto também
 * ('intocado'). O unlink apaga só a entrada do atalho, sem entrar nele, e no Windows recusa uma pasta de verdade: nunca rm/rmdir, que
 * poderiam levar a pasta ou o que está dentro dela.
 */
function tirar(origem: string, pastaConta: string, item: ItemDaClaude): FeitoNoAtalho {
  const lugar = path.join(pastaConta, item);
  const ha = oQueHa(lugar, path.resolve(origem, item));
  if (ha === 'outro-lugar') return { item, resultado: 'outro-lugar' };
  if (ha !== 'atalho') return { item, resultado: 'intocado' };
  unlinkSync(lugar);
  return { item, resultado: 'desligado' };
}

/** Tira os atalhos que apontam para a origem (tirar). */
export function desligarAtalhos(origem: string, pastaConta: string): FeitoNoAtalho[] {
  return cadaItem((item) => tirar(origem, pastaConta, item));
}

/** Volta o que um ligarAtalhos fez: tira só os atalhos que ele criou (`criado`); o resto fica ('intocado'). */
export function desfazerAtalhos(origem: string, pastaConta: string, feitos: readonly FeitoNoAtalho[]): FeitoNoAtalho[] {
  const criados = new Set(feitos.filter((f) => 'criado' in f && f.criado === true).map((f) => f.item));
  return cadaItem((item) => (criados.has(item) ? tirar(origem, pastaConta, item) : { item, resultado: 'intocado' }));
}
