// Painel Commit, no lugar do painel Arquivos (um ou outro): o ramo e as contas com o servidor no alto, a mensagem (com a
// sugestão da IA dentro do campo), o botão do commit e a árvore das mudanças com uma marcação por linha (a pasta em parte
// fica "−"). Numa junção parada, o painel mostra os arquivos com conflito e as saídas: corrigir com agente, desfazer ou
// concluir. A árvore é a do painel Arquivos (arvore-logica.ts): treeview do APG, com aria-checked em cada linha. O que não vai
// pelo painel (repositório dentro da pasta, arquivo tirado do git) aparece sem marcação, com o porquê. Conflito que não é de
// texto mostra o tipo e, quando o app pode resolver, o botão "Escolher…". Com nome que o Windows não aceita no repositório, o
// commit fica só pelo terminal: o aviso vem antes do botão, parado. Nada aqui fala com o git: as ações são de quem monta
// (git-tela.ts). As partes com assunto próprio: o ramo e as contas em commit-topo.ts, a mensagem em commit-mensagem.ts, a junção em
// commit-juncao.ts, e a linha, o erro e a legenda em commit-partes.ts.
import type { ArquivoConflito, EstadoGit, OperacaoDeRede } from '../../shared/git.ts';
import { el } from '../componentes/dom.ts';
import { montarMenu } from '../componentes/menu.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { acaoDaTecla, indiceDoCaminho } from '../arquivos/arvore-logica.ts';
import { montarJuncao } from './commit-juncao.ts';
import {
  alternar, arvoreDasMudancas, commitBloqueado, linhasDasMudancas, NOTA_PARCIAL, temParcialMarcado, TEXTO_COMMIT_BLOQUEADO, textoDaNotaDoCommit, textoDoCommit, vaoNoCommit,
  type ArvoreMudancas, type LinhaMudanca,
} from './commit-logica.ts';
import { montarCampoMensagem } from './commit-mensagem.ts';
import { linhaDaMudanca, montarErroDoGit, montarLegenda } from './commit-partes.ts';
import { ICONE_SETA, montarTopo } from './commit-topo.ts';

const BLOQUEADO = 'Faça este commit pelo terminal.';

export interface AcoesPainelCommit {
  /** Um clique: a pré-visualização; clique duplo ou Enter: a aba fixa, que edita (`fixa`). `focar`: o foco vai para o texto. */
  abrirArquivo(caminho: string, fixa: boolean, focar: boolean): void;
  fechar(teclado: boolean): void;
  buscar(): void;
  puxar(): void;
  enviar(): void;
  /** Para o puxar ou o enviar que está na rede. */
  cancelarRede(): void;
  /** true: o commit foi feito (a mensagem e as marcações recomeçam). */
  commit(mensagem: string, caminhos: string[], enviarDepois: boolean): Promise<boolean>;
  /** A mensagem sugerida e quem sugeriu; null: não deu (o erro já foi mostrado) ou a pessoa parou. */
  sugerir(caminhos: string[]): Promise<{ mensagem: string; ia: string } | null>;
  /** Para a sugestão em andamento (sugerir responde null). */
  cancelarSugestao(): void;
  resolver(): void;
  desfazer(): void;
  concluir(): void;
  /** Conflito que não é de texto: a janela de escolher o que fica. */
  escolher(c: ArquivoConflito): void;
}

export interface PainelCommit {
  el: HTMLElement;
  /** O "main ▾": quem monta põe nele o menu do ramo (o menu vai logo depois dele). */
  botaoRamo: HTMLButtonElement;
  abrir(): void;
  fechar(): void;
  aberto(): boolean;
  focar(): void;
  pintar(e: EstadoGit | null): void;
  /** O nome da IA do Chat (null: mantém o último conhecido) e o comando do parâmetro, para a dica embaixo de "Corrigir com agente". */
  definirAgente(nomeIa: string | null, comando: string): void;
  /** Resumo do erro e o texto original do git; null: some. */
  mostrarErro(erro: string | null, detalhe?: string): void;
  /** Há um erro no painel que a pessoa ainda não fechou. */
  temErro(): boolean;
  /** Uma linha de situação ("Puxando…", "Commit feito."), que o leitor de tela lê. */
  situacao(texto: string): void;
  /** Uma ação em andamento: os botões dela não fazem nada até acabar. */
  ocupado(sim: boolean): void;
  /** Puxar ou enviar está na rede: o botão dela vira "Cancelar"; null: volta ao que era. */
  rede(operacao: OperacaoDeRede | null): void;
  marcarAtual(caminho: string | null): void;
  destruir(): void;
}

