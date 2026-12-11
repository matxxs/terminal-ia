// O grupo "PASTAS" do menu lateral: o título que abre e fecha a lista, o "+" e o "⋯" ao lado dele, e o menu que abre com o
// botão direito (ou Shift+F10 e a tecla de menu) numa pasta. O resto do menu é de lateral.ts.
import type { Projeto } from '../../main/db.ts';
import { comTecla } from '../../shared/atalhos.ts';
import { indiceDaTecla } from '../a11y.ts';
import { atalhos } from '../atalhos-registro.ts';
import { el, icone } from './dom.ts';

export interface GrupoPastas {
  projetos: Projeto[];
  /** O grupo aberto mostra as pastas; fechado, só o título. */
  pastasAbertas: boolean;
  aoAlternarPastas: () => void;
  aoEscolherPasta: () => void;
  aoOrganizarPastas: () => void;
  aoRemoverPasta: (id: number) => void;
}

const ICONES = { seta: 'M9.5 6l6 6-6 6', mais: 'M12 5v14M5 12h14', opcoes: 'M5 12h.01M12 12h.01M19 12h.01' };

function botaoIcone(d: string, rotulo: string, foco: string, dica = rotulo): HTMLButtonElement {
  const b = el('button', 'btn-icone');
  b.type = 'button';
  b.dataset.foco = foco;
  b.setAttribute('aria-label', rotulo);
  b.title = dica;
  b.append(icone(d));
  return b;
}

/** O título, com a seta que diz se o grupo está aberto. `organizando`: a tela "Organizar pastas" é a aberta. */
export function cabecaPastas(g: GrupoPastas, organizando: boolean): HTMLElement {
  const cabeca = el('div', 'nav-grupo');
  const titulo = el('button', 'nav-grupo-titulo');
  titulo.type = 'button';
  titulo.dataset.foco = 'pastas-grupo';
  titulo.setAttribute('aria-expanded', String(g.pastasAbertas));
  titulo.append(icone(ICONES.seta), el('span', 'nav-secao-texto', 'PASTAS'));
  titulo.addEventListener('click', g.aoAlternarPastas);
  const mais = botaoIcone(ICONES.mais, 'Abrir pasta…', 'pastas-abrir', comTecla('Abrir pasta…', atalhos.mapa()['app.abrirPasta']));
  mais.addEventListener('click', g.aoEscolherPasta);
  const organizar = botaoIcone(ICONES.opcoes, 'Organizar pastas', 'pastas-organizar');
  organizar.classList.add('nav-grupo-opcoes');
  if (organizando) organizar.setAttribute('aria-current', 'page');
  organizar.addEventListener('click', g.aoOrganizarPastas);
  cabeca.append(titulo, mais, organizar);
  return cabeca;
}

export interface MenuDaPasta {
  /** Cada vez que o menu lateral é desenhado: o botão direito e Shift+F10 nas pastas dele. */
  ligar(nav: HTMLElement): void;
  /** Antes de redesenhar: a pasta em que ele estava preso vai sumir. */
  fechar(): void;
}

/** Fica no body, aberto logo abaixo da pasta, como os menus "+" e "⋯" da tela de terminais. */
export function montarMenuDaPasta(g: GrupoPastas): MenuDaPasta {
  const menu = el('div', 'menu menu-contexto');
  menu.id = 'menu-pasta';
  menu.popover = 'auto';
  const caminho = el('p', 'menu-texto');
  caminho.id = 'menu-pasta-caminho';
  const lista = el('div', 'menu-itens');
  lista.setAttribute('role', 'menu');
  lista.setAttribute('aria-describedby', caminho.id);
  const item = (texto: string): HTMLButtonElement => {
    const b = el('button', 'menu-item', texto);
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.tabIndex = -1;
    return b;
  };
  const remover = item('Remover do app…');
  const organizar = item('Organizar pastas…');
  remover.autofocus = true; // o popover leva o foco a ele ao aparecer
  lista.append(remover, organizar);
  menu.append(caminho, lista);
  document.body.append(menu);
  let alvo: number | null = null;

  const aberto = (): boolean => menu.matches(':popover-open');
  // Fechar devolve o foco à pasta (ela o recebeu ao abrir): a pergunta de remover volta para ela no Cancelar.
  remover.addEventListener('click', () => { const id = alvo; menu.hidePopover(); if (id !== null) g.aoRemoverPasta(id); });
  organizar.addEventListener('click', () => { menu.hidePopover(); g.aoOrganizarPastas(); });
  lista.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { menu.hidePopover(); return; } // o foco volta à pasta, e o Tab segue dali
    const itens = [remover, organizar];
    const i = indiceDaTecla(e.key, itens.findIndex((x) => x === document.activeElement), itens.length);
    if (i === null) return;
    e.preventDefault();
    itens[i]!.focus();
  });
  // O foco foi para outro lugar (F6, um clique que não fecha o popover): o menu não fica aberto para trás.
  menu.addEventListener('focusout', (e) => {
    if (e.relatedTarget instanceof Node && !menu.contains(e.relatedTarget) && aberto()) menu.hidePopover();
  });

  function abrir(pasta: HTMLElement, id: number): void {
    const p = g.projetos.find((x) => x.id === id);
    if (!p) return;
    if (aberto()) menu.hidePopover();
    alvo = id;
    lista.setAttribute('aria-label', `Pasta ${p.nome}`);
    caminho.textContent = p.caminho;
    pasta.focus();
    menu.showPopover({ source: pasta });
  }
  const daPasta = (e: Event): [HTMLElement, number] | null => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.nav-projeto') : null;
    const id = Number(b?.dataset.foco?.slice('projeto-'.length));
    return b && Number.isInteger(id) ? [b, id] : null;
  };

  return {
    ligar(nav) {
      nav.addEventListener('contextmenu', (e) => {
        const p = daPasta(e);
        if (!p) return;
        e.preventDefault();
        abrir(...p);
      });
      nav.addEventListener('keydown', (e) => {
        if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey && !e.ctrlKey && !e.altKey)) return;
        const p = daPasta(e);
        if (!p) return;
        e.preventDefault();
        abrir(...p);
      });
    },
    fechar() { if (aberto()) menu.hidePopover(); },
  };
}
