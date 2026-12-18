// Corpo de um terminal, abaixo da barra de abas: o xterm, a nota de terminal parado, renomear e fechar. Todos ficam
// empilhados na mesma área (com a grade ligada, cada um na sua parte); fora da vista o terminal continua vivo, do mesmo tamanho e
// recebendo a saída, sem desenhá-la.
// O xterm é carregado com import() dentro de montarCorpo: este módulo continua carregável em Node.
import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { Api } from '../../shared/api.ts';
import type { EstadoTerminal } from '../../shared/eventos.ts';
import type { TerminalReg } from '../../main/db.ts';
import { nomeAutomatico, tituloCompleto } from '../../shared/nome-terminal.ts';
import { comTecla } from '../../shared/atalhos.ts';
import { definirInerte, prepararPausa } from './xterm-pausa.ts';
import { temaXterm } from './xterm-tema.ts';
import { confirmar } from './confirmar.ts';
import { abrirRenomear } from './renomear-terminal.ts';
import { avisar } from './avisos.ts';
import { copiarTexto } from './copiar.ts';
import { idDaAba, idDoCorpo } from './barra-abas.ts';
import { botao, ICONES, rotular } from './pecas.ts';
import { logoCli } from './logo-cli.ts';
import { situacaoDaAba, temStatus, type Aba, type Retomada } from '../telas/abas-logica.ts';
import { atalhos } from '../atalhos-registro.ts';
import { EVENTO_TEMA } from '../tema.ts';
import { opcaoHistorico } from '../opcao-historico.ts';
import {
  aceitaEntrada, aposReproducao, colaDoNavegador, deveRedimensionar, dicaDoTerminal, ehRespostaAutomatica,
  estadoAoMontar, notaDoEstado, pedacosDaReproducao, precisaConfirmarFechar, type Tamanho,
} from '../telas/terminais-logica.ts';

export interface GanchosCorpo {
  estadoInicial?: EstadoTerminal | null;
  /** Criado agora: a reprodução é recente e as respostas automáticas do xterm seguem para o PTY. */
  novo?: boolean;
  /** O estado lido junto com a reprodução (ao montar) mudou o estado do terminal. */
  aoSincronizarEstado: (novo: EstadoTerminal) => void;
  /** Nome trocado pelo usuário (já gravado); `focar`: ele não saiu da janela de renomear antes do fim. */
  aoRenomear: (focar: boolean) => void;
  /** Fechado no main: a tela tira o corpo e a aba. */
  aoFechar: () => void;
  /** Leva o foco à aba à vista, onde ele espera o xterm abrir. */
  focarAba: () => void;
  /** Aba de IA com conversa guardada e sem processo nesta execução do app: coberta pela capa até a tela pedir para retomar. */
  pausada?: boolean;
  /** "Começar uma nova", no aviso da conversa que não voltou. */
  aoComecarNova?: () => void;
  /** Na grade: o botão Recolher da faixa. Quem decide o que fica à vista e para onde vai o foco é a tela (terminais.ts). */
  aoRecolher?: () => void;
  /** Na grade: o botão Expandir (ou Restaurar) da faixa. Também aqui, quem decide é a tela. */
  aoExpandir?: () => void;
}

/** Na grade (Parâmetros › "Dividir a tela…"): o lugar do terminal e o que a faixa dele mostra. */
export interface ParteDoCorpo {
  /** O `grid-area` da parte (telas/grade-logica.ts, areaDaParte). */
  area: string;
  aba: Aba;
  /** É o terminal com o foco: a faixa fica destacada. */
  foco: boolean;
  /** É o expandido (ocupa a área inteira do projeto): o botão diz "Restaurar". */
  expandido: boolean;
  /** A faixa aparece: só com 2 ou mais terminais na tela (telas/grade-logica.ts, comFaixas); com 1 só, ele ocupa a altura toda. */
  faixa: boolean;
}

