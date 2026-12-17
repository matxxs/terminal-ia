// Tela de terminais do projeto: uma barra com uma aba por terminal, o terminal à vista na área toda (com a grade ligada, os
// terminais do projeto dividindo a área, telas/grade-logica.ts) e um rodapé fino.
// Os PTYs vivem no main: desmontar a tela só solta os xterm, nunca mata terminais. Quem a monta (telas/lados.ts) a guarda
// enquanto outro projeto ou outra tela do app está à vista: ela segue recebendo a saída, mas não fala nem pede nada ao main.
import type { Projeto, TerminalReg } from '../../main/db.ts';
import type { CliInfo, Resp } from '../../shared/api.ts';
import { comTecla, textoCombinacao } from '../../shared/atalhos.ts';
import type { TipoCli } from '../../shared/eventos.ts';
import { eventoValido } from '../../shared/eventos.ts';
import { nomeAutomatico } from '../../shared/nome-terminal.ts';
import { nomeDaAbaDeLogin, temContas } from '../../shared/contas.ts';
import { CHAVE_TERMINAL_ATIVO, type TerminalLista } from '../../shared/retomada.ts';
import type { ControleTerminais, SituacaoTerminais } from '../atalhos-acoes.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { montarCpuRodape } from '../componentes/cpu-rodape.ts';
import { montarBarra } from '../componentes/barra-abas.ts';
import { montarCorpo, type CorpoTerminal } from '../componentes/corpo-terminal.ts';
import { el, trocarConteudo } from '../componentes/dom.ts';
import { montarMenu, trocarItens } from '../componentes/menu.ts';
import { modalAberto } from '../componentes/modal.ts';
import { montarOpcoesAdm, type ShellAdm } from '../componentes/opcoes-adm.ts';
import { montarOpcoes } from '../componentes/opcoes-terminal.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { irPara } from '../roteador.ts';
import { esquecerArquivos, montarArquivos } from '../arquivos/arquivos-tela.ts';
import { opcaoGrade } from '../opcao-grade.ts';
import { abaVizinha, contagensDoRodape, modeloAbas, temStatus, vistaAposFechar, vistaLembrada, type Aba } from './abas-logica.ts';
import {
  alternarExpandido, alternarTodos, areaDaParte, comNovo, focoAposFechar, focoNaGrade, montarGrade, ordemDeUso, quantosNaGrade,
  recolher, rotuloDeTodos, SEM_RECOLHA, tirarDaRecolha, todosRecolhidos, trazer, trocarNaRecolha, type Area, type Recolha,
} from './grade-logica.ts';
import { montarSubagentes } from './subagentes.ts';
import { contasDoApp } from '../contas-estado.ts';
import { abrirContasDaPasta, podeEscolherConta } from './contas-da-pasta.ts';
import {
  aceitaEntrada, anuncioDeTransicao, avisoDeEncerrados, criarRegistroEstados, opcoesNovoTerminal, textoRamo, type OpcaoTerminal, type RegistroEstados,
} from './terminais-logica.ts';

/** O lugar de uma tela que divide a área com a de outro projeto (telas/lados.ts). */
export interface LugarDaTela {
  /** Começo dos ids dos elementos, que não podem se repetir na página. */
  prefixo: string;
  colocar(secao: HTMLElement): void;
  /** É o último lado em que a pessoa clicou ou pôs o foco: o outro nunca pega o teclado sozinho. */
  emUso(): boolean;
  /** false: escondida, numa janela em que só cabe um lado, ou guardada. */
  naTela(): boolean;
  /**
   * Fora da vista, ou com o app em outra tela: a tela fica montada, invisível e inerte, e para o que é só para quem vê (git,
   * vigia da pasta, consumo, medir os terminais, avisos falados). Ao voltar, atualiza tudo na hora.
   */
  guardada?(): boolean;
  /**
   * Quem chama avisa (com `cb`) quando emUso(), naTela() ou guardada() podem ter mudado: a aba à vista retoma ou é gravada
   * como a ativa, e a tela guardada para ou volta.
   */
  aoMudar?: (cb: () => void) => void;
}

export interface ContextoTerminais {
  /** Sem ele, a tela está sozinha. */
  lugar?: LugarDaTela;
  /** Quantidade de terminais do projeto mudou (contador da barra lateral). */
  aoMudarQuantidade?: (n: number) => void;
  aoFecharProjeto?: () => void;
  /** "Remover do app…" no "⋯": quem chama pergunta antes. Sem ele, o item não aparece. */
  aoRemoverProjeto?: () => void;
  /** Chamado ao montar, com o que os atalhos podem fazer nesta tela. */
  aoAbrir?: (c: ControleTerminais) => void;
}

// Último estado conhecido de cada terminal, durante toda a vida da janela: os eventos que chegam com a
// tela fechada (ou antes de o terminal ser montado) não se perdem ao voltar para ela.
let registro: RegistroEstados | null = null;
function registroGlobal(): RegistroEstados {
  if (!registro) {
    const r = criarRegistroEstados();
    window.api.aoEvento((e) => { r.aplicar(e); });
    registro = r;
  }
  return registro;
}

// Conversas que não voltaram (id → última linha), durante toda a vida da janela: a falha que chega com a tela fechada, ou
// antes de sair dela, não se perde. Ao voltar, o main já não lista a aba como pausada (o processo dela existiu), e é daqui
// que ela volta com o aviso "Não deu para retomar esta conversa.".
let falhas: Map<string, string | null> | null = null;
function falhasGlobais(): Map<string, string | null> {
  if (!falhas) {
    const f = new Map<string, string | null>();
    window.api.terminais.aoRetomadaFalhou((id, linha) => { f.set(id, linha); });
    falhas = f;
  }
  return falhas;
}

/** Terminal à vista em cada projeto, até fechar o app. */
const vistos = new Map<number, string>();
/** Os terminais de cada projeto, do usado mais recentemente ao mais antigo (grade-logica.ts, ordemDeUso), até fechar o app. */
const usos = new Map<number, string[]>();
/** A aba ativa gravada (terminais.ativo), para não gravar de novo a mesma. undefined: ainda não lida nesta página. */
let ativoGravado: string | null | undefined;

/** O projeto saiu do app: o que esta página lembrava dele e dos terminais dele vai junto. */
export function esquecerProjeto(id: number, terminais: readonly string[]): void {
  vistos.delete(id);
  usos.delete(id);
  esquecerArquivos(id);
  for (const t of terminais) { registro?.esquecer(t); falhas?.delete(t); }
}
/** CLIs achadas na última procura: o menu abre na hora com elas. */
let detectadas: CliInfo[] | null = null;

const ESPERA_ENCERRADOS_MS = 1000;
/** Andando pelas abas com o teclado, quanto a aba pausada fica à vista antes de retomar. */
const ESPERA_RETOMAR_MS = 400;

/** Sem projeto ativo: explica e oferece abrir uma pasta. */
export function montarSemProjeto(raiz: HTMLElement, aoAbrirPasta: () => void): () => void {
  const s = el('section', 'tt-sem-projeto');
  s.setAttribute('aria-labelledby', 'tt-sem-titulo');
  const h = el('h1', '', 'Terminais');
  h.id = 'tt-sem-titulo';
  const p = el('p', 'tt-vazio-texto', 'Nenhum projeto aberto. Escolha um projeto na barra lateral ou abra uma pasta.');
  const b = botao('btn btn-primario', 'Abrir pasta…', ICONES.pasta);
  b.addEventListener('click', aoAbrirPasta);
  s.append(h, p, b);
  trocarConteudo(raiz, s);
  return () => {};
}

