// Abas dos terminais do projeto, como num navegador (padrão tabs do APG, com ativação automática). Todas têm a mesma
// largura, que só depende de quantas são e do tamanho da janela: status e nome nunca tiram uma aba do lugar.
// As abas que continuam nunca são recriadas: status, nome, criar e fechar não tiram o foco nem perdem um clique.
import { indiceDaTecla } from '../a11y.ts';
import { rotuloDaAbaArquivo, type EstadoAba } from '../arquivos/previa-logica.ts';
import { restoDasAbas, rotuloDaAba, temStatus, type Aba } from '../telas/abas-logica.ts';
import { el, icone } from './dom.ts';
import { logoCli } from './logo-cli.ts';
import { botao, ICONES, rotular } from './pecas.ts';

export interface GanchosBarra {
  /** Clique, Enter ou Espaço levam o foco ao terminal; as setas o mostram com o foco na aba. */
  aoMostrar: (id: string, levarFoco: boolean) => void;
  aoFechar: (id: string) => void;
  /** Clique duplo na aba: renomeia o terminal; na aba de arquivo em pré-visualização, a fixa (como no VS Code). */
  aoRenomear: (id: string) => void;
}

/**
 * Aba de um arquivo do projeto (painel Arquivos): fica depois das dos terminais. `estado`: pré-visualização (o nome em
 * itálico, como no VS Code), só leitura (o padrão), editando, ou editado e não salvo (o X vira um ponto, como no Visual Studio).
 */
export interface AbaArquivo { id: string; nome: string; caminho: string; estado?: EstadoAba }
export const ICONE_ARQUIVO = 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6';

export interface BarraAbas {
  el: HTMLElement;
  pintar(abas: Aba[], vista: string | null, arquivos?: readonly AbaArquivo[]): void;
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
  inicio: HTMLElement; nome: HTMLElement; numero: HTMLElement; pausa: HTMLElement | null; pintado: string;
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
    // Aba pausada: a palavra à vista, além do sinal (o leitor de tela ouve o rótulo da aba).
    const pausa = temStatus(a.tipo) ? el('span', 'ab-pausa', 'pausada') : null;
    if (pausa) pausa.hidden = true;
    aba.append(logoCli(a.tipo, 'ab-logo'), ...(status ? [status] : []), inicio, nome, numero, ...(pausa ? [pausa] : []));
    const x = botao('ab-x', '', ICONES.fechar);
    item.append(aba, x);
    return { el: item, aba, x, status, inicio, nome, numero, pausa, pintado: '' };
  };

  const criarArquivo = (a: AbaArquivo): Item => {
    const item = el('div', 'ab-item ab-item-arquivo');
    item.dataset.id = a.id;
    const aba = botao('ab-aba');
    aba.id = idDaAba(a.id);
    aba.setAttribute('role', 'tab');
    aba.setAttribute('aria-controls', idDoCorpo(a.id));
    const logo = icone(ICONE_ARQUIVO);
    logo.classList.add('ab-logo');
    const nome = el('span', 'ab-nome');
    nome.dir = 'auto';
    aba.append(logo, nome);
    const x = botao('ab-x', '', ICONES.fechar);
    const ponto = el('span', 'ab-ponto');
    ponto.setAttribute('aria-hidden', 'true');
    x.append(ponto);
    item.append(aba, x);
    return { el: item, aba, x, status: null, inicio: el('span'), nome, numero: el('span'), pausa: null, pintado: '' };
  };
  const pintarArquivo = (i: Item, a: AbaArquivo): void => {
    const estado = a.estado ?? 'lendo';
    const chave = `${estado}\0${a.caminho}`;
    if (i.pintado === chave) return;
    i.pintado = chave;
    const { rotulo, dica } = rotuloDaAbaArquivo(a.nome, a.caminho, estado);
    i.aba.setAttribute('aria-label', rotulo);
    i.aba.title = dica;
    i.el.classList.toggle('ab-previa', estado === 'previa');
    i.el.classList.toggle('ab-nao-salvo', estado === 'nao-salvo');
    if (estado === 'nao-salvo') {
      i.x.setAttribute('aria-label', `Fechar ${a.nome}, não salvo`);
      i.x.title = 'Não salvo';
    } else rotular(i.x, `Fechar ${a.nome}`);
    i.nome.textContent = a.nome;
  };

  const pintarItem = (i: Item, a: Aba): void => {
    const rotulo = rotuloDaAba(a);
    // Retomando, o rótulo não diz o estado, mas o sinal mostra: o estado entra na chave.
    const chave = JSON.stringify([rotulo, a.texto, a.estado]);
    if (i.pintado === chave) return;
    i.pintado = chave;
    rotular(i.aba, rotulo);
    rotular(i.x, `Fechar ${a.titulo}`);
    if (i.status) i.status.dataset.estado = a.retomada === 'pausada' ? 'pausada' : a.estado ?? 'nenhum';
    if (i.pausa) i.pausa.hidden = a.retomada !== 'pausada';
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
    } else if (TECLAS_ANDAR.includes(e.key)) {
      const ids = [...trilho.querySelectorAll<HTMLElement>('.ab-item')].map((x) => x.dataset.id!); // a ordem à vista
      const i = indiceDaTecla(e.key, ids.indexOf(id), ids.length);
      if (i !== null) { ganchos.aoMostrar(ids[i]!, false); focar(); }
    } else return;
    e.preventDefault();
  });

  return {
    el: caixa,
    pintar(abas, novaVista, arquivos = []) {
      let mudou = novaVista !== vista;
      vista = novaVista;
      const ids = [...abas.map((a) => a.id), ...arquivos.map((a) => a.id)];
      for (const [id, i] of itens) if (!ids.includes(id)) { i.el.remove(); itens.delete(id); mudou = true; }
      // Ordem de criação: uma aba que já existe não muda de posição, então só as novas entram no DOM. As dos arquivos
      // ficam depois das dos terminais.
      let proximo = lista.nextElementSibling;
      const colocar = (i: Item, id: string): void => {
        if (i.el === proximo) proximo = proximo.nextElementSibling; else trilho.insertBefore(i.el, proximo);
        i.aba.setAttribute('aria-selected', String(id === vista));
        i.aba.tabIndex = i.x.tabIndex = id === vista ? 0 : -1;
      };
      for (const a of abas) {
        let i = itens.get(a.id);
        if (!i) { i = criar(a); itens.set(a.id, i); mudou = true; }
        pintarItem(i, a);
        colocar(i, a.id);
      }
      for (const a of arquivos) {
        let i = itens.get(a.id);
        if (!i) { i = criarArquivo(a); itens.set(a.id, i); mudou = true; }
        pintarArquivo(i, a);
        colocar(i, a.id);
      }
      caixa.hidden = ids.length === 0;
      if (!mudou) return;
      lista.setAttribute('aria-owns', ids.map((id) => idDaAba(id)).join(' '));
      trazer();
    },
    focar,
    contem: (id, e) => itens.get(id)?.el.contains(e) ?? false,
    destruir() { observador.disconnect(); },
  };
}
