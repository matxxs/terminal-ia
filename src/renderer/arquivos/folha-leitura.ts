// A folha da aba de arquivo, lendo: as linhas com número e cores (e as mudanças, ou as partes de um conflito), e onde cada uma
// está. Cada linha tem a mesma altura, então a posição de cada uma se calcula; as linhas entram no DOM em blocos, primeiro os
// que estão à vista.
import { el } from '../componentes/dom.ts';
import type { Conflitos } from '../git/conflito-logica.ts';
import { leitorDe, linhaDoArquivo, trechoVizinho, type LinhaVista, type Vista } from './linhas-logica.ts';
import type { Pedaco } from './sintaxe.ts';

const ALTURA = 21; // px de cada linha: igual ao line-height do CSS (.aq-l)
const MARGEM = 10; // px de respiro acima da primeira linha (padding de .aq-linhas)
/** As medidas da folha, para a régua ao lado dela. */
export const GEOMETRIA = { altura: ALTURA, margem: MARGEM } as const;
const BLOCO = 200;
const CLASSE_SX = { '': '', k: 'sx-k', s: 'sx-s', c: 'sx-c', n: 'sx-n', t: 'sx-t' } as const;

/** Onde pôr o cursor ao fixar: a linha e a coluna do arquivo, e a quantos px do alto do texto a linha estava. */
/** A linha e a coluna do arquivo, a linha a `y` px do alto do texto, e a rolagem de lado (`x`) da pré-visualização. */
export interface LugarNoTexto { linha: number; coluna: number; y: number; x: number }

export interface FolhaDeLeitura {
  el: HTMLElement;
  /** O que está desenhado. */
  vista(): Vista;
  /** Troca as linhas, mantendo a que está no alto da tela. `cores`: por linha do arquivo; `cf`: as partes de cada ramo. */
  desenhar(nova: Vista, cores: readonly Pedaco[][], cf: Conflitos | null): void;
  esvaziar(): void;
  /** Os blocos à vista agora, e o resto aos poucos, sem travar a tela. */
  encherAVista(): void;
  /** A linha (em vista().linhas) de um elemento .aq-l. */
  linhaDoElemento(linha: Element): number | null;
  /** O trecho (em vista().inicios) vizinho do visitado, se ele está à vista, ou do alto da tela; null: não há. */
  vizinho(passo: 1 | -1): number | null;
  /** Rola até o trecho `i` e marca a linha dele, que devolve (em vista().linhas). */
  irAo(i: number): number;
  /** A primeira linha inteira à vista (Enter, ou fixar pela árvore ou pela aba): o editor abre no mesmo ponto do texto. */
  lugarDoTopo(): LugarNoTexto | null;
  /** O lugar do clique duplo no texto: a linha e a coluna clicadas, e a linha fica no mesmo ponto da tela. */
  lugarDoClique(ev: MouseEvent): LugarNoTexto | null;
  destruir(): void;
}

/** A coluna (caractere da linha) sob o ponto do clique no texto `c` de uma linha; à direita do fim da linha, o fim. */
function colunaNoPonto(c: Element, x: number, y: number): number {
  let no: Node | null = null;
  let off = 0;
  const p = document.caretPositionFromPoint?.(x, y);
  if (p) { no = p.offsetNode; off = p.offset; } else {
    const r = document.caretRangeFromPoint?.(x, y);
    if (r) { no = r.startContainer; off = r.startOffset; }
  }
  if (!no || !c.contains(no)) return x > c.getBoundingClientRect().left ? (c.textContent ?? '').length : 0;
  const r = document.createRange();
  r.setStart(c, 0);
  r.setEnd(no, off);
  return r.toString().length;
}

