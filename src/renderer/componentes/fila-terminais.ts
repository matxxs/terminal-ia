// Fila de terminais do painel: abre dentro do cabeçalho, à direita do título, no lugar do nome do terminal à
// vista (padrão tabs do APG, com ativação manual). O que não cabe rola para os lados, sem mexer na altura.
// Os itens que continuam nunca são recriados: status, nome, criar e fechar não tiram o foco do lugar.
import { indiceDaTecla } from '../a11y.ts';
import {
  focoNaFila, restoDaFila, rolagemDaFila, rotuloNaFila, type ModeloPainel, type TerminalNoPainel,
} from '../telas/paineis-logica.ts';
import { montarNome, pintarNumero, span, type NomeNoPainel } from './pecas-painel.ts';

export interface GanchosFila {
  aoEscolher: (id: string) => void;
  aoRenomear: () => void;
  /** Esc na fila. */
  aoPedirFechar: () => void;
}

export interface FilaTerminais {
  el: HTMLElement;
  pintar(m: ModeloPainel, aberta: boolean): void;
  /** O painel mudou de lugar no DOM, o que zera a rolagem: refaz na próxima pintura. */
  refazerRolagem(): void;
  destruir(): void;
}

const TECLAS_ANDAR = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];

/** Id do item na fila e do corpo do terminal: um aponta para o outro (aria-controls e aria-labelledby). */
export const idDaAba = (id: string): string => `ct-${id}-aba`;
export const idDoCorpo = (id: string): string => `ct-${id}-corpo`;

interface Aba { el: HTMLButtonElement; ponto: HTMLElement; nome: NomeNoPainel; marca: HTMLElement; pintada: string }

