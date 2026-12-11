import type { Projeto } from '../../main/db.ts';
import { comTecla, type IdAcao } from '../../shared/atalhos.ts';
import { iniciais } from '../../shared/nome.ts';
import { atalhos } from '../atalhos-registro.ts';
import { irPara, aoMudarTela, type Tela } from '../roteador.ts';
import {
  corDoProjeto, iniciaisProjeto, rotuloAlternarLateral, rotuloItemLateral, rotuloPerfil, rotuloProjetoLateral, textoDoLado, textoTerminais,
} from './lateral-estado.ts';
import { cabecaPastas, montarMenuDaPasta, type GrupoPastas } from './lateral-pastas.ts';
import { medidorNaLinha } from './medidor.ts';

export interface EstadoLateral extends GrupoPastas {
  nome: string;
  projetos: Projeto[];
  contagem: Record<number, number>;
  /** Com dois projetos lado a lado, o do lado em uso. */
  projetoAtivo: number | null;
  /** Os que aparecem na tela de terminais, da esquerda para a direita. */
  projetosNaTela: readonly number[];
  aoEscolherPasta: () => void;
  aoEscolherProjeto: (id: number) => void;
  /** Recolhida: só ícones (nome acessível em aria-label e dica em title). */
  recolhida: boolean;
  aoAlternarLateral: () => void;
}

interface Item { tela: Tela; rotulo: string; breve?: boolean; /** O atalho que faz o mesmo. */ acao?: IdAcao }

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
  marca: 'M5 6.3l6 5.6-6 5.6M12.2 17.4h6.2',
  inicio: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  chat: 'M5 4.5h14a1.5 1.5 0 011.5 1.5v9.5A1.5 1.5 0 0119 17h-7.5L7 20.8V17H5a1.5 1.5 0 01-1.5-1.5V6A1.5 1.5 0 015 4.5z',
  pasta: 'M3 5.5h5.6l2.2 2H21v11.3H3z',
  mais: 'M12 5v14M5 12h14',
  terminais: 'M3 5h18v14H3zM7 9.5l2.8 2.5L7 14.5M11.5 15h4',
  orquestrar: 'M10 3h4v4h-4zM4 16.5h4v4H4zM16 16.5h4v4h-4zM12 7v3.5M6 16l6-5.5 6 5.5',
  memoria: 'M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM9 9h6M9 13h4',
  permissoes: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.6 12l2.4 2.4 4.4-4.6',
  clis: 'M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
  uso: 'M3.5 20h17M6.5 20v-8.5M12 20V5.5M17.5 20v-7',
  aparencia: 'M12 3a9 9 0 100 18c1.6 0 2.3-1 2-2.3-.5-1.9.4-3.2 2.3-3.2H18a3 3 0 003-3C21 7 17 3 12 3zM7.8 13h.01M9.9 8.4h.01M14.4 8.4h.01',
  atalhos: 'M4 6h16a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V7a1 1 0 011-1zM7 10h.01M10.3 10h.01M13.7 10h.01M17 10h.01M7 14h.01M10.3 14h3.4M17 14h.01',
  breve: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 7.8v4.6l3 1.8',
  configuracoes: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.9 2.9l-.1-.1a1.7 1.7 0 00-2.8 1.2V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-2.9-1.2l-.1.1a2 2 0 11-2.8-2.9l.1-.1A1.7 1.7 0 003 14H3a2 2 0 110-4h.1a1.7 1.7 0 001.2-2.9l-.1-.1a2 2 0 112.9-2.8l.1.1a1.7 1.7 0 002.8-1.2V3a2 2 0 114 0v.1a1.7 1.7 0 002.8 1.2l.1-.1a2 2 0 112.9 2.8l-.1.1a1.7 1.7 0 001.2 2.9h.1a2 2 0 110 4H21a1.7 1.7 0 00-1.6 1z',
  recolherLateral: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM9 4v16M16 10l-2 2 2 2',
  expandirLateral: 'M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM9 4v16M13 10l2 2-2 2',
};

