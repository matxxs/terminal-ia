// O cartão de uma IA na tela "CLIs e modelos". Aparece logo; a versão, a situação de cada conta e os modelos chegam depois, e a resposta de
// uma leitura antiga, ou que chega com a tela fechada, é descartada.
import { MAX_CONTAS, temContas, type CartaoIa, type Conta, type IaComConta, type IaDaTela, type SituacaoConta } from '../../shared/contas.ts';
import { ROTULO_CLI } from '../../shared/nome-terminal.ts';
import type { Resp } from '../../shared/api.ts';
import { avisar } from '../componentes/avisos.ts';
import { botao, el } from '../componentes/dom.ts';
import { logoCli } from '../componentes/logo-cli.ts';
import { campoNaTela } from './clis-campo.ts';
import { erroDoNome, montarLinha, type LinhaDaConta } from './clis-conta.ts';
import { textoInstalada } from './clis-logica.ts';
import { entrar, sair, type ContextoLogin } from './clis-login.ts';
import { montarModelo } from './clis-modelo.ts';

export interface CartaoMontado {
  ia: IaDaTela;
  el: HTMLElement;
  /** Lê de novo a versão, a situação das contas e os modelos. */
  conferir(): Promise<void>;
  /** A tela fechou: o que ainda chegar não vale. */
  soltar(): void;
}

/** null: a chamada falhou. */
async function pedir<T>(p: Promise<Resp<T>>): Promise<T | null> {
  try { const r = await p; return r.ok ? r.dados : null; } catch { return null; }
}
const semResposta = (contaId: string): SituacaoConta => ({ contaId, conexao: 'desconhecida', email: null, plano: null, mesmaQue: null });

