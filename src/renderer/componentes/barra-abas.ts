// Abas dos terminais do projeto, como num navegador (padrão tabs do APG, com ativação automática). Todas têm a mesma
// largura, que só depende de quantas são e do tamanho da janela: status e nome nunca tiram uma aba do lugar.
// As abas que continuam nunca são recriadas: status, nome, criar e fechar não tiram o foco nem perdem um clique.
import { indiceDaTecla } from '../a11y.ts';
import { restoDasAbas, rotuloDaAba, temStatus, type Aba } from '../telas/abas-logica.ts';
import { el } from './dom.ts';
import { logoCli } from './logo-cli.ts';
import { botao, ICONES, rotular } from './pecas.ts';

export interface GanchosBarra {
  /** Clique, Enter ou Espaço levam o foco ao terminal; as setas o mostram com o foco na aba. */
  aoMostrar: (id: string, levarFoco: boolean) => void;
  aoFechar: (id: string) => void;
  aoRenomear: (id: string) => void;
}

export interface BarraAbas {
  el: HTMLElement;
  pintar(abas: Aba[], vista: string | null): void;
  /** Foco na aba do terminal à vista. */
  focar(): void;
  /** O elemento é a aba desse terminal ou o X dela. */
  contem(id: string, e: Element | null): boolean;
  destruir(): void;
}

/** Id da aba e do corpo do terminal: um aponta para o outro (aria-controls e aria-labelledby). */
export const idDaAba = (id: string): string => `ct-${id}-aba`;
export const idDoCorpo = (id: string): string => `ct-${id}-corpo`;

const TECLAS_ANDAR = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];

interface Item {
  el: HTMLElement; aba: HTMLButtonElement; x: HTMLButtonElement; status: HTMLElement | null;
  inicio: HTMLElement; nome: HTMLElement; numero: HTMLElement; pintado: string;
}