export interface CorpoTerminal {
  el: HTMLElement;
  /** Onde fica o xterm; a coluna de subagentes entra nela, ao lado dele. */
  linha: HTMLElement;
  reg(): TerminalReg;
  estado(): EstadoTerminal | null;
  atualizarEstado(e: EstadoTerminal): void;
  /** Nome que o Claude deu à conversa; quem chama repinta a tela. */
  definirNome(nome: string | null): void;
  /** Nome completo, que depende de haver outro terminal com o mesmo nome. */
  definirTitulo(titulo: string): void;
  receberDados(dados: string): void;
  /** Fora da vista: invisível e inerte (sem teclado, clique, Tab nem leitor de tela), com o mesmo tamanho. */
  definirAVista(v: boolean): void;
  /**
   * Grade ligada: o lugar do terminal, com a faixa do nome em cima; vale também para o que não cabe e está fora da vista.
   * null, sem a grade: o corpo ocupa a área toda, sem faixa, e volta a ser o painel da aba.
   */
  definirParte(p: ParteDoCorpo | null): void;
  /**
   * A tela do projeto foi guardada (telas/lados.ts), ou o terminal não cabe na grade: ele segue recebendo a saída, mas não se
   * mede nem manda tamanho ao PTY, a não ser a primeira vez, se ainda não tinha tamanho. Ao voltar, ajusta-se na hora ao tamanho
   * de agora (a janela, ou a grade, pode ter mudado enquanto isso). `depois`: a área ainda está mudando, e ele se ajusta quando ela
   * parar, junto com os outros.
   */
  pausar(v: boolean, depois?: boolean): void;
  /** Foco no xterm; se ainda carrega, assim que abrir; com falha, na aba. */
  focar(): void;
  /** Na grade: a faixa da parte tem botões (grade ligada). Sem a grade, está escondida e não é parada do F6. */
  temFaixa(): boolean;
  /** O foco está num botão da faixa. */
  focoNaFaixa(): boolean;
  /** Foco no botão Recolher da faixa (parada do F6 entre o terminal e os painéis). */
  focarFaixa(): void;
  /** Com painéis de subagente ao lado, "Sair do terminal" passa por eles antes da aba: muda a dica falada. */
  definirPaineis(v: boolean): void;
  /** Com algum texto: arrastar ou dar um clique duplo no vazio também marca, mas não há o que copiar. */
  temSelecao(): boolean;
  /** Copia a seleção e a desfaz: apertada de novo, a tecla já chega à CLI. */
  copiar(): void;
  limparSelecao(): void;
  renomear(): Promise<void>;
  pedirFechar(): Promise<void>;
  /** A conversa desta aba ao reabrir o app (telas/abas-logica.ts). */
  retomada(): Retomada;
  /** A tela pediu para retomar a conversa: a capa diz "Retomando a conversa…". */
  iniciarRetomada(): void;
  /** O main abriu o processo retomado (com 80x24): o tamanho de agora vai para ele. */
  processoAberto(): void;
  /** A CLI terminou de redesenhar a conversa: a capa sai, e o foco que esperava na aba vai para o xterm. */
  pronto(): void;
  /** A conversa não voltou: o aviso com a última linha da CLI, "Começar uma nova" e "Fechar aba". */
  falhouRetomada(linha: string | null): void;
  destruir(): void;
}

/** Passa dos 150 ms em que subagentes que terminam e começam em seguida contam como um só: a coluna fecha, abre e o PTY não muda. */
const ATRASO_AJUSTE_MS = 180;
// Com a divisória dos dois lados na mão, a largura muda a cada passo: os terminais esperam e se ajustam uma vez, depois que ela para.
let segurando = false;
const esperandoAjuste = new Set<() => void>();
export function segurarAjustes(v: boolean): void {
  segurando = v;
  if (v) return;
  const todos = [...esperandoAjuste];
  esperandoAjuste.clear();
  for (const agendar of todos) agendar();
}
const EH_WINDOWS = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

export function temaAtual() {
  const css = getComputedStyle(document.documentElement);
  return temaXterm((token) => css.getPropertyValue(token), document.documentElement.style.colorScheme === 'light');
}

/** Os botões da faixa (grade), como no desenho: o traço do Recolher e os cantos do Expandir (para fora) e do Restaurar (para dentro). */
const ICONE_RECOLHER = ICONES.recolher;
const ICONE_EXPANDIR = 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5';
export const ICONE_RESTAURAR = 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5';