export function montarTerminais(raiz: HTMLElement, projeto: Projeto, ctx: ContextoTerminais = {}): () => void {
  const api = window.api;
  const estados = registroGlobal();
  const naoVoltaram = falhasGlobais();
  const lugar: LugarDaTela = ctx.lugar ?? { prefixo: 'tt', colocar: (s) => { trocarConteudo(raiz, s); }, emUso: () => true, naTela: () => true };
  const terminais = new Map<string, CorpoTerminal>();
  const subagentes = montarSubagentes(api, (id) => terminais.get(id), () => guardada);
  let montada = true;
  let guardada = false; // lugar.guardada(), aplicado (aplicarGuarda)
  let carregado = false;
  let lendo = false;
  let listaFalhou = false; // não deu para ler os terminais: o cartão com "Tentar de novo" no lugar de "Nenhum terminal"
  let focarAoCarregar = false;
  let criando = false;
  let abrindoAdm = false;
  let quantidadeAvisada = -1;
  const substituindo = new Set<string>(); // "Começar uma nova" em andamento, por aba
  let passando: string | null = null; // a aba pausada que o teclado acabou de mostrar: retoma se ficar à vista
  let timerPassando: ReturnType<typeof setTimeout> | undefined;
  let grade = opcaoGrade.ligada(); // muda com a tela montada (pararGrade, mais abaixo)
  let emGrade: string[] = []; // com a grade, os terminais à vista, na ordem das abas
  // Recolher e expandir (só com a grade): estado desta tela, na memória, nunca gravado (grade-logica.ts).
  let recolha: Recolha = SEM_RECOLHA;

  /** Com duas ou mais contas daquela IA, a aba diz em qual está; a do login ("Entrar · Trabalho") já diz no próprio nome. */
  const contaDaAba = (t: TerminalReg): string | null => {
    if (!temContas(t.tipo) || contasDoApp.daIa(t.tipo).length < 2) return null;
    const nome = contasDoApp.nome(t.tipo, t.conta);
    return nome === null || t.nome === nomeDaAbaDeLogin(nome) ? null : nome;
  };
  const modelo = (): Aba[] => modeloAbas([...terminais.values()].map((t) => t.reg()), (id) => terminais.get(id)!.estado(),
    (id) => terminais.get(id)!.retomada(), contaDaAba, (id) => grade && recolha.recolhidos.includes(id));
  const abaDe = (id: string): Aba => modelo().find((a) => a.id === id)!;
  const vista = (): string | null => vistaLembrada(modelo().map((a) => a.id), vistos.get(projeto.id));
  // Com uma aba de arquivo à vista (painel Arquivos), nenhum terminal está à vista; vista() é o que volta ao fechá-la. Na grade
  // com todos recolhidos, também nenhum: vista() é só a aba marcada na barra.
  const nenhumNaGrade = (): boolean => grade && todosRecolhidos([...terminais.keys()], recolha);
  const naVista = (): CorpoTerminal | undefined => (arq.vista() === null && !nenhumNaGrade() ? terminais.get(vista() ?? '') : undefined);
  const terminalVisto = (): string | null => (arq.vista() === null && !nenhumNaGrade() ? vista() : null);
  /** A aba à vista na barra: a de arquivo ou a do terminal. */
  const abaVista = (): string | null => arq.vista() ?? vista();
  const todasAbas = (): string[] => [...modelo().map((a) => a.id), ...arq.abas().map((a) => a.id)];

  const secao = el('section', 'tt');
  secao.setAttribute('aria-labelledby', `${lugar.prefixo}-titulo`);
  const titulo = el('h1', 'so-leitor', `Terminais de ${projeto.nome}`); // à vista, o nome do projeto fica no rodapé
  titulo.id = `${lugar.prefixo}-titulo`;

  // Barra: as abas, o "+" logo depois da última e, na ponta direita, o "⋯" do projeto.
  const barra = montarBarra(titulo.id, {
    aoMostrar: (id, levarFoco) => { mostrar(id, levarFoco, !levarFoco); }, // sem levar o foco: as setas
    aoFechar: fechar,
    aoRenomear: (id) => { if (arq.ehArquivo(id)) arq.fixar(id); else renomear(id); },
  });
  // Uma opção por conta, a da pasta primeiro, quando a IA tem mais de uma.
  const opcoesAgora = (): OpcaoTerminal[] =>
    opcoesNovoTerminal(detectadas, (ia) => contasDoApp.daIa(ia), (ia) => contasDoApp.daPasta(projeto.id, ia));
  const escolher = (o: OpcaoTerminal): void => { void criar(o.tipo, o.conta); };
  /** "Novo terminal da mesma CLI": na conta da aba à vista, se a IA tem mais de uma; senão, como o "+" com uma conta só. */
  const contaDaOpcao = (tipo: TipoCli, conta: string | null): string | null => {
    const contas = contasDoApp.daIa(tipo);
    if (contas.length < 2) return null;
    const id = conta ?? tipo;
    return contas.some((c) => c.id === id) ? id : null; // a conta da aba saiu: a da pasta
  };
  let opcoesMenu = montarOpcoes(opcoesAgora(), escolher);
  const btnNovo = botao('btn-icone', '', ICONES.mais);
  rotular(btnNovo, 'Novo terminal');
  // O terminal de administrador só existe com um projeto aberto: esta tela é sempre de um projeto.
  const opcoesAdm = montarOpcoesAdm((shell) => { void abrirAdm(shell); });
  const menuNovo = montarMenu(btnNovo, [...opcoesMenu.botoes, ...opcoesAdm], { id: `${lugar.prefixo}-menu-novo`, aoAbrir: () => { void detectar(); } });
  // Grade: "Recolher todos" enquanto há algum na grade; "Mostrar todos" com todos recolhidos (grade-logica.ts). Sem a grade, escondido.
  const btnTodos = botao('btn tt-recolher-todos', 'Recolher todos');
  btnTodos.hidden = true;
  btnTodos.addEventListener('click', () => { alternarTodosNaGrade(); });

  const itemRenomear = botao('menu-item', 'Renomear terminal');
  itemRenomear.addEventListener('click', () => { renomear(terminalVisto()); });
  const itemContas = botao('menu-item', 'Contas desta pasta…');
  itemContas.addEventListener('click', () => { abrirContasDaPasta(projeto); });
  const itemFechar = botao('menu-item', 'Fechar projeto');
  itemFechar.addEventListener('click', () => { if (ctx.aoFecharProjeto) ctx.aoFecharProjeto(); else irPara('inicio'); });
  const itemRemover = botao('menu-item', 'Remover do app…');
  itemRemover.hidden = !ctx.aoRemoverProjeto;
  itemRemover.addEventListener('click', () => { ctx.aoRemoverProjeto?.(); });
  const btnProjeto = botao('btn-icone tt-projeto', '', ICONES.opcoes);
  rotular(btnProjeto, 'Opções do projeto');
  const semPaineis = el('p', 'menu-nota'); // aqui, e não na área do terminal, o aviso não muda o tamanho de nenhum PTY
  const menuProjeto = montarMenu(btnProjeto, [itemRenomear, itemContas, itemFechar, itemRemover], {
    id: `${lugar.prefixo}-menu-projeto`, texto: projeto.caminho, nota: semPaineis,
    aoAbrir: () => {
      itemRenomear.hidden = !podeRenomear(terminalVisto());
      itemContas.hidden = !podeEscolherConta();
      semPaineis.textContent = subagentes.aviso(vista());
    },
  });
  const pilha = el('div', 'tt-pilha');
  pilha.classList.toggle('tt-grade', grade);
  const areaDaPilha = (): Area => ({ largura: pilha.clientWidth, altura: pilha.clientHeight });
  const arq = montarArquivos({
    projetoId: projeto.id, prefixo: lugar.prefixo, colocar: (e) => { pilha.append(e); }, mostrar: (id, f) => { mostrar(id, f); },
    aoMudarAbas: () => { atualizar(); },
    abrirTerminal: (reg) => { receberTerminal(reg); },
    aoMudarRepositorio: (repositorio) => {
      // No git, o ramo é o botão do menu do ramo; fora dele, só o texto. Um de cada vez: o texto do rodapé é o que se vê.
      ramo.replaceChildren(repositorio ? arq.ramo : ramoTexto);
      if (repositorio) ramo.hidden = false;
    },
  });
  const faixa = el('div', 'tt-barra');
  faixa.append(barra.el, btnNovo, menuNovo, btnTodos, arq.botao, arq.botaoCommit, btnProjeto, menuProjeto);
  // Dicas com as teclas configuradas.
  const teclaRenomear = el('span', 'menu-tecla');
  itemRenomear.append(teclaRenomear);
  const pintarDicas = (): void => {
    const { 'terminal.novo': novo, 'terminal.renomear': trocarNome } = atalhos.mapa();
    btnNovo.title = comTecla('Novo terminal', novo);
    teclaRenomear.textContent = trocarNome === null ? '' : textoCombinacao(trocarNome);
  };
  pintarDicas();
  const pararDicas = atalhos.aoMudar(pintarDicas);
  // Um clique fora fecha o menu com o foco dentro dele: se onde se clicou não recebe o foco, ele se perderia.
  for (const m of [menuNovo, menuProjeto]) m.addEventListener('toggle', segurarFoco);

  const area = el('div', 'tt-area');
  const vazio = el('div', 'tt-vazio-area');
  vazio.hidden = true;
  const cartao = el('section', 'tt-vazio');
  cartao.setAttribute('aria-labelledby', `${lugar.prefixo}-vazio-titulo`);
  const h2 = el('h2', '', 'Nenhum terminal neste projeto');
  h2.id = `${lugar.prefixo}-vazio-titulo`;
  let opcoesVazio = montarOpcoes(opcoesAgora(), escolher);
  cartao.append(h2, el('p', 'tt-vazio-texto', 'Escolha o que abrir na pasta do projeto.'), ...opcoesVazio.botoes);
  const cartaoFalha = el('section', 'tt-vazio');
  cartaoFalha.setAttribute('aria-labelledby', `${lugar.prefixo}-falha-titulo`);
  cartaoFalha.hidden = true;
  const h2Falha = el('h2', '', 'Não foi possível listar os terminais.');
  h2Falha.id = `${lugar.prefixo}-falha-titulo`;
  const btnTentar = botao('btn', 'Tentar de novo');
  btnTentar.addEventListener('click', () => { focarAoCarregar = true; void carregar(); }); // deu certo: o botão some, e o foco vai para o terminal
  cartaoFalha.append(h2Falha, btnTentar);
  vazio.append(cartao, cartaoFalha);
  area.append(pilha, vazio, arq.painel, arq.painelCommit);
  // Grade com todos recolhidos: a área diz isso e oferece "Mostrar todos". Fica na pilha, no lugar da grade, como a vista de arquivo.
  const cartaoRecolhidos = el('div', 'tt-recolhidos');
  cartaoRecolhidos.hidden = true;
  const secaoRecolhidos = el('section', 'tt-recolhidos-cartao');
  secaoRecolhidos.setAttribute('aria-labelledby', `${lugar.prefixo}-recolhidos-titulo`);
  const h2Recolhidos = el('h2', '', 'Todos os terminais estão recolhidos');
  h2Recolhidos.id = `${lugar.prefixo}-recolhidos-titulo`;
  const btnMostrarTodos = botao('btn btn-primario', 'Mostrar todos');
  btnMostrarTodos.addEventListener('click', () => { alternarTodosNaGrade(); });
  secaoRecolhidos.append(h2Recolhidos, el('p', 'tt-vazio-texto', 'Eles continuam rodando. Clique numa aba acima ou em Mostrar todos.'), btnMostrarTodos);
  cartaoRecolhidos.append(secaoRecolhidos);
  pilha.append(cartaoRecolhidos);

  // Faltando espaço, o nome do projeto e o ramo encolhem; as contagens ficam sempre inteiras.
  const rodape = el('footer', 'tt-rodape');
  const nomeProjeto = el('p', 'tt-encolhe', projeto.nome);
  nomeProjeto.title = projeto.nome;
  const ramo = el('p', 'tt-encolhe'); // preenchido quando o main responder
  ramo.hidden = true;
  const ramoTexto = el('span');
  ramo.append(ramoTexto);
  const total = el('p', '', 'Carregando terminais…');
  const trabalhando = el('p');
  const pedindo = el('p', 'tt-pedindo');
  trabalhando.hidden = pedindo.hidden = true; // até haver o que contar
  const cpuRodape = montarCpuRodape(modelo);
  rodape.append(nomeProjeto, ramo, total, trabalhando, pedindo, cpuRodape.el, arq.rodape);

  // Clicar onde não há nada (o vazio da barra, o rodapé) não tira o teclado do terminal.
  for (const parte of [faixa, rodape]) {
    parte.addEventListener('mousedown', (e) => {
      const emBotao = e.target instanceof Element && e.target.closest('button') !== null;
      if (!emBotao && naVista()?.el.contains(document.activeElement)) e.preventDefault();
    });
  }

  // Grade: clicar em qualquer ponto de uma parte (a faixa, o terminal, um painel), ou pôr o foco nela, faz dela a com o foco: a
  // faixa destacada, a aba ativa e o terminal gravado em terminais.ativo. Na captura, antes de o corpo levar o foco ao xterm
  // (ou, coberto pela capa, à aba, que já será a dele).
  const tocarParte = (alvo: EventTarget | null): void => {
    if (!grade) return;
    const corpo = alvo instanceof Element ? alvo.closest('.ct-corpo') : null;
    const id = [...terminais].find(([, t]) => t.el === corpo)?.[0];
    if (id === undefined || id === vista()) return;
    pararDeEsperar();
    vistos.set(projeto.id, id);
    atualizar();
  };
  // Os botões da faixa (Recolher, Expandir) não mudam a parte com o foco ao serem apertados: quem decide é o botão.
  pilha.addEventListener('mousedown', (e) => {
    if (e.button === 0 && !(e.target instanceof Element && e.target.closest('.ct-faixa button'))) tocarParte(e.target);
  }, true);
  pilha.addEventListener('focusin', (e) => { tocarParte(e.target); });

  secao.append(titulo, faixa, area, rodape, arq.menuRamo); // o menu do ramo do rodapé fica fora dele (git-tela.ts)
  lugar.colocar(secao);

  function podeRenomear(id: string | null): id is string {
    const t = id === null ? undefined : terminais.get(id);
    return t !== undefined && !nomeAutomatico(t.reg().tipo); // o nome do Claude vem da conversa
  }
  function renomear(id: string | null): void {
    if (podeRenomear(id)) void terminais.get(id)!.renomear().then(segurarFoco);
  }

  function fechar(id: string): void {
    if (arq.ehArquivo(id)) { void fecharArquivo(id); return; }
    void terminais.get(id)?.pedirFechar().then(segurarFoco);
  }

  /**
   * Aba de arquivo: editada e não salva, pergunta antes ("Salvar as alterações em…?"); senão fecha na hora. A vizinha
   * aparece como ao fechar um terminal.
   */
  async function fecharArquivo(id: string): Promise<void> {
    const ativo = document.activeElement;
    const naAba = barra.contem(id, ativo);
    const perdido = naAba || arq.contem(ativo) || focoPerdido();
    if (!(await arq.podeFechar(id)) || !arq.ehArquivo(id)) return; // a pessoa voltou (ou a aba já fechou)
    const atual = abaVista();
    const seguinte = atual === null ? null : vistaAposFechar(todasAbas(), atual, id);
    arq.fechar(id);
    if (seguinte !== null && arq.ehArquivo(seguinte)) arq.mostrar(seguinte);
    else if (seguinte !== null) {
      arq.esconder();
      vistos.set(projeto.id, seguinte);
      if (grade) recolha = trazer(recolha, seguinte); // a vizinha que fica à vista volta à grade, como pela aba
    }
    atualizar();
    if (!perdido) return;
    if (naAba && abaVista() !== null) barra.focar(); else focarConteudo();
  }
  /** Foco no que está à vista: o texto do arquivo, o terminal ou, sem terminais, no que abre um. */
  function focarConteudo(): void {
    if (arq.vista() !== null) { arq.focar(); return; }
    const t = naVista();
    if (t) t.focar(); else focarSemTerminais();
  }

  /** `depois`: a área ainda está mudando de tamanho, e quem entra na grade se mede quando ela parar (CorpoTerminal.pausar). */
  function atualizar(depois = false): void {
    const abas = modelo();
    const ids = abas.map((a) => a.id);
    // Na grade, o foco nunca fica num recolhido nem fora do expandido (grade-logica.ts, focoNaGrade).
    const id = grade ? focoNaGrade(ids, usos.get(projeto.id) ?? [], vista(), recolha) : vista();
    const arquivo = arq.vista();
    if (id !== null) vistos.set(projeto.id, id);
    // Antes da conta da grade: escondida, a pilha mede 0x0.
    vazio.hidden = !(carregado || listaFalhou) || abas.length > 0 || arquivo !== null;
    cartao.hidden = listaFalhou;
    cartaoFalha.hidden = !listaFalhou;
    pilha.hidden = abas.length === 0 && arquivo === null; // só abas de arquivo escondidas: o cartão ocupa a área toda
    // Grade: com todos recolhidos, a área diz isso; o botão da barra alterna entre recolher e mostrar todos.
    cartaoRecolhidos.hidden = !nenhumNaGrade() || arquivo !== null;
    btnTodos.hidden = !grade || abas.length === 0;
    const rotuloTodos = rotuloDeTodos(ids, recolha);
    if (btnTodos.textContent !== rotuloTodos) btnTodos.textContent = rotuloTodos;
    // A ordem de uso é guardada também sem a grade (ligada depois, ela começa pelos usados de verdade), mas só com a lista dos
    // terminais carregada: antes não há nenhum, e a ordem lembrada se perderia.
    const uso = ordemDeUso(ids, usos.get(projeto.id) ?? [], id);
    if (carregado) usos.set(projeto.id, uso);
    const g = grade ? montarGrade(ids, uso, areaDaPilha(), recolha) : null;
    emGrade = g?.partes.map((p) => p.id) ?? [];
    if (g) pilha.style.setProperty('--grade-linhas', String(Math.max(1, g.linhas)));
    const partes = new Map(g?.partes.map((p): [string, string] => [p.id, areaDaParte(p)]));
    // Todos no lugar antes de medir e de mostrar. Quem não está na grade fica, fora da vista, no lugar da primeira parte: havendo
    // alguém de fora, as partes são todas iguais, e ele já fica do tamanho que terá ao entrar. Sem parte nenhuma, a área toda.
    const fora = partes.get(emGrade[0] ?? '') ?? '1 / 1 / -1 / -1';
    for (const a of abas) {
      const t = terminais.get(a.id)!;
      t.definirTitulo(a.titulo);
      t.definirParte(g ? { area: partes.get(a.id) ?? fora, aba: a, foco: a.id === id, expandido: recolha.expandido === a.id } : null);
    }
    // Quem entra se mede (pausar) e aparece (definirAVista) na mesma tarefa: o primeiro quadro já sai certo.
    for (const a of abas) {
      const t = terminais.get(a.id)!;
      const dentro = g ? partes.has(a.id) : a.id === id;
      t.pausar(guardada || (g !== null && !dentro), depois);
      t.definirAVista(arquivo === null && dentro);
    }
    subagentes.definirTitulos(abas);
    barra.pintar(abas, arquivo ?? id, arq.abas());
    cpuRodape.pintar();
    if (!carregado && abas.length === 0) {
      if (listaFalhou) total.hidden = trabalhando.hidden = pedindo.hidden = true; // nem "Carregando" nem uma conta
      return;
    }
    const c = contagensDoRodape(abas);
    for (const [p, texto] of [[total, c.total], [trabalhando, c.trabalhando], [pedindo, c.pedindo]] as const) {
      p.textContent = texto;
      p.hidden = texto === null;
    }
    if (carregado && abas.length !== quantidadeAvisada) {
      quantidadeAvisada = abas.length;
      ctx.aoMudarQuantidade?.(abas.length);
    }
    cuidarDaVista();
  }

  /**
   * `deTeclado`: andando pelas abas (setas, Ctrl+Tab). Passar por uma aba pausada não abre a CLI dela: ela só retoma se
   * ficar à vista por ESPERA_RETOMAR_MS. Clique, Enter, a aba da abertura e o lado que aparece retomam na hora. Na grade, a aba por
   * que se passou continua à vista: enquanto o teclado anda, nenhuma retoma.
   */
  function mostrar(id: string, levarFoco: boolean, deTeclado = false): void {
    pararDeEsperar();
    if (arq.ehArquivo(id)) {
      arq.mostrar(id);
      atualizar();
      if (levarFoco) arq.focar();
      return;
    }
    const t = terminais.get(id);
    if (!t) return;
    arq.esconder();
    vistos.set(projeto.id, id);
    if (grade) recolha = trazer(recolha, id); // o recolhido volta à grade; com um expandido, este passa a ser o expandido
    if (deTeclado && (grade || t.retomada() === 'pausada')) {
      passando = id;
      timerPassando = setTimeout(() => { passando = null; cuidarDaVista(); }, ESPERA_RETOMAR_MS); // não está mais à vista: nada
    }
    atualizar();
    if (levarFoco) t.focar();
  }
  function pararDeEsperar(): void {
    clearTimeout(timerPassando);
    passando = null;
  }

  /**
   * Recolher (botão da faixa): o terminal sai da grade e fica só na aba, marcada "recolhido". Se o foco estava nele (ou perdido),
   * vai para o usado mais recentemente que ficou à vista; com todos recolhidos, para o que traz a grade de volta.
   */
  function recolherParte(id: string): void {
    const t = terminais.get(id);
    if (!grade || !t) return;
    const leva = t.el.contains(document.activeElement) || focoPerdido();
    pararDeEsperar();
    recolha = recolher(recolha, id);
    atualizar();
    if (leva) focarConteudo();
  }

  /**
   * "Recolher todos" / "Mostrar todos" (o botão da barra, ou o da área com todos recolhidos). O foco que estava na grade, ou no
   * botão da área, segue o que fica à vista; no botão da barra, fica nele.
   */
  function alternarTodosNaGrade(): void {
    if (!grade || terminais.size === 0) return;
    const ativo = document.activeElement;
    const leva = (ativo !== null && pilha.contains(ativo)) || focoPerdido();
    pararDeEsperar();
    recolha = alternarTodos([...terminais.keys()], recolha);
    atualizar();
    if (leva) focarConteudo();
  }

  /**
   * Expandir ou restaurar (botão da faixa, Ctrl+Shift+Enter): o terminal ocupa a área inteira do projeto, e os outros ficam
   * escondidos (vivos, do último tamanho, sem a marca "recolhido"); restaurar devolve a grade. O foco fica nele.
   */
  function expandirOuRestaurar(id: string): void {
    const t = terminais.get(id);
    if (!grade || !t || recolha.recolhidos.includes(id)) return;
    pararDeEsperar();
    recolha = alternarExpandido(recolha, id);
    vistos.set(projeto.id, id);
    atualizar();
    if (!t.el.contains(document.activeElement)) t.focar();
  }

  const focarSemTerminais = (): void => {
    if (nenhumNaGrade()) { btnMostrarTodos.focus(); return; } // todos recolhidos: no "Mostrar todos" da área
    const primeira = opcoesVazio.botoes.find((b) => b.getAttribute('aria-disabled') !== 'true');
    (vazio.hidden ? btnNovo : listaFalhou ? btnTentar : primeira ?? btnNovo).focus();
  };

  /** O foco está em nada, na tela inteira ou em algo que sumiu (o item de um menu que fechou), e é desta tela recuperá-lo. */
  const focoPerdido = (): boolean => {
    if (!lugar.emUso()) return false;
    const a = document.activeElement;
    return a === null || a === document.body || a === raiz || !a.checkVisibility({ visibilityProperty: true });
  };
  /** Com o foco perdido, o que se digita some: ele vai para o terminal à vista. */
  function segurarFoco(): void {
    if (!montada || modalAberto() || !focoPerdido()) return;
    focarConteudo();
  }

  /** O foco está nesta aba (na aba ou no corpo) ou perdido, e ela está à vista: o que muda nela pode levar o foco junto. */
  const focoAcompanha = (id: string): boolean => {
    if (!montada || modalAberto() || terminalVisto() !== id || !lugar.naTela()) return false;
    const ativo = document.activeElement;
    return barra.contem(id, ativo) || (terminais.get(id)?.el.contains(ativo) ?? false) || focoPerdido();
  };

  /** Os terminais à vista: o da aba ou, com a grade, todos os dela. Nenhum com uma aba de arquivo à vista. */
  const aVista = (): readonly string[] => {
    const id = terminalVisto();
    return id === null ? [] : grade ? emGrade : [id];
  };
  /**
   * A aba à vista: grava qual é (para voltar a ela ao reabrir o app) e, se está pausada, retoma a conversa dela. Na grade, todas
   * as pausadas à vista retomam: a capa de cada parte diz "Retomando a conversa…".
   */
  function cuidarDaVista(): void {
    if (!carregado || !montada) return;
    const id = terminalVisto();
    if (id === null) return;
    if (lugar.emUso() && id !== ativoGravado) {
      const antes = ativoGravado;
      ativoGravado = id;
      // Não gravou: volta ao que estava gravado, e a próxima vez tenta de novo.
      const desfazer = (): void => { if (ativoGravado === id) ativoGravado = antes; };
      void api.config.salvar(CHAVE_TERMINAL_ATIVO, id).then((r) => { if (!r.ok) desfazer(); }, desfazer);
    }
    if (!lugar.naTela()) return;
    for (const v of aVista()) {
      const esperando = grade ? passando !== null : v === passando;
      if (!esperando && terminais.get(v)?.retomada() === 'pausada') retomarSePausada(v);
    }
  }

  /** A conversa da aba pausada volta: o main abre a CLI com o código que guardou. Uma vez por aba. */
  function retomarSePausada(id: string): void {
    const t = terminais.get(id);
    if (!t || t.retomada() !== 'pausada') return;
    t.iniciarRetomada();
    avisar(`Retomando a conversa de ${abaDe(id).titulo}…`, 'fala');
    atualizar();
    const tipo = t.reg().tipo;
    void api.terminais.criar(projeto.id, tipo, { retomar: id })
      .catch((): Resp<TerminalReg> => ({ ok: false, erro: 'Não foi possível retomar a conversa.' }))
      .then((r) => {
        if (!montada || terminais.get(id) !== t) return;
        if (!r.ok) { avisar(r.erro, 'erro'); naoRetomou(id, null, false); return; }
        if (tipo === 'claude') subagentes.aposCriar(id);
        t.processoAberto();
      });
  }

  /**
   * A conversa não voltou: a CLI retomada saiu antes de ficar pronta (no máximo 15 s), ou com erro logo depois, sem nada
   * digitado (src/main/pty-manager.ts, fimSemOApp). O aviso fica no lugar do terminal e, se o foco estava nesta aba, nele.
   */
  function naoRetomou(id: string, linha: string | null, falar = true): void {
    const t = terminais.get(id);
    if (!t || t.retomada() === 'falhou') return;
    const acompanha = focoAcompanha(id);
    t.falhouRetomada(linha);
    if (falar && !guardada) avisar(`Não deu para retomar a conversa de ${abaDe(id).titulo}.`, 'fala');
    atualizar();
    if (acompanha) t.focar();
  }

  /** "Começar uma nova": a CLI abre sem a conversa antiga, no lugar da aba (o main dá outro id a ela). */
  async function comecarNova(id: string): Promise<void> {
    const antigo = terminais.get(id);
    if (!antigo || substituindo.has(id)) return;
    substituindo.add(id);
    let r: Resp<TerminalReg>;
    try { r = await api.terminais.criar(projeto.id, antigo.reg().tipo, { substituir: id }); }
    catch { r = { ok: false, erro: 'Não foi possível começar uma nova conversa.' }; }
    substituindo.delete(id);
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    naoVoltaram.delete(id); // o main já trocou a aba pela nova, mesmo com a tela fora
    if (r.dados.tipo === 'claude') subagentes.aposCriar(r.dados.id);
    if (!montada) { avisarQuantidade(); return; }
    if (terminais.get(id) !== antigo) { void api.terminais.fechar(r.dados.id).catch(() => {}); return; } // a aba fechou enquanto isso
    const acompanha = focoAcompanha(id);
    const eraVista = vistos.get(projeto.id) === id;
    tirar(id, antigo);
    adicionar(r.dados, true);
    const novo = r.dados.id;
    usos.set(projeto.id, (usos.get(projeto.id) ?? []).map((x) => (x === id ? novo : x))); // o lugar da antiga, também na ordem de uso
    recolha = trocarNaRecolha(recolha, id, novo); // e, se ela estava recolhida ou expandida, a nova também
    if (eraVista) vistos.set(projeto.id, novo);
    atualizar();
    if (acompanha) terminais.get(r.dados.id)?.focar();
  }

  /** Tira o terminal da tela (fechado, ou trocado por "Começar uma nova"): os painéis, o estado lembrado, o xterm e o corpo. */
  function tirar(id: string, t: CorpoTerminal): void {
    subagentes.fecharTerminal(id);
    terminais.delete(id);
    estados.esquecer(id);
    naoVoltaram.delete(id);
    t.destruir();
    t.el.remove();
  }

  function remover(id: string): void {
    const fechado = terminais.get(id);
    if (!fechado) return;
    // O foco só muda se estava no que sumiu: quem já foi para outro terminal enquanto este fechava fica lá.
    const ativo = document.activeElement;
    const naAba = barra.contem(id, ativo);
    const perdido = naAba || fechado.el.contains(ativo) || focoPerdido();
    // Na grade, o foco vai para o usado mais recentemente que ficou; um por vez, para a vizinha na barra.
    const ids = modelo().map((a) => a.id);
    const seguinte = grade
      ? focoAposFechar(ordemDeUso(ids, usos.get(projeto.id) ?? [], vista()), vista()!, id, recolha.recolhidos)
      : vistaAposFechar(ids, vista()!, id);
    recolha = tirarDaRecolha(recolha, id);
    tirar(id, fechado);
    if (seguinte === null) vistos.delete(projeto.id); else vistos.set(projeto.id, seguinte);
    atualizar();
    if (!perdido) return;
    // Fechou pela aba, com o teclado: continua nas abas. Com o mouse: continua digitando.
    if (seguinte === null && arq.vista() === null) focarSemTerminais(); else if (naAba) barra.focar(); else focarConteudo();
  }

  // A tela saiu antes da resposta do main (criar, fechar): o contador da barra lateral vem do banco.
  const avisarQuantidade = (): void => {
    void api.terminais.listar(projeto.id).then((l) => ctx.aoMudarQuantidade?.(l.length), () => {});
  };

  function adicionar(reg: TerminalReg, novo: boolean, pausada = false): void {
    if (terminais.has(reg.id) || reg.projetoId !== projeto.id) return;
    const inicial = estados.obter(reg.id);
    const corpo = montarCorpo(reg, api, {
      estadoInicial: inicial,
      novo,
      pausada,
      aoSincronizarEstado: (e) => {
        estados.aplicar({ tipo: 'terminal.estado', terminalId: reg.id, estado: e, ts: Date.now() });
        atualizar();
      },
      aoRenomear: (focar) => {
        if (!terminais.has(reg.id)) return; // fechou, ou a tela saiu, com a gravação em andamento
        atualizar();
        if (focar) naVista()?.focar();
      },
      aoFechar: () => { if (montada) remover(reg.id); else avisarQuantidade(); },
      aoComecarNova: () => { void comecarNova(reg.id); },
      aoRecolher: () => { recolherParte(reg.id); },
      aoExpandir: () => { expandirOuRestaurar(reg.id); },
      focarAba: barra.focar,
    });
    // A conversa não voltou enquanto a tela estava fora (ou antes de sair dela): a aba volta com o aviso.
    if (!pausada && naoVoltaram.has(reg.id)) corpo.falhouRetomada(naoVoltaram.get(reg.id) ?? null);
    if (guardada) corpo.pausar(true);
    terminais.set(reg.id, corpo);
    pilha.append(corpo.el);
    if (novo && inicial && !guardada) {
      const fala = anuncioDeTransicao(abaDe(reg.id), null, inicial);
      if (fala) avisar(fala);
    }
  }

  /** `conta`: o id da conta; null: a da pasta (o main decide, e sem escolha é a Principal). */
  async function criar(tipo: TipoCli, conta: string | null = null): Promise<void> {
    if (criando) { avisar('Aguarde: o terminal anterior ainda está sendo criado.'); return; }
    criando = true;
    const ondePediu = document.activeElement;
    let r: Awaited<ReturnType<typeof api.terminais.criar>>;
    try { r = await (conta === null ? api.terminais.criar(projeto.id, tipo) : api.terminais.criar(projeto.id, tipo, { conta })); }
    catch { r = { ok: false, erro: 'Não foi possível criar o terminal.' }; }
    criando = false;
    if (r.ok && tipo === 'claude') subagentes.aposCriar(r.dados.id);
    if (!montada) {
      if (r.ok) avisarQuantidade();
      return;
    }
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    adicionar(r.dados, true);
    if (listaFalhou) void carregar(); // o cartão sai com a aba nova: lê de novo as que faltam
    if (!modalAberto() && lugar.emUso() && (document.activeElement === ondePediu || focoPerdido())) {
      mostrar(r.dados.id, true); // digita-se direto no terminal novo
      return;
    }
    // Demorou, e o usuário já foi para outro lugar: a aba entra no fim, sem tirar dele a vista nem o teclado. Na grade, ele aparece.
    usos.set(projeto.id, comNovo(usos.get(projeto.id) ?? [], r.dados.id));
    atualizar();
    segurarFoco(); // se ele estava numa opção da tela sem terminais, ela acabou de sumir
  }

  /** Terminal que o main já criou por outro caminho ("Corrigir com agente" no painel Commit, o login de uma conta): entra e fica à vista. */
  function receberTerminal(reg: TerminalReg): void {
    if (reg.tipo === 'claude') subagentes.aposCriar(reg.id);
    if (!montada) { avisarQuantidade(); return; }
    adicionar(reg, true);
    if (listaFalhou) void carregar();
    mostrar(reg.id, !guardada);
  }

  /** Abre o PowerShell ou o Prompt de Comando elevados, numa janela do Windows; o app não os acompanha depois. */
  async function abrirAdm(shell: ShellAdm): Promise<void> {
    if (abrindoAdm) { avisar('Aguarde: a confirmação do Windows ainda está aberta.'); return; }
    abrindoAdm = true;
    let r: Awaited<ReturnType<typeof api.terminais.abrirAdm>>;
    try { r = await api.terminais.abrirAdm(projeto.id, shell); } catch { r = { ok: false, erro: 'Não foi possível abrir o terminal de administrador.' }; }
    abrindoAdm = false;
    if (!r.ok) { avisar(r.erro, r.codigo === 'cancelado' ? 'info' : 'erro'); return; }
    if (!r.dados.pastaAplicada) avisar('Aberto como administrador. A janela pode ter aberto em outra pasta: confira antes de usar.');
    if (r.dados.unidadeDeRede) avisar('A pasta do projeto está numa unidade de rede. A janela de administrador pode não enxergar essa unidade.');
  }

  // As opções já estão na tela com o que se sabia: aqui só se corrige. Se a procura falhar, fica como estava.
  async function detectar(): Promise<void> {
    try { detectadas = await api.clis.detectar(); } catch { return; }
    if (!montada) return;
    pintarOpcoes();
  }

  /**
   * As opções seguem a procura pelas CLIs e as contas. Uma conta que entrou ou saiu pede botões novos, no menu e na tela sem terminais;
   * o foco fica na mesma opção ou, se ela saiu, na primeira daquele lugar.
   */
  function pintarOpcoes(): void {
    const novas = opcoesAgora();
    if (opcoesMenu.pintar(novas) && opcoesVazio.pintar(novas)) return;
    const ativo = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    const estava = ativo && opcoesMenu.botoes.includes(ativo) ? 'menu' : ativo && opcoesVazio.botoes.includes(ativo) ? 'vazio' : null;
    for (const b of opcoesVazio.botoes) b.remove();
    opcoesMenu = montarOpcoes(novas, escolher);
    opcoesVazio = montarOpcoes(novas, escolher);
    trocarItens(menuNovo, [...opcoesMenu.botoes, ...opcoesAdm]);
    cartao.append(...opcoesVazio.botoes);
    // Um item que continua (os de administrador) saiu e voltou ao menu: o foco volta a ele.
    if (ativo?.isConnected) { if (document.activeElement !== ativo) ativo.focus(); return; }
    if (estava === null) return;
    const lugarDoFoco = estava === 'menu' ? opcoesMenu.botoes : opcoesVazio.botoes;
    (lugarDoFoco.find((b) => b.dataset.chave === ativo!.dataset.chave) ?? lugarDoFoco[0])?.focus();
  }
  // Uma conta criada ou renomeada em "CLIs e modelos", ou a conta da pasta trocada: as opções e as abas seguem.
  const pararContas = contasDoApp.aoMudar(() => { if (!montada) return; pintarOpcoes(); atualizar(); });

  // Atalhos de teclado: quando cada um vale está em atalhos-acoes.ts.
  const foco = (): SituacaoTerminais['foco'] => {
    const ativo = document.activeElement;
    if (subagentes.painelComFoco()) return 'painel';
    // A coluna dos painéis fica dentro da linha do xterm; o aviso de retomada, fora dela (os botões dele não são o terminal).
    if (naVista()?.linha.contains(ativo) && !ativo?.closest('.sa')) return 'xterm';
    return raiz.contains(ativo) ? 'tela' : 'fora'; // com dois lados, a raiz tem também a divisória
  };
  type ComTexto = Pick<CorpoTerminal, 'temSelecao' | 'copiar' | 'limparSelecao'>;
  /** De onde se copia: primeiro onde está o foco (um painel ou o terminal), depois o resto que está à vista. */
  const comTexto = (): ComTexto[] => {
    const t = naVista();
    return t ? [...new Set<ComTexto>([subagentes.painelComFoco() ?? t, t, ...subagentes.paineisAVista(t)])] : [];
  };
  // Em círculo: o terminal, que fica com o Tab, os painéis de subagente à vista, a aba (com o "+" e o "⋯", ao lado dela)
  // e, aberto, o painel Arquivos. Com uma aba de arquivo à vista: o texto dela, a aba e o painel.
  const sair = (passo: 1 | -1): void => {
    const ativo = document.activeElement;
    const painel = arq.painelAberto();
    if (arq.painelContem(ativo)) { if (passo === 1) focarConteudo(); else barra.focar(); return; }
    const naBarra = barra.el.contains(ativo);
    if (painel && ((naBarra && passo === 1) || (passo === -1 && (arq.contem(ativo) || foco() === 'xterm')))) { arq.focarPainel(); return; }
    if (arq.vista() !== null) { if (arq.contem(ativo)) barra.focar(); else arq.focar(); return; }
    const t = naVista();
    if (!t) { focarSemTerminais(); return; }
    const destino = subagentes.aoF6(t, passo === -1); // 'faixa' e 'painel': o foco já foi para lá
    if (destino === 'terminal') t.focar(); else if (destino === 'aba') barra.focar();
  };
  const andar = (passo: 1 | -1): void => { mostrar(abaVizinha(todasAbas(), abaVista()!, passo), true, true); };
  ctx.aoAbrir?.({
    focar: () => {
      const t = naVista();
      if (arq.vista() !== null) arq.focar();
      else if (t) t.focar(); else if (carregado || listaFalhou) focarSemTerminais(); else { focarAoCarregar = true; raiz.focus(); }
    },
    receber: receberTerminal,
    situacao: () => {
      const t = naVista();
      const [comFoco, ...aoLado] = comTexto();
      // Aba de arquivo à vista: valem os atalhos de aba (fechar, próxima, anterior); renomear não faz nada.
      return {
        // Com todos recolhidos não há terminal à vista, mas há abas: Ctrl+Tab traz o seguinte (e fechar e renomear não fazem nada).
        vista: t?.reg().tipo ?? (arq.vista() !== null ? 'comum' : terminais.get(vista() ?? '')?.reg().tipo ?? null),
        foco: foco(), vivo: t !== undefined && aceitaEntrada(t.estado()),
        selecao: comFoco?.temSelecao() ?? false, selecaoAoLado: aoLado.some((x) => x.temSelecao()),
        mudancas: arq.contem(document.activeElement) && arq.temMudancas(),
        grade: grade && terminalVisto() !== null, // com uma aba de arquivo ou todos recolhidos, não há o que expandir
      };
    },
    fazer: {
      abrirMenuNovo: () => {
        if (menuNovo.matches(':popover-open')) return;
        if (focoPerdido()) btnNovo.focus(); // quando o menu fecha, o foco volta para onde estava
        menuNovo.showPopover({ source: btnNovo });
      },
      criarIgual: () => {
        const t = naVista();
        if (t) { const { tipo, conta } = t.reg(); void criar(tipo, contaDaOpcao(tipo, conta)); return; }
        if (!menuNovo.matches(':popover-open')) menuNovo.showPopover({ source: btnNovo }); // aba de arquivo: escolhe-se qual
      },
      fechar: () => { const id = arq.vista() ?? terminalVisto(); if (id !== null) fechar(id); }, // todos recolhidos: nenhum escondido
      renomear: () => { renomear(terminalVisto()); },
      expandir: () => { const id = terminalVisto(); if (id !== null) expandirOuRestaurar(id); },
      avisarNomeAutomatico: () => {
        if (terminalVisto() !== null) avisar('O nome do terminal do Claude Code vem da própria conversa e não pode ser digitado.');
      },
      proximaAba: () => { andar(1); },
      abaAnterior: () => { andar(-1); },
      sairProximo: () => { sair(1); },
      sairAnterior: () => { sair(-1); },
      proximaMudanca: (repetida) => { arq.irParaMudanca(1, repetida); },
      mudancaAnterior: (repetida) => { arq.irParaMudanca(-1, repetida); },
      copiar: () => {
        const todos = comTexto();
        todos.find((x) => x.temSelecao())?.copiar();
        for (const x of todos) x.limparSelecao(); // senão, apertar de novo trocaria o texto copiado pelo do outro lado
      },
      colar: () => {
        const falhou = (erro: string): void => { avisar(erro, 'erro'); };
        api.terminais.colar().then((r) => { if (!r.ok) falhou(r.erro); }, () => { falhou('Não foi possível colar no terminal.'); });
      },
    },
  });

  // Uma assinatura de saída para a tela inteira, roteada por id; e uma de eventos para status e nome.
  const pararDados = api.aoDados((idTerm, dados) => { terminais.get(idTerm)?.receberDados(dados); });
  // Terminal fora da vista que termina sozinho (o main não manda "encerrado" quando é o usuário que fecha): avisa.
  // Os que terminam quase juntos esperam um pouco e saem num aviso só.
  const encerrados = new Set<string>();
  let timerEncerrados: ReturnType<typeof setTimeout> | undefined;
  const avisarEncerrados = (): void => {
    const titulos = [...encerrados].filter((id) => terminais.has(id)).map((id) => abaDe(id).titulo); // sem os já fechados
    encerrados.clear();
    const fala = avisoDeEncerrados(titulos);
    if (fala) avisar(fala);
  };
  const pararEventos = api.aoEvento((e) => {
    if (!eventoValido(e)) return;
    const terminal = terminais.get(e.terminalId);
    // Outro projeto ou ainda não montado: o registro global guarda o estado, e a listagem traz o nome.
    if (!terminal) return;
    if (e.tipo === 'terminal.nome') {
      terminal.definirNome(e.nome);
      atualizar(); // só na tela: nome novo não é aviso falado
      return;
    }
    if (e.tipo !== 'terminal.estado') return;
    const anterior = terminal.estado();
    if (anterior === e.estado) return;
    terminal.atualizarEstado(e.estado);
    // A capa e o aviso de retomada já dizem o que acontece. A capa sem pronto nem falha sai com o fim do processo
    // (corpo-terminal.ts, aplicarEstado), e a aba segue como as encerradas.
    if (terminal.retomada() !== null) { atualizar(); return; }
    const aba = abaDe(e.terminalId);
    const fala = guardada ? null : anuncioDeTransicao(aba, anterior, e.estado); // guardada, como se não estivesse montada
    if (fala) avisar(fala);
    if (e.estado === 'encerrado' && !guardada && temStatus(aba.tipo) && (aba.id !== vista() || !lugar.naTela())) {
      if (encerrados.size === 0) timerEncerrados = setTimeout(avisarEncerrados, ESPERA_ENCERRADOS_MS);
      encerrados.add(aba.id);
    }
    atualizar();
  });
  // Conversa retomada: o sinal de pronto tira a capa; a falha põe o aviso no lugar do terminal.
  const pararPronto = api.terminais.aoPronto((id) => {
    const t = terminais.get(id);
    if (!t || t.retomada() !== 'retomando') return;
    t.pronto();
    atualizar();
  });
  const pararFalha = api.terminais.aoRetomadaFalhou((id, linha) => { naoRetomou(id, linha); });
  /**
   * Guardada (outro projeto ou outra tela à vista), a tela continua recebendo a saída dos terminais, mas para o resto: o git,
   * a vigia da pasta, o consumo, medir os terminais e os avisos falados. Ao voltar, tudo se atualiza na hora.
   */
  function aplicarGuarda(): void {
    const agora = lugar.guardada?.() ?? false;
    if (agora === guardada || !montada) return;
    guardada = agora;
    if (guardada) {
      clearTimeout(timerEncerrados); // o aviso é deste projeto: na tela de outro, confundiria
      encerrados.clear();
      pararDeEsperar();
    }
    arq.pausar(guardada);
    cpuRodape.pausar(guardada);
    if (guardada) {
      for (const t of terminais.values()) t.pausar(true);
      return;
    }
    atualizar(); // acorda cada terminal já no lugar dele: com a grade, o lugar pode ser outro, e quem não cabe continua parado
    // Como ao carregar: o aviso da conversa que não voltou pede uma escolha e, com o foco perdido (voltando de outra tela), ele
    // vai para "Começar uma nova". Depois da troca de tela, que põe o foco na área principal (roteador.ts).
    queueMicrotask(() => { if (!guardada && naVista()?.retomada() === 'falhou') segurarFoco(); });
  }
  // Lado a lado: o lado que aparece retoma a aba à vista dele, e o que fica em uso grava a dele. A tela guardada para.
  lugar.aoMudar?.(() => { aplicarGuarda(); cuidarDaVista(); });

  void (async () => {
    let r: Resp<string | null> | null = null;
    try { r = await api.projetos.ramo(projeto.id); } catch { r = null; }
    if (!montada) return;
    ramoTexto.textContent = textoRamo(r);
    ramoTexto.title = ramoTexto.textContent; // inteiro (até 80 caracteres) quando o CSS corta com reticências
    ramo.hidden = false;
  })();

  /** Lê as abas do projeto. Se falhar, nada é dado como vazio: fica o cartão da falha, e o contador do menu, como estava. */
  async function carregar(): Promise<void> {
    if (lendo) return;
    lendo = true;
    // Junto com a lista: as colunas já estão na tela quando cada xterm mede o seu primeiro tamanho.
    const emAndamento = subagentes.lerEstado();
    let regs: TerminalLista[] | null = null;
    try { regs = await api.terminais.listar(projeto.id); }
    catch { avisar('Não foi possível listar os terminais deste projeto.', 'erro'); }
    let ativo: unknown = null;
    try { ativo = await api.config.obter<unknown>(CHAVE_TERMINAL_ATIVO, null); } catch { ativo = null; }
    const estadoSubagentes = await emAndamento;
    await arq.pronto; // o painel lembrado já ocupa o lugar dele quando cada xterm mede o primeiro tamanho
    lendo = false;
    if (!montada) return;
    listaFalhou = regs === null;
    if (regs === null) {
      atualizar();
      if (focarAoCarregar) segurarFoco();
      return;
    }
    if (ativoGravado === undefined) ativoGravado = typeof ativo === 'string' ? ativo : null;
    for (const reg of regs) adicionar(reg, false, reg.pausada === true);
    // Ao abrir o app, a aba que estava ativa, se é deste projeto; senão, a de sempre (a última).
    if (!vistos.has(projeto.id) && typeof ativo === 'string' && terminais.has(ativo)) vistos.set(projeto.id, ativo);
    carregado = true;
    atualizar(); // a aba à vista, se pausada, retoma aqui (cuidarDaVista)
    subagentes.repor(estadoSubagentes);
    // A pessoa pode ter ido para outro lugar enquanto carregava. O aviso da conversa que não voltou pede uma escolha:
    // com o foco perdido (voltando de outra tela), ele vai para "Começar uma nova".
    if (focarAoCarregar || naVista()?.retomada() === 'falhou') segurarFoco();
  }

  void carregar();
  // Salvar em Parâmetros vale na hora, também com a tela guardada: ela se refaz já, e os PTYs recebem o tamanho quando aparecer.
  const pararGrade = opcaoGrade.aoMudar((ligada) => {
    grade = ligada;
    if (!ligada) recolha = SEM_RECOLHA; // desligar desfaz o recolher e o expandir: ligada de novo, a grade volta inteira
    pilha.classList.toggle('tt-grade', ligada);
    atualizar();
  });
  // A área mudou de tamanho (a janela, o painel Arquivos, a divisória, o outro projeto que abriu ao lado): quantos cabem pode ter
  // mudado. Guardada, ela não tem o tamanho de verdade: a conta fica para a volta (aplicarGuarda).
  const observarPilha = new ResizeObserver(() => {
    if (grade && montada && !guardada && quantosNaGrade([...terminais.keys()], areaDaPilha(), recolha) !== emGrade.length) atualizar(true);
  });
  observarPilha.observe(pilha);

  void detectar();
  atualizar();

  return () => {
    if (!montada) return;
    montada = false;
    pararDicas();
    pararContas();
    arq.destruir();
    cpuRodape.destruir();
    pararDados();
    pararEventos();
    pararPronto();
    pararFalha();
    clearTimeout(timerEncerrados); // o aviso é deste projeto: na tela de outro, confundiria
    pararDeEsperar();
    pararGrade();
    observarPilha.disconnect();
    barra.destruir();
    subagentes.destruir();
    for (const t of terminais.values()) t.destruir();
    terminais.clear();
  };
}
