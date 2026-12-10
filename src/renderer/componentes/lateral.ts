import type { Projeto, TerminalReg } from '../../main/db.ts';
import type { EstadoTerminal } from '../../shared/eventos.ts';
import { iniciais } from '../../shared/nome.ts';
import { irPara, aoMudarTela, type Tela } from '../roteador.ts';
import {
  iniciaisProjeto, rotuloAlternarLateral, rotuloItemLateral, rotuloProjetoLateral, textoTerminais,
} from './lateral-estado.ts';
import { agruparTerminais, chaveGrupo, rotuloGrupo, type GrupoTerminais } from './lateral-grupos.ts';
import { TEXTO_SEM_ESTADO, textoDoEstado } from './estado-texto.ts';
import { logoCli } from './logo-cli.ts';
import { focoDoTerminal } from '../telas/terminais-logica.ts';

export interface EstadoLateral {
  nome: string;
  projetos: Projeto[];
  contagem: Record<number, number>;
  projetoAtivo: number | null;
  aoEscolherPasta: () => void;
  aoEscolherProjeto: (id: number) => void;
  /** Recolhida: só ícones (nome acessível em aria-label e dica em title). */
  recolhida: boolean;
  aoAlternarLateral: () => void;
  /** Terminais do projeto ativo, mostrados em grupos por CLI abaixo de "Terminais". */
  terminais: TerminalReg[];
  estadoDe: (id: string) => EstadoTerminal | null;
  /** Clique num terminal do grupo: abre a tela de terminais e leva o foco a ele. */
  aoEscolherTerminal: (id: string) => void;
}

export interface Lateral {
  redesenhar: () => void;
  /** Status dos terminais listados: só troca o texto (sem redesenhar, o foco e o leitor de tela não pulam). */
  atualizarEstados: () => void;
}

interface Item { tela: Tela; rotulo: string; breve?: boolean }

const NS = 'http://www.w3.org/2000/svg';
function icone(d: string): SVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'icone');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}
const ICONES = {
  inicio: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  pasta: 'M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  mais: 'M12 5v14M5 12h14',
  terminais: 'M4 5h16v14H4zM7 9l3 3-3 3M12 15h5',
  orquestrar: 'M12 4v6M12 10l-6 6M12 10l6 6M5 16a2 2 0 104 0 2 2 0 10-4 0M15 16a2 2 0 104 0 2 2 0 10-4 0',
  memoria: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',
  permissoes: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  clis: 'M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
  uso: 'M4 20h16M7 20v-7M12 20V6M17 20v-10',
  aparencia: 'M12 3a9 9 0 100 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 003-3c0-6-4-11-8-11z',
  configuracoes: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.9 2.9l-.1-.1a1.7 1.7 0 00-2.8 1.2V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-2.9-1.2l-.1.1a2 2 0 11-2.8-2.9l.1-.1A1.7 1.7 0 003 14H3a2 2 0 110-4h.1a1.7 1.7 0 001.2-2.9l-.1-.1a2 2 0 112.9-2.8l.1.1a1.7 1.7 0 002.8-1.2V3a2 2 0 114 0v.1a1.7 1.7 0 002.8 1.2l.1-.1a2 2 0 112.9 2.8l-.1.1a1.7 1.7 0 001.2 2.9h.1a2 2 0 110 4H21a1.7 1.7 0 00-1.6 1z',
  recolherLateral: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM9 4v16M16 10l-2 2 2 2',
  expandirLateral: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM9 4v16M13 10l2 2-2 2',
  seta: 'M9 6l6 6-6 6',
};

/** Só ícone à vista: o texto inteiro vira o nome acessível e a dica do mouse. */
function rotularSoIcone(b: HTMLElement, texto: string): void {
  b.setAttribute('aria-label', texto);
  b.title = texto;
}

function criarItem(i: Item, atual: Tela | null, recolhida: boolean): HTMLElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'nav-item';
  b.dataset.foco = 'nav-' + i.tela;
  b.append(icone(ICONES[i.tela as keyof typeof ICONES] ?? ICONES.terminais));
  const t = document.createElement('span');
  t.className = 'nav-rotulo';
  t.textContent = i.rotulo;
  b.append(t);
  if (i.breve) {
    b.setAttribute('aria-disabled', 'true');
    const e = document.createElement('span');
    e.className = 'nav-breve';
    e.textContent = 'em breve';
    b.append(e);
  } else {
    b.addEventListener('click', () => irPara(i.tela));
    if (atual === i.tela) b.setAttribute('aria-current', 'page');
  }
  if (recolhida) rotularSoIcone(b, rotuloItemLateral(i.rotulo, !!i.breve));
  return b;
}

