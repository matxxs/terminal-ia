// Elementos de uma resposta do Chat a partir dos blocos de markdown.ts. Só elementos criados aqui e texto puro: nada da
// resposta vira HTML, imagem ou endereço navegável (o link não tem href; quem abre é o main, e só com um clique).
// Com a resposta chegando, o que já está na tela fica: só cresce o último texto e entram os itens novos. Assim a seleção,
// o foco e a rolagem de dentro não se perdem, e uma resposta longa não é refeita a cada pedaço.
import { botaoCopiar } from './copiar.ts';
import { el } from './dom.ts';
import { criarLeitor, textoPlano, type Bloco, type Trecho } from './markdown.ts';

export interface GanchosTexto { aoAbrirLink: (url: string) => void; aoCopiar: () => void }

export interface TextoFormatado {
  el: HTMLElement;
  atualizar(texto: string, aberto: boolean): void;
  plano(): string;
}

/** Um pedaço já na tela. `mudar` devolve false se ele não serve para o novo: quem chama troca por outro. */
interface No<T> { el: Node; mudar(novo: T): boolean }

function reconciliar<T>(pai: Node, nos: No<T>[], novos: readonly T[], montar: (x: T) => No<T>, de = 0): void {
  for (let i = de; i < novos.length; i++) {
    const atual = nos[i];
    if (atual?.mudar(novos[i]!)) continue;
    const novo = montar(novos[i]!);
    if (atual) pai.replaceChild(novo.el, atual.el); else pai.appendChild(novo.el);
    nos[i] = novo;
  }
  for (const sobra of nos.splice(novos.length)) pai.removeChild(sobra.el);
}

function escrever(no: Text, texto: string): void {
  const atual = no.data;
  if (texto === atual) return;
  if (texto.startsWith(atual)) no.appendData(texto.slice(atual.length)); else no.data = texto;
}

const CLASSE_ALINHAMENTO = { esquerda: '', centro: 'md-centro', direita: 'md-direita' } as const;

