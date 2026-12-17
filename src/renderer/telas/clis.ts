// Tela "CLIs e modelos", como no desenho da pessoa: um cartão por conta, com "Gerenciar" (nome, entrar e sair, modelo e esforço) ou
// "Como instalar", e o cartão "+ Adicionar conta". As contas aparecem na hora, sem depender da procura das IAs; a procura, a versão, a
// situação e os modelos chegam depois, e a resposta de uma leitura antiga, ou que chega com a tela fechada, é descartada.
import type { CliInfo, Resp } from '../../shared/api.ts';
import { IAS_DA_TELA, temContas, type Conta, type ContasDoChat, type IaComConta, type IaDaTela, type ModeloIa, type SituacaoConta } from '../../shared/contas.ts';
import { NOME_DA_CLI } from '../../shared/nome-terminal.ts';
import { avisar } from '../componentes/avisos.ts';
import { botao, el, trocarConteudo } from '../componentes/dom.ts';
import { modalAberto } from '../componentes/modal.ts';
import { montarCartao, type CartaoMontado } from './clis-cartao.ts';
import { abrirGerenciar, type PainelDasContas } from './clis-gerenciar.ts';
import { abrirAdicionar, abrirComoInstalar } from './clis-janelas.ts';
import { ondeAdicionar, porQueNaoAdicionar, type DadosDaConta } from './clis-logica.ts';
import { entrar, loginQueAcabou, sair, SEM_PROJETO, type ContextoLogin } from './clis-login.ts';
import { contasDoApp } from '../contas-estado.ts';

export type ContextoClis = ContextoLogin;

/** null: a chamada falhou. */
async function pedir<T>(p: Promise<Resp<T>>): Promise<T | null> {
  try { const r = await p; return r.ok ? r.dados : null; } catch { return null; }
}
const semResposta = (contaId: string): SituacaoConta => ({ contaId, conexao: 'desconhecida', email: null, plano: null, mesmaQue: null });
const SEM_MODELOS: readonly ModeloIa[] = Object.freeze([]);