// Recolhida: o texto da seção fica só para leitor de tela e a seção vira uma divisória fina.
function secao(titulo: string, mono?: string): HTMLElement {
  const h = document.createElement('div');
  h.className = 'nav-secao';
  const t = document.createElement('span');
  t.className = 'nav-secao-texto';
  t.textContent = titulo;
  if (mono) {
    const m = document.createElement('span');
    m.className = 'nav-mono';
    m.textContent = mono;
    t.append(m);
  }
  h.append(t);
  return h;
}

/** Contador com o número à vista e, para o leitor de tela, a quantidade por extenso. */
function contador(n: number, leitor: string): HTMLElement {
  const c = document.createElement('span');
  c.className = 'contador';
  const num = document.createElement('span');
  num.setAttribute('aria-hidden', 'true');
  num.textContent = String(n);
  const l = document.createElement('span');
  l.className = 'so-leitor';
  l.textContent = leitor;
  c.append(num, l);
  return c;
}

function pintarEstado(alvo: HTMLElement, e: EstadoTerminal | null): void {
  alvo.className = `lt-estado lt-estado-${e ?? 'nenhum'}`;
  const texto = alvo.querySelector('.lt-estado-texto');
  if (texto) texto.textContent = e ? textoDoEstado(e) : TEXTO_SEM_ESTADO;
}

// Grupos abertos na sessão (por projeto e CLI); começam fechados.
const gruposAbertos = new Set<string>();

// Largura animada só sem "reduzir movimento"; durante a animação os textos somem (nada pela metade).
let timerAnimacao: ReturnType<typeof setTimeout> | null = null;
function animarLargura(app: HTMLElement): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  app.classList.add('lateral-animando');
  if (timerAnimacao) clearTimeout(timerAnimacao);
  timerAnimacao = setTimeout(() => { timerAnimacao = null; app.classList.remove('lateral-animando'); }, 200);
}