export function montarFila(id: string, rotuladaPor: string, ganchos: GanchosFila): FilaTerminais {
  const abas = new Map<string, Aba>();
  let vista = '';
  let aberta = false;
  // Rolada à mão para olhar outros terminais: status e largura não a puxam de volta; escolher, criar, fechar,
  // o foco do teclado e reabrir, sim.
  let solta = false;

  const el = document.createElement('div');
  el.className = 'ct-fila';
  el.hidden = true;
  const trilho = document.createElement('div');
  trilho.className = 'ct-trilho';
  trilho.id = id;
  trilho.setAttribute('role', 'tablist');
  trilho.setAttribute('aria-labelledby', rotuladaPor);
  el.append(trilho);

  const ordem = (): HTMLElement[] => [...trilho.children] as HTMLElement[];
  const focada = (): string | undefined => {
    const a = document.activeElement;
    return a instanceof HTMLElement && trilho.contains(a) ? a.dataset.aba : undefined;
  };

  const marcarResto = (): void => {
    const r = restoDaFila({ rolagem: trilho.scrollLeft, largura: trilho.clientWidth, total: trilho.scrollWidth });
    el.classList.toggle('ct-fila-antes', r.antes);
    el.classList.toggle('ct-fila-depois', r.depois);
  };
  /** Mostra inteiro o item com o foco ou, sem foco na fila, o do terminal à vista. */
  const trazer = (): void => {
    solta = false;
    const alvo = abas.get(focada() ?? vista)?.el;
    if (alvo) {
      trilho.scrollLeft = rolagemDaFila(
        { rolagem: trilho.scrollLeft, largura: trilho.clientWidth },
        { inicio: alvo.offsetLeft, fim: alvo.offsetLeft + alvo.offsetWidth },
      );
    }
    marcarResto();
  };
  /**
   * Item que não sai do lugar na tela quando outro muda de largura (nome novo, "!"): o focado ou o da vista; com
   * a fila rolada à mão, o primeiro que aparece inteiro.
   */
  const ancora = (): HTMLElement | undefined =>
    (solta ? ordem().find((a) => a.offsetLeft >= trilho.scrollLeft) : abas.get(focada() ?? vista)?.el);
  const acompanhar = (): void => { if (solta) marcarResto(); else trazer(); };
  // A largura muda com o painel e com o texto do status. Sem largura, o painel está escondido e a rolagem se perde.
  const observador = new ResizeObserver(() => {
    if (trilho.clientWidth === 0) solta = false; else acompanhar();
  });
  observador.observe(trilho);

  const criarAba = (t: TerminalNoPainel): Aba => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ct-aba';
    b.id = idDaAba(t.id);
    b.dataset.aba = t.id;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', idDoCorpo(t.id));
    const ponto = span('ct-ponto');
    const numero = span('ct-num');
    pintarNumero(numero, t.numero);
    const nome = montarNome('ct-aba-nome', numero);
    const marca = span('ct-marca', '!');
    b.append(ponto, marca, nome.el);
    return { el: b, ponto, nome, marca, pintada: '' };
  };

  const pintarAba = (a: Aba, t: TerminalNoPainel, rotulo: string): void => {
    a.pintada = rotulo;
    a.el.setAttribute('aria-label', rotulo);
    a.el.title = rotulo;
    a.ponto.className = `ct-ponto ct-estado-${t.estado ?? 'nenhum'}`;
    a.ponto.hidden = t.estado === 'pergunta'; // o "!" toma o lugar do ponto: o item não muda de largura
    a.marca.hidden = !a.ponto.hidden;
    a.nome.pintar(t.nome);
  };

  trilho.addEventListener('scroll', marcarResto, { passive: true });
  // Só o foco do teclado rola: no meio de um clique, o item sairia de baixo do mouse e o clique se perderia.
  trilho.addEventListener('focusin', (e) => { if (e.target instanceof Element && e.target.matches(':focus-visible')) trazer(); });
  // A roda do mouse anda de lado: a fila só tem essa direção.
  trilho.addEventListener('wheel', (e) => {
    if (e.ctrlKey || trilho.scrollWidth <= trilho.clientWidth) return;
    solta = true;
    if (e.deltaX !== 0) return; // touchpad: já anda de lado
    e.preventDefault();
    trilho.scrollLeft += e.deltaY;
  }, { passive: false });
  trilho.addEventListener('touchmove', () => { solta = true; }, { passive: true });
  // O primeiro clique põe o terminal à vista; o duplo o renomeia, como no nome com a fila fechada. O segundo
  // clique não escolhe: a fila pode ter rolado e haver outro item debaixo do mouse.
  trilho.addEventListener('click', (e) => {
    const aba = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-aba]') : null;
    if (!aba || e.detail > 1) return;
    ganchos.aoEscolher(aba.dataset.aba!);
    trazer();
  });
  trilho.addEventListener('dblclick', (e) => {
    if (e.target instanceof Element && e.target.closest('[data-aba]')) ganchos.aoRenomear();
  });
  trilho.addEventListener('keydown', (e) => {
    // Esc fecha só a fila: não chega à tela, que restauraria o painel maximizado.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ganchos.aoPedirFechar(); return; }
    if (!TECLAS_ANDAR.includes(e.key)) return;
    e.preventDefault();
    const itens = ordem();
    const i = indiceDaTecla(e.key, itens.findIndex((x) => x === document.activeElement), itens.length);
    if (i !== null) itens[i]!.focus({ preventScroll: true }); // quem rola é trazer()
  });

  return {
    el,
    pintar(m, abrir) {
      const ids = m.itens.map((i) => i.id);
      const comFoco = focada();
      if (comFoco !== undefined && !ids.includes(comFoco)) {
        const destino = focoNaFila(ordem().map((e) => e.dataset.aba!), ids, comFoco);
        if (destino !== null) abas.get(destino)!.el.focus({ preventScroll: true });
      }
      const abrindo = abrir && !aberta;
      if (abrindo || vista !== m.vista.id) solta = false;
      const parado = abrir && aberta ? ancora() : undefined;
      const lugar = parado?.getBoundingClientRect().left ?? 0;
      for (const [k, a] of abas) if (!ids.includes(k)) { a.el.remove(); abas.delete(k); solta = false; }
      // Ordem de criação: quem já está na fila não muda de posição, então só os novos entram no DOM.
      let proximo = trilho.firstElementChild;
      for (const t of m.itens) {
        let a = abas.get(t.id);
        if (!a) { a = criarAba(t); abas.set(t.id, a); solta = false; }
        if (a.el === proximo) proximo = proximo.nextElementSibling; else trilho.insertBefore(a.el, proximo);
        const rotulo = rotuloNaFila(t);
        if (a.pintada !== rotulo) pintarAba(a, t, rotulo);
        a.el.setAttribute('aria-selected', String(t === m.vista));
        a.el.tabIndex = t === m.vista ? 0 : -1;
      }
      const primeira = vista === '';
      vista = m.vista.id;
      aberta = abrir;
      el.hidden = !abrir;
      if (!abrir) return;
      if (parado?.isConnected) trilho.scrollLeft += parado.getBoundingClientRect().left - lugar;
      acompanhar();
      if (abrindo && !primeira && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        trilho.animate([{ opacity: 0, transform: 'translateX(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 140, easing: 'ease-out' });
      }
    },
    refazerRolagem() { solta = false; },
    destruir() { observador.disconnect(); },
  };
}
