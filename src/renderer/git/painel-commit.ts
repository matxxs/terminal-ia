// Painel Commit, no lugar do painel Arquivos (um ou outro): o ramo e as contas com o servidor no alto, a mensagem (com a
// sugestão da IA dentro do campo), o botão do commit e a árvore das mudanças com uma marcação por linha (a pasta em parte
// fica "−"). Numa junção parada, o painel mostra os arquivos com conflito e as saídas: corrigir com agente, desfazer ou
// concluir. A árvore é a do painel Arquivos (arvore-logica.ts): treeview do APG, com aria-checked em cada linha. O que não vai
// pelo painel (repositório dentro da pasta, arquivo tirado do git) aparece sem marcação, com o porquê. Conflito que não é de
// texto mostra o tipo e, quando o app pode resolver, o botão "Escolher…". Com nome que o Windows não aceita no repositório, o
// commit fica só pelo terminal: o aviso vem antes do botão, parado. Nada aqui fala com o git: as ações são de quem monta
// (git-tela.ts).
import { dicaDoAgente, ESCOLHAS_DO_TIPO, type ArquivoConflito, type EstadoGit, type MarcaMudanca, type OperacaoDeRede } from '../../shared/git.ts';
import { el, icone } from '../componentes/dom.ts';
import { montarMenu } from '../componentes/menu.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { acaoDaTecla, indiceDoCaminho } from '../arquivos/arvore-logica.ts';
import {
  alternar, arvoreDasMudancas, linhasDasMudancas, NOME_CONFLITO, NOME_FIXO, NOME_MUDANCA, NOTA_PARCIAL, temParcialMarcado, textoConcluir,
  commitBloqueado, TEXTO_CANCELAR_REDE, TEXTO_COMMIT_BLOQUEADO, textoDaNotaDoCommit, textoDoCommit, textoParou, vaoNoCommit, type ArvoreMudancas, type LinhaMudanca,
} from './commit-logica.ts';