export function montarCorpo(t: TerminalReg, api: Api, ganchos: GanchosCorpo): CorpoTerminal {
  let estadoAtual: EstadoTerminal | null = ganchos.estadoInicial ?? null;
  let destruido = false;
  let fechando = false;
  let term: Terminal | null = null;
  let fit: FitAddon | null = null;
  let vivo = false; // reprodução já escrita: dados novos vão direto ao xterm
  let falhou = false;
  let pendentes: string[] = [];
  let ultimoTamanho: Tamanho | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pausado = false; // a tela do projeto está guardada, ou o terminal não cabe na grade
  let naGrade = false; // o último definirParte deu um lugar a ele
  let comFaixa = false; // e a faixa dele está à vista
  let medido = false; // já saiu dos 80x24 com que o xterm nasce
  let ignorarRespostas = false;
  let esperaFoco: Element | null = null; // onde o foco espera o xterm abrir
  let renomeando = false;
  let comPaineis = false;
  let teclou = false; // alguma tecla foi apertada com o foco já aqui
  let retomada: Retomada = ganchos.pausada === true ? 'pausada' : null;
  let atual: TerminalReg = t; // o nome muda ao renomear e quando o Claude dá outro à conversa
  let titulo = tituloCompleto(t, false);
  const base = `ct-${t.id}`;

  const el = document.createElement('div');
  el.className = 'ct-corpo';
  el.id = idDoCorpo(t.id);
  el.setAttribute('role', 'tabpanel');
  el.setAttribute('aria-labelledby', idDaAba(t.id));
  el.inert = true; // até a tela dizer qual terminal está à vista
  const caixaXterm = document.createElement('div');
  caixaXterm.className = 'ct-xterm-caixa';
  const area = document.createElement('div');
  area.className = 'ct-xterm';
  // O xterm fica com Tab (as CLIs precisam dele); a saída por teclado é o atalho "Sair do terminal", anunciado ao entrar.
  const dica = document.createElement('span');
  dica.className = 'so-leitor';
  dica.id = `${base}-dica`;
  caixaXterm.append(dica, area);
  // Terminal que não roda mais: faixa compacta acima do xterm explicando como continuar.
  const nota = document.createElement('p');
  nota.className = 'ct-nota';
  nota.id = `${base}-nota`;
  nota.hidden = true;
  const linha = document.createElement('div');
  linha.className = 'ct-linha';
  linha.append(caixaXterm);
  // Na grade, em cima de cada parte com 2 ou mais na tela: o nome e o sinal da aba (sem a grade, ou com 1 só, escondida). A faixa não é botão nem parada do Tab:
  // clicar nela, como em qualquer ponto da parte, leva o teclado ao terminal (o mousedown do corpo, mais abaixo). O que se repinta
  // fica em `faixaInfo`; os botões da parte ficam ao lado dele.
  const faixa = document.createElement('div');
  faixa.className = 'ct-faixa';
  faixa.hidden = true;
  const faixaInfo = document.createElement('div');
  faixaInfo.className = 'ct-faixa-info';
  // Os botões da parte, à direita: botões comuns (paradas do Tab), com o nome do terminal. Só avisam a tela (terminais.ts).
  const botoesFaixa = document.createElement('div');
  botoesFaixa.className = 'ct-faixa-botoes';
  const btnRecolher = botao('btn-icone ct-recolher', '', ICONE_RECOLHER);
  btnRecolher.addEventListener('click', () => { ganchos.aoRecolher?.(); });
  const btnExpandir = botao('btn-icone ct-expandir', '', ICONE_EXPANDIR);
  btnExpandir.addEventListener('click', () => { ganchos.aoExpandir?.(); });
  botoesFaixa.append(btnRecolher, btnExpandir);
  faixa.append(faixaInfo, botoesFaixa);
  let faixaPintada = '';
  /** O nome de cada botão diz de qual terminal ele é ("Recolher Claude Code"): no aria-label e, igual, na dica do mouse. */
  let parteAtual: ParteDoCorpo | null = null; // a dica do Expandir se repinta quando a tecla muda na tela Atalhos
  const pintarBotoes = (p: ParteDoCorpo): void => {
    parteAtual = p;
    rotular(btnRecolher, `Recolher ${p.aba.titulo}`);
    const nome = `${p.expandido ? 'Restaurar' : 'Expandir'} ${p.aba.titulo}`;
    btnExpandir.setAttribute('aria-label', nome);
    btnExpandir.title = comTecla(nome, atalhos.mapa()['terminal.expandir']); // a tecla, só na dica do mouse
    btnExpandir.querySelector('path')?.setAttribute('d', p.expandido ? ICONE_RESTAURAR : ICONE_EXPANDIR);
  };
  el.append(faixa, nota, linha);
  /** Refeita só quando o texto, a conta ou o sinal muda: o clique nela passa por aqui (o foco muda) e não pode perder o alvo. */
  const pintarFaixa = (aba: Aba): void => {
    const situacao = situacaoDaAba(aba);
    const sinal = aba.retomada === 'pausada' ? 'pausada' : aba.estado ?? 'nenhum';
    const chave = JSON.stringify([aba.titulo, aba.texto, aba.tipo, aba.conta, situacao, sinal]);
    if (chave === faixaPintada) return;
    faixaPintada = chave;
    const nome = document.createElement('span');
    nome.className = 'ct-faixa-nome';
    nome.textContent = `${aba.texto.inicio}${aba.texto.nome}${aba.texto.numero}`;
    const partes: HTMLElement[] = [logoCli(aba.tipo, 'ab-logo')];
    if (temStatus(aba.tipo)) {
      const status = document.createElement('span');
      status.className = 'ab-status'; // o mesmo sinal da aba (forma e cor, app.css)
      status.dataset.estado = sinal;
      partes.push(status);
    }
    partes.push(nome);
    if (aba.conta !== null) {
      const conta = document.createElement('span');
      conta.className = 'ab-conta'; // como na aba: só com duas ou mais contas daquela IA
      conta.dir = 'auto';
      conta.textContent = aba.conta;
      partes.push(conta);
    }
    if (situacao !== null) {
      const leitor = document.createElement('span');
      leitor.className = 'so-leitor';
      leitor.textContent = `, ${situacao}`;
      partes.push(leitor);
    }
    faixaInfo.replaceChildren(...partes);
  };
  const definirParte = (p: ParteDoCorpo | null): void => {
    if (p === null) {
      if (!naGrade) return;
      naGrade = false;
      comFaixa = false;
      faixaPintada = '';
      faixa.hidden = true;
      faixaInfo.replaceChildren();
      delete faixa.dataset.foco;
      el.style.gridArea = '';
      el.setAttribute('role', 'tabpanel');
      el.setAttribute('aria-labelledby', idDaAba(t.id));
      el.removeAttribute('aria-label');
      return;
    }
    naGrade = true;
    el.style.gridArea = p.area;
    // A parte é um grupo com o nome do terminal (no lugar do painel da aba, que é o que se vê sem a grade).
    el.setAttribute('role', 'group');
    el.removeAttribute('aria-labelledby');
    el.setAttribute('aria-label', p.aba.titulo);
    const tinha = comFaixa;
    comFaixa = p.faixa;
    faixa.hidden = !p.faixa;
    if (tinha !== comFaixa) agendarAjuste(); // a faixa saiu ou voltou: o xterm ganha ou perde a altura dela e se ajusta
    if (tinha && !comFaixa && faixa.contains(document.activeElement)) focarCorpo(); // o foco não fica num botão que sumiu
    if (p.foco) faixa.dataset.foco = ''; else delete faixa.dataset.foco;
    pintarFaixa(p.aba);
    pintarBotoes(p);
  };
  // Conversa que volta ao reabrir o app: a capa cobre o xterm enquanto a CLI redesenha; o aviso, quando ela não volta. Os dois
  // ficam por cima do corpo, que não muda de tamanho: o PTY nunca é redimensionado por eles. A capa nunca mostra o comando.
  const capa = document.createElement('div');
  capa.className = 'ct-capa';
  const ponto = document.createElement('span');
  ponto.className = 'ct-capa-ponto';
  ponto.setAttribute('aria-hidden', 'true');
  const capaTexto = document.createElement('p');
  capaTexto.className = 'ct-capa-texto';
  capaTexto.textContent = 'Retomando a conversa…';
  capa.append(ponto, capaTexto);
  const aviso = document.createElement('div');
  aviso.className = 'ct-retomada';
  aviso.setAttribute('role', 'group');
  const avisoTitulo = document.createElement('p');
  avisoTitulo.className = 'ct-retomada-titulo';
  avisoTitulo.id = `${base}-retomada`;
  avisoTitulo.textContent = 'Não deu para retomar esta conversa.';
  aviso.setAttribute('aria-labelledby', avisoTitulo.id);
  const avisoLinha = document.createElement('p');
  avisoLinha.className = 'ct-retomada-linha';
  avisoLinha.dir = 'auto'; // a última linha da CLI pode vir em qualquer escrita
  avisoLinha.hidden = true;
  const botoes = document.createElement('div');
  botoes.className = 'ct-retomada-botoes';
  const btnNova = botao('btn btn-primario ct-retomada-nova', 'Começar uma nova');
  const btnFecharAba = botao('btn ct-retomada-fechar', 'Fechar aba');
  btnNova.addEventListener('click', () => { ganchos.aoComecarNova?.(); });
  btnFecharAba.addEventListener('click', () => { void pedirFechar(); });
  botoes.append(btnNova, btnFecharAba);
  aviso.append(avisoTitulo, avisoLinha, botoes);
  el.append(capa, aviso);
  const pintarRetomada = (): void => {
    if (retomada === null) delete el.dataset.retomada; else el.dataset.retomada = retomada;
    capa.hidden = retomada !== 'pausada' && retomada !== 'retomando';
    aviso.hidden = retomada !== 'falhou';
  };
  pintarRetomada();

  const pintarTitulo = (): void => {
    // Com o foco nela, o leitor de tela falaria cada nome novo que o Claude dá: o rótulo espera o foco sair.
    const entrada = term?.textarea;
    if (!entrada || (nomeAutomatico(t.tipo) && entrada === document.activeElement)) return;
    entrada.setAttribute('aria-label', `Entrada do terminal ${titulo}`);
  };

  const pintarDica = (): void => { dica.textContent = dicaDoTerminal(aceitaEntrada(estadoAtual), atalhos.mapa(), comPaineis); };
  const pintarEstado = (): void => {
    const explicacao = notaDoEstado(estadoAtual);
    nota.textContent = explicacao ?? '';
    nota.hidden = explicacao === null || retomada !== null; // a capa e o aviso de retomada já explicam
    // Encerrado ou indisponível: o xterm não manda digitação (o main já ignora id sem PTY), e quem entra
    // nele ouve a nota e que é só leitura.
    const vivo = aceitaEntrada(estadoAtual);
    pintarDica();
    term?.textarea?.setAttribute('aria-describedby', explicacao === null ? dica.id : `${nota.id} ${dica.id}`);
    if (term) term.options.disableStdin = !vivo;
  };
  pintarEstado();
  const pararDicas = atalhos.aoMudar(() => { pintarEstado(); if (parteAtual) pintarBotoes(parteAtual); });

  /** Falhou a retomada: no "Começar uma nova". Coberto pela capa ou sem o xterm ainda: na aba, esperando por ele. */
  function focarCorpo(): void {
    if (retomada === 'falhou') { btnNova.focus(); return; }
    if (retomada !== null) { ganchos.focarAba(); esperaFoco = document.activeElement; return; } // coberto: espera o pronto
    if (term) { term.focus(); return; }
    ganchos.focarAba();
    if (!falhou) esperaFoco = document.activeElement;
  }

  /** A capa sai e o terminal aparece; o foco que esperava na aba vai para o xterm. */
  const sairDaCapa = (): void => {
    retomada = null;
    pintarRetomada();
    pintarEstado();
    // Sem o xterm ainda (carregando), o foco que espera fica para o fim da carga, como sem retomada.
    if (term) {
      if (esperaFoco && !el.inert && document.activeElement === esperaFoco) term.focus();
      esperaFoco = null;
    }
  };
  /**
   * Retomando, o processo que termina sem o pronto e sem a falha (o app o encerrou: ao sair, ou ao instalar uma atualização
   * que falhou e deixou o app aberto) não deixa a capa presa: a aba fica como as encerradas.
   */
  const aplicarEstado = (e: EstadoTerminal): void => {
    estadoAtual = e;
    if (retomada === 'retomando' && !aceitaEntrada(e)) sairDaCapa(); else pintarEstado();
  };

  const temSelecao = (): boolean => (term?.getSelection().trim() ?? '') !== '';
  // O copiar do navegador (Ctrl+Insert) não passa pelos atalhos, e o xterm copiaria uma seleção em branco.
  caixaXterm.addEventListener('copy', (e) => { if (!temSelecao()) e.stopPropagation(); }, true);

  // Clique na nota ou na margem também leva ao terminal (no próprio xterm, ele mesmo cuida disso; a coluna de subagentes, também).
  // Na capa ou no fundo do aviso de retomada, o foco não se perde: vai para onde a aba o põe (o botão do aviso, ou a aba).
  // Os botões do aviso recebem o foco e o clique como sempre, e a última linha se marca com o mouse, para copiar: o foco sai
  // para a tela (nunca para o xterm), e a tecla de copiar fica com o navegador, que copia o texto marcado.
  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const alvo = e.target instanceof Element ? e.target : null;
    // Os botões da faixa (grade) agem no clique e não levam o foco: ele fica onde estava, e a tela decide para onde vai.
    if (alvo?.closest('.ct-faixa button')) { e.preventDefault(); return; }
    if (retomada !== null) {
      if (alvo?.closest('button, .ct-retomada-linha')) return;
      e.preventDefault();
      focarCorpo();
      return;
    }
    if (!term || alvo?.closest('.xterm, .sa')) return;
    e.preventDefault();
    term.focus();
  });

  // A primeira medida vale também com a tela guardada, que ocupa a área dela sem aparecer: o processo pode já rodar num tamanho
  // maior, e a saída dele lida em 80x24 ficaria embaralhada no histórico (aumentar depois não conserta).
  const parado = (): boolean => pausado && medido;
  const ajustar = (): void => {
    if (!term || !fit || destruido || parado()) return;
    if (area.clientWidth === 0 || area.clientHeight === 0) return; // sem espaço na tela: nunca manda tamanho 0
    // O renderizador DOM do xterm 6 arredonda a largura do desenho pelas colunas de agora (DomRenderer._updateDimensions): a conta do
    // fit muda com as colunas que o terminal tem. Medido a partir de outras (os 80 de nascença, o tamanho de antes), pode parar a uma
    // coluna do tamanho estável; repetido com as colunas novas, acerta. Até 3 vezes, para nunca girar.
    try {
      for (let i = 0; i < 3; i++) {
        const [c, l] = [term.cols, term.rows];
        fit.fit();
        if (term.cols === c && term.rows === l) break;
      }
    } catch { return; }
    medido = true;
    // A nota acima do xterm tira linhas dele, mas o processo já não existe; pausada, ele ainda não existe.
    if (!aceitaEntrada(estadoAtual) || retomada === 'pausada') return;
    const novo = { cols: term.cols, rows: term.rows };
    if (!deveRedimensionar(ultimoTamanho, novo)) return;
    ultimoTamanho = novo;
    api.terminais.redimensionar(t.id, novo.cols, novo.rows);
  };
  const agendarAjuste = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (parado()) return;
    timer = setTimeout(() => { timer = null; if (segurando) esperandoAjuste.add(agendarAjuste); else ajustar(); }, ATRASO_AJUSTE_MS);
  };
  const observador = new ResizeObserver(() => agendarAjuste());
  observador.observe(area);
  const aoTema = (): void => { if (term) term.options.theme = temaAtual(); };
  document.addEventListener(EVENTO_TEMA, aoTema);
  // Salvar em Parâmetros vale na hora: o xterm aceita trocar o histórico em uso (diminuir descarta as linhas mais antigas).
  const pararHistorico = opcaoHistorico.aoMudar((linhas) => { if (term) term.options.scrollback = linhas; });

  async function renomear(): Promise<void> {
    if (renomeando || destruido) return;
    renomeando = true;
    const r = await abrirRenomear(atual, titulo, api).finally(() => { renomeando = false; });
    if (!r) return; // desistiu ou falhou: o foco já voltou a quem abriu
    atual = r.valor;
    // Esc durante a gravação: o nome vale, mas o foco fica onde o usuário o deixou.
    ganchos.aoRenomear(!r.fechouAntes);
  }

  async function pedirFechar(): Promise<void> {
    if (fechando || destruido) return;
    // Pausada ou sem a conversa de volta, não há processo a encerrar: fecha sem perguntar.
    if (precisaConfirmarFechar(estadoAtual) && retomada !== 'pausada' && retomada !== 'falhou') {
      const sim = await confirmar({
        titulo: `Fechar ${titulo}?`, texto: 'O processo deste terminal será encerrado e o que estiver rodando nele para.',
        sim: 'Fechar terminal',
      });
      if (!sim || destruido) return;
    }
    fechando = true;
    let r: Awaited<ReturnType<Api['terminais']['fechar']>>;
    try { r = await api.terminais.fechar(t.id); } catch { r = { ok: false, erro: 'Não foi possível fechar o terminal.' }; }
    fechando = false;
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    ganchos.aoFechar();
  }

  const falhar = (): void => {
    falhou = true;
    pendentes = [];
    const p = document.createElement('p');
    p.className = 'ct-falha';
    p.textContent = 'Não foi possível carregar o terminal. Feche o projeto (no "⋯") e abra de novo.';
    area.replaceChildren(p);
  };

  void (async () => {
    let xterm: typeof import('@xterm/xterm');
    let addonFit: typeof import('@xterm/addon-fit');
    try {
      [xterm, addonFit] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
    } catch {
      if (!destruido) falhar();
      return;
    }
    if (destruido) return;
    let novoTerm: Terminal;
    try {
      const css = getComputedStyle(document.documentElement);
      novoTerm = new xterm.Terminal({
        fontFamily: css.getPropertyValue('--fonte-mono').trim() || 'monospace',
        fontSize: 13,
        scrollback: opcaoHistorico.linhas(),
        cursorBlink: false,
        disableStdin: !aceitaEntrada(estadoAtual),
        theme: temaAtual(),
        ...(EH_WINDOWS ? { windowsPty: { backend: 'conpty' as const } } : {}),
      });
      const f = new addonFit.FitAddon();
      novoTerm.loadAddon(f);
      novoTerm.open(area);
      prepararPausa(novoTerm);
      // A tecla de um atalho não vai para o PTY. Colar chega pelo evento paste, que o xterm trata.
      novoTerm.attachCustomKeyEventHandler((ev) => {
        if (!atalhos.filtroXterm(ev)) return false;
        // Enter segurado numa aba, num menu ou em "Fechar terminal" traz o foco para cá e continua repetindo: responderia
        // à CLI sem querer. A repetição só vale para a tecla apertada aqui.
        if (ev.type === 'keydown' && !ev.repeat) teclou = true;
        if (ev.repeat && !teclou) { ev.preventDefault(); return false; }
        if (colaDoNavegador(ev)) ev.preventDefault();
        return true;
      });
      novoTerm.onData((d) => {
        if (!aceitaEntrada(estadoAtual)) return;
        // Durante a reprodução de um terminal antigo, só as respostas automáticas do xterm são descartadas.
        if (ignorarRespostas && ehRespostaAutomatica(d)) return;
        api.terminais.escrever(t.id, d);
      });
      term = novoTerm;
      fit = f;
      pintarTitulo();
      pintarEstado();
      novoTerm.textarea?.addEventListener('blur', () => { teclou = false; pintarTitulo(); pintarDica(); });
    } catch {
      falhar();
      return;
    }
    ajustar();
    // Pedido de foco feito enquanto carregava: só se o foco ainda espera na mesma aba. Coberto pela capa, ele espera o pronto.
    if (retomada === null) {
      if (esperaFoco && !el.inert && document.activeElement === esperaFoco) novoTerm.focus();
      esperaFoco = null;
    }
    if (retomada === 'pausada') {
      // Sem processo nesta execução do app: nada a reproduzir. O que chegar depois de retomar vai direto ao xterm.
      for (const p of pendentes) novoTerm.write(p);
      pendentes = [];
      vivo = true;
      return;
    }
    let reproducao = '';
    let instantaneo: EstadoTerminal | null = null;
    try {
      const r = await api.terminais.reproduzir(t.id);
      reproducao = typeof r?.dados === 'string' ? r.dados : '';
      instantaneo = r?.estado ?? null;
    } catch { reproducao = ''; }
    if (destruido) return; // destruir() já descartou o xterm
    // Estado lido no main junto com os dados: corrige "sem status" após recarregar a janela e marca
    // como encerrado o terminal sem PTY (app reaberto).
    const anterior = estadoAtual;
    const sincronizado = estadoAoMontar(anterior, instantaneo);
    if (sincronizado && sincronizado !== anterior) {
      aplicarEstado(sincronizado);
      ganchos.aoSincronizarEstado(sincronizado);
    }
    if (reproducao) {
      // Reprodução de um terminal antigo pode conter perguntas ao terminal (ex.: posição do cursor) já
      // respondidas: o xterm responderia de novo e o texto apareceria como digitado na CLI. Processo novo (ou retomado): as
      // respostas vão para ele.
      const antigo = !ganchos.novo && retomada === null;
      if (antigo) ignorarRespostas = true;
      // Em pedaços, na ordem: o xterm lê alguns por vez e a página responde entre eles. Ocupado (aria-busy) até o último.
      el.setAttribute('aria-busy', 'true');
      const pedacos = pedacosDaReproducao(reproducao);
      pedacos.forEach((p, i) => {
        if (i < pedacos.length - 1) { novoTerm.write(p); return; }
        novoTerm.write(p, () => {
          if (antigo) ignorarRespostas = false;
          el.removeAttribute('aria-busy');
        });
      });
    }
    // Depois da reprodução, na fila do xterm: o que chegou enquanto ela era pedida, e depois a saída nova (receberDados).
    for (const p of aposReproducao(reproducao, pendentes)) novoTerm.write(p);
    pendentes = [];
    vivo = true;
  })();

  return {
    el,
    linha,
    reg: () => atual,
    estado: () => estadoAtual,
    atualizarEstado: aplicarEstado,
    definirNome(nome) { atual = { ...atual, nome }; },
    definirTitulo(novo) {
      if (novo === titulo) return;
      titulo = novo;
      pintarTitulo();
    },
    receberDados(dados) {
      if (destruido || falhou) return;
      if (vivo && term) term.write(dados); else pendentes.push(dados);
    },
    definirAVista(v) { definirInerte(el, !v); },
    definirParte,
    pausar(v, depois = false) {
      if (pausado === v || destruido) return;
      pausado = v;
      if (v) {
        if (timer) clearTimeout(timer);
        timer = null;
        esperandoAjuste.delete(agendarAjuste);
        return;
      }
      if (depois || segurando) agendarAjuste(); else ajustar();
    },
    definirPaineis(v) {
      comPaineis = v;
      // Com o foco no terminal, o leitor de tela falaria a dica inteira por cima de quem digita: ela espera o foco sair.
      if (!term || term.textarea !== document.activeElement) pintarDica();
    },
    focar: focarCorpo,
    temFaixa: () => naGrade && comFaixa,
    focoNaFaixa: () => naGrade && comFaixa && faixa.contains(document.activeElement),
    focarFaixa() { if (naGrade && comFaixa) btnRecolher.focus(); },
    temSelecao,
    copiar() { if (term && copiarTexto(term.getSelection())) term.clearSelection(); },
    limparSelecao() { term?.clearSelection(); },
    renomear,
    pedirFechar,
    retomada: () => retomada,
    iniciarRetomada() {
      if (retomada !== 'pausada') return;
      retomada = 'retomando';
      pintarRetomada();
      pintarEstado();
    },
    processoAberto() {
      ultimoTamanho = null; // o processo abriu com 80x24: o tamanho de agora vai para ele
      if (naGrade) medido = false; // também se a aba saiu da grade enquanto ele abria: parado, só a primeira medida passa
      ajustar();
    },
    pronto() {
      if (retomada === 'retomando') sairDaCapa();
    },
    falhouRetomada(linha) {
      if (retomada === 'falhou') return;
      retomada = 'falhou';
      avisoLinha.textContent = linha ?? '';
      avisoLinha.hidden = !linha;
      esperaFoco = null;
      pintarRetomada();
      pintarEstado();
    },
    destruir() {
      if (destruido) return;
      destruido = true;
      vivo = false;
      pendentes = [];
      if (timer) clearTimeout(timer);
      timer = null;
      esperandoAjuste.delete(agendarAjuste);
      observador.disconnect();
      pararDicas();
      document.removeEventListener(EVENTO_TEMA, aoTema);
      pararHistorico();
      try { term?.dispose(); } catch { /* ignora */ }
      term = null;
      fit = null;
    },
  };
}