/** A folha dentro de `rolagem` (.aq-texto, o elemento que rola). */
export function montarFolha(rolagem: HTMLElement): FolhaDeLeitura {
  let vista: Vista = { linhas: [], inicios: [] };
  let cores: readonly Pedaco[][] = [];
  let cf: Conflitos | null = null;
  let blocos: HTMLElement[] = [];
  let cheios = new Set<number>();
  let marcada: number | null = null; // linha (em vista.linhas) do último trecho visitado
  let timerEncher: ReturnType<typeof setTimeout> | undefined;
  const folha = el('div', 'aq-linhas');
  rolagem.append(folha);

  // ---------- desenho ----------
  function linhaDom(l: LinhaVista): HTMLElement {
    const parte = cf && l.atual !== null ? cf.partes[l.atual] ?? null : null;
    const d = el('div', parte ? `aq-l cj cj-${parte.parte}` : l.tipo ? `aq-l ${l.tipo}` : 'aq-l');
    const n = el('span', 'aq-n', l.atual === null ? '' : String(l.atual + 1));
    n.setAttribute('aria-hidden', 'true');
    d.append(n);
    const leitor = parte ? parte.leitor : leitorDe(l);
    if (leitor) d.append(el('span', 'so-leitor', `${leitor}: `));
    const c = el('span', 'aq-c');
    if (l.atual === null) c.textContent = l.antiga ?? '';
    else {
      for (const [classe, texto] of cores[l.atual] ?? []) {
        if (classe) c.append(el('span', CLASSE_SX[classe], texto)); else c.append(texto);
      }
    }
    d.append(c);
    if (parte?.rotulo) d.append(el('span', 'cj-rotulo', parte.rotulo)); // de quem é a parte que começa aqui
    return d;
  }
  function encherBloco(b: number): void {
    if (cheios.has(b) || !blocos[b]) return;
    cheios.add(b);
    const fim = Math.min(vista.linhas.length, (b + 1) * BLOCO);
    const frag = document.createDocumentFragment();
    for (let i = b * BLOCO; i < fim; i++) frag.append(linhaDom(vista.linhas[i]!));
    blocos[b]!.append(frag);
    if (marcada !== null && Math.floor(marcada / BLOCO) === b) marcar(marcada);
  }
  function encherAVista(): void {
    const primeiro = Math.max(0, Math.floor((rolagem.scrollTop - MARGEM) / ALTURA));
    const ultimo = primeiro + Math.ceil(Math.max(rolagem.clientHeight, 800) / ALTURA);
    for (let b = Math.floor(primeiro / BLOCO); b <= Math.floor(ultimo / BLOCO); b++) encherBloco(b);
    clearTimeout(timerEncher);
    const falta = blocos.findIndex((_x, b) => !cheios.has(b));
    if (falta >= 0) timerEncher = setTimeout(() => { encherBloco(falta); encherAVista(); }, 16);
  }
  function marcar(linha: number): void {
    folha.querySelector('.aq-l.atual')?.classList.remove('atual');
    marcada = linha;
    linhaNoDom(linha)?.classList.add('atual');
  }
  const linhaNoDom = (i: number): Element | undefined => blocos[Math.floor(i / BLOCO)]?.children[i % BLOCO];

  // ---------- onde está cada linha ----------
  /** A linha do arquivo no alto da tela e quantos px dela já subiram: o lugar para voltar depois de reler. */
  function lugarDeLeitura(): { atual: number; resto: number } | null {
    if (vista.linhas.length === 0) return null;
    const y = rolagem.scrollTop - MARGEM;
    let i = Math.max(0, Math.min(vista.linhas.length - 1, Math.floor(y / ALTURA)));
    while (i < vista.linhas.length - 1 && vista.linhas[i]!.atual === null) i++;
    return { atual: vista.linhas[i]!.atual ?? 0, resto: y - i * ALTURA };
  }
  function voltarAo(lugar: { atual: number; resto: number } | null): void {
    if (!lugar) { rolagem.scrollTop = 0; return; }
    let i = vista.linhas.findIndex((l) => l.atual !== null && l.atual >= lugar.atual);
    if (i < 0) i = vista.linhas.length - 1;
    rolagem.scrollTop = MARGEM + Math.max(0, i) * ALTURA + Math.max(0, lugar.resto);
  }
  function aVista(linha: number): boolean {
    const y = MARGEM + linha * ALTURA;
    return y >= rolagem.scrollTop && y + ALTURA <= rolagem.scrollTop + rolagem.clientHeight;
  }
  /** A linha (da vista) `i` no lugar do arquivo; `coluna` só vale se é a própria linha do arquivo. */
  function lugarDaLinha(i: number, coluna: number): LugarNoTexto | null {
    const r = linhaDoArquivo(vista.linhas, i);
    if (!r) return null;
    const k = Math.max(0, Math.min(i, vista.linhas.length - 1));
    return { linha: r.linha, coluna: r.exata ? coluna : 0, y: MARGEM + k * ALTURA - rolagem.scrollTop, x: rolagem.scrollLeft };
  }

  return {
    el: folha,
    vista: () => vista,
    desenhar(nova, coresNovas, cfNovo) {
      const lugar = lugarDeLeitura();
      [vista, cores, cf] = [nova, coresNovas, cfNovo];
      clearTimeout(timerEncher);
      cheios = new Set();
      marcada = null;
      blocos = [];
      for (let i = 0; i < vista.linhas.length; i += BLOCO) {
        const b = el('div', 'aq-bloco');
        b.style.height = `${Math.min(BLOCO, vista.linhas.length - i) * ALTURA}px`;
        blocos.push(b);
      }
      folha.replaceChildren(...blocos);
      voltarAo(lugar);
      encherAVista();
    },
    esvaziar() { folha.replaceChildren(); vista = { linhas: [], inicios: [] }; },
    encherAVista,
    linhaDoElemento(linha) {
      const b = linha.parentElement ? blocos.indexOf(linha.parentElement) : -1;
      if (b < 0) return null;
      return b * BLOCO + Array.prototype.indexOf.call(linha.parentElement!.children, linha);
    },
    vizinho(passo) {
      const ref = marcada !== null && aVista(marcada) ? marcada : Math.floor((rolagem.scrollTop - MARGEM) / ALTURA) - (passo > 0 ? 1 : -1);
      return trechoVizinho(vista.inicios, ref, passo);
    },
    irAo(i) {
      const linha = vista.inicios[i]!;
      rolagem.scrollTop = Math.max(0, MARGEM + linha * ALTURA - rolagem.clientHeight / 3);
      encherAVista();
      marcar(linha);
      return linha;
    },
    lugarDoTopo() {
      if (vista.linhas.length === 0 || rolagem.clientHeight === 0) return null;
      return lugarDaLinha(Math.max(0, Math.ceil((rolagem.scrollTop - MARGEM) / ALTURA)), 0);
    },
    lugarDoClique(ev) {
      if (vista.linhas.length === 0) return null;
      const i = Math.floor((rolagem.scrollTop + ev.clientY - rolagem.getBoundingClientRect().top - MARGEM) / ALTURA);
      const c = linhaNoDom(i)?.querySelector('.aq-c');
      return lugarDaLinha(i, c ? colunaNoPonto(c, ev.clientX, ev.clientY) : 0);
    },
    destruir() { clearTimeout(timerEncher); },
  };
}
