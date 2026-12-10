// Tela de terminais do projeto: uma barra com uma aba por terminal, o terminal à vista na área toda e um rodapé fino.
// Os PTYs vivem no main: sair da tela só desmonta os xterm, nunca mata terminais.
import type { Projeto, TerminalReg } from '../../main/db.ts';
import type { CliInfo, Resp } from '../../shared/api.ts';
import type { TipoCli } from '../../shared/eventos.ts';
import { eventoValido } from '../../shared/eventos.ts';
import { nomeAutomatico } from '../../shared/nome-terminal.ts';
import { avisar } from '../componentes/avisos.ts';
import { montarBarra } from '../componentes/barra-abas.ts';
import { montarCorpo, type CorpoTerminal } from '../componentes/corpo-terminal.ts';
import { el } from '../componentes/dom.ts';
import { montarMenu } from '../componentes/menu.ts';
import { modalAberto } from '../componentes/modal.ts';
import { montarOpcoes } from '../componentes/opcoes-terminal.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { irPara } from '../roteador.ts';
import { contagensDoRodape, modeloAbas, temStatus, vistaAposFechar, vistaLembrada, type Aba } from './abas-logica.ts';
import { montarSubagentes } from './subagentes.ts';
import {
  anuncioDeTransicao, avisoDeEncerrados, criarRegistroEstados, opcoesNovoTerminal, textoRamo, type RegistroEstados,
} from './terminais-logica.ts';

export interface ContextoTerminais {
  /** Quantidade de terminais do projeto mudou (contador da barra lateral). */
  aoMudarQuantidade?: (n: number) => void;
  aoFecharProjeto?: () => void;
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

/** Terminal à vista em cada projeto, até fechar o app. */
const vistos = new Map<number, string>();
/** CLIs achadas na última procura: o menu abre na hora com elas. */
let detectadas: CliInfo[] | null = null;

const ESPERA_ENCERRADOS_MS = 1000;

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
  raiz.replaceChildren(s);
  return () => {};
}

