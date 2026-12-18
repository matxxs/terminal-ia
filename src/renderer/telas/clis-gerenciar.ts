// A janela "Gerenciar" de uma conta: o nome, a versão da IA, a situação, Entrar ou Sair, o modelo e o esforço; na conta extra do Claude,
// também a caixa da .claude da pessoa. O que chega com ela aberta (versão, situação, modelos) é pintado nela; o nome que a pessoa está
// digitando nunca é trocado.
import { ehExtraDoClaude, temContas, type Conta, type ModeloIa } from '../../shared/contas.ts';
import { NOME_DA_CLI } from '../../shared/nome-terminal.ts';
import { el } from '../componentes/dom.ts';
import { umPorVez } from '../componentes/gravacao.ts';
import { abrirModal, fecharModal } from '../componentes/modal.ts';
import { montarClaudeDoUsuario } from './clis-claude.ts';
import { AVISO_DO_NAVEGADOR, erroDoNome, procura, textoDaVersao, verCartao, type DadosDaConta } from './clis-logica.ts';
import { montarEscolhas } from './clis-modelo.ts';

/** O que a tela sabe das contas, e o que ela faz por esta janela. */
export interface PainelDasContas {
  /** null: a conta não existe mais. */
  dados(id: string): DadosDaConta | null;
  /** Avisa quando algo muda na tela. Devolve como parar. */
  ouvir(aoMudar: () => void): () => void;
  /** O nome, o modelo ou o esforço foram gravados. */
  trocar(conta: Conta): void;
  /** Abre a aba do login. Devolve o motivo de não abrir (sem projeto aberto); null: abriu, ou já está abrindo. */
  entrar(conta: Conta): string | null;
  /** Pergunta antes, numa janela que toma o lugar desta. */
  sair(conta: Conta): void;
}

export const tituloDaConta = (c: Conta): string => (temContas(c.ia) ? `${NOME_DA_CLI[c.ia]} · ${c.nome}` : NOME_DA_CLI[c.ia]);

export function abrirGerenciar(id: string, painel: PainelDasContas): void {
  const inicio = painel.dados(id);
  if (inicio === null) return;
  const { ia } = inicio.conta;
  let aberta = true;
  const corpo = el('div', 'cl-janela');
  const status = el('p', 'cl-status');
  status.setAttribute('role', 'status');
  const dizer = (texto: string, erro = false): void => { status.textContent = texto; status.toggleAttribute('data-erro', erro); };

  // ---------- nome ----------
  const formNome = el('form', 'cl-campo cl-nome');
  formNome.noValidate = true;
  const rotuloNome = el('label', undefined, 'Nome');
  rotuloNome.htmlFor = 'cl-nome';
  const nome = el('input');
  Object.assign(nome, { id: 'cl-nome', type: 'text', maxLength: 200, autocomplete: 'off', spellcheck: false, value: inicio.conta.nome });
  const salvarNome = el('button', 'btn', 'Salvar nome');
  salvarNome.type = 'submit';
  const erroNome = el('p', 'bv-erro');
  erroNome.id = 'cl-nome-erro';
  erroNome.setAttribute('role', 'alert');
  const linhaNome = el('div', 'cl-linha');
  linhaNome.append(nome, salvarNome);
  formNome.append(rotuloNome, linhaNome, erroNome);
  const mostrarErroNome = (msg: string): void => {
    erroNome.textContent = msg;
    if (msg) nome.setAttribute('aria-invalid', 'true'); else nome.removeAttribute('aria-invalid');
    if (msg) nome.setAttribute('aria-describedby', erroNome.id); else nome.removeAttribute('aria-describedby');
  };
  nome.addEventListener('input', () => { if (erroNome.textContent) mostrarErroNome(''); });
  const renomeando = umPorVez(); // Enter repetido não grava duas vezes
  formNome.addEventListener('submit', (ev) => {
    ev.preventDefault();
    void renomeando(async () => {
      const motivo = erroDoNome(nome.value);
      if (motivo !== null) { mostrarErroNome(motivo); nome.focus(); return; }
      let r;
      try { r = await window.api.contas.renomear(id, nome.value); } catch { r = { ok: false as const, erro: 'Não deu para renomear a conta.' }; }
      if (r.ok) painel.trocar(r.dados); // com a janela já fechada, também
      if (!aberta) return;
      if (!r.ok) { mostrarErroNome(r.erro); nome.focus(); return; }
      nome.value = r.dados.nome;
      dizer('Nome salvo.');
    });
  });

  // ---------- versão e situação ----------
  const versao = el('dd');
  const situacao = el('dd');
  const dados = el('dl', 'cl-dados');
  dados.append(el('dt', undefined, 'Versão'), versao, el('dt', undefined, 'Situação'), situacao);
  const mesma = el('p', 'cl-mesma');
  const login = el('button', 'btn');
  login.type = 'button';
  login.id = 'cl-login';
  const aviso = el('p', 'cl-aviso', AVISO_DO_NAVEGADOR);
  const blocoLogin = el('div', 'cl-login');
  blocoLogin.append(login, aviso);
  login.addEventListener('click', () => {
    const d = painel.dados(id);
    if (d === null || login.getAttribute('aria-disabled') === 'true') return;
    if (d.situacao?.conexao === 'conectada') { painel.sair(d.conta); return; }
    const motivo = painel.entrar(d.conta);
    if (motivo !== null) { dizer(motivo, true); return; }
    if (aberta) fecharModal(); // a aba do login toma o lugar da tela
  });

  const escolhas = montarEscolhas(inicio.conta, (conta, texto) => {
    if (conta !== null) painel.trocar(conta);
    if (aberta) dizer(texto, conta === null);
  });

  if (temContas(ia)) corpo.append(formNome);
  corpo.append(dados);
  if (temContas(ia)) corpo.append(mesma, blocoLogin);
  corpo.append(escolhas.el);
  if (ehExtraDoClaude(inicio.conta)) corpo.append(montarClaudeDoUsuario(id, () => aberta, dizer)); // a Principal já usa a .claude
  corpo.append(status);

  let lista: readonly ModeloIa[] | null = null;
  function pintar(): void {
    if (!aberta) return;
    const d = painel.dados(id);
    if (d === null) { fecharModal(); return; }
    document.getElementById('modal-titulo')!.textContent = tituloDaConta(d.conta);
    const v = verCartao(d);
    const conectada = procura(d.cli) === 'achada' && d.situacao?.conexao === 'conectada';
    versao.textContent = textoDaVersao(d);
    situacao.textContent = conectada && v.quem ? `${v.selo.texto} · ${v.quem}${v.plano}` : v.selo.texto;
    mesma.textContent = v.mesma;
    blocoLogin.hidden = procura(d.cli) !== 'achada';
    login.textContent = d.andamento === 'abrindo' ? 'Abrindo…' : d.andamento === 'saindo' ? 'Saindo…' : conectada ? 'Sair' : 'Entrar';
    if (d.andamento !== null || d.situacao === null) login.setAttribute('aria-disabled', 'true'); else login.removeAttribute('aria-disabled');
    login.classList.toggle('btn-primario', d.andamento === null && d.situacao?.conexao === 'falta-entrar');
    aviso.hidden = conectada;
    if (d.modelos !== lista) { lista = d.modelos; escolhas.definirLista(lista); }
  }

  const parar = painel.ouvir(pintar);
  void abrirModal({ titulo: tituloDaConta(inicio.conta), corpo, acoes: [{ rotulo: 'Fechar', aoClicar: () => {} }] })
    .then(() => { aberta = false; parar(); });
  pintar();
}