export function montarBarra(rotuladaPor: string, ganchos: GanchosBarra): BarraAbas {
  const itens = new Map<string, Item>();
  let vista: string | null = null;
  let clicada: string | null = null; // aba do primeiro clique de um clique duplo; null: ele foi num X

  const caixa = el('div', 'ab');
  const trilho = el('div', 'ab-trilho');
  // Um tablist só pode ter abas, e cada X fica ao lado da sua: a lista adota as abas com aria-owns e deixa os X de fora.
  const lista = el('div');
  lista.setAttribute('role', 'tablist');
  lista.setAttribute('aria-labelledby', rotuladaPor);
  trilho.append(lista);
  caixa.append(trilho);

  const idEm = (alvo: EventTarget | null): string | null =>
    (alvo instanceof Element ? alvo.closest<HTMLElement>('.ab-item')?.dataset.id ?? null : null);
  const noX = (alvo: EventTarget | null): boolean => alvo instanceof Element && alvo.closest('.ab-x') !== null;
  const focar = (): void => { if (vista !== null) itens.get(vista)?.aba.focus(); };

  const marcarResto = (): void => {
    const r = restoDasAbas({ rolagem: trilho.scrollLeft, largura: trilho.clientWidth, total: trilho.scrollWidth });
    caixa.classList.toggle('ab-antes', r.antes);
    caixa.classList.toggle('ab-depois', r.depois);
  };
  const trazer = (): void => {
    if (vista !== null) itens.get(vista)?.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    marcarResto();
  };
  const observador = new ResizeObserver(trazer);
  observador.observe(trilho);

  const criar = (a: Aba): Item => {
    const item = el('div', 'ab-item');
    item.dataset.id = a.id;
    const aba = botao('ab-aba');
    aba.id = idDaAba(a.id);
    aba.setAttribute('role', 'tab');
    aba.setAttribute('aria-controls', idDoCorpo(a.id));
    const status = temStatus(a.tipo) ? el('span', 'ab-status') : null;
    const inicio = el('span', 'ab-inicio');
    const nome = el('span', 'ab-nome');
    nome.dir = 'auto'; // um nome em árabe ou hebraico não embaralha o resto e é cortado no fim dele
    const numero = el('span', 'ab-numero');
    aba.append(logoCli(a.tipo, 'ab-logo'), ...(status ? [status] : []), inicio, nome, numero);
    const x = botao('ab-x', '', ICONES.fechar);
    item.append(aba, x);
    return { el: item, aba, x, status, inicio, nome, numero, pintado: '' };
  };

  const pintarItem = (i: Item, a: Aba): void => {
    const rotulo = rotuloDaAba(a);
    const chave = JSON.stringify([rotulo, a.texto]);
    if (i.pintado === chave) return;
    i.pintado = chave;
    rotular(i.aba, rotulo);
    rotular(i.x, `Fechar ${a.titulo}`);
    if (i.status) i.status.dataset.estado = a.estado ?? 'nenhum';
    i.inicio.textContent = a.texto.inicio;
    i.nome.textContent = a.texto.nome;
    i.numero.textContent = a.texto.numero;
  };

  trilho.addEventListener('scroll', marcarResto, { passive: true });
  // A roda do mouse anda de lado: a barra só tem essa direção (o touchpad já manda deltaX).
  trilho.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.deltaX !== 0 || trilho.scrollWidth <= trilho.clientWidth) return;
    e.preventDefault();
    trilho.scrollLeft += e.deltaY;
  }, { passive: false });

  // Fechar com o mouse não tira o foco do terminal em que se digita (nem começa a rolagem do botão do meio).
  trilho.addEventListener('mousedown', (e) => { if (e.button === 1 || noX(e.target)) e.preventDefault(); });
  // Ao fechar, o X da aba vizinha cai debaixo do mouse, e ao mostrar uma aba a barra pode rolar: o segundo clique de um
  // clique duplo nunca vale para outro terminal. Pelo teclado, detail é 0.
  trilho.addEventListener('click', (e) => {
    const id = idEm(e.target);
    if (id === null) return;
    const x = noX(e.target);
    if (e.detail > 1) {
      if (!x && vista !== null) ganchos.aoMostrar(vista, true); // o clique pôs o foco na aba: volta ao terminal
      return;
    }
    clicada = x ? null : id;
    if (x) ganchos.aoFechar(id); else ganchos.aoMostrar(id, true);
  });
  trilho.addEventListener('dblclick', () => { if (clicada !== null) ganchos.aoRenomear(clicada); });
  trilho.addEventListener('auxclick', (e) => {
    const id = idEm(e.target);
    if (id !== null && e.button === 1 && e.detail < 2) ganchos.aoFechar(id);
  });
  trilho.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (e.repeat && e.key === 'Enter') { e.preventDefault(); return; } // segurado: iria para o terminal que recebe o foco
    const id = idEm(e.target);
    if (id === null || noX(e.target)) return;
    if (e.key === 'Delete') {
      if (!e.repeat) ganchos.aoFechar(id);
    } else if (e.key === 'F2') {
      ganchos.aoRenomear(id);
    } else if (TECLAS_ANDAR.includes(e.key)) {
      const ids = [...trilho.querySelectorAll<HTMLElement>('.ab-item')].map((x) => x.dataset.id!); // a ordem à vista
      const i = indiceDaTecla(e.key, ids.indexOf(id), ids.length);
      if (i !== null) { ganchos.aoMostrar(ids[i]!, false); focar(); }
    } else return;
    e.preventDefault();
  });

  return {
    el: caixa,
    pintar(abas, novaVista) {
      let mudou = novaVista !== vista;
      vista = novaVista;
      for (const [id, i] of itens) if (!abas.some((a) => a.id === id)) { i.el.remove(); itens.delete(id); mudou = true; }
      // Ordem de criação: uma aba que já existe não muda de posição, então só as novas entram no DOM.
      let proximo = lista.nextElementSibling;
      for (const a of abas) {
        let i = itens.get(a.id);
        if (!i) { i = criar(a); itens.set(a.id, i); mudou = true; }
        if (i.el === proximo) proximo = proximo.nextElementSibling; else trilho.insertBefore(i.el, proximo);
        pintarItem(i, a);
        i.aba.setAttribute('aria-selected', String(a.id === vista));
        i.aba.tabIndex = i.x.tabIndex = a.id === vista ? 0 : -1;
      }
      caixa.hidden = abas.length === 0;
      if (!mudou) return;
      lista.setAttribute('aria-owns', abas.map((a) => idDaAba(a.id)).join(' '));
      trazer();
    },
    focar,
    contem: (id, e) => itens.get(id)?.el.contains(e) ?? false,
    destruir() { observador.disconnect(); },
  };
}