export function criarTextoFormatado(ganchos: GanchosTexto): TextoFormatado {
  function montarLink(t: Extract<Trecho, { tipo: 'link' }>): No<Trecho> {
    const caixa = el('span');
    const a = el('a', 'md-link');
    a.setAttribute('role', 'link');
    a.tabIndex = 0;
    a.title = t.url; // o endereço inteiro, como será aberto
    const abrir = (): void => ganchos.aoAbrirLink(t.url);
    a.addEventListener('click', (e) => {
      if (e.detail > 1 || !(getSelection()?.isCollapsed ?? true)) return; // clique duplo, ou a pessoa selecionou o texto dele
      abrir();
    });
    a.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); abrir(); } });
    const filhos: No<Trecho>[] = [];
    reconciliar(a, filhos, t.filhos, montarTrecho);
    caixa.append(a);
    if (t.destino !== null) caixa.append(' ', el('span', 'md-destino', t.destino));
    return {
      el: caixa,
      mudar(n) {
        if (n.tipo !== 'link' || n.url !== t.url || n.destino !== t.destino) return false;
        reconciliar(a, filhos, n.filhos, montarTrecho);
        return true;
      },
    };
  }

  function montarTrecho(t: Trecho): No<Trecho> {
    switch (t.tipo) {
      case 'link': return montarLink(t);
      case 'quebra': return { el: el('br'), mudar: (n) => n.tipo === 'quebra' };
      case 'texto': {
        const no = document.createTextNode(t.texto);
        return { el: no, mudar(n) { if (n.tipo !== 'texto') return false; escrever(no, n.texto); return true; } };
      }
      case 'codigo': {
        const no = document.createTextNode(t.texto);
        const c = el('code', 'md-c');
        c.append(no);
        return { el: c, mudar(n) { if (n.tipo !== 'codigo') return false; escrever(no, n.texto); return true; } };
      }
      case 'forte': case 'enfase': {
        const e = el(t.tipo === 'forte' ? 'strong' : 'em');
        const filhos: No<Trecho>[] = [];
        reconciliar(e, filhos, t.filhos, montarTrecho);
        return { el: e, mudar(n) { if (n.tipo !== t.tipo) return false; reconciliar(e, filhos, n.filhos, montarTrecho); return true; } };
      }
    }
  }

  /** Elemento cujo conteúdo é uma linha de texto formatado (parágrafo, título, célula). */
  function linha<E extends HTMLElement>(e: E, trechos: readonly Trecho[]): { el: E; mudar: (ts: readonly Trecho[]) => void } {
    const nos: No<Trecho>[] = [];
    const mudar = (ts: readonly Trecho[]): void => reconciliar(e, nos, ts, montarTrecho);
    e.dir = 'auto';
    mudar(trechos);
    return { el: e, mudar };
  }

  function montarCodigo(b: Extract<Bloco, { tipo: 'codigo' }>): No<Bloco> {
    let { texto } = b;
    const no = document.createTextNode(texto);
    const codigo = el('code');
    codigo.append(no);
    const pre = el('pre');
    pre.append(codigo);
    const copiar = botaoCopiar('código', () => texto, ganchos.aoCopiar);
    copiar.disabled = !b.fechado; // metade de um comando não é para copiar
    const topo = el('div', 'md-codigo-topo');
    topo.append(el('span', 'md-linguagem', b.linguagem || 'código'), copiar);
    const caixa = el('div', 'md-codigo');
    caixa.append(topo, pre);
    return {
      el: caixa,
      mudar(n) {
        if (n.tipo !== 'codigo' || n.linguagem !== b.linguagem) return false;
        texto = n.texto;
        escrever(no, texto);
        copiar.disabled = !n.fechado;
        return true;
      },
    };
  }

  function montarLista(b: Extract<Bloco, { tipo: 'lista' }>): No<Bloco> {
    const e = b.ordenada ? el('ol') : el('ul');
    if (e instanceof HTMLOListElement && b.inicio !== 1) e.start = b.inicio;
    const itens: No<Bloco[]>[] = [];
    const montarItem = (blocos: Bloco[]): No<Bloco[]> => {
      const li = el('li');
      const nos: No<Bloco>[] = [];
      const mudar = (bs: Bloco[]): boolean => { reconciliar(li, nos, bs, montarBloco); return true; };
      mudar(blocos);
      return { el: li, mudar };
    };
    reconciliar(e, itens, b.itens, montarItem);
    return {
      el: e,
      mudar(n) {
        if (n.tipo !== 'lista' || n.ordenada !== b.ordenada || n.inicio !== b.inicio) return false;
        reconciliar(e, itens, n.itens, montarItem);
        return true;
      },
    };
  }

  function montarTabela(b: Extract<Bloco, { tipo: 'tabela' }>): No<Bloco> {
    const montarLinha = (tag: 'th' | 'td') => (celulas: Trecho[][]): No<Trecho[][]> => {
      const tr = el('tr');
      const nos: No<Trecho[]>[] = [];
      const mudar = (cs: Trecho[][]): boolean => {
        reconciliar(tr, nos, cs, (trechos): No<Trecho[]> => {
          const c = linha(el(tag, CLASSE_ALINHAMENTO[b.colunas[nos.length] ?? 'esquerda'] || undefined), trechos);
          if (tag === 'th') c.el.scope = 'col';
          return { el: c.el, mudar: (ts) => { c.mudar(ts); return true; } };
        });
        return true;
      };
      mudar(celulas);
      return { el: tr, mudar };
    };
    const thead = el('thead');
    const tbody = el('tbody');
    const cabeca: No<Trecho[][]>[] = [];
    const corpo: No<Trecho[][]>[] = [];
    const mudar = (t: typeof b): void => {
      reconciliar(thead, cabeca, [t.cabeca], montarLinha('th'));
      reconciliar(tbody, corpo, t.linhas, montarLinha('td'));
    };
    mudar(b);
    const tabela = el('table');
    tabela.append(thead, tbody);
    const caixa = el('div', 'md-tabela');
    caixa.append(tabela);
    return { el: caixa, mudar(n) { if (n.tipo !== 'tabela' || n.colunas.join() !== b.colunas.join()) return false; mudar(n); return true; } };
  }

  function montarBloco(b: Bloco): No<Bloco> {
    switch (b.tipo) {
      case 'codigo': return montarCodigo(b);
      case 'lista': return montarLista(b);
      case 'tabela': return montarTabela(b);
      case 'regra': return { el: el('hr'), mudar: (n) => n.tipo === 'regra' };
      case 'paragrafo': {
        const p = linha(el('p'), b.trechos);
        return { el: p.el, mudar(n) { if (n.tipo !== 'paragrafo') return false; p.mudar(n.trechos); return true; } };
      }
      case 'titulo': {
        // O h1 é o da tela e o h2, o autor da mensagem.
        const h = linha(el((['h3', 'h4', 'h5', 'h6'] as const)[Math.min(b.nivel, 4) - 1]!, `md-t md-t${Math.min(b.nivel, 3)}`), b.trechos);
        return { el: h.el, mudar(n) { if (n.tipo !== 'titulo' || n.nivel !== b.nivel) return false; h.mudar(n.trechos); return true; } };
      }
      case 'citacao': {
        const q = el('blockquote');
        const nos: No<Bloco>[] = [];
        reconciliar(q, nos, b.blocos, montarBloco);
        return { el: q, mudar(n) { if (n.tipo !== 'citacao') return false; reconciliar(q, nos, n.blocos, montarBloco); return true; } };
      }
    }
  }

  const raiz = el('div', 'md');
  const leitor = criarLeitor();
  const nos: No<Bloco>[] = [];
  let blocos: Bloco[] = [];
  let visto: { texto: string; aberto: boolean } | null = null;
  return {
    el: raiz,
    atualizar(texto, aberto) {
      if (visto?.texto === texto && visto.aberto === aberto) return;
      visto = { texto, aberto };
      const r = leitor.ler(texto, aberto);
      blocos = r.blocos;
      reconciliar(raiz, nos, blocos, montarBloco, r.mudouDe);
    },
    plano: () => textoPlano(blocos),
  };
}