export const ICONE_RAMO = 'M6 3v12M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9c0 5-6 5-12 8';
const ICONE_BUSCAR = 'M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5';
const ICONE_PUXAR = 'M12 4v14M6 12l6 6 6-6';
const ICONE_ENVIAR = 'M12 20V6M6 12l6-6 6 6';
const ICONE_SETA = 'M6 9l6 6 6-6';
// Faísca de IA (uma grande e uma pequena); o Parar é um quadrado: o estado muda no desenho, não só na cor.
const ICONE_SUGERIR = 'M10 4l1.9 5.1L17 11l-5.1 1.9L10 18l-1.9-5.1L3 11l5.1-1.9zM18 3v4M16 5h4M18 16v4M16 18h4';
const TEXTO_SUGERIR = 'Sugerir a mensagem com a IA';
const TEXTO_PARAR = 'Parar a sugestão';
const ICONE_ABERTA = 'M6 9l6 6 6-6';
const ICONE_FECHADA = 'M9 6l6 6-6 6';
const ICONE_PARAR = 'M7 7h10v10H7z';
const CAIXA: Readonly<Record<LinhaMudanca['marcacao'], string>> = { sim: '✓', nao: '', misto: '−', fixo: '' };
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
  let naRede: OperacaoDeRede | null = null;
  let sugerindo = false;
  const agente = { nomeIa: 'Claude', comando: '' };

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

  // O ramo e as contas com o servidor.
  const topo = el('div', 'gc-topo');
  const botaoRamo = botao('gc-ramo', '', ICONE_RAMO);
  const nomeRamo = el('span', 'gc-ramo-nome');
  botaoRamo.append(nomeRamo, icone(ICONE_SETA));
  const juntando = el('p', 'gc-juntando');
  const contas = el('span', 'gc-contas');
  const btnBuscar = botao('btn-icone', '', ICONE_BUSCAR);
  rotular(btnBuscar, 'Buscar novidades');
  btnBuscar.setAttribute('aria-label', 'Buscar novidades no servidor');
  const btnPuxar = botao('gc-conta', '', ICONE_PUXAR);
  const nPuxar = el('span', '', '0');
  btnPuxar.append(nPuxar);
  btnPuxar.title = 'Puxar';
  const btnEnviar = botao('gc-conta', '', ICONE_ENVIAR);
  const nEnviar = el('span', '', '0');
  btnEnviar.append(nEnviar);
  btnEnviar.title = 'Enviar';
  contas.append(btnBuscar, btnPuxar, btnEnviar);
  topo.append(botaoRamo, juntando, contas);

  // O que rola: tudo abaixo do topo.
  const rolagem = el('div', 'gc-rolagem');
  const erro = el('div', 'gc-erro');
  erro.setAttribute('role', 'alert');
  const erroResumo = el('p', 'gc-erro-resumo');
  const erroGit = el('div', 'gc-erro-git');
  const erroGitTitulo = el('p', 'gc-erro-git-titulo', 'O git disse:');
  const erroTexto = el('pre', 'gc-erro-texto');
  erroTexto.tabIndex = 0; // rola pelo teclado quando é comprido
  erroTexto.setAttribute('aria-label', 'Mensagem do git');
  erroGit.append(erroGitTitulo, erroTexto);
  const btnErro = botao('btn-icone gc-erro-fechar', '', ICONES.fechar);
  rotular(btnErro, 'Fechar o aviso');
  erro.append(btnErro, erroResumo, erroGit);
  erro.hidden = true;
  const status = el('p', 'gc-situacao');
  status.setAttribute('role', 'status');

  // Commit: mensagem, sugestão e botão.
  const blocoCommit = el('div', 'gc-commit');
  const campo = el('div', 'gc-campo');
  const mensagem = el('textarea', 'gc-mensagem');
  mensagem.rows = 3;
  mensagem.setAttribute('aria-label', 'Mensagem do commit');
  mensagem.placeholder = 'Mensagem do commit';
  mensagem.spellcheck = true;
  const rodapeCampo = el('div', 'gc-campo-pe');
  // Região viva: "A IA está escrevendo…" à vista; a sugestão que chegou é anunciada só para o leitor de tela (so-leitor).
  const sugerida = el('p', 'gc-sugerida');
  sugerida.setAttribute('role', 'status');
  // Só o ícone: o nome acessível é o texto inteiro (aria-label) e a dica, no mouse e no foco, é o mesmo texto (data-dica, no CSS).
  const btnSugerir = botao('gc-sugerir', '', ICONE_SUGERIR);
  btnSugerir.setAttribute('aria-label', TEXTO_SUGERIR);
  btnSugerir.dataset.dica = TEXTO_SUGERIR;
  // Esc fecha a dica sem mexer no foco (WCAG 1.4.13); ela volta quando o mouse sai ou o foco vem de novo.
  btnSugerir.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !btnSugerir.dataset.oculta) { btnSugerir.dataset.oculta = '1'; e.stopPropagation(); } });
  for (const ev of ['mouseleave', 'blur'] as const) btnSugerir.addEventListener(ev, () => { delete btnSugerir.dataset.oculta; });
  rodapeCampo.append(sugerida, btnSugerir);
  campo.append(mensagem, rodapeCampo);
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
  blocoCommit.append(campo, recusados, dividido, aviso);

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

  // A junção parada.
  const blocoJuncao = el('section', 'gc-juncao');
  const parou = el('div', 'gc-parou');
  const parouTitulo = el('h3', 'gc-parou-titulo');
  parouTitulo.id = `${o.prefixo}-parou`;
  parou.setAttribute('role', 'group');
  parou.setAttribute('aria-labelledby', parouTitulo.id);
  const parouTexto = el('p', 'gc-parou-texto', 'Nada foi perdido. Corrija com o agente, corrija você mesmo nos arquivos, ou desfaça a junção.');
  const btnResolver = botao('btn btn-primario gc-resolver', 'Corrigir com agente');
  const dicaAgente = el('p', 'gc-agente-dica', dicaDoAgente(agente.nomeIa, agente.comando));
  dicaAgente.id = `${o.prefixo}-agente-dica`;
  btnResolver.setAttribute('aria-describedby', dicaAgente.id);
  const btnDesfazer = botao('btn gc-desfazer', 'Desfazer a junção');
  parou.append(parouTitulo, parouTexto, btnResolver, dicaAgente, btnDesfazer);
  const h3Conflito = el('h3', 'gc-titulo', 'Com conflito');
  h3Conflito.id = `${o.prefixo}-com-conflito`;
  const listaConflito = el('ul', 'gc-conflitos');
  listaConflito.setAttribute('aria-labelledby', h3Conflito.id);
  const btnConcluir = botao('btn gc-concluir', 'Concluir a junção');
  blocoJuncao.append(parou, h3Conflito, listaConflito, btnConcluir);

  const carregando = el('p', 'gc-nota', 'Carregando…');
  rolagem.append(erro, status, carregando, blocoCommit, blocoMudancas, blocoJuncao);

  const legenda = el('div', 'aq-legenda gc-legenda');
  const chaves = el('p', 'aq-legenda-marcas');
  for (const m of ['M', 'A', 'D'] as const) {
    const s = el('span');
    s.append(el('b', `gc-marca-${m}`, m), ` ${NOME_MUDANCA[m]}`);
    chaves.append(s);
  }
  const legendaConflito = el('p', 'gc-legenda-conflito');
  legendaConflito.append(el('b', 'gc-marca-C', 'C'), ' conflito. Um clique no arquivo mostra a parte de cada ramo marcada; clique duplo ou Enter abre para editar.');
  legenda.append(chaves, legendaConflito);
  painel.append(cab, topo, rolagem, legenda);

  // ---------- desenho ----------
  const marcaDom = (m: MarcaMudanca): HTMLElement[] => {
    const s = el('span', `aq-marca gc-marca-${m}`, m);
    s.setAttribute('aria-hidden', 'true');
    return [s, el('span', 'so-leitor', `, ${NOME_MUDANCA[m]}`)];
  };
  function linhaDom(l: LinhaMudanca, i: number): HTMLElement {
    const d = el('div', l.pasta ? 'aq-item aq-item-pasta gc-item' : 'aq-item gc-item');
    d.setAttribute('role', 'treeitem');
    d.dataset.caminho = l.caminho;
    d.dataset.indice = String(i);
    d.tabIndex = -1;
    d.setAttribute('aria-level', String(l.nivel));
    d.setAttribute('aria-setsize', String(l.irmaos));
    d.setAttribute('aria-posinset', String(l.posicao));
    // O fixo não se marca: fica fora do commit, com o porquê escrito na linha.
    d.setAttribute('aria-checked', l.marcacao === 'sim' ? 'true' : l.marcacao === 'misto' ? 'mixed' : 'false');
    if (l.marcacao === 'fixo') { d.setAttribute('aria-disabled', 'true'); d.classList.add('gc-item-fixo'); }
    d.style.setProperty('--nivel', String(l.nivel - 1));
    const caixa = el('span', `gc-caixa gc-caixa-${l.marcacao}`);
    caixa.append(el('span', '', CAIXA[l.marcacao]));
    caixa.setAttribute('aria-hidden', 'true');
    caixa.title = l.marcacao === 'fixo' ? 'Não vai pelo painel Commit: faça pelo terminal'
      : l.marcacao === 'sim' ? 'No commit: clique para tirar' : 'Fora do commit: clique para pôr';
    if (l.pasta) {
      d.setAttribute('aria-expanded', String(l.aberta));
      d.append(icone(l.aberta ? ICONE_ABERTA : ICONE_FECHADA), caixa);
    } else d.append(caixa);
    if (!l.pasta && l.caminho === atual) d.setAttribute('aria-current', 'true');
    const nome = el('span', 'aq-nome', l.nome);
    nome.dir = 'auto';
    d.append(nome);
    if (l.fixo) {
      d.append(el('span', 'so-leitor', ', '), el('span', 'gc-fixo', NOME_FIXO[l.fixo]));
    } else if (l.mudanca) d.append(...marcaDom(l.mudanca));
    d.title = l.fixo ? `${l.caminho}: ${NOME_FIXO[l.fixo]}` : l.caminho;
    return d;
  }
  function darTab(alvo: HTMLElement | null): void {
    if (alvo === comTab) return;
    if (comTab) comTab.tabIndex = -1;
    comTab = alvo;
    if (alvo) alvo.tabIndex = 0;
  }
  function pintarArvore(): void {
    const tinhaFoco = arv.contains(document.activeElement);
    linhas = linhasDasMudancas(arvore, fechadas, fora);
    const doms = linhas.map((l, i) => linhaDom(l, i));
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

  /**
   * A lista é refeita a cada releitura do git: o foco do teclado volta ao mesmo botão do mesmo arquivo; se o "Escolher…" dele
   * sumiu, ao arquivo; se o arquivo saiu da lista, ao que ficou no lugar dele (ou ao último); sem nenhum, a "Concluir".
   */
  function devolverFoco(antes: { arquivo: string; indice: number; escolher: boolean }): void {
    const novas = [...listaConflito.querySelectorAll<HTMLElement>('.gc-conflito-linha')];
    const mesma = novas.find((li) => li.dataset.arquivo === antes.arquivo);
    const alvo = (antes.escolher ? mesma?.querySelector<HTMLElement>('.gc-escolher') : null)
      ?? (mesma ?? novas[Math.min(antes.indice, novas.length - 1)])?.querySelector<HTMLElement>('.gc-conflito') ?? btnConcluir;
    alvo.focus({ preventScroll: true });
  }
  function pintarConflitos(e: EstadoGit): void {
    const j = e.juncao!;
    const comFoco = listaConflito.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>('.gc-conflito-linha') : null;
    const foco = comFoco && {
      arquivo: comFoco.dataset.arquivo!, indice: [...listaConflito.children].indexOf(comFoco), escolher: document.activeElement!.matches('.gc-escolher'),
    };
    const faltam = j.conflitos.filter((c) => !c.pronto).length;
    parouTitulo.textContent = textoParou(j.conflitos.length);
    listaConflito.replaceChildren(...j.conflitos.map((c) => {
      const li = el('li', 'gc-conflito-linha');
      li.dataset.arquivo = `${c.fora ? 'fora' : 'projeto'}:${c.caminho}`; // o de fora é a partir da raiz do repositório
      // Submódulo e "outro" não abrem na aba de leitura: não há arquivo de texto para ler.
      const naoAbre = c.fora || c.tipo === 'submodulo' || c.tipo === 'outro';
      const b = botao(c.fora ? 'gc-conflito gc-fora' : 'gc-conflito', '');
      b.dataset.caminho = c.caminho;
      const nome = el('span', 'gc-conflito-nome', c.caminho);
      nome.dir = 'auto';
      b.append(nome);
      if (c.tipo) { b.classList.add('gc-com-tipo'); b.append(el('span', 'gc-conflito-tipo', NOME_CONFLITO[c.tipo])); }
      const marca = c.pronto ? el('span', 'gc-pronto', '✓ pronto') : el('span', 'aq-marca gc-marca-C', 'C');
      marca.setAttribute('aria-hidden', 'true');
      b.append(marca, el('span', 'so-leitor', c.pronto ? ', pronto' : ', com conflito'));
      if (c.fora) {
        b.append(el('span', 'so-leitor', ', fora da pasta do projeto'));
        b.title = `${c.caminho} (fora da pasta do projeto: abra pelo editor)`;
      } else b.title = c.tipo ? `${c.caminho}: ${NOME_CONFLITO[c.tipo]}` : c.caminho;
      if (naoAbre) b.setAttribute('aria-disabled', 'true');
      if (!c.fora && c.caminho === atual) b.setAttribute('aria-current', 'true');
      li.append(b);
      if (!c.fora && !c.pronto && c.tipo && ESCOLHAS_DO_TIPO[c.tipo].length > 0) {
        const escolher = botao('btn gc-escolher', 'Escolher…');
        escolher.dataset.caminho = c.caminho;
        escolher.dataset.foco = `${o.prefixo}-escolher-${c.caminho}`; // a janela de escolher devolve o foco a ele, mesmo refeito (modal.ts)
        escolher.setAttribute('aria-label', `Escolher o que fica em ${c.caminho}`);
        if (emAndamento) escolher.setAttribute('aria-disabled', 'true');
        li.append(escolher);
      }
      return li;
    }));
    if (foco) devolverFoco(foco);
    btnConcluir.textContent = textoConcluir(faltam);
    btnConcluir.setAttribute('aria-disabled', String(faltam > 0 || emAndamento));
    btnConcluir.classList.toggle('btn-primario', faltam === 0);
  }

  function pintar(): void {
    const e = estado;
    carregando.hidden = e !== null;
    const j = e?.juncao ?? null;
    blocoCommit.hidden = blocoMudancas.hidden = e === null || j !== null;
    blocoJuncao.hidden = j === null;
    chaves.hidden = j !== null;
    legendaConflito.hidden = j === null;
    contas.hidden = e === null || j !== null;
    botaoRamo.hidden = e === null;
    juntando.hidden = j === null;
    if (!e) return;
    nomeRamo.textContent = e.ramo ?? 'fora de um ramo';
    botaoRamo.setAttribute('aria-label', `Ramo ${e.ramo ?? 'nenhum (fora de um ramo)'}: menu do ramo`);
    botaoRamo.title = 'Trocar, criar e juntar ramos';
    if (j) {
      juntando.replaceChildren(icone(ICONE_RAMO), el('span', 'gc-ramo-nome', e.ramo ?? 'HEAD'), el('span', 'gc-juntando-de', `juntando ${j.chega}`));
      botaoRamo.hidden = true;
      pintarConflitos(e);
      return;
    }
    pintarContas();
    btnPuxar.hidden = !e.servidor;
    btnBuscar.hidden = !e.temRemoto;
    btnEnviar.hidden = !e.temRemoto;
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

  /** Puxar e Enviar com a conta de cada um; o que está na rede é "Cancelar", no mesmo botão (o foco continua nele). */
  function pintarContas(): void {
    const e = estado;
    const puxar = e?.servidor ? `Puxar ${e.puxar} ${e.puxar === 1 ? 'commit' : 'commits'}` : 'Puxar';
    const enviar = e?.servidor ? `Enviar ${e.enviar} ${e.enviar === 1 ? 'commit' : 'commits'}` : 'Publicar o ramo';
    const dica = e && !e.servidor ? 'Publicar o ramo no servidor' : 'Enviar';
    for (const [b, n, operacao, conta, nome, title] of [[btnPuxar, nPuxar, 'puxar', e?.puxar, puxar, 'Puxar'], [btnEnviar, nEnviar, 'enviar', e?.enviar, enviar, dica]] as const) {
      const cancela = naRede === operacao;
      b.classList.toggle('gc-cancelar', cancela);
      n.textContent = cancela ? 'Cancelar' : String(conta ?? 0);
      b.setAttribute('aria-label', cancela ? TEXTO_CANCELAR_REDE[operacao] : nome);
      b.title = cancela ? TEXTO_CANCELAR_REDE[operacao] : title;
      b.setAttribute('aria-disabled', String(emAndamento && !cancela));
    }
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
    if (mensagem.value.trim() === '') {
      aviso.textContent = 'Escreva a mensagem do commit.';
      mensagem.focus();
      return;
    }
    aviso.textContent = '';
    // Um gancho do projeto pode levar minutos: o que a pessoa escreve e desmarca nesse tempo já é do próximo commit.
    const enviada = mensagem.value;
    const deFora = [...fora];
    if (await a.commit(enviada, caminhos, enviarDepois)) {
      if (mensagem.value === enviada) {
        mensagem.value = '';
        sugerida.textContent = '';
        atualizarSugerir();
      }
      for (const c of deFora) fora.delete(c); // o que sobrou começa marcado de novo
      pintarArvore();
    }
  }
  btnCommit.addEventListener('click', () => { void fazerCommit(false); });
  itemEnviar.addEventListener('click', () => { void fazerCommit(true); });
  btnMais.addEventListener('click', (e) => { if (btnMais.getAttribute('aria-disabled') === 'true') e.preventDefault(); });
  // O ícone de sugerir só aparece com o campo vazio (ou enquanto a IA escreve: parar é o único jeito de cancelar). Escondido não
  // sai do lugar (visibility), e fica fora do Tab e da árvore de acessibilidade (inert).
  function atualizarSugerir(): void {
    const esconder = !sugerindo && mensagem.value.trim() !== '';
    if (esconder && document.activeElement === btnSugerir) mensagem.focus(); // o foco nunca fica num botão escondido
    btnSugerir.inert = esconder;
  }
  mensagem.addEventListener('input', () => {
    atualizarSugerir();
    if (!sugerindo) sugerida.textContent = ''; // "A IA está escrevendo…" fica enquanto a IA escreve (o botão de parar a descreve)
    if (aviso.textContent === 'Escreva a mensagem do commit.') aviso.textContent = '';
  });
  // A sugestão entra no lugar do que estava como uma edição normal: a pilha de desfazer do campo (Ctrl+Z) guarda o texto anterior.
  function usarSugestao(texto: string, ia: string): void {
    mensagem.focus();
    // Com o painel escondido o foco não vem ao campo, e o execCommand escreveria no elemento que o tem (filtro, editor, terminal).
    if (document.activeElement === mensagem) {
      mensagem.select();
      if (!document.execCommand('insertText', false, texto)) mensagem.value = texto;
    } else mensagem.value = texto;
    mensagem.setSelectionRange(mensagem.value.length, mensagem.value.length);
    atualizarSugerir();
    sugerida.classList.add('so-leitor');
    sugerida.textContent = `Mensagem sugerida pelo ${ia}. Revise antes do commit.`;
  }
  function mostrarSugerindo(sim: boolean): void {
    sugerindo = sim;
    btnSugerir.classList.toggle('gc-parar', sim);
    btnSugerir.replaceChildren(icone(sim ? ICONE_PARAR : ICONE_SUGERIR));
    const nome = sim ? TEXTO_PARAR : TEXTO_SUGERIR;
    btnSugerir.setAttribute('aria-label', nome);
    btnSugerir.dataset.dica = nome;
    if (sim) btnSugerir.setAttribute('aria-describedby', sugerida.id); else btnSugerir.removeAttribute('aria-describedby');
    atualizarSugerir();
  }
  sugerida.id = `${o.prefixo}-sugerida`;
  btnSugerir.addEventListener('click', async () => {
    if (sugerindo) { a.cancelarSugestao(); return; }
    if (!estado) return;
    const caminhos = vaoNoCommit(estado.mudancas, fora);
    if (caminhos.length === 0) { aviso.textContent = 'Marque o que vai no commit.'; return; }
    mostrarSugerindo(true);
    sugerida.classList.remove('so-leitor');
    sugerida.textContent = 'A IA está escrevendo a mensagem…';
    const r = await a.sugerir(caminhos).finally(() => { mostrarSugerindo(false); });
    sugerida.textContent = '';
    if (!r) return;
    usarSugestao(r.mensagem, r.ia);
  });
  listaConflito.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.gc-escolher') : null;
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    e.stopPropagation();
    const c = estado?.juncao?.conflitos.find((x) => !x.fora && x.caminho === b.dataset.caminho);
    if (c) a.escolher(c);
  });
  btnBuscar.addEventListener('click', () => { a.buscar(); });
  // O botão muda de "Puxar" para "Cancelar" e volta: o segundo clique de um clique duplo e o Enter segurado não fazem a outra coisa.
  for (const [b, operacao, fazer] of [[btnPuxar, 'puxar', a.puxar], [btnEnviar, 'enviar', a.enviar]] as const) {
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); });
    b.addEventListener('click', (e) => {
      if (e.detail >= 2) return;
      if (naRede === operacao) a.cancelarRede(); else fazer();
    });
  }
  btnResolver.addEventListener('click', (e) => { if (e.detail < 2) a.resolver(); }); // o agente abre antes do segundo clique de um clique duplo
  btnDesfazer.addEventListener('click', () => { a.desfazer(); });
  btnConcluir.addEventListener('click', () => {
    if (btnConcluir.getAttribute('aria-disabled') !== 'true') { a.concluir(); return; }
    const pendentes = estado?.juncao?.conflitos.filter((c) => !c.pronto) ?? [];
    const faltam = pendentes.length;
    const como = pendentes.every((c) => !c.tipo) ? `Tire as marcas de conflito dele${faltam === 1 ? '' : 's'}` : 'Resolva cada um (tire as marcas, ou use Escolher…)';
    if (faltam > 0) situacao(`Ainda ${faltam === 1 ? 'há 1 arquivo' : `há ${faltam} arquivos`} com conflito (C). ${como} antes de concluir.`);
  });
  listaConflito.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.gc-conflito') : null;
    if (!b || b.getAttribute('aria-disabled') === 'true' || !b.dataset.caminho) return;
    // pelo teclado (detail 0), a aba fixa com o foco no texto; um clique, a pré-visualização; o segundo, o dblclick
    const detalhe = (e as MouseEvent).detail;
    if (detalhe < 2) a.abrirArquivo(b.dataset.caminho, detalhe === 0, detalhe === 0);
  });
  listaConflito.addEventListener('dblclick', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.gc-conflito') : null;
    if (!b || b.getAttribute('aria-disabled') === 'true' || !b.dataset.caminho) return;
    a.abrirArquivo(b.dataset.caminho, true, true);
  });
  btnFechar.addEventListener('click', (e) => { a.fechar(e.detail === 0); });
  btnErro.addEventListener('click', () => { mostrarErro(null); });

  function mostrarErro(texto: string | null, detalhe?: string): void {
    erro.hidden = texto === null;
    erroResumo.textContent = texto ?? '';
    erroTexto.textContent = detalhe ?? '';
    erroGit.hidden = !detalhe;
    if (texto !== null) { status.textContent = ''; carregando.hidden = true; }
  }
  function situacao(texto: string): void { status.textContent = texto; }

  pintar();
  return {
    el: painel,
    botaoRamo,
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
      if (!blocoJuncao.hidden) { (listaConflito.querySelector<HTMLElement>('.gc-conflito') ?? btnResolver).focus(); return; }
      if (!blocoCommit.hidden) { mensagem.focus(); return; }
      btnFechar.focus();
    },
    pintar(e) { estado = e; pintar(); },
    definirAgente(nomeIa, comando) {
      if (nomeIa !== null) agente.nomeIa = nomeIa;
      agente.comando = comando;
      dicaAgente.textContent = dicaDoAgente(agente.nomeIa, comando);
    },
    mostrarErro,
    temErro: () => !erro.hidden,
    situacao,
    ocupado(sim) {
      emAndamento = sim;
      painel.setAttribute('aria-busy', String(sim));
      for (const b of [btnBuscar, btnResolver, btnDesfazer]) b.setAttribute('aria-disabled', String(sim));
      pintarContas();
      if (estado?.juncao) pintarConflitos(estado); else pintarBotao();
    },
    rede(operacao) { naRede = operacao; pintarContas(); },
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
