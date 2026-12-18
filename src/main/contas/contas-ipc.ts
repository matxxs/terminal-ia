// Canais da tela "CLIs e modelos". O que vem da tela é conferido aqui, e nenhum erro leva o que a IA escreveu: pode ter o e-mail da pessoa.
// O atalho de pasta que não pôde ser criado ou tirado chega à tela pelo código do sistema, em português e sem caminho; o texto do
// sistema vai só para o registro.
import { randomUUID } from 'node:crypto';
import type { Resp } from '../../shared/api.ts';
import { ehEsforco, ehExtraDoClaude, ehIaDaTela, ehIdDeConta, temContas, type AtalhoDaClaude } from '../../shared/contas.ts';
import { canais, type JanelaChat, type ReceptorIpc } from '../chat/ipc.ts';
import { desfazerAtalhos, desligarAtalhos, ligarAtalhos, type FeitoNoAtalho } from './atalhos.ts';
import { ContaRecusada, SO_EXTRA_DO_CLAUDE, type BancoContas } from './banco-contas.ts';
import { garantirPasta, pastaDaConta } from './pasta.ts';
import type { LeitorDeIas } from './situacao.ts';

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const INVALIDO = falha('Pedido inválido.');
const SUMIU = falha('Esta conta não existe mais.');

/** Onde ficam as pastas das contas, a .claude da pessoa (a origem dos atalhos; pode lançar) e o registro do app. */
export interface ClaudeDasContas { raiz: string; origem: () => string; log: (mensagem: string) => void }

type Verbo = 'ligar' | 'desligar' | 'desfazer';
type FalhaNoAtalho = Extract<FeitoNoAtalho, { resultado: 'erro' }>;
/** O porquê, pelo código do sistema. */
function motivoDe(codigo: string | null, verbo: 'ligar' | 'desligar'): string {
  if (codigo === 'EPERM' || codigo === 'EACCES') return `o Windows não deixou ${verbo === 'ligar' ? 'criar' : 'tirar'} o atalho`;
  if (codigo === 'ENOENT') return 'a pasta não foi encontrada';
  return 'erro inesperado';
}
/** Cada atalho que não pôde ser criado ou tirado vai para o registro, com o texto do sistema; devolve o primeiro. */
function registrarFalhas(feitos: readonly FeitoNoAtalho[], verbo: Verbo, contaId: string, log: (m: string) => void): FalhaNoAtalho | undefined {
  const falhas = feitos.filter((f): f is FalhaNoAtalho => f.resultado === 'erro');
  for (const f of falhas) log(`não deu para ${verbo} ${f.item} na conta ${contaId}: ${f.mensagem}`);
  return falhas[0];
}
/** O primeiro atalho que não pôde ser criado ou tirado, no texto da tela; null: nenhum. */
function textoDaFalha(feitos: readonly FeitoNoAtalho[], verbo: 'ligar' | 'desligar', contaId: string, log: (m: string) => void): string | null {
  const f = registrarFalhas(feitos, verbo, contaId, log);
  return f ? `Não deu para ${verbo} ${f.item}: ${motivoDe(f.codigo, verbo)}.` : null;
}
/** O que vai para a tela: item e resultado. */
const paraATela = (feitos: readonly FeitoNoAtalho[]): AtalhoDaClaude[] =>
  feitos.flatMap((f) => (f.resultado === 'erro' ? [] : [{ item: f.item, resultado: f.resultado }]));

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
  ipc: ReceptorIpc,
  contas: Pick<BancoContas, 'listar' | 'obter' | 'criar' | 'renomear' | 'definirModelo' | 'definirEsforco' | 'dasPastas' | 'definirDoProjeto' | 'dosChats' | 'definirDoChat'
    | 'usaClaudeDoUsuario' | 'definirClaudeDoUsuario'>,
  leitor: LeitorDeIas, janela: () => JanelaChat | null, claude: ClaudeDasContas,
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
  canal('claudeDoUsuario', 'Não deu para ler esta opção.', (id, ...mais) => {
    if (!ehIdDeConta(id) || mais.length > 0) return INVALIDO;
    const conta = contas.obter(id);
    if (!conta) return SUMIU;
    if (!ehExtraDoClaude(conta)) return falha(SO_EXTRA_DO_CLAUDE);
    return ok({ usar: contas.usaClaudeDoUsuario(id), origem: claude.origem() });
  });
  // Aplica antes de gravar: a escolha gravada é a que está no disco. Só a pasta da conta muda (atalhos.ts).
  canal('usarClaudeDoUsuario', 'Não deu para gravar esta opção.', (id, usar, ...mais) => {
    if (!ehIdDeConta(id) || typeof usar !== 'boolean' || mais.length > 0) return INVALIDO;
    const conta = contas.obter(id);
    if (!conta) return SUMIU;
    if (!ehExtraDoClaude(conta)) return falha(SO_EXTRA_DO_CLAUDE);
    const origem = claude.origem();
    if (!usar) {
      const feitos = desligarAtalhos(origem, pastaDaConta(claude.raiz, conta)!);
      const motivo = textoDaFalha(feitos, 'desligar', id, claude.log);
      return motivo !== null ? falha(motivo) : gravar(() => (contas.definirClaudeDoUsuario(id, false) === null ? null : paraATela(feitos)));
    }
    const jaLigada = contas.usaClaudeDoUsuario(id);
    const pasta = garantirPasta(claude.raiz, conta)!;
    const feitos = ligarAtalhos(origem, pasta);
    // Desligada no banco, o pedido que não vinga tira de novo os atalhos que ele criou. Já ligada, nada sai: o banco continua dizendo
    // ligada, e o próximo terminal criaria os atalhos de novo.
    const desfazer = (): void => { if (!jaLigada) registrarFalhas(desfazerAtalhos(origem, pasta, feitos), 'desfazer', id, claude.log); };
    const motivo = textoDaFalha(feitos, 'ligar', id, claude.log);
    if (motivo !== null) {
      desfazer();
      return falha(motivo);
    }
    let r: Resp<AtalhoDaClaude[]>;
    try {
      r = gravar(() => (contas.definirClaudeDoUsuario(id, true) === null ? null : paraATela(feitos)));
    } catch (e) {
      desfazer(); // o banco falhou: o canal responde o texto dele
      throw e;
    }
    if (!r.ok) desfazer();
    return r;
  });
  canal('sair', 'Não deu para sair desta conta. Tente de novo.', async (id) => {
    if (!ehIdDeConta(id)) return INVALIDO;
    if (!contas.obter(id)) return SUMIU;
    return (await leitor.sair(id)) ? ok(null) : falha('Não deu para sair desta conta. Tente de novo.');
  });
}