export function montarClis(raiz: HTMLElement, ctx: ContextoClis): () => void {
  const api = window.api.contas;
  const tela = el('section', 'cf cl');
  tela.setAttribute('aria-labelledby', 'cl-titulo');
  const h1 = el('h1', undefined, 'CLIs e modelos');
  h1.id = 'cl-titulo';
  const textos = el('div', 'tela-textos');
  textos.append(h1, el('p', 'tela-sub', 'O app não inclui modelos: ele roda as CLIs instaladas no seu computador, com as suas contas.'));
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos);
  const h2 = el('h2', 'cl-secao-t', 'CLIs e contas');
  h2.id = 'cl-contas-t';
  const atualizar = botao('btn', 'Atualizar', () => { void aoAtualizar(); });
  atualizar.id = 'cl-atualizar';
  const topo = el('div', 'cl-secao-topo');
  topo.append(h2, atualizar);
  const falha = el('div', 'cl-falha');
  const grade = el('div', 'cl-grade');
  const secao = el('section', 'cl-secao');
  secao.setAttribute('aria-labelledby', h2.id);
  secao.append(topo, falha, grade);
  tela.append(cabeca, secao);
  trocarConteudo(raiz, tela);

  // ---------- o que a tela sabe ----------
  let viva = true;
  let contas: Conta[] = [];
  /** null: procurando as IAs no computador. */
  let clis: CliInfo[] | null = null;
  const versoes = new Map<IaDaTela, string | null>();
  const situacoes = new Map<string, SituacaoConta>();
  const modelos = new Map<IaDaTela, readonly ModeloIa[]>();
  const andamento = new Map<string, 'abrindo' | 'saindo'>();
  const cartoes = new Map<string, CartaoMontado>();
  const ouvintes = new Set<() => void>();
  /** Como o banco devolveu, ou como a pessoa acabou de marcar; null: ainda não deu para ler, e as caixas não aparecem. */
  let doChat: ContasDoChat | null = null;
  /** Quantas vezes a pessoa marcou em cada IA: a leitura que começou antes não desfaz a marcação. */
  const marcacoes: Record<IaComConta, number> = { claude: 0, codex: 0 };
  /** A conta do Chat nesta IA; a que não está na lista (saiu do app) é a Principal, como no main. */
  const contaDoChat = (ia: IaComConta, chat: ContasDoChat): string => (contas.some((c) => c.id === chat[ia]) ? chat[ia] : ia);

  /** null também com a tela fechada: a janela "Gerenciar" fecha junto. */
  function dados(id: string): DadosDaConta | null {
    const conta = viva ? contas.find((c) => c.id === id) : undefined;
    if (conta === undefined) return null;
    return {
      conta, varias: contas.filter((c) => c.ia === conta.ia).length > 1, cli: clis?.find((c) => c.tipo === conta.ia) ?? null,
      versao: versoes.get(conta.ia), situacao: situacoes.get(id) ?? null, modelos: modelos.get(conta.ia) ?? SEM_MODELOS, andamento: andamento.get(id) ?? null,
      noChat: doChat === null || !temContas(conta.ia) ? null : contaDoChat(conta.ia, doChat) === id,
    };
  }

  const adicionar = el('button', 'cl-adicionar');
  adicionar.type = 'button';
  adicionar.id = 'cl-adicionar';
  const porQueNao = el('span', 'cl-adicionar-motivo');
  porQueNao.id = 'cl-adicionar-motivo';
  adicionar.append(el('span', undefined, '+ Adicionar conta'), porQueNao);
  adicionar.addEventListener('click', () => {
    if (adicionar.getAttribute('aria-disabled') !== 'true') abrirAdicionar(contas, clis, aoCriar);
  });

  function pintar(): void {
    for (const [id, c] of cartoes) { const d = dados(id); if (d !== null) c.pintar(d); }
    const motivo = porQueNaoAdicionar(ondeAdicionar(contas, clis));
    porQueNao.textContent = motivo ?? '';
    if (motivo === null) { adicionar.removeAttribute('aria-disabled'); adicionar.removeAttribute('aria-describedby'); }
    else { adicionar.setAttribute('aria-disabled', 'true'); adicionar.setAttribute('aria-describedby', porQueNao.id); }
    for (const f of ouvintes) f();
  }
  function montarGrade(): void {
    cartoes.clear();
    for (const c of contas) {
      cartoes.set(c.id, montarCartao(c.id, (qual) => {
        if (qual === 'Como instalar') abrirComoInstalar(c.ia); else abrirGerenciar(c.id, painel);
      }, (marcar) => { void usarNoChat(c.id, marcar); }));
    }
    grade.replaceChildren(...[...cartoes.values()].map((c) => c.el), adicionar);
    pintar();
  }

  // ---------- leitura ----------
  const leiturasDaIa = new Map<IaDaTela, number>();
  /** Todas as contas da IA: o aviso de conta repetida depende das outras. */
  async function lerSituacoes(ia: IaDaTela): Promise<void> {
    const esta = (leiturasDaIa.get(ia) ?? 0) + 1;
    leiturasDaIa.set(ia, esta);
    const vale = (): boolean => viva && leiturasDaIa.get(ia) === esta;
    const daIa = contas.filter((c) => c.ia === ia);
    for (const c of daIa) situacoes.delete(c.id);
    pintar();
    await Promise.all(daIa.map(async (c) => {
      const s = await pedir(api.situacao(c.id));
      if (vale()) { situacoes.set(c.id, s ?? semResposta(c.id)); pintar(); }
    }));
  }

  let leitura = 0;
  /** Devolve se esta leitura chegou ao fim sem outra tomar o lugar dela. */
  async function carregar(): Promise<boolean> {
    const esta = ++leitura;
    const vale = (): boolean => viva && esta === leitura;
    const desde = { ...marcacoes };
    atualizar.setAttribute('aria-disabled', 'true');
    try {
      const [lista, chat] = await Promise.all([pedir(api.listar()), pedir(api.doChat())]);
      if (!vale()) return false;
      if (lista === null) {
        const msg = el('p', 'tela-sub', 'Não deu para ler as contas.');
        msg.setAttribute('role', 'alert');
        falha.replaceChildren(msg, botao('btn', 'Tentar de novo', () => { atualizar.focus(); void carregar(); }));
        return true;
      }
      falha.replaceChildren();
      const mesmas = lista.length === contas.length && lista.every((c, i) => c.id === contas[i]!.id);
      contas = lista;
      if (chat !== null) { // sem ler, fica o que a tela já sabia
        const agora = doChat;
        doChat = agora === null ? chat : { claude: marcacoes.claude === desde.claude ? chat.claude : agora.claude, codex: marcacoes.codex === desde.codex ? chat.codex : agora.codex };
      }
      clis = null;
      versoes.clear();
      situacoes.clear();
      modelos.clear();
      if (mesmas) pintar(); else montarGrade(); // os mesmos cartões: o foco fica onde estava
      if (contasDoApp.daIa('claude').length === 0) void contasDoApp.recarregar(); // a leitura da abertura do app falhou: volta aqui

      let achadas: CliInfo[];
      try { achadas = await window.api.clis.detectar(); } catch { achadas = IAS_DA_TELA.map((tipo) => ({ tipo, nome: '', caminho: null, emDuvida: true })); }
      if (!vale()) return false;
      clis = achadas;
      pintar();
      const instaladas = IAS_DA_TELA.filter((ia) => achadas.find((c) => c.tipo === ia)?.caminho);
      await Promise.all([
        ...instaladas.map((ia) => pedir(api.versao(ia)).then((v) => { if (vale()) { versoes.set(ia, v); pintar(); } })),
        ...instaladas.filter(temContas).map((ia) => pedir(api.modelos(ia)).then((m) => { if (vale()) { modelos.set(ia, m ?? SEM_MODELOS); pintar(); } })),
        ...instaladas.filter(temContas).map((ia) => lerSituacoes(ia)),
      ]);
      return vale();
    } finally {
      if (vale()) atualizar.removeAttribute('aria-disabled');
    }
  }
  async function aoAtualizar(): Promise<void> {
    if (atualizar.getAttribute('aria-disabled') === 'true') return;
    if (await carregar()) avisar('Situação das contas atualizada.', 'fala');
  }

  // ---------- "Usar no chat" ----------
  /**
   * Uma conta por IA. Desmarcar a extra devolve o Chat à Principal; a Principal desmarcada volta marcada, com o motivo. A caixa muda
   * na hora; se não gravar, volta e a falha é avisada.
   */
  async function usarNoChat(id: string, marcar: boolean): Promise<void> {
    const conta = contas.find((c) => c.id === id);
    if (conta === undefined || !temContas(conta.ia) || doChat === null) return;
    const ia = conta.ia;
    const antes = contaDoChat(ia, doChat);
    const nova = marcar ? id : ia;
    const cli = NOME_DA_CLI[ia];
    if (nova === antes) {
      pintar();
      if (!marcar) avisar(`O Chat do ${cli} sempre usa uma conta. Para trocar, marque "Usar no chat" em outra.`, 'info', 'cl-chat-uma');
      return;
    }
    doChat = { ...doChat, [ia]: nova };
    marcacoes[ia]++;
    pintar();
    let r: Resp<null>;
    try { r = await api.definirDoChat(ia, nova); } catch { r = { ok: false, erro: 'Não deu para gravar a conta do Chat.' }; }
    if (r.ok) {
      const nome = contas.find((c) => c.id === nova)?.nome ?? 'Principal';
      avisar(`As próximas perguntas do Chat ao ${cli} vão para a conta ${nome}.`, 'fala', 'cl-chat-gravou');
      return;
    }
    if (viva && doChat?.[ia] === nova) { doChat = { ...doChat, [ia]: antes }; pintar(); }
    avisar(r.erro, 'erro');
  }

  // ---------- o que as janelas fazem ----------
  function aoCriar(conta: Conta): void {
    void contasDoApp.recarregar(); // o "+" e as abas de todas as pastas, mesmo com esta tela já fechada
    if (!viva) return;
    const ultimo = contas.findLastIndex((c) => c.ia === conta.ia);
    contas = [...contas.slice(0, ultimo + 1), conta, ...contas.slice(ultimo + 1)];
    situacoes.set(conta.id, { ...semResposta(conta.id), conexao: 'falta-entrar' }); // ela acabou de nascer: não há o que perguntar à IA
    montarGrade();
    if (!modalAberto()) cartoes.get(conta.id)?.focar();
  }
  const painel: PainelDasContas = {
    dados,
    ouvir(aoMudar) { ouvintes.add(aoMudar); return () => { ouvintes.delete(aoMudar); }; },
    trocar(conta) {
      void contasDoApp.recarregar(); // o nome novo chega ao "+" e às abas, mesmo com esta tela já fechada
      const antes = contas.find((c) => c.id === conta.id);
      if (antes === undefined || !viva) return;
      contas = contas.map((c) => (c.id === conta.id ? conta : c));
      if (antes.nome !== conta.nome) { // o aviso de conta repetida segue o nome novo
        for (const [id, s] of situacoes) if (s.mesmaQue === antes.nome) situacoes.set(id, { ...s, mesmaQue: conta.nome });
      }
      pintar();
    },
    entrar(conta) {
      if (ctx.projetoAtivo() === null) return SEM_PROJETO;
      if (andamento.has(conta.id)) return null; // a aba já está abrindo
      andamento.set(conta.id, 'abrindo');
      pintar();
      void entrar(ctx, conta).finally(() => { andamento.delete(conta.id); if (viva) pintar(); });
      return null;
    },
    sair(conta) {
      if (andamento.has(conta.id)) return;
      void sair(ctx, conta, () => { andamento.set(conta.id, 'saindo'); pintar(); }).then((fim) => {
        andamento.delete(conta.id);
        if (!viva) return;
        pintar();
        if (fim !== 'desistiu') void lerSituacoes(conta.ia);
      });
    },
  };

  // A pessoa pode voltar para cá antes de o login acabar no navegador. Quem volta depois já encontra tudo lido de novo.
  const parar = window.api.aoEvento((e) => {
    if (e.tipo !== 'terminal.estado' || (e.estado !== 'encerrado' && e.estado !== 'indisponivel')) return;
    const ia = loginQueAcabou(e.terminalId);
    if (ia !== null) void lerSituacoes(ia);
  });
  carregar().catch(() => { avisar('Não deu para ler as contas.', 'erro'); });
  return () => {
    viva = false;
    parar();
    for (const f of [...ouvintes]) f(); // a aba do login abriu com "Gerenciar" aberta: ela não fica por cima da tela nova
    ouvintes.clear();
  };
}