export function montarPainelCommit(o: { prefixo: string; acoes: AcoesPainelCommit }): PainelCommit {
  const a = o.acoes;
  let aberto = false;
  let estado: EstadoGit | null = null;
  let arvore: ArvoreMudancas = arvoreDasMudancas([]);
  let linhas: LinhaMudanca[] = [];
  const fora = new Set<string>(); // o que a pessoa tirou do commit (o resto vai)
  const fechadas = new Set<string>(); // pastas que a pessoa fechou (as outras ficam abertas)
  let focado: string | null = null;
  let atual: string | null = null;
  let comTab: HTMLElement | null = null;
  let emAndamento = false;

  const painel = el('aside', 'aq-painel gc-painel');
  painel.hidden = true;
  const idTitulo = `${o.prefixo}-commit-titulo`;
  painel.setAttribute('aria-labelledby', idTitulo);
  const cab = el('div', 'aq-painel-cab');
  const h2 = el('h2', '', 'Commit');
  h2.id = idTitulo;
  const btnFechar = botao('btn-icone', '', ICONES.fechar);
  rotular(btnFechar, 'Fechar o painel Commit');
  cab.append(h2, btnFechar);

  const topo = montarTopo(a);

  // O que rola: tudo abaixo do topo.
  const rolagem = el('div', 'gc-rolagem');
  const erro = montarErroDoGit(() => { mostrarErro(null); });
  const status = el('p', 'gc-situacao');
  status.setAttribute('role', 'status');

  // Commit: mensagem, sugestão e botão.
  const blocoCommit = el('div', 'gc-commit');
  const mensagem = montarCampoMensagem({
    prefixo: o.prefixo, sugerir: a.sugerir, cancelarSugestao: a.cancelarSugestao,
    caminhos() {
      if (!estado) return null;
      const caminhos = vaoNoCommit(estado.mudancas, fora);
      if (caminhos.length === 0) { aviso.textContent = 'Marque o que vai no commit.'; return null; }
      return caminhos;
    },
    aoEscrever() { if (aviso.textContent === 'Escreva a mensagem do commit.') aviso.textContent = ''; },
  });
  const dividido = el('div', 'gc-dividido');
  const btnCommit = botao('btn btn-primario gc-fazer', '');
  const btnMais = botao('btn btn-primario gc-mais', '', ICONE_SETA);
  rotular(btnMais, 'Mais opções de commit');
  const itemEnviar = botao('menu-item', 'Commit e enviar');
  const menuMais = montarMenu(btnMais, [itemEnviar], { id: `${o.prefixo}-menu-commit` });
  dividido.append(btnCommit, btnMais, menuMais);
  const aviso = el('p', 'gc-aviso');
  aviso.id = `${o.prefixo}-commit-aviso`;
  aviso.setAttribute('aria-live', 'polite');
  btnCommit.setAttribute('aria-describedby', aviso.id);
  // Nome que o Windows não aceita no repositório: o aviso vem antes do botão, que fica parado (o commit pelo painel os apagaria).
  const recusados = el('p', 'gc-recusados');
  recusados.id = `${o.prefixo}-commit-recusados`;
  recusados.hidden = true;
  blocoCommit.append(mensagem.el, recusados, dividido, aviso);

  // As mudanças.
  const blocoMudancas = el('section', 'gc-mudancas');
  const idMudancas = `${o.prefixo}-mudancas-titulo`;
  blocoMudancas.setAttribute('aria-labelledby', idMudancas);
  const h3 = el('h3', 'gc-titulo');
  h3.id = idMudancas;
  const arv = el('div', 'aq-arvore gc-arvore');
  arv.setAttribute('role', 'tree');
  arv.setAttribute('aria-labelledby', idMudancas);
  const vazio = el('p', 'gc-nota', 'Nada mudou desde o último commit.');
  const cortado = el('p', 'gc-nota');
  const parcial = el('p', 'gc-nota gc-parcial', NOTA_PARCIAL);
  const nota = el('p', 'gc-nota', 'Marcar uma pasta põe no commit tudo o que mudou dentro dela. Espaço marca e desmarca.');
  blocoMudancas.append(h3, arv, vazio, cortado, parcial, nota);

  const juncao = montarJuncao({ prefixo: o.prefixo, acoes: a, situacao });
  const carregando = el('p', 'gc-nota', 'Carregando…');
  rolagem.append(erro.el, status, carregando, blocoCommit, blocoMudancas, juncao.el);

  const legenda = montarLegenda();
  painel.append(cab, topo.el, rolagem, legenda.el);

  // ---------- desenho ----------
  function darTab(alvo: HTMLElement | null): void {
    if (alvo === comTab) return;
    if (comTab) comTab.tabIndex = -1;
    comTab = alvo;
    if (alvo) alvo.tabIndex = 0;
  }
  function pintarArvore(): void {
    const tinhaFoco = arv.contains(document.activeElement);
    linhas = linhasDasMudancas(arvore, fechadas, fora);
    const doms = linhas.map((l, i) => linhaDaMudanca(l, i, l.caminho === atual));
    comTab = null;
    arv.replaceChildren(...doms);
    const i = indiceDoCaminho(linhas, focado ?? atual);
    focado = i >= 0 ? linhas[i]!.caminho : null;
    const alvo = i >= 0 ? doms[i]! : null;
    darTab(alvo);
    if (tinhaFoco) alvo?.focus();
    pintarBotao();
  }
  function pintarBotao(): void {
    const n = estado ? vaoNoCommit(estado.mudancas, fora).length : 0;
    const bloqueado = commitBloqueado(estado);
    parcial.hidden = !estado || !temParcialMarcado(estado.mudancas, fora);
    btnCommit.textContent = bloqueado ? TEXTO_COMMIT_BLOQUEADO : textoDoCommit(n);
    btnCommit.setAttribute('aria-describedby', bloqueado ? `${aviso.id} ${recusados.id}` : aviso.id);
    const parado = bloqueado || n === 0 || emAndamento;
    btnCommit.setAttribute('aria-disabled', String(parado));
    btnMais.setAttribute('aria-disabled', String(parado));
    itemEnviar.setAttribute('aria-disabled', String(parado));
    if (n > 0 && aviso.textContent === 'Marque o que vai no commit.') aviso.textContent = '';
    if (!bloqueado && aviso.textContent === BLOQUEADO) aviso.textContent = '';
  }

  function pintar(): void {
    const e = estado;
    carregando.hidden = e !== null;
    const j = e?.juncao ?? null;
    blocoCommit.hidden = blocoMudancas.hidden = e === null || j !== null;
    juncao.definir(j);
    legenda.pintar(j !== null);
    topo.pintar(e);
    if (!e) return;
    if (j) { juncao.pintar(atual); return; }
    h3.textContent = `Mudanças (${e.mudancas.length.toLocaleString('pt-BR')}${e.cortado ? '+' : ''})`;
    vazio.hidden = e.mudancas.length > 0;
    nota.hidden = e.mudancas.length === 0;
    cortado.hidden = !e.cortado;
    cortado.textContent = e.cortado ? `Mostrando as primeiras ${e.mudancas.length.toLocaleString('pt-BR')} mudanças.` : '';
    recusados.textContent = textoDaNotaDoCommit(e);
    recusados.hidden = recusados.textContent === '';
    arvore = arvoreDasMudancas(e.mudancas);
    for (const c of [...fora]) if (!arvore.marcas.has(c)) fora.delete(c); // o que saiu das mudanças não fica lembrado
    pintarArvore();
  }

  // ---------- ações ----------
  function moverPara(i: number): void {
    const alvo = arv.children[i] as HTMLElement | undefined;
    const l = linhas[i];
    if (!alvo || !l) return;
    focado = l.caminho;
    darTab(alvo);
    alvo.focus();
  }
  function trocarMarcacao(l: LinhaMudanca): void {
    focado = l.caminho;
    if (l.marcacao === 'fixo') { situacao(`${l.caminho} não vai pelo painel Commit. Faça este pelo terminal.`); return; }
    alternar(arvore, l.caminho, l.pasta, fora);
    pintarArvore();
  }
  function abrirOuFechar(l: LinhaMudanca): void {
    focado = l.caminho;
    if (l.aberta) fechadas.add(l.caminho); else fechadas.delete(l.caminho);
    pintarArvore();
  }
  arv.addEventListener('click', (e) => {
    const alvo = e.target instanceof Element ? e.target : null;
    const item = alvo?.closest<HTMLElement>('.gc-item');
    if (!item) return;
    const l = linhas[Number(item.dataset.indice)];
    if (!l) return;
    if (alvo?.closest('.gc-caixa')) { trocarMarcacao(l); return; }
    if (l.pasta) { abrirOuFechar(l); return; }
    focado = l.caminho;
    moverPara(Number(item.dataset.indice));
    // o repositório de dentro é uma pasta; o segundo clique de um clique duplo fica com o dblclick
    if (l.fixo !== 'repositorio' && e.detail < 2) a.abrirArquivo(l.caminho, false, false);
  });
  // clique duplo no arquivo: a aba fixa, que já edita (como no VS Code)
  arv.addEventListener('dblclick', (e) => {
    const alvo = e.target instanceof Element ? e.target : null;
    const item = alvo?.closest<HTMLElement>('.gc-item');
    const l = item ? linhas[Number(item.dataset.indice)] : undefined;
    if (!l || l.pasta || l.fixo === 'repositorio' || alvo?.closest('.gc-caixa')) return;
    a.abrirArquivo(l.caminho, true, true);
  });
  arv.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.gc-item') : null;
    if (!item) return;
    const i = Number(item.dataset.indice);
    const l = linhas[i];
    if (!l) return;
    if (e.key === ' ') { e.preventDefault(); trocarMarcacao(l); return; } // espaço marca; Enter abre a aba fixa
    const acao = acaoDaTecla(linhas, i, e.key);
    if (!acao) return;
    e.preventDefault();
    if (e.repeat && acao.tipo === 'ativar') return;
    const alvo = linhas[acao.indice];
    if (!alvo) return;
    if (acao.tipo === 'abrir' || acao.tipo === 'fechar') abrirOuFechar(alvo);
    else if (acao.tipo === 'ativar') { if (alvo.fixo !== 'repositorio') a.abrirArquivo(alvo.caminho, true, true); }
    else moverPara(acao.indice);
  });
  arv.addEventListener('focusin', (e) => {
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.gc-item') : null;
    if (!item) return;
    focado = item.dataset.caminho ?? null;
    darTab(item);
  });

  async function fazerCommit(enviarDepois: boolean): Promise<void> {
    if (!estado || emAndamento) return;
    if (commitBloqueado(estado)) { aviso.textContent = BLOQUEADO; return; }
    const caminhos = vaoNoCommit(estado.mudancas, fora);
    if (caminhos.length === 0) { aviso.textContent = 'Marque o que vai no commit.'; return; }
    if (mensagem.texto().trim() === '') {
      aviso.textContent = 'Escreva a mensagem do commit.';
      mensagem.focar();
      return;
    }
    aviso.textContent = '';
    // Um gancho do projeto pode levar minutos: o que a pessoa escreve e desmarca nesse tempo já é do próximo commit.
    const enviada = mensagem.texto();
    const deFora = [...fora];
    if (await a.commit(enviada, caminhos, enviarDepois)) {
      if (mensagem.texto() === enviada) mensagem.limpar();
      for (const c of deFora) fora.delete(c); // o que sobrou começa marcado de novo
      pintarArvore();
    }
  }
  btnCommit.addEventListener('click', () => { void fazerCommit(false); });
  itemEnviar.addEventListener('click', () => { void fazerCommit(true); });
  btnMais.addEventListener('click', (e) => { if (btnMais.getAttribute('aria-disabled') === 'true') e.preventDefault(); });
  btnFechar.addEventListener('click', (e) => { a.fechar(e.detail === 0); });

  function mostrarErro(texto: string | null, detalhe?: string): void {
    erro.mostrar(texto, detalhe);
    if (texto !== null) { status.textContent = ''; carregando.hidden = true; }
  }
  function situacao(texto: string): void { status.textContent = texto; }

  pintar();
  return {
    el: painel,
    botaoRamo: topo.botaoRamo,
    abrir() {
      if (aberto) return;
      aberto = true;
      painel.hidden = false;
    },
    fechar() {
      aberto = false;
      painel.hidden = true;
    },
    aberto: () => aberto,
    focar() {
      if (!juncao.el.hidden) { juncao.focar(); return; }
      if (!blocoCommit.hidden) { mensagem.focar(); return; }
      btnFechar.focus();
    },
    pintar(e) { estado = e; pintar(); },
    definirAgente: juncao.definirAgente,
    mostrarErro,
    temErro: erro.aVista,
    situacao,
    ocupado(sim) {
      emAndamento = sim;
      painel.setAttribute('aria-busy', String(sim));
      topo.ocupado(sim);
      juncao.ocupado(sim);
      if (estado?.juncao) juncao.pintar(atual); else pintarBotao();
    },
    rede: topo.rede,
    marcarAtual(caminho) {
      if (caminho === atual) return;
      atual = caminho;
      for (const x of painel.querySelectorAll('[aria-current="true"]')) x.removeAttribute('aria-current');
      if (caminho === null) return;
      // Na junção parada, a árvore das mudanças de antes continua montada, escondida: a linha é a da lista à vista (pintarConflitos).
      const linha = estado?.juncao ? '.gc-conflito:not(.gc-fora)' : '.gc-item:not(.aq-item-pasta)';
      painel.querySelector(`${linha}[data-caminho="${CSS.escape(caminho)}"]`)?.setAttribute('aria-current', 'true');
    },
    destruir() { /* nada a parar: os pedidos ao git são de quem monta */ },
  };
}