/** Só ícone à vista: o texto inteiro vira o nome acessível e a dica do mouse, que traz também a tecla do atalho. */
function rotularSoIcone(b: HTMLElement, texto: string, acao?: IdAcao): void {
  b.setAttribute('aria-label', texto);
  b.title = acao ? comTecla(texto, atalhos.mapa()[acao]) : texto;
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
    e.append(icone(ICONES.breve));
    b.append(e);
    // O relógio diz "Em breve" na dica (do mouse e do foco) e no nome acessível.
    b.title = 'Em breve';
    b.setAttribute('aria-label', rotuloItemLateral(i.rotulo, true));
  } else {
    b.addEventListener('click', () => irPara(i.tela));
    if (atual === i.tela) b.setAttribute('aria-current', 'page');
  }
  if (recolhida) rotularSoIcone(b, rotuloItemLateral(i.rotulo, !!i.breve), i.acao);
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

// Largura animada só sem "reduzir movimento"; durante a animação os textos somem (nada pela metade).
let timerAnimacao: ReturnType<typeof setTimeout> | null = null;
function animarLargura(app: HTMLElement): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  app.classList.add('lateral-animando');
  if (timerAnimacao) clearTimeout(timerAnimacao);
  timerAnimacao = setTimeout(() => { timerAnimacao = null; app.classList.remove('lateral-animando'); }, 200);
}