export function montarCartao(inicial: CartaoIa, ctx: ContextoLogin): CartaoMontado {
  const { ia } = inicial;
  const api = window.api.contas;
  let { instalada } = inicial;
  let linhas: LinhaDaConta[] = [];
  let modelos: string[] = [];
  let viva = true;
  let leitura = 0;

  const secao = el('section', 'ap-cartao cf-bloco cl-cartao');
  secao.dataset.ia = ia;
  const h2 = el('h2', 'cf-bloco-t', ROTULO_CLI[ia]);
  h2.id = `cl-${ia}-t`;
  secao.setAttribute('aria-labelledby', h2.id);
  const versao = el('p', 'cl-versao');
  const textos = el('div', 'cl-textos');
  textos.append(h2, versao);
  const atualizar = botao('btn', 'Atualizar', () => { void aoAtualizar(); });
  atualizar.id = `cl-atualizar-${ia}`;
  atualizar.setAttribute('aria-labelledby', `${atualizar.id} ${h2.id}`);
  const alto = el('div', 'cl-linha cl-alto');
  alto.append(logoCli(ia, 'cl-logo'), textos, atualizar);
  const corpo = el('div', 'cl-corpo');
  secao.append(alto, corpo);

  // ---------- contas ----------
  const lista = el('ul', 'cl-contas');
  lista.setAttribute('aria-label', `Contas do ${ROTULO_CLI[ia]}`);
  const rodape = el('div', 'cl-rodape');

  function novaLinha(conta: Conta): LinhaDaConta {
    const l = montarLinha(conta, {
      instalada,
      aoEntrar: (c) => { void entrar(ctx, c); },
      // Lê todas as contas da IA: o aviso de conta repetida depende das outras. O botão fica em "Saindo…" até a situação nova chegar.
      aoSair: async (c, aoComecar) => { if (await sair(ctx, c, aoComecar) && viva) await conferir(); },
      aoRenomear: (antes, depois) => { for (const x of linhas) x.outraMudouDeNome(antes, depois); },
    });
    linhas.push(l);
    lista.append(l.el);
    return l;
  }
  function pintarRodape(iaComConta: IaComConta): void {
    if (linhas.length >= MAX_CONTAS) { rodape.replaceChildren(el('p', 'cl-quem', `Cada IA pode ter até ${MAX_CONTAS} contas.`)); return; }
    const adicionar = botao('btn', 'Adicionar conta', () => { abrirNovaConta(iaComConta); });
    adicionar.id = `cl-adicionar-${ia}`;
    adicionar.setAttribute('aria-labelledby', `${adicionar.id} ${h2.id}`);
    rodape.replaceChildren(adicionar);
  }
  function abrirNovaConta(iaComConta: IaComConta): void {
    let criada: LinhaDaConta | null = null;
    const campo = campoNaTela({
      id: `cl-nova-${ia}`, rotulo: 'Nome da nova conta', valor: '', sim: 'Adicionar', conferir: erroDoNome,
      gravar: async (nome) => {
        let r;
        try { r = await api.criar({ ia: iaComConta, nome }); } catch { r = { ok: false as const, erro: 'Não deu para adicionar a conta.' }; }
        if (!r.ok) return r.erro;
        criada = novaLinha(r.dados);
        criada.definirModelos(modelos);
        criada.pintar({ ...semResposta(r.dados.id), conexao: 'falta-entrar' }); // ela acabou de nascer: não há o que perguntar à IA
        avisar(`Conta "${r.dados.nome}" adicionada.`);
        return null;
      },
      aoFechar: () => {
        pintarRodape(iaComConta);
        if (criada) criada.focar(); else rodape.querySelector('button')?.focus();
      },
    });
    rodape.replaceChildren(campo.form);
    campo.focar();
  }

  function montarCorpo(contas: readonly Conta[]): void {
    linhas = [];
    lista.replaceChildren();
    corpo.replaceChildren();
    if (temContas(ia)) {
      for (const c of contas) novaLinha(c);
      corpo.append(lista);
      if (instalada) { pintarRodape(ia); corpo.append(rodape); }
    } else if (instalada && contas[0]) { // Gemini e OpenCode: só o modelo
      const modelo = montarModelo(contas[0], h2.id);
      corpo.append(modelo.linha, modelo.abaixo);
    }
    corpo.hidden = !corpo.hasChildNodes();
  }

  // ---------- leitura ----------
  async function conferir(): Promise<void> {
    const esta = ++leitura;
    const vale = (): boolean => viva && esta === leitura;
    versao.textContent = textoInstalada(instalada, null);
    if (!instalada) return;
    atualizar.setAttribute('aria-disabled', 'true');
    const daVersao = pedir(api.versao(ia)).then((v) => { if (vale()) versao.textContent = textoInstalada(true, v); });
    const dasContas = !temContas(ia) ? [] : linhas.map(async (l) => {
      const { id } = l.conta();
      l.pintar(null);
      const s = await pedir(api.situacao(id));
      if (vale()) l.pintar(s ?? semResposta(id));
    });
    const dosModelos = !temContas(ia) ? null : pedir(api.modelos(ia)).then((m) => {
      if (!vale()) return;
      modelos = (m ?? []).map((x) => x.nome);
      for (const l of linhas) l.definirModelos(modelos);
    });
    await Promise.all([daVersao, ...dasContas, dosModelos]);
    if (vale()) atualizar.removeAttribute('aria-disabled');
  }
  /** A IA pode ter sido instalada ou retirada com a tela aberta: o cartão é refeito. */
  async function aoAtualizar(): Promise<void> {
    if (atualizar.getAttribute('aria-disabled') === 'true') return;
    atualizar.setAttribute('aria-disabled', 'true');
    const agora = (await pedir(api.listar()))?.find((c) => c.ia === ia);
    if (!viva) return;
    atualizar.removeAttribute('aria-disabled');
    if (agora && agora.instalada !== instalada) { instalada = agora.instalada; montarCorpo(agora.contas); }
    await conferir();
    if (viva) avisar(`${ROTULO_CLI[ia]}: situação atualizada.`, 'fala');
  }

  montarCorpo(inicial.contas);
  return { ia, el: secao, conferir, soltar: () => { viva = false; } };
}
