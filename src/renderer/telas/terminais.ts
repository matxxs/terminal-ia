// Tela de terminais do projeto: cabeçalho de uma linha, faixa de recolhidos, grade que ocupa a área toda (um
// painel por CLI, cada um com um dos seus terminais à vista) e barra de status fina.
// Os PTYs vivem no main: sair da tela só desmonta os xterm, nunca mata terminais.
import type { Projeto, TerminalReg } from '../../main/db.ts';
import type { TipoCli } from '../../shared/eventos.ts';
import { eventoValido } from '../../shared/eventos.ts';
import { avisar } from '../componentes/avisos.ts';
import { montarCorpo, type CorpoTerminal } from '../componentes/corpo-terminal.ts';
import { escolherTipoTerminal } from '../componentes/escolher-tipo.ts';
import { montarPainel, type PainelCli } from '../componentes/painel-cli.ts';
import { irPara } from '../roteador.ts';
import { registroGlobal } from '../estados-terminais.ts';
import { tituloExibicao } from '../../shared/nome-terminal.ts';
import { chavePainel, modeloPaineis, ordemDoPainel, vistaAposFechar, type ModeloPainel } from './paineis-logica.ts';
import {
  acoesParaFocar, anuncioDeTransicao, assinaturaTerminais, atendeFocoPendente, contarEmExecucao, destinoF6,
  DICA_F6_RODAPE, layoutGrade, posicaoDeInsercao, proximoFoco, textoRamo, textoRodape, type FocoAtual, type LocalFoco,
} from './terminais-logica.ts';
import type { Resp } from '../../shared/api.ts';

export interface ContextoTerminais {
  /** Terminais do projeto mudaram (criado, fechado ou renomeado): contador e grupos da barra lateral. */
  aoMudarTerminais?: (regs: TerminalReg[]) => void;
  aoFecharProjeto?: () => void;
}

// Pedido de foco num terminal (clique na barra lateral): atendido pela tela aberta ou, se ela ainda
// não está aberta ou não carregou, assim que a lista chegar, se o foco não foi para outro lugar.
let focoPendente: string | null = null;
let irNaTelaAberta: ((id: string) => void) | null = null;

// Por projeto e CLI (chavePainel), até fechar o app: o terminal à vista e as filas de terminais abertas.
const vistos = new Map<string, string>();
const filasAbertas = new Set<string>();

/**
 * Leva o foco ao xterm de um terminal do projeto ativo, pondo-o à vista no painel dele, expandindo o painel
 * e saindo do maximizado que o esconder. Devolve false se a tela de terminais não está aberta: quem chamou abre a tela, que atende.
 */
export function pedirFocoTerminal(id: string): boolean {
  if (irNaTelaAberta) { irNaTelaAberta(id); return true; }
  focoPendente = id;
  return false;
}

const NS = 'http://www.w3.org/2000/svg';
function icone(d: string, classe = 'icone'): SVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', classe);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}
const ICONE_PASTA = 'M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z';
const ICONE_MAIS = 'M12 5v14M5 12h14';
const ICONE_FECHAR_PROJETO = ICONE_PASTA + 'M9 13h6';
const ICONE_RECOLHER_TODOS = 'M7 4l5 5 5-5M7 20l5-5 5 5';
const ICONE_EXPANDIR_TODOS = 'M7 9l5-5 5 5M7 15l5 5 5-5';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function botao(texto: string, classe = 'btn', d?: string): HTMLButtonElement {
  const b = el('button', classe);
  b.type = 'button';
  if (d) b.append(icone(d));
  b.append(document.createTextNode(texto));
  return b;
}

/** Botão só com ícone: o nome vai em aria-label e, para quem usa o mouse, na dica (title). */
function botaoIcone(rotulo: string, d: string): HTMLButtonElement {
  const b = el('button', 'btn-icone');
  b.type = 'button';
  b.append(icone(d));
  rotularIcone(b, rotulo, d);
  return b;
}
function rotularIcone(b: HTMLButtonElement, rotulo: string, d: string): void {
  b.setAttribute('aria-label', rotulo);
  b.title = rotulo;
  b.querySelector('path')?.setAttribute('d', d);
}