export function montarLateral(estado: EstadoLateral): () => void {
  const raiz = document.getElementById('lateral')!;
  let atual: Tela | null = null;

  // Itens com dica (todos, na barra recolhida; na aberta, os "em breve", o perfil e o botão de recolher): o texto do
  // title também aparece com o foco do teclado, ao lado da barra. É só visual (aria-hidden): o nome acessível já está no aria-label do item.
  const dica = document.createElement('div');
  dica.className = 'lateral-dica';
  dica.setAttribute('aria-hidden', 'true');
  dica.hidden = true;
  document.body.append(dica);
  const esconderDica = (): void => { dica.hidden = true; };
  raiz.addEventListener('focusin', (e) => {
    const alvo = e.target;
    if (!(alvo instanceof HTMLElement) || !alvo.title || !alvo.matches(':focus-visible')) {
      esconderDica();
      return;
    }
    const r = alvo.getBoundingClientRect();
    dica.textContent = alvo.title;
    dica.style.top = `${Math.round(r.top + r.height / 2)}px`;
    // No título de PASTAS os botões ficam lado a lado: a dica vai para a borda da barra, sem cobrir o vizinho.
    const fim = alvo.closest('.nav-grupo') ? raiz.getBoundingClientRect().right : r.right;
    dica.style.left = `${Math.round(fim + 8)}px`;
    dica.hidden = false;
  });
  raiz.addEventListener('focusout', esconderDica);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') esconderDica(); });
  const menuDaPasta = montarMenuDaPasta(estado);

  const desenhar = (): void => {
    menuDaPasta.fechar(); // antes de ver onde está o foco: fechar o devolve à pasta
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
    logo.append(icone(ICONES.marca));
    const nome = document.createElement('span');
    nome.className = 'marca-nome';
    nome.textContent = 'Terminal IA';
    const alternar = document.createElement('button');
    alternar.type = 'button';
    alternar.className = 'btn-icone lateral-alternar';
    alternar.dataset.foco = 'lateral-alternar';
    alternar.setAttribute('aria-expanded', String(!recolhida));
    alternar.setAttribute('aria-controls', 'lateral');
    rotularSoIcone(alternar, rotuloAlternarLateral(recolhida), 'app.lateral');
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
    nav.append(criarItem({ tela: 'chat', rotulo: 'Chat' }, atual, recolhida));

    // Recolhida, o grupo não tem como abrir e fechar: as pastas aparecem sempre, e o "+" vem depois delas.
    nav.append(recolhida ? secao('PASTAS') : cabecaPastas(estado, atual === 'pastas'));
    for (const p of recolhida || estado.pastasAbertas ? estado.projetos : []) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nav-item nav-projeto';
      b.dataset.foco = `projeto-${p.id}`;
      b.dataset.cor = corDoProjeto(p.id);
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
      const c = document.createElement('span');
      c.className = 'contador';
      const num = document.createElement('span');
      num.setAttribute('aria-hidden', 'true');
      num.textContent = String(n);
      const leitor = document.createElement('span');
      leitor.className = 'so-leitor';
      leitor.textContent = textoTerminais(n);
      c.append(num, leitor);
      b.append(t, c);
      const lado = textoDoLado(estado.projetosNaTela, p.id, estado.projetoAtivo);
      if (lado) {
        b.classList.add('nav-na-tela');
        const l = document.createElement('span');
        l.className = 'so-leitor';
        l.textContent = `, ${lado}`;
        b.append(l);
      }
      if (recolhida) rotularSoIcone(b, rotuloProjetoLateral(p.nome, n, lado));
      else {
        // Nome comprido termina em "…": inteiro na dica só quando está cortado, conferido quando a dica vai aparecer (o nome
        // acessível já o tem inteiro). Com a faixa de consumo, a dica é o detalhe dela, que começa pelo nome.
        const nomeCortado = (): void => {
          if (b.dataset.consumo !== undefined) return;
          if (t.scrollWidth > t.clientWidth) b.title = p.nome; else b.removeAttribute('title');
        };
        b.addEventListener('pointerenter', nomeCortado);
        b.addEventListener('focusin', nomeCortado);
      }
      if (p.id === estado.projetoAtivo) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => estado.aoEscolherProjeto(p.id));
      medidorNaLinha(b, p.id, n);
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
    if (recolhida) rotularSoIcone(abrir, 'Abrir pasta…', 'app.abrirPasta');
    abrir.addEventListener('click', estado.aoEscolherPasta);
    if (recolhida) nav.append(abrir);
    menuDaPasta.ligar(nav);

    const ativo = estado.projetos.find((p) => p.id === estado.projetoAtivo);
    nav.append(ativo ? secao('EM ', ativo.nome) : secao('NO PROJETO'));
    nav.append(criarItem({ tela: 'terminais', rotulo: 'Terminais' }, atual, recolhida));
    nav.append(criarItem({ tela: 'orquestrar', rotulo: 'Orquestrar', breve: true }, atual, recolhida));
    nav.append(criarItem({ tela: 'memoria', rotulo: 'Memória e conhecimento', breve: true }, atual, recolhida));
    nav.append(criarItem({ tela: 'permissoes', rotulo: 'Permissões', breve: true }, atual, recolhida));

    nav.append(secao('MINHA CONTA'));
    nav.append(criarItem({ tela: 'clis', rotulo: 'CLIs e modelos', breve: true }, atual, recolhida));
    nav.append(criarItem({ tela: 'uso', rotulo: 'Uso e custos', breve: true }, atual, recolhida));
    nav.append(criarItem({ tela: 'aparencia', rotulo: 'Aparência e temas' }, atual, recolhida));
    nav.append(criarItem({ tela: 'atalhos', rotulo: 'Atalhos' }, atual, recolhida));
    nav.append(criarItem({ tela: 'configuracoes', rotulo: 'Configurações', acao: 'app.configuracoes' }, atual, recolhida));
    filhos.push(nav);

    const rodape = document.createElement('button');
    rodape.type = 'button';
    rodape.className = 'rodape-lateral';
    rodape.dataset.foco = 'perfil';
    rodape.addEventListener('click', () => irPara('configuracoes'));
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
    rotularSoIcone(rodape, rotuloPerfil(estado.nome));
    filhos.push(rodape);

    raiz.replaceChildren(...filhos);
    if (rolagem > 0) nav.scrollTop = rolagem; // a lista não volta ao topo a cada terminal criado ou fechado
    if (focoAntes) raiz.querySelector<HTMLElement>(`[data-foco="${CSS.escape(focoAntes)}"]`)?.focus();
  };

  aoMudarTela((t) => {
    atual = t;
    desenhar();
    // Aberta pelo perfil, o item dela pode estar fora da parte visível da lista. Nas outras telas a lista não se mexe.
    if (t === 'configuracoes') raiz.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  });
  desenhar();
  return desenhar;
}
