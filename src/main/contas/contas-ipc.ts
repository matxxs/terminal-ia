// Canais da tela "CLIs e modelos". O que vem da tela é conferido aqui, e nenhum erro leva o que a IA escreveu: pode ter o e-mail da pessoa.
import { randomUUID } from 'node:crypto';
import type { Resp } from '../../shared/api.ts';
import { ehEsforco, ehIaDaTela, ehIdDeConta, temContas } from '../../shared/contas.ts';
import { canais, type JanelaChat, type ReceptorIpc } from '../chat/ipc.ts';
import { ContaRecusada, type BancoContas } from './banco-contas.ts';
import type { LeitorDeIas } from './situacao.ts';

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const INVALIDO = falha('Pedido inválido.');
const SUMIU = falha('Esta conta não existe mais.');

/** O que o banco recusou chega à tela com o texto dele; null: a conta não existe. */
function gravar<T>(fazer: () => T | null): Resp<T> {
  try {
    const r = fazer();
    return r === null ? SUMIU : ok(r);
  } catch (e) {
    if (e instanceof ContaRecusada) return falha(e.message);
    throw e;
  }
}

export function registrarIpcContas(
  ipc: ReceptorIpc, contas: Pick<BancoContas, 'listar' | 'obter' | 'criar' | 'renomear' | 'definirModelo' | 'definirEsforco' | 'dasPastas' | 'definirDoProjeto' | 'dosChats' | 'definirDoChat'>, leitor: LeitorDeIas, janela: () => JanelaChat | null,
): void {
  const canal = canais(ipc, 'contas', janela);

  canal('listar', 'Não deu para ler as contas.', (...args) => (args.length === 0 ? ok(contas.listar()) : INVALIDO));
  canal('versao', 'Não deu para ler a versão.', async (ia, ...mais) => (ehIaDaTela(ia) && mais.length === 0 ? ok(await leitor.versao(ia)) : INVALIDO));
  canal('modelos', 'Não deu para ler os modelos.', async (ia, ...mais) => (ehIaDaTela(ia) && mais.length === 0 ? ok(await leitor.modelos(ia)) : INVALIDO));
  canal('situacao', 'Não deu para conferir esta conta.', async (id, ...mais) => {
    if (!ehIdDeConta(id) || mais.length > 0) return INVALIDO;
    const s = await leitor.situacao(id);
    return s ? ok(s) : SUMIU;
  });
  canal('criar', 'Não deu para adicionar a conta.', (nova) => {
    const { ia, nome } = (nova ?? {}) as { ia?: unknown; nome?: unknown };
    if (typeof ia !== 'string' || !temContas(ia) || typeof nome !== 'string') return INVALIDO;
    return gravar(() => contas.criar({ id: randomUUID(), ia, nome }));
  });
  canal('renomear', 'Não deu para renomear a conta.', (id, nome) => (ehIdDeConta(id) && typeof nome === 'string' ? gravar(() => contas.renomear(id, nome)) : INVALIDO));
  canal('modelo', 'Não deu para gravar o modelo.', async (id, modelo) => {
    if (!ehIdDeConta(id) || (modelo !== null && typeof modelo !== 'string')) return INVALIDO;
    const conta = contas.obter(id);
    if (!conta) return SUMIU;
    const aceitos = conta.esforco === null ? [] : await leitor.esforcos(conta.ia, modelo); // sem esforço, não há o que conferir
    return gravar(() => contas.definirModelo(id, modelo, aceitos));
  });
  canal('esforco', 'Não deu para gravar o esforço.', async (id, esforco, ...mais) => {
    if (!ehIdDeConta(id) || (esforco !== null && !ehEsforco(esforco)) || mais.length > 0) return INVALIDO;
    const conta = contas.obter(id);
    if (!conta) return SUMIU;
    if (esforco !== null && !(await leitor.esforcos(conta.ia, conta.modelo)).includes(esforco)) return falha('Este nível de esforço não vale para o modelo escolhido.');
    return gravar(() => contas.definirEsforco(id, esforco));
  });
  canal('dasPastas', 'Não deu para ler as contas das pastas.', (...args) => (args.length === 0 ? ok(contas.dasPastas()) : INVALIDO));
  canal('definirDaPasta', 'Não deu para gravar a conta da pasta.', (projetoId, ia, id, ...mais) => {
    if (typeof projetoId !== 'number' || !Number.isInteger(projetoId) || typeof ia !== 'string' || !temContas(ia) || !ehIdDeConta(id) || mais.length > 0) return INVALIDO;
    return contas.definirDoProjeto(projetoId, ia, id) ? ok(null) : falha('Esta conta ou esta pasta não existe mais.');
  });
  canal('doChat', 'Não deu para ler a conta do Chat.', (...args) => (args.length === 0 ? ok(contas.dosChats()) : INVALIDO));
  canal('definirDoChat', 'Não deu para gravar a conta do Chat.', (ia, id, ...mais) => {
    if (typeof ia !== 'string' || !temContas(ia) || !ehIdDeConta(id) || mais.length > 0) return INVALIDO;
    return contas.definirDoChat(ia, id) ? ok(null) : SUMIU;
  });
  canal('sair', 'Não deu para sair desta conta. Tente de novo.', async (id) => {
    if (!ehIdDeConta(id)) return INVALIDO;
    if (!contas.obter(id)) return SUMIU;
    return (await leitor.sair(id)) ? ok(null) : falha('Não deu para sair desta conta. Tente de novo.');
  });
}