/** Sem projeto ativo: explica e oferece abrir uma pasta. */
export function montarSemProjeto(raiz: HTMLElement, aoAbrirPasta: () => void): () => void {
  focoPendente = null;
  const s = el('section', 'tt-sem-projeto');
  s.setAttribute('aria-labelledby', 'tt-sem-titulo');
  const h = el('h1', undefined, 'Terminais');
  h.id = 'tt-sem-titulo';
  const p = el('p', 'tt-vazio-texto', 'Nenhum projeto aberto. Escolha um projeto na barra lateral ou abra uma pasta.');
  const b = botao('Abrir pasta…', 'btn btn-primario', ICONE_PASTA);
  b.addEventListener('click', aoAbrirPasta);
  s.append(h, p, b);
  raiz.replaceChildren(s);
  return () => {};
}

export function montarTerminais(raiz: HTMLElement, projeto: Projeto, ctx: ContextoTerminais = {}): () => void {
  const api = window.api;
  const estados = registroGlobal();
  const terminais = new Map<string, CorpoTerminal>();
  const paineis = new Map<string, PainelCli>(); // por CLI (data-painel)
  let montada = true;
  let carregado = false;
  let maximizado: string | null = null;
  let assinaturaAvisada: string | null = null;

  const secao = el('section', 'tt');
  secao.setAttribute('aria-labelledby', 'tt-titulo');

  // Cabeçalho do projeto numa linha só: nome (h1), caminho, ramo e as ações.
  const cabeca = el('header', 'tt-cabeca');
  const h1 = el('h1', 'tt-nome', projeto.nome);
  h1.id = 'tt-titulo';
  h1.title = projeto.nome;
  const caminho = el('p', 'tt-caminho', projeto.caminho);
  caminho.title = projeto.caminho; // inteiro quando o CSS corta com reticências
  const ramo = el('p', 'tt-ramo'); // preenchido quando o main responder
  const espaco = el('span', 'tt-espaco');
  const btnNovo = botao('Novo terminal', 'btn btn-primario btn-compacto', ICONE_MAIS);
  btnNovo.dataset.foco = 'tt-novo';
  const btnRecolherTodos = botaoIcone('Recolher todos', ICONE_RECOLHER_TODOS);
  const btnFecharProjeto = botaoIcone('Fechar projeto', ICONE_FECHAR_PROJETO);
  cabeca.append(icone(ICONE_PASTA, 'icone tt-pasta'), h1, caminho, ramo, espaco, btnNovo, btnRecolherTodos, btnFecharProjeto);

  // Lista de painéis: faixa de recolhidos (só o cabeçalho) e grade dos abertos.
  const lista = el('div', 'tt-lista');
  lista.setAttribute('role', 'list');
  lista.setAttribute('aria-label', `Terminais de ${projeto.nome}`);
  lista.setAttribute('aria-busy', 'true');
  const faixa = el('div', 'tt-recolhidos');
  const grade = el('div', 'tt-grade');
  lista.append(faixa, grade);

  // Estado vazio
  const vazio = el('div', 'tt-vazio-area');
  const cartaoVazio = el('section', 'cartao tt-vazio');
  cartaoVazio.setAttribute('aria-labelledby', 'tt-vazio-titulo');
  const hVazio = el('h2', undefined, 'Nenhum terminal neste projeto');
  hVazio.id = 'tt-vazio-titulo';
  const pVazio = el('p', 'tt-vazio-texto',
    'Crie um terminal com uma CLI de IA ou um terminal comum. Ele abre na pasta do projeto e continua rodando mesmo se você fechar a janela.');
  const btnNovoVazio = botao('Novo terminal', 'btn btn-primario', ICONE_MAIS);
  btnNovoVazio.dataset.foco = 'tt-novo-vazio';
  cartaoVazio.append(hVazio, pVazio, btnNovoVazio);
  vazio.append(cartaoVazio);
  vazio.hidden = true;

  // Barra de status (texto simples; só "precisa da sua resposta" é anunciado, via avisos)
  const rodape = el('footer', 'tt-rodape');
  const contagem = el('p', 'tt-contagem', 'Carregando terminais…');
  const dica = el('p', 'tt-dica', 'Os terminais continuam rodando se você fechar o app');
  const dicaF6 = el('p', 'tt-dica tt-dica-f6', DICA_F6_RODAPE);
  const dicaCopiar = el('p', 'tt-dica', 'Ctrl+Shift+C copia e Ctrl+Shift+V cola no terminal');
  // Uma linha. Contagens e F6 ficam juntas e nunca quebram (a contagem corta com reticências antes do F6,
  // a única saída do terminal pelo teclado); as outras dicas que não couberem vão para a 2ª linha, escondida.
  const fixo = el('div', 'tt-rodape-fixo');
  fixo.append(contagem, dicaF6);
  rodape.append(fixo, dicaCopiar, dica);

  secao.append(cabeca, lista, vazio, rodape);
  raiz.replaceChildren(secao);

  // Só os painéis de CLI: a grade pode ter filhos de outro tipo.
  const ordemDom = (): string[] =>
    [...lista.querySelectorAll<HTMLElement>('.ct')].map((e) => e.dataset.painel ?? '').filter((k) => paineis.has(k));
  const visiveis = (): string[] =>
    ordemDom().filter((k) => !maximizado || k === maximizado || paineis.get(k)!.recolhido());

  const modelos = (): ModeloPainel[] => modeloPaineis(
    [...terminais.values()].map((t) => t.reg()),
    (id) => terminais.get(id)!.estado(),
    (tipo) => vistos.get(chavePainel(projeto.id, tipo)),
  );
  const porNaVista = (tipo: TipoCli, id: string): void => { vistos.set(chavePainel(projeto.id, tipo), id); };

  const atualizar = (): void => {
    const todos = [...terminais.values()];
    const total = todos.length;
    const recolhidos = [...paineis.values()].filter((p) => p.recolhido()).length;
    contagem.textContent = carregado || total > 0
      ? textoRodape({ total, emExecucao: contarEmExecucao(todos.map((t) => t.estado())), recolhidos })
      : 'Carregando terminais…';
    const semTerminais = carregado && total === 0;
    vazio.hidden = !semTerminais;
    lista.hidden = semTerminais;
    btnRecolherTodos.disabled = total === 0;
    const expandir = total > 0 && recolhidos === paineis.size;
    rotularIcone(btnRecolherTodos, expandir ? 'Expandir todos' : 'Recolher todos', expandir ? ICONE_EXPANDIR_TODOS : ICONE_RECOLHER_TODOS);
    grade.classList.toggle('tt-max', maximizado !== null);
    aplicarLayout();
    for (const m of modelos()) {
      porNaVista(m.tipo, m.vista.id);
      paineis.get(m.tipo)!.pintar(m, filasAbertas.has(chavePainel(projeto.id, m.tipo)));
    }
    // Só quando a lista muda: mudança de estado não redesenha a barra lateral.
    const regs = todos.map((t) => t.reg());
    const assinatura = assinaturaTerminais(regs);
    if (carregado && assinatura !== assinaturaAvisada) {
      assinaturaAvisada = assinatura;
      ctx.aoMudarTerminais?.(regs);
    }
  };

  // Grade dos abertos (layoutGrade): só variáveis CSS inline; o CSS cai para uma coluna quando a área
  // fica estreita demais para dois painéis de 240px.
  const aplicarLayout = (): void => {
    const abertos = [...grade.children] as HTMLElement[];
    const aMostra = maximizado ? abertos.filter((e) => e.dataset.painel === maximizado) : abertos;
    const l = layoutGrade(aMostra.length);
    grade.style.setProperty('--grade-colunas', l.colunas);
    grade.style.setProperty('--grade-linhas', l.linhas);
    grade.style.setProperty('--grade-areas', l.areas);
    grade.style.setProperty('--grade-linhas-auto', l.linhasAuto);
    for (const e of abertos) e.style.removeProperty('--ct-area');
    aMostra.forEach((e, i) => { const a = l.nomes[i]; if (a) e.style.setProperty('--ct-area', a); });
  };

  // Mantém a ordem das CLIs em cada contêiner.
  const inserir = (destino: HTMLElement, painel: PainelCli): void => {
    const irmaos = [...destino.children] as HTMLElement[];
    const i = posicaoDeInsercao(irmaos.map((e) => ordemDoPainel(e.dataset.painel)), ordemDoPainel(painel.el.dataset.painel));
    destino.insertBefore(painel.el, irmaos[i] ?? null);
  };

  const definirMaximizado = (alvo: string | null): void => {
    if (maximizado && maximizado !== alvo) paineis.get(maximizado)?.definirMaximizado(false);
    maximizado = alvo;
    if (alvo) paineis.get(alvo)?.definirMaximizado(true);
    atualizar();
  };

  const definirRecolhido = (chave: string, recolher: boolean): void => {
    const painel = paineis.get(chave);
    if (!painel || painel.recolhido() === recolher) return;
    if (recolher && maximizado === chave) definirMaximizado(null);
    // Expandir com outro maximizado: sai do maximizado, senão o painel expandido ficaria escondido.
    if (!recolher && maximizado && maximizado !== chave) definirMaximizado(null);
    painel.definirRecolhido(recolher);
    const ativo = document.activeElement;
    inserir(recolher ? faixa : grade, painel); // mover tira o foco do botão clicado: devolve
    if (ativo instanceof HTMLElement && painel.el.contains(ativo)) ativo.focus();
    atualizar();
  };

  const remover = (id: string): void => {
    const fechado = terminais.get(id);
    if (!fechado) return;
    const { tipo } = fechado.reg();
    const painel = paineis.get(tipo)!;
    const m = modelos().find((x) => x.tipo === tipo)!;
    const seguinte = vistaAposFechar(m.itens.map((i) => i.id), m.vista.id, id);
    const vizinho = proximoFoco(maximizado === tipo ? ordemDom() : visiveis(), tipo);
    // O foco segue quem fechou o terminal; quem já foi para outro lugar, ou anda na fila, fica onde está.
    const ativo = document.activeElement;
    const semLugar = ativo === null || ativo === document.body || ativo === raiz;
    const moverFoco = semLugar || (m.vista.id === id && painel.el.contains(ativo) && !ativo.closest('[role="tab"]'));

    terminais.delete(id);
    estados.esquecer(id);
    if (seguinte === null) {
      if (maximizado === tipo) maximizado = null;
      painel.destruir();
      painel.el.remove();
      paineis.delete(tipo);
    } else {
      porNaVista(tipo, seguinte);
    }
    atualizar();
    if (!moverFoco) return;
    if (seguinte !== null) painel.focarCabecalho();
    else if (vizinho !== null) paineis.get(vizinho)!.focarCabecalho();
    else (vazio.hidden ? btnNovo : btnNovoVazio).focus();
  };

  // A tela saiu antes da resposta do main (criar, renomear): a barra lateral recebe a lista do banco.
  const avisarListaAtual = (): void => {
    void api.terminais.listar(projeto.id).then((l) => ctx.aoMudarTerminais?.(l), () => {});
  };

  const painelDe = (tipo: TipoCli): PainelCli => {
    const existente = paineis.get(tipo);
    if (existente) return existente;
    const painel = montarPainel(tipo, {
      aoEscolher: mostrar,
      aoPedirFila: (abrir) => {
        const chave = chavePainel(projeto.id, tipo);
        if (abrir) filasAbertas.add(chave); else filasAbertas.delete(chave);
        atualizar();
      },
      aoPedirRecolher: (v) => definirRecolhido(tipo, v),
      aoPedirMaximizar: (v) => {
        if (v) definirRecolhido(tipo, false);
        definirMaximizado(v ? tipo : null);
      },
    });
    paineis.set(tipo, painel);
    inserir(grade, painel);
    return painel;
  };

  const adicionar = (reg: TerminalReg, novo: boolean): void => {
    if (terminais.has(reg.id) || reg.projetoId !== projeto.id) return;
    const inicial = estados.obter(reg.id);
    const painel = painelDe(reg.tipo);
    const corpo = montarCorpo(reg, api, {
      estadoInicial: inicial,
      novo,
      aoSincronizarEstado: (e) => {
        estados.aplicar({ tipo: 'terminal.estado', terminalId: reg.id, estado: e, ts: Date.now() });
        atualizar();
      },
      aoRenomear: (_reg, focar) => {
        if (!montada) { avisarListaAtual(); return; } // saiu da tela com a gravação em andamento
        if (!terminais.has(reg.id)) return;
        atualizar();
        if (focar) painel.focarTerminal();
      },
      aoFechar: () => { if (montada) remover(reg.id); else avisarListaAtual(); },
      focarCabecalho: painel.focarCabecalho,
    });
    terminais.set(reg.id, corpo);
    painel.adicionar(corpo);
    if (novo && inicial) {
      const fala = anuncioDeTransicao(tituloExibicao(reg), null, inicial);
      if (fala) avisar(fala);
    }
  };

  async function criar(tipo: TipoCli): Promise<void> {
    let r: Awaited<ReturnType<typeof api.terminais.criar>>;
    try { r = await api.terminais.criar(projeto.id, tipo); } catch { r = { ok: false, erro: 'Não foi possível criar o terminal.' }; }
    if (!montada) {
      if (r.ok) avisarListaAtual();
      return;
    }
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    adicionar(r.dados, true);
    mostrar(r.dados.id); // digita-se direto no terminal novo
  }

  // Põe o terminal à vista no painel dele, tira o que o esconde e leva o foco ao xterm.
  function mostrar(id: string): void {
    const terminal = terminais.get(id);
    if (!terminal) return;
    const { tipo } = terminal.reg();
    const painel = paineis.get(tipo)!;
    porNaVista(tipo, id);
    const a = acoesParaFocar(tipo, { recolhido: painel.recolhido(), maximizado });
    if (a.restaurar) definirMaximizado(null);
    if (a.expandir) definirRecolhido(tipo, false);
    atualizar();
    painel.focarTerminal();
  }

  const irAoTerminal = (id: string): void => {
    if (carregado) mostrar(id); else focoPendente = id; // a lista ainda não chegou: o carregamento atende
  };
  irNaTelaAberta = irAoTerminal;
  const focoAtual = (): FocoAtual => {
    const a = document.activeElement;
    if (a === raiz) return { local: 'principal' };
    if (!(a instanceof HTMLElement) || a === document.body) return { local: 'nenhum' };
    return { local: 'elemento', foco: a.dataset.foco };
  };

  let escolhendo = false;
  const novoTerminal = (): void => {
    if (escolhendo) return;
    escolhendo = true;
    void escolherTipoTerminal(api, (tipo) => { void criar(tipo); }).finally(() => { escolhendo = false; });
  };
  btnNovo.addEventListener('click', novoTerminal);
  btnNovoVazio.addEventListener('click', novoTerminal);
  btnFecharProjeto.addEventListener('click', () => {
    if (ctx.aoFecharProjeto) ctx.aoFecharProjeto(); else irPara('inicio');
  });
  btnRecolherTodos.addEventListener('click', () => {
    const todos = [...paineis.keys()];
    const recolher = todos.some((k) => !paineis.get(k)!.recolhido());
    for (const k of todos) definirRecolhido(k, recolher);
  });
  // Esc restaura o painel maximizado, exceto dentro do xterm (lá o Esc é da CLI).
  secao.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !maximizado) return;
    if (e.target instanceof Element && e.target.closest('.ct-xterm')) return;
    e.preventDefault();
    definirMaximizado(null);
  });

  // F6 / Shift+F6 (no documento, só com o foco nesta tela): sai do xterm, que fica com Tab, e anda
  // entre o cabeçalho da página e, em cada painel visível, o cabeçalho e o terminal à vista.
  const localDoFoco = (alvo: Element): LocalFoco => {
    if (cabeca.contains(alvo)) return { tipo: 'pagina' };
    const id = alvo.closest<HTMLElement>('.ct')?.dataset.painel;
    if (!id) return { tipo: 'fora' };
    return { tipo: alvo.closest('.ct-xterm') ? 'xterm' : 'cab', id };
  };
  const aoTeclarF6 = (e: KeyboardEvent): void => {
    if (e.key !== 'F6' || e.ctrlKey || e.altKey || e.metaKey) return;
    const ativo = document.activeElement;
    const naTela = ativo instanceof Element && (secao.contains(ativo) || ativo === raiz);
    if (!naTela || !lista.isConnected) return;
    e.preventDefault();
    const paradas = visiveis().map((k) => ({ id: k, recolhido: paineis.get(k)!.recolhido() }));
    const destino = destinoF6(paradas, ativo === raiz ? { tipo: 'fora' } : localDoFoco(ativo), e.shiftKey);
    if (destino.tipo === 'pagina') { (vazio.hidden ? btnNovo : btnNovoVazio).focus(); return; }
    const painel = paineis.get(destino.id);
    if (destino.tipo === 'xterm') painel?.focarTerminal(); else painel?.focarCabecalho();
  };
  document.addEventListener('keydown', aoTeclarF6);

  // Uma assinatura de saída para a tela inteira, roteada por id; e uma de eventos para status.
  const pararDados = api.aoDados((idTerm, dados) => { terminais.get(idTerm)?.receberDados(dados); });
  const pararEventos = api.aoEvento((e) => {
    if (!eventoValido(e) || e.tipo !== 'terminal.estado') return;
    const terminal = terminais.get(e.terminalId);
    if (!terminal) return; // outro projeto ou ainda não montado: o registro global guarda
    const anterior = terminal.estado();
    if (anterior === e.estado) return;
    terminal.atualizarEstado(e.estado);
    const fala = anuncioDeTransicao(tituloExibicao(terminal.reg()), anterior, e.estado);
    if (fala) avisar(fala);
    atualizar();
  });

  void (async () => {
    let r: Resp<string | null> | null = null;
    try { r = await api.projetos.ramo(projeto.id); } catch { r = null; }
    if (!montada) return;
    ramo.textContent = textoRamo(r);
    ramo.title = ramo.textContent; // nome inteiro (até 80 caracteres) quando o CSS corta com reticências
  })();

  void (async () => {
    let regs: TerminalReg[] = [];
    try { regs = await api.terminais.listar(projeto.id); }
    catch { avisar('Não foi possível listar os terminais deste projeto.', 'erro'); }
    if (!montada) return;
    for (const reg of regs) adicionar(reg, false);
    carregado = true;
    lista.removeAttribute('aria-busy');
    atualizar();
    const pedido = focoPendente;
    focoPendente = null;
    if (pedido !== null && atendeFocoPendente(pedido, focoAtual())) irAoTerminal(pedido);
  })();

  atualizar();

  return () => {
    if (!montada) return;
    montada = false;
    if (irNaTelaAberta === irAoTerminal) irNaTelaAberta = null;
    focoPendente = null; // pedido não atendido morre com a tela
    document.removeEventListener('keydown', aoTeclarF6);
    pararDados();
    pararEventos();
    for (const p of paineis.values()) p.destruir();
    paineis.clear();
    terminais.clear();
  };
}