export function montarTerminais(raiz: HTMLElement, projeto: Projeto, ctx: ContextoTerminais = {}): () => void {
  const api = window.api;
  const estados = registroGlobal();
  const terminais = new Map<string, CorpoTerminal>();
  const subagentes = montarSubagentes(api, (id) => terminais.get(id));
  let montada = true;
  let carregado = false;
  let criando = false;
  let quantidadeAvisada = -1;

  const modelo = (): Aba[] => modeloAbas([...terminais.values()].map((t) => t.reg()), (id) => terminais.get(id)!.estado());
  const abaDe = (id: string): Aba => modelo().find((a) => a.id === id)!;
  const vista = (): string | null => vistaLembrada(modelo().map((a) => a.id), vistos.get(projeto.id));
  const naVista = (): CorpoTerminal | undefined => terminais.get(vista() ?? '');

  const secao = el('section', 'tt');
  secao.setAttribute('aria-labelledby', 'tt-titulo');
  const titulo = el('h1', 'so-leitor', `Terminais de ${projeto.nome}`); // à vista, o nome do projeto fica no rodapé
  titulo.id = 'tt-titulo';

  // Barra: as abas, o "+" logo depois da última e, na ponta direita, o "⋯" do projeto.
  const barra = montarBarra(titulo.id, {
    aoMostrar: mostrar,
    aoFechar: (id) => { void terminais.get(id)?.pedirFechar().then(segurarFoco); },
    aoRenomear: renomear,
  });
  const opcoesMenu = montarOpcoes(opcoesNovoTerminal(detectadas), (tipo) => { void criar(tipo); });
  const btnNovo = botao('btn-icone', '', ICONES.mais);
  rotular(btnNovo, 'Novo terminal');
  const menuNovo = montarMenu(btnNovo, opcoesMenu.botoes, { id: 'tt-menu-novo', aoAbrir: () => { void detectar(); } });

  const itemRenomear = botao('menu-item', 'Renomear terminal');
  itemRenomear.addEventListener('click', () => { renomear(vista()); });
  const itemFechar = botao('menu-item', 'Fechar projeto');
  itemFechar.addEventListener('click', () => { if (ctx.aoFecharProjeto) ctx.aoFecharProjeto(); else irPara('inicio'); });
  const btnProjeto = botao('btn-icone tt-projeto', '', ICONES.opcoes);
  rotular(btnProjeto, 'Opções do projeto');
  const semPaineis = el('p', 'menu-nota'); // aqui, e não na área do terminal, o aviso não muda o tamanho de nenhum PTY
  const menuProjeto = montarMenu(btnProjeto, [itemRenomear, itemFechar], {
    id: 'tt-menu-projeto', texto: projeto.caminho, nota: semPaineis,
    aoAbrir: () => {
      itemRenomear.hidden = !podeRenomear(vista());
      semPaineis.textContent = subagentes.aviso(vista());
    },
  });
  const faixa = el('div', 'tt-barra');
  faixa.append(barra.el, btnNovo, menuNovo, btnProjeto, menuProjeto);
  // Um clique fora fecha o menu com o foco dentro dele: se onde se clicou não recebe o foco, ele se perderia.
  for (const m of [menuNovo, menuProjeto]) m.addEventListener('toggle', segurarFoco);

  const area = el('div', 'tt-area');
  const pilha = el('div', 'tt-pilha');
  const vazio = el('div', 'tt-vazio-area');
  vazio.hidden = true;
  const cartao = el('section', 'tt-vazio');
  cartao.setAttribute('aria-labelledby', 'tt-vazio-titulo');
  const h2 = el('h2', '', 'Nenhum terminal neste projeto');
  h2.id = 'tt-vazio-titulo';
  const opcoesVazio = montarOpcoes(opcoesNovoTerminal(detectadas), (tipo) => { void criar(tipo); });
  cartao.append(h2, el('p', 'tt-vazio-texto', 'Escolha o que abrir na pasta do projeto.'), ...opcoesVazio.botoes);
  vazio.append(cartao);
  area.append(pilha, vazio);

  // Faltando espaço, o nome do projeto e o ramo encolhem; as contagens ficam sempre inteiras.
  const rodape = el('footer', 'tt-rodape');
  const nomeProjeto = el('p', 'tt-encolhe', projeto.nome);
  nomeProjeto.title = projeto.nome;
  const ramo = el('p', 'tt-encolhe'); // preenchido quando o main responder
  ramo.hidden = true;
  const total = el('p', '', 'Carregando terminais…');
  const trabalhando = el('p');
  const pedindo = el('p', 'tt-pedindo');
  trabalhando.hidden = pedindo.hidden = true; // até haver o que contar
  rodape.append(nomeProjeto, ramo, total, trabalhando, pedindo, el('div', 'tt-rodape-direita')); // à direita, o lugar do uso de CPU

  // Clicar onde não há nada (o vazio da barra, o rodapé) não tira o teclado do terminal.
  for (const parte of [faixa, rodape]) {
    parte.addEventListener('mousedown', (e) => {
      const emBotao = e.target instanceof Element && e.target.closest('button') !== null;
      if (!emBotao && naVista()?.el.contains(document.activeElement)) e.preventDefault();
    });
  }

  secao.append(titulo, faixa, area, rodape);
  raiz.replaceChildren(secao);

  function podeRenomear(id: string | null): id is string {
    const t = id === null ? undefined : terminais.get(id);
    return t !== undefined && !nomeAutomatico(t.reg().tipo); // o nome do Claude vem da conversa
  }
  function renomear(id: string | null): void {
    if (podeRenomear(id)) void terminais.get(id)!.renomear().then(segurarFoco);
  }

  function atualizar(): void {
    const abas = modelo();
    const id = vista();
    if (id !== null) vistos.set(projeto.id, id);
    for (const a of abas) {
      const t = terminais.get(a.id)!;
      t.definirAVista(a.id === id);
      t.definirTitulo(a.titulo);
    }
    subagentes.definirTitulos(abas);
    barra.pintar(abas, id);
    vazio.hidden = !carregado || abas.length > 0;
    if (!carregado && abas.length === 0) return;
    const c = contagensDoRodape(abas);
    for (const [p, texto] of [[total, c.total], [trabalhando, c.trabalhando], [pedindo, c.pedindo]] as const) {
      p.textContent = texto;
      p.hidden = texto === null;
    }
    if (carregado && abas.length !== quantidadeAvisada) {
      quantidadeAvisada = abas.length;
      ctx.aoMudarQuantidade?.(abas.length);
    }
  }

  function mostrar(id: string, levarFoco: boolean): void {
    const t = terminais.get(id);
    if (!t) return;
    vistos.set(projeto.id, id);
    atualizar();
    if (levarFoco) t.focar();
  }

  const focarSemTerminais = (): void => {
    const primeira = opcoesVazio.botoes.find((b) => b.getAttribute('aria-disabled') !== 'true');
    (vazio.hidden ? btnNovo : primeira ?? btnNovo).focus();
  };

  /** O foco está em nada, na tela inteira ou em algo que sumiu (o item de um menu que fechou). */
  const focoPerdido = (): boolean => {
    const a = document.activeElement;
    return a === null || a === document.body || a === raiz || !a.checkVisibility({ visibilityProperty: true });
  };
  /** Com o foco perdido, o que se digita some e o F6 não responde: ele vai para o terminal à vista. */
  function segurarFoco(): void {
    if (!montada || modalAberto() || !focoPerdido()) return;
    const t = naVista();
    if (t) t.focar(); else focarSemTerminais();
  }

  function remover(id: string): void {
    const fechado = terminais.get(id);
    if (!fechado) return;
    // O foco só muda se estava no que sumiu: quem já foi para outro terminal enquanto este fechava fica lá.
    const ativo = document.activeElement;
    const naAba = barra.contem(id, ativo);
    const perdido = naAba || fechado.el.contains(ativo) || focoPerdido();
    const seguinte = vistaAposFechar(modelo().map((a) => a.id), vista()!, id);
    subagentes.fecharTerminal(id);
    terminais.delete(id);
    estados.esquecer(id);
    fechado.destruir();
    fechado.el.remove();
    if (seguinte === null) vistos.delete(projeto.id); else vistos.set(projeto.id, seguinte);
    atualizar();
    if (!perdido) return;
    // Fechou pela aba, com o teclado: continua nas abas. Com o mouse: continua digitando.
    if (seguinte === null) focarSemTerminais(); else if (naAba) barra.focar(); else naVista()?.focar();
  }

  // A tela saiu antes da resposta do main (criar, fechar): o contador da barra lateral vem do banco.
  const avisarQuantidade = (): void => {
    void api.terminais.listar(projeto.id).then((l) => ctx.aoMudarQuantidade?.(l.length), () => {});
  };

  function adicionar(reg: TerminalReg, novo: boolean): void {
    if (terminais.has(reg.id) || reg.projetoId !== projeto.id) return;
    const inicial = estados.obter(reg.id);
    const corpo = montarCorpo(reg, api, {
      estadoInicial: inicial,
      novo,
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
      focarAba: barra.focar,
    });
    terminais.set(reg.id, corpo);
    pilha.append(corpo.el);
    if (novo && inicial) {
      const fala = anuncioDeTransicao(abaDe(reg.id), null, inicial);
      if (fala) avisar(fala);
    }
  }

  async function criar(tipo: TipoCli): Promise<void> {
    if (criando) { avisar('Aguarde: o terminal anterior ainda está sendo criado.'); return; }
    criando = true;
    const ondePediu = document.activeElement;
    let r: Awaited<ReturnType<typeof api.terminais.criar>>;
    try { r = await api.terminais.criar(projeto.id, tipo); } catch { r = { ok: false, erro: 'Não foi possível criar o terminal.' }; }
    criando = false;
    if (r.ok && tipo === 'claude') subagentes.aposCriar(r.dados.id);
    if (!montada) {
      if (r.ok) avisarQuantidade();
      return;
    }
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    adicionar(r.dados, true);
    if (!modalAberto() && (document.activeElement === ondePediu || focoPerdido())) {
      mostrar(r.dados.id, true); // digita-se direto no terminal novo
      return;
    }
    // Demorou, e o usuário já foi para outro lugar: a aba entra no fim, sem tirar dele a vista nem o teclado.
    atualizar();
    segurarFoco(); // se ele estava numa opção da tela sem terminais, ela acabou de sumir
  }

  // As opções já estão na tela com o que se sabia: aqui só se corrige. Se a procura falhar, fica como estava.
  async function detectar(): Promise<void> {
    try { detectadas = await api.clis.detectar(); } catch { return; }
    if (!montada) return;
    for (const o of [opcoesMenu, opcoesVazio]) o.pintar(opcoesNovoTerminal(detectadas));
  }

  // F6 (no documento, só com o foco nesta tela): do terminal, que fica com o Tab, para os painéis de subagente dele e daí
  // para a aba; de qualquer outro lugar da tela, para o terminal. Shift+F6 faz o caminho contrário.
  const aoTeclarF6 = (e: KeyboardEvent): void => {
    if (e.key !== 'F6' || e.ctrlKey || e.altKey || e.metaKey) return;
    const ativo = document.activeElement;
    if (!(ativo instanceof Element) || !(secao.contains(ativo) || ativo === raiz)) return;
    e.preventDefault();
    const t = naVista();
    if (!t) { focarSemTerminais(); return; }
    const destino = subagentes.aoF6(t, e.shiftKey);
    if (destino === 'terminal') t.focar(); else if (destino === 'aba') barra.focar();
  };
  document.addEventListener('keydown', aoTeclarF6);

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
    const aba = abaDe(e.terminalId);
    const fala = anuncioDeTransicao(aba, anterior, e.estado);
    if (fala) avisar(fala);
    if (e.estado === 'encerrado' && temStatus(aba.tipo) && aba.id !== vista()) {
      if (encerrados.size === 0) timerEncerrados = setTimeout(avisarEncerrados, ESPERA_ENCERRADOS_MS);
      encerrados.add(aba.id);
    }
    atualizar();
  });

  void (async () => {
    let r: Resp<string | null> | null = null;
    try { r = await api.projetos.ramo(projeto.id); } catch { r = null; }
    if (!montada) return;
    ramo.textContent = textoRamo(r);
    ramo.title = ramo.textContent; // inteiro (até 80 caracteres) quando o CSS corta com reticências
    ramo.hidden = false;
  })();

  void (async () => {
    // Junto com a lista: as colunas já estão na tela quando cada xterm mede o seu primeiro tamanho.
    const emAndamento = subagentes.lerEstado();
    let regs: TerminalReg[] = [];
    try { regs = await api.terminais.listar(projeto.id); }
    catch { avisar('Não foi possível listar os terminais deste projeto.', 'erro'); }
    const estadoSubagentes = await emAndamento;
    if (!montada) return;
    for (const reg of regs) adicionar(reg, false);
    carregado = true;
    atualizar();
    subagentes.repor(estadoSubagentes);
  })();

  void detectar();
  atualizar();

  return () => {
    if (!montada) return;
    montada = false;
    document.removeEventListener('keydown', aoTeclarF6);
    pararDados();
    pararEventos();
    clearTimeout(timerEncerrados); // o aviso é deste projeto: na tela de outro, confundiria
    barra.destruir();
    subagentes.destruir();
    for (const t of terminais.values()) t.destruir();
    terminais.clear();
  };
}