export function montarLateral(estado: EstadoLateral): Lateral {
  const raiz = document.getElementById('lateral')!;
  let atual: Tela | null = null;

  // Um grupo por CLI com terminal no projeto: botão com logo, nome e quantidade que abre a lista. Na barra
  // recolhida só o logo com a quantidade; o clique expande a barra já com o grupo aberto.
  const criarGrupo = (g: GrupoTerminais, projetoId: number, recolhida: boolean): HTMLElement => {
    const chave = chaveGrupo(projetoId, g.tipo);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nav-item lt-cab';
    b.dataset.foco = `lt-grupo-${g.tipo}`;
    const logo = document.createElement('span');
    logo.className = 'lt-logo-caixa';
    logo.append(logoCli(g.tipo, 'lt-logo'));
    b.append(logo);
    const n = g.itens.length;
    if (recolhida) {
      b.append(contador(n, ''));
      rotularSoIcone(b, rotuloGrupo(g.rotulo, n));
      b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', () => {
        gruposAbertos.add(chave);
        const app = document.getElementById('app');
        if (app) animarLargura(app);
        estado.aoAlternarLateral(); // redesenha expandida; o foco fica no cabeçalho do mesmo grupo
      });
      return b;
    }
    const nome = document.createElement('span');
    nome.className = 'nav-rotulo';
    nome.textContent = g.rotulo;
    const seta = icone(ICONES.seta);
    seta.classList.add('lt-seta');
    b.append(nome, contador(n, `, ${textoTerminais(n)}`), seta);
    const lista = document.createElement('ul');
    lista.className = 'lt-lista';
    lista.id = `lt-lista-${g.tipo}`;
    const aberto = gruposAbertos.has(chave);
    lista.hidden = !aberto;
    b.setAttribute('aria-expanded', String(aberto));
    b.setAttribute('aria-controls', lista.id);
    b.addEventListener('click', () => {
      const abrir = lista.hidden;
      if (abrir) gruposAbertos.add(chave); else gruposAbertos.delete(chave);
      lista.hidden = !abrir;
      b.setAttribute('aria-expanded', String(abrir));
    });
    for (const t of g.itens) {
      const li = document.createElement('li');
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'lt-item';
      item.dataset.foco = focoDoTerminal(t.id);
      const rotulo = document.createElement('span');
      rotulo.className = 'lt-nome';
      const texto = t.numero === null ? t.nome : `${t.numero} · ${t.nome}`;
      if (t.numero !== null) {
        const cerquilha = document.createElement('span');
        cerquilha.setAttribute('aria-hidden', 'true');
        cerquilha.textContent = '#';
        rotulo.append(cerquilha);
      }
      rotulo.append(document.createTextNode(texto));
      rotulo.title = texto; // inteiro, quando o CSS corta com reticências
      const separador = document.createElement('span');
      separador.className = 'so-leitor';
      separador.textContent = ', ';
      const est = document.createElement('span');
      est.dataset.estadoDe = t.id;
      const ponto = document.createElement('span');
      ponto.className = 'lt-ponto';
      ponto.setAttribute('aria-hidden', 'true');
      const estTexto = document.createElement('span');
      estTexto.className = 'lt-estado-texto';
      est.append(ponto, estTexto);
      pintarEstado(est, t.estado);
      item.append(rotulo, separador, est);
      item.addEventListener('click', () => estado.aoEscolherTerminal(t.id));
      li.append(item);
      lista.append(li);
    }
    const grupo = document.createElement('div');
    grupo.className = 'lt-grupo';
    grupo.append(b, lista);
    return grupo;
  };

  // Barra recolhida: a dica (o mesmo texto do title) também aparece com o foco do teclado, ao lado do
  // ícone. É só visual (aria-hidden): o nome acessível já está no aria-label do item.
  const dica = document.createElement('div');
  dica.className = 'lateral-dica';
  dica.setAttribute('aria-hidden', 'true');
  dica.hidden = true;
  document.body.append(dica);
  const esconderDica = (): void => { dica.hidden = true; };
  raiz.addEventListener('focusin', (e) => {
    const alvo = e.target;
    if (!estado.recolhida || !(alvo instanceof HTMLElement) || !alvo.title || !alvo.matches(':focus-visible')) {
      esconderDica();
      return;
    }
    const r = alvo.getBoundingClientRect();
    dica.textContent = alvo.title;
    dica.style.top = `${Math.round(r.top + r.height / 2)}px`;
    dica.style.left = `${Math.round(r.right + 8)}px`;
    dica.hidden = false;
  });
  raiz.addEventListener('focusout', esconderDica);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') esconderDica(); });

  const desenhar = (): void => {
    esconderDica();
    const recolhida = estado.recolhida;
    const app = document.getElementById('app');
    app?.classList.toggle('lateral-recolhida', recolhida);
    // Redesenhar troca os botões: o foco volta ao equivalente novo (mesmo data-foco).
    const comFoco = document.activeElement;
    const focoAntes = comFoco instanceof HTMLElement && raiz.contains(comFoco) ? comFoco.dataset.foco : undefined;
    const rolagem = raiz.querySelector('nav')?.scrollTop ?? 0;
    const filhos: Node[] = [];

    const marca = document.createElement('div');
    marca.className = 'marca';
    const logo = document.createElement('span');
    logo.className = 'marca-logo';
    logo.append(icone(ICONES.terminais));
    const nome = document.createElement('span');
    nome.className = 'marca-nome';
    nome.textContent = 'Terminal IA';
    const alternar = document.createElement('button');
    alternar.type = 'button';
    alternar.className = 'btn-icone lateral-alternar';
    alternar.dataset.foco = 'lateral-alternar';
    alternar.setAttribute('aria-expanded', String(!recolhida));
    alternar.setAttribute('aria-controls', 'lateral');
    rotularSoIcone(alternar, rotuloAlternarLateral(recolhida));
    alternar.append(icone(recolhida ? ICONES.expandirLateral : ICONES.recolherLateral));
    alternar.addEventListener('click', () => {
      if (app) animarLargura(app);
      estado.aoAlternarLateral();
    });
    marca.append(logo, nome, alternar);
    filhos.push(marca);

    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', 'Principal');
    nav.addEventListener('scroll', esconderDica, { passive: true });
    nav.append(criarItem({ tela: 'inicio', rotulo: 'Início' }, atual, recolhida));

    nav.append(secao('PROJETOS (PASTAS)'));
    for (const p of estado.projetos) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nav-item nav-projeto';
      b.dataset.foco = `projeto-${p.id}`;
      if (recolhida) {
        // Recolhida: as iniciais do projeto distinguem um projeto do outro (todos teriam a mesma pasta).
        const ini = document.createElement('span');
        ini.className = 'nav-iniciais';
        ini.setAttribute('aria-hidden', 'true');
        ini.textContent = iniciaisProjeto(p.nome);
        b.append(ini);
      } else {
        b.append(icone(ICONES.pasta));
      }
      const t = document.createElement('span');
      t.className = 'nav-rotulo nav-mono';
      t.textContent = p.nome;
      const n = estado.contagem[p.id] ?? 0;
      b.append(t, contador(n, textoTerminais(n)));
      if (recolhida) rotularSoIcone(b, rotuloProjetoLateral(p.nome, n));
      if (p.id === estado.projetoAtivo) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => estado.aoEscolherProjeto(p.id));
      nav.append(b);
    }
    const abrir = document.createElement('button');
    abrir.type = 'button';
    abrir.className = 'nav-item nav-abrir';
    abrir.dataset.foco = 'abrir-pasta';
    abrir.append(icone(ICONES.mais));
    const at = document.createElement('span');
    at.className = 'nav-rotulo';
    at.textContent = 'Abrir pasta…';
    abrir.append(at);
    if (recolhida) rotularSoIcone(abrir, 'Abrir pasta…');
    abrir.addEventListener('click', estado.aoEscolherPasta);
    nav.append(abrir);

    const ativo = estado.projetos.find((p) => p.id === estado.projetoAtivo);
    nav.append(ativo ? secao('EM ', ativo.nome) : secao('NO PROJETO'));
    nav.append(criarItem({ tela: 'terminais', rotulo: 'Terminais' }, atual, recolhida));
    if (ativo) {
      for (const g of agruparTerminais(estado.terminais, estado.estadoDe)) nav.append(criarGrupo(g, ativo.id, recolhida));
    }
    nav.append(criarItem({ tela: 'orquestrar', rotulo: 'Orquestrar', breve: true }, atual, recolhida));
    nav.append(criarItem({ tela: 'memoria', rotulo: 'Memória e conhecimento', breve: true }, atual, recolhida));
    nav.append(criarItem({ tela: 'permissoes', rotulo: 'Permissões', breve: true }, atual, recolhida));

    nav.append(secao('MINHA CONTA'));
    nav.append(criarItem({ tela: 'clis', rotulo: 'CLIs e modelos', breve: true }, atual, recolhida));
    nav.append(criarItem({ tela: 'uso', rotulo: 'Uso e custos', breve: true }, atual, recolhida));
    nav.append(criarItem({ tela: 'aparencia', rotulo: 'Aparência e temas' }, atual, recolhida));
    nav.append(criarItem({ tela: 'configuracoes', rotulo: 'Configurações' }, atual, recolhida));
    filhos.push(nav);

    const rodape = document.createElement('div');
    rodape.className = 'rodape-lateral';
    const av = document.createElement('span');
    av.className = 'avatar';
    av.setAttribute('aria-hidden', 'true');
    av.textContent = estado.nome ? iniciais(estado.nome) : '?';
    const dados = document.createElement('span');
    dados.className = 'perfil';
    const n = document.createElement('span');
    n.className = 'perfil-nome';
    n.textContent = estado.nome || 'Seu nome';
    const s = document.createElement('span');
    s.className = 'perfil-sub';
    s.textContent = 'Perfil local';
    dados.append(n, s);
    rodape.append(av, dados);
    if (recolhida) rodape.title = estado.nome || 'Seu nome'; // à vista só as iniciais
    filhos.push(rodape);

    raiz.replaceChildren(...filhos);
    if (rolagem > 0) nav.scrollTop = rolagem; // a lista não volta ao topo a cada terminal criado ou renomeado
    if (focoAntes) raiz.querySelector<HTMLElement>(`[data-foco="${CSS.escape(focoAntes)}"]`)?.focus();
  };

  const atualizarEstados = (): void => {
    for (const e of raiz.querySelectorAll<HTMLElement>('[data-estado-de]')) pintarEstado(e, estado.estadoDe(e.dataset.estadoDe!));
  };

  aoMudarTela((t) => { atual = t; desenhar(); });
  desenhar();
  return { redesenhar: desenhar, atualizarEstados };
}
