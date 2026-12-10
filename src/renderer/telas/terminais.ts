// Tela de terminais do projeto: cabeçalho, grade lado a lado, faixa de recolhidos e barra de status.
// Os PTYs vivem no main: sair da tela só desmonta os xterm, nunca mata terminais.
import type { Projeto, TerminalReg } from '../../main/db.ts';
import type { TipoCli } from '../../shared/eventos.ts';
import { eventoValido } from '../../shared/eventos.ts';
import { avisar } from '../componentes/avisos.ts';
import { montarCartao, type Cartao } from '../componentes/cartao-terminal.ts';
import { escolherTipoTerminal } from '../componentes/escolher-tipo.ts';
import { irPara } from '../roteador.ts';
import {
  anuncioDeTransicao, contarEmExecucao, criarRegistroEstados, destinoF6, posicaoDeInsercao, proximoFoco, textoRamo,
  textoRodape, type LocalFoco, type RegistroEstados,
} from './terminais-logica.ts';
import type { Resp } from '../../shared/api.ts';

export interface ContextoTerminais {
  /** Quantidade de terminais do projeto mudou (contador da barra lateral). */
  aoMudarQuantidade?: (n: number) => void;
  aoFecharProjeto?: () => void;
}

// Último estado conhecido de cada terminal, durante toda a vida da janela: os eventos que chegam com a
// tela fechada (ou antes de o cartão existir) não se perdem ao voltar para ela.
let registro: RegistroEstados | null = null;
function registroGlobal(): RegistroEstados {
  if (!registro) {
    const r = criarRegistroEstados();
    window.api.aoEvento((e) => { r.aplicar(e); });
    registro = r;
  }
  return registro;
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

/** Sem projeto ativo: explica e oferece abrir uma pasta. */
export function montarSemProjeto(raiz: HTMLElement, aoAbrirPasta: () => void): () => void {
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

interface Item { cartao: Cartao; reg: TerminalReg }

export function montarTerminais(raiz: HTMLElement, projeto: Projeto, ctx: ContextoTerminais = {}): () => void {
  const api = window.api;
  const estados = registroGlobal();
  const itens = new Map<string, Item>();
  let montada = true;
  let carregado = false;
  let maximizado: string | null = null;
  let quantidadeAvisada = -1;

  const secao = el('section', 'tt');
  secao.setAttribute('aria-labelledby', 'tt-titulo');

  // Cabeçalho do projeto
  const cabeca = el('header', 'tt-cabeca');
  const linha1 = el('div', 'tt-linha');
  const id = el('div', 'tt-id');
  const textos = el('div', 'tt-id-textos');
  const h1 = el('h1', 'tt-nome', projeto.nome);
  h1.id = 'tt-titulo';
  const caminho = el('p', 'tt-caminho', projeto.caminho);
  const ramo = el('p', 'tt-ramo'); // preenchido quando o main responder
  const meta = el('div', 'tt-meta');
  meta.append(caminho, ramo);
  textos.append(h1, meta);
  id.append(icone(ICONE_PASTA, 'icone tt-pasta'), textos);
  const btnFecharProjeto = botao('Fechar projeto');
  linha1.append(id, btnFecharProjeto);
  const linha2 = el('div', 'tt-linha');
  const btnNovo = botao('Novo terminal', 'btn btn-primario', ICONE_MAIS);
  btnNovo.dataset.foco = 'tt-novo';
  const espaco = el('span', 'tt-espaco');
  const btnRecolherTodos = botao('Recolher todos');
  linha2.append(btnNovo, espaco, btnRecolherTodos);
  cabeca.append(linha1, linha2);

  // Lista de terminais: faixa de recolhidos (só o cabeçalho) e grade dos abertos.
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
  const dicaF6 = el('p', 'tt-dica', 'F6 sai do terminal para a caixa de mensagem');
  const dicaCopiar = el('p', 'tt-dica', 'Ctrl+Shift+C copia e Ctrl+Shift+V cola no terminal');
  rodape.append(contagem, dica, dicaF6, dicaCopiar);

  secao.append(cabeca, lista, vazio, rodape);
  raiz.replaceChildren(secao);

  const ordemDom = (): string[] =>
    [...lista.querySelectorAll<HTMLElement>('.ct')].map((e) => e.dataset.terminal ?? '');

  const atualizar = (): void => {
    const todos = [...itens.values()];
    const total = todos.length;
    const recolhidos = todos.filter((i) => i.cartao.recolhido()).length;
    contagem.textContent = carregado || total > 0
      ? textoRodape({ total, emExecucao: contarEmExecucao(todos.map((i) => i.cartao.estado())), recolhidos, projeto: projeto.nome })
      : 'Carregando terminais…';
    const semTerminais = carregado && total === 0;
    vazio.hidden = !semTerminais;
    lista.hidden = semTerminais;
    btnRecolherTodos.disabled = total === 0;
    btnRecolherTodos.textContent = total > 0 && recolhidos === total ? 'Expandir todos' : 'Recolher todos';
    grade.classList.toggle('tt-max', maximizado !== null);
    if (carregado && total !== quantidadeAvisada) {
      quantidadeAvisada = total;
      ctx.aoMudarQuantidade?.(total);
    }
  };

  // Mantém a ordem de criação em cada contêiner.
  const inserir = (destino: HTMLElement, item: Item): void => {
    const irmaos = [...destino.children] as HTMLElement[];
    const ordens = irmaos.map((e) => itens.get(e.dataset.terminal ?? '')?.reg.criadoEm ?? 0);
    const i = posicaoDeInsercao(ordens, item.reg.criadoEm);
    destino.insertBefore(item.cartao.el, irmaos[i] ?? null);
  };

  const definirMaximizado = (alvo: string | null): void => {
    if (maximizado && maximizado !== alvo) itens.get(maximizado)?.cartao.definirMaximizado(false);
    maximizado = alvo;
    if (alvo) itens.get(alvo)?.cartao.definirMaximizado(true);
    atualizar();
  };

  const definirRecolhido = (idTerm: string, recolher: boolean, manterFoco: boolean): void => {
    const item = itens.get(idTerm);
    if (!item || item.cartao.recolhido() === recolher) return;
    if (recolher && maximizado === idTerm) definirMaximizado(null);
    const tinhaFoco = item.cartao.el.contains(document.activeElement);
    item.cartao.definirRecolhido(recolher);
    inserir(recolher ? faixa : grade, item); // mover tira o foco do botão: devolve abaixo
    if (manterFoco && tinhaFoco) item.cartao.focarRecolher();
    atualizar();
  };

  const remover = (idTerm: string): void => {
    const item = itens.get(idTerm);
    if (!item) return;
    const seguinte = proximoFoco(ordemDom(), idTerm);
    if (maximizado === idTerm) maximizado = null;
    item.cartao.destruir();
    item.cartao.el.remove();
    itens.delete(idTerm);
    estados.esquecer(idTerm);
    atualizar();
    const alvo = seguinte ? itens.get(seguinte) : undefined;
    if (alvo) alvo.cartao.focarRecolher();
    else (vazio.hidden ? btnNovo : btnNovoVazio).focus();
  };

  const adicionar = (reg: TerminalReg, novo: boolean): Item | null => {
    if (itens.has(reg.id) || reg.projetoId !== projeto.id) return itens.get(reg.id) ?? null;
    const inicial = estados.obter(reg.id);
    const cartao = montarCartao(reg, api, () => remover(reg.id), {
      estadoInicial: inicial,
      novo,
      aoPedirRecolher: (v) => definirRecolhido(reg.id, v, true),
      aoPedirMaximizar: (v) => {
        if (v && itens.get(reg.id)?.cartao.recolhido()) definirRecolhido(reg.id, false, true);
        definirMaximizado(v ? reg.id : null);
      },
      aoSincronizarEstado: (_anterior, novo) => {
        estados.aplicar({ tipo: 'terminal.estado', terminalId: reg.id, estado: novo, ts: Date.now() });
        atualizar();
      },
    });
    const item = { cartao, reg };
    itens.set(reg.id, item);
    inserir(grade, item);
    if (novo && inicial) {
      const fala = anuncioDeTransicao(reg.titulo, null, inicial);
      if (fala) avisar(fala);
    }
    return item;
  };

  async function criar(tipo: TipoCli): Promise<void> {
    let r: Awaited<ReturnType<typeof api.terminais.criar>>;
    try { r = await api.terminais.criar(projeto.id, tipo); } catch { r = { ok: false, erro: 'Não foi possível criar o terminal.' }; }
    if (!montada) {
      // A tela saiu antes da resposta: o terminal existe no main, o contador da lateral precisa saber.
      if (r.ok) {
        void api.terminais.listar(projeto.id).then((l) => ctx.aoMudarQuantidade?.(l.length), () => {});
      }
      return;
    }
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    const item = adicionar(r.dados, true);
    if (maximizado) definirMaximizado(null);
    atualizar();
    item?.cartao.focarMensagem();
  }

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
    const todos = [...itens.keys()];
    const recolher = todos.some((k) => !itens.get(k)!.cartao.recolhido());
    for (const k of todos) definirRecolhido(k, recolher, false);
  });
  // Esc restaura o cartão maximizado, exceto dentro do xterm (lá o Esc é da CLI).
  secao.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !maximizado) return;
    if (e.target instanceof Element && e.target.closest('.ct-xterm')) return;
    e.preventDefault();
    definirMaximizado(null);
  });

  // F6 / Shift+F6 (no documento, só com o foco nesta tela): sai do xterm, que fica com Tab, e anda
  // entre cabeçalho da página, cabeçalho e caixa de mensagem de cada cartão visível.
  const localDoFoco = (alvo: Element): LocalFoco => {
    if (cabeca.contains(alvo)) return { tipo: 'pagina' };
    const cartao = alvo.closest<HTMLElement>('.ct');
    const idTerm = cartao?.dataset.terminal;
    if (!cartao || !idTerm) return { tipo: 'fora' };
    if (alvo.closest('.ct-xterm')) return { tipo: 'xterm', id: idTerm };
    if (alvo.closest('.ct-msg')) return { tipo: 'msg', id: idTerm };
    return { tipo: 'cab', id: idTerm };
  };
  const aoTeclarF6 = (e: KeyboardEvent): void => {
    if (e.key !== 'F6' || e.ctrlKey || e.altKey || e.metaKey) return;
    const ativo = document.activeElement;
    const naTela = ativo instanceof Element && (secao.contains(ativo) || ativo === raiz);
    if (!naTela || !lista.isConnected) return;
    e.preventDefault();
    const visiveis = ordemDom()
      .filter((k) => !maximizado || k === maximizado || itens.get(k)?.cartao.recolhido())
      .map((k) => ({ id: k, recolhido: itens.get(k)?.cartao.recolhido() ?? false }));
    const destino = destinoF6(visiveis, ativo === raiz ? { tipo: 'fora' } : localDoFoco(ativo), e.shiftKey);
    if (destino.tipo === 'pagina') { (vazio.hidden ? btnNovo : btnNovoVazio).focus(); return; }
    const item = itens.get(destino.id);
    if (!item) return;
    if (destino.tipo === 'msg') item.cartao.focarMensagem(); else item.cartao.focarRecolher();
  };
  document.addEventListener('keydown', aoTeclarF6);

  // Uma assinatura de saída para a tela inteira, roteada por id; e uma de eventos para status.
  const pararDados = api.aoDados((idTerm, dados) => { itens.get(idTerm)?.cartao.receberDados(dados); });
  const pararEventos = api.aoEvento((e) => {
    if (!eventoValido(e) || e.tipo !== 'terminal.estado') return;
    const item = itens.get(e.terminalId);
    if (!item) return; // outro projeto ou sem cartão ainda: o registro global guarda
    const anterior = item.cartao.estado();
    if (anterior === e.estado) return;
    item.cartao.atualizarEstado(e.estado);
    const fala = anuncioDeTransicao(item.reg.titulo, anterior, e.estado);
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
  })();

  atualizar();

  return () => {
    if (!montada) return;
    montada = false;
    document.removeEventListener('keydown', aoTeclarF6);
    pararDados();
    pararEventos();
    for (const { cartao } of itens.values()) cartao.destruir();
    itens.clear();
  };
}
