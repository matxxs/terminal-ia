// A linha de uma conta na tela "CLIs e modelos": nome e situação, quem está conectado, o modelo e os botões. Ela é montada uma vez e só
// os textos mudam: a situação que chega depois não muda o tamanho da linha nem tira o foco de ninguém.
import { lerNomeDeConta, TAM_NOME_CONTA, type Conta, type SituacaoConta } from '../../shared/contas.ts';
import { avisar } from '../componentes/avisos.ts';
import { botao, el } from '../componentes/dom.ts';
import { campoNaTela } from './clis-campo.ts';
import { rotuloDoModelo, textoDaSituacao } from './clis-logica.ts';
import { montarModelo } from './clis-modelo.ts';

export interface OpcoesLinha {
  /** Sem a IA instalada, a conta aparece sem botões. */
  instalada: boolean;
  aoEntrar(conta: Conta): void;
  /** Resolve quando acaba, saindo ou não. `aoComecar`: a pessoa confirmou. */
  aoSair(conta: Conta, aoComecar: () => void): Promise<void>;
  aoRenomear(antes: string, depois: string): void;
}
export interface LinhaDaConta {
  el: HTMLElement;
  conta(): Conta;
  /** null: lendo. Os botões ficam como estavam até a resposta. */
  pintar(s: SituacaoConta | null): void;
  definirModelos(lista: readonly string[]): void;
  /** Outra conta da mesma IA mudou de nome: o aviso de conta repetida segue o nome novo. */
  outraMudouDeNome(antes: string, depois: string): void;
  /** No botão Entrar. */
  focar(): void;
}

/** O erro do campo do nome; o repetido quem diz é o main. */
export const erroDoNome = (v: string): string | null => (lerNomeDeConta(v) === null ? `Use um nome de 1 a ${TAM_NOME_CONTA} caracteres.` : null);

export function montarLinha(inicial: Conta, o: OpcoesLinha): LinhaDaConta {
  let conta = inicial;
  let situacao: SituacaoConta | null = null;
  const li = el('li', 'cl-conta');
  li.dataset.conta = conta.id;

  const nome = el('span', 'cl-nome');
  nome.id = `cl-nome-${conta.id}`;
  const pintarNome = (): void => { nome.textContent = conta.nome; nome.title = conta.nome; };
  pintarNome();
  const rotulo = el('span', 'cl-situacao');
  const alto = el('div', 'cl-linha');
  alto.append(nome, rotulo);
  li.append(alto);
  if (!o.instalada) {
    li.append(el('p', 'cl-quem', `Modelo padrão: ${rotuloDoModelo(conta.ia, conta.modelo)}`));
    return { el: li, conta: () => conta, pintar() {}, definirModelos() {}, outraMudouDeNome() {}, focar() {} };
  }

  // Só o Claude diz quem está conectado: a linha existe desde o começo, para nada pular quando a resposta chega.
  const quem = el('span', 'cl-quem');
  const mesma = el('span', 'cl-mesma');
  if (conta.ia === 'claude') {
    const linha = el('div', 'cl-linha cl-linha-quem');
    linha.append(quem, mesma);
    li.append(linha);
  }

  const rotulado = (b: HTMLButtonElement, id: string): HTMLButtonElement => {
    b.id = id;
    b.setAttribute('aria-labelledby', `${id} ${nome.id}`); // "Entrar Trabalho"
    return b;
  };
  let saindo = false;
  const login = rotulado(botao('btn cl-login cl-espera', 'Entrar', () => { void aoLogin(); }), `cl-login-${conta.id}`);
  const renomear = rotulado(botao('btn', 'Renomear', () => { abrirNome(); }), `cl-renomear-${conta.id}`);
  const modelo = montarModelo(conta, nome.id);
  const baixo = el('div', 'cl-linha cl-acoes');
  baixo.append(modelo.linha, login, renomear);
  li.append(baixo, modelo.abaixo);

  async function aoLogin(): Promise<void> {
    if (saindo) return;
    if (situacao?.conexao !== 'conectada') { o.aoEntrar(conta); return; }
    await o.aoSair(conta, () => { saindo = true; login.textContent = 'Saindo…'; login.setAttribute('aria-disabled', 'true'); });
    saindo = false;
    login.removeAttribute('aria-disabled');
    pintarLogin();
  }
  function pintarLogin(): void {
    if (saindo) return;
    const conectada = situacao?.conexao === 'conectada';
    login.textContent = conectada ? 'Sair' : 'Entrar';
    login.classList.toggle('btn-primario', situacao?.conexao === 'falta-entrar');
  }

  function abrirNome(): void {
    const campo = campoNaTela({
      id: `cl-novo-nome-${conta.id}`, rotulo: 'Nome da conta', valor: conta.nome, sim: 'Salvar', conferir: erroDoNome,
      gravar: async (v) => {
        let r;
        try { r = await window.api.contas.renomear(conta.id, v); } catch { r = { ok: false as const, erro: 'Não deu para renomear a conta.' }; }
        if (!r.ok) return r.erro;
        const antes = conta.nome;
        conta = { ...conta, nome: r.dados.nome };
        pintarNome();
        if (antes !== conta.nome) { avisar('Nome da conta salvo.'); o.aoRenomear(antes, conta.nome); }
        return null;
      },
      aoFechar: () => { campo.form.replaceWith(alto); renomear.focus(); },
    });
    if (!alto.isConnected) { li.querySelector('input')?.focus(); return; } // o campo já está aberto
    alto.replaceWith(campo.form);
    campo.focar();
  }

  function pintar(s: SituacaoConta | null): void {
    const t = textoDaSituacao(s);
    rotulo.textContent = t.rotulo;
    rotulo.dataset.conexao = s?.conexao ?? 'lendo';
    quem.textContent = t.quem;
    quem.title = t.quem; // inteiro, quando o CSS corta
    mesma.textContent = t.mesma;
    if (s === null) return;
    situacao = s;
    login.classList.remove('cl-espera');
    pintarLogin();
  }
  pintar(null);
  return {
    el: li, conta: () => conta, pintar,
    definirModelos: (l) => { modelo.definirLista(l); },
    outraMudouDeNome(antes, depois) { if (situacao?.mesmaQue === antes && mesma.textContent) pintar({ ...situacao, mesmaQue: depois }); },
    focar: () => { login.focus(); },
  };
}
