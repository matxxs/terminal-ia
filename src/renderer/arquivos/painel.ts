// Painel Arquivos, à direita da área dos terminais: a árvore da pasta do projeto (pastas primeiro, carregadas ao abrir),
// o filtro por nome e as marcas do git. Árvore no padrão treeview do APG: uma linha com o foco por vez (tabindex
// móvel), setas, Home, End, Enter e espaço.
import type { ListaPasta, MarcaGit, MudancaArquivos } from '../../shared/arquivos.ts';
import { el, icone } from '../componentes/dom.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { acaoDaTecla, fecharPasta, indiceDoCaminho, linhasVisiveis, pastaDe, type LinhaArvore } from './arvore-logica.ts';

const ICONE_LUPA = 'M11 5a6 6 0 1 1 0 12a6 6 0 0 1 0-12zM20 20l-4.5-4.5';
const ICONE_ABERTA = 'M6 9l6 6 6-6';
const ICONE_FECHADA = 'M9 6l6 6-6 6';
const ESPERA_FILTRO_MS = 200;
const NOME_MARCA: Readonly<Record<MarcaGit, string>> = { M: 'alterado', A: 'novo' };

export interface OpcoesPainel {
  projetoId: number;
  prefixo: string;
  /** Pastas abertas: o mesmo conjunto volta quando a tela é montada de novo. */
  abertas: Set<string>;
  /** Abrir o arquivo numa aba; `teclado`: pelo Enter, e o foco vai para o texto. */
  aoAbrirArquivo(caminho: string, teclado: boolean): void;
  /** O X do painel; `teclado`: o foco estava nele. */
  aoFechar(teclado: boolean): void;
}

export interface PainelArquivos {
  el: HTMLElement;
  abrir(): void;
  fechar(): void;
  aberto(): boolean;
  /** Foco na linha atual da árvore (ou no filtro, com a árvore vazia). */
  focar(): void;
  /** O arquivo à vista numa aba: a linha dele fica destacada. */
  marcarAtual(caminho: string | null): void;
  aoMudar(m: MudancaArquivos): void;
  destruir(): void;
}

interface Linha extends LinhaArvore { sub?: string }

export function montarPainel(o: OpcoesPainel): PainelArquivos {
  const api = window.api;
  const listas = new Map<string, ListaPasta>();
  let aberto = false;
  let atual: string | null = null; // arquivo à vista numa aba
  let focado: string | null = null; // linha com tabindex 0
  let linhas: Linha[] = [];
  let erroRaiz: string | null = null;
  let filtro = '';
  let resultado: { itens: Linha[]; incompleto: boolean } | null = null;
  let timerFiltro: ReturnType<typeof setTimeout> | undefined;
  let pedidoFiltro = 0;
  let vivo = true;

  const painel = el('aside', 'aq-painel');
  painel.hidden = true;
  const idTitulo = `${o.prefixo}-arq-titulo`;
  painel.setAttribute('aria-labelledby', idTitulo);
  const cab = el('div', 'aq-painel-cab');
  const h2 = el('h2', '', 'Arquivos');
  h2.id = idTitulo;
  const btnFechar = botao('btn-icone', '', ICONES.fechar);
  rotular(btnFechar, 'Fechar o painel Arquivos');
  cab.append(h2, btnFechar);

  const campo = el('label', 'aq-filtro');
  const entrada = el('input');
  entrada.type = 'text';
  entrada.placeholder = 'Filtrar arquivos…';
  entrada.setAttribute('aria-label', 'Filtrar arquivos');
  entrada.spellcheck = false;
  entrada.autocomplete = 'off';
  campo.append(icone(ICONE_LUPA), entrada);

  const rolagem = el('div', 'aq-arvore-rolagem');
  const arvore = el('div', 'aq-arvore');
  arvore.setAttribute('role', 'tree');
  arvore.setAttribute('aria-labelledby', idTitulo);
  const nota = el('p', 'aq-painel-nota');
  nota.setAttribute('role', 'status');
  const escondidas = el('p', 'aq-escondidas');
  rolagem.append(arvore, nota, escondidas);

  const legenda = el('div', 'aq-legenda');
  const chaves = el('p', 'aq-legenda-marcas');
  for (const m of ['M', 'A'] as const) {
    const s = el('span');
    s.append(el('b', `aq-marca-${m}`, m), ` ${NOME_MARCA[m]}`);
    chaves.append(s);
  }
  legenda.append(chaves, el('p', 'aq-legenda-desde', 'desde o último commit'));
  painel.append(cab, campo, rolagem, legenda);

  // ---------- leitura ----------
  async function carregar(pasta: string): Promise<void> {
    let r: Awaited<ReturnType<typeof api.arquivos.listar>>;
    try { r = await api.arquivos.listar(o.projetoId, pasta); } catch { r = { ok: false, erro: 'Não foi possível ler a pasta.' }; }
    if (!vivo) return;
    if (r.ok) {
      listas.set(pasta, r.dados);
      if (pasta === '') erroRaiz = null;
    } else if (pasta === '') {
      listas.delete('');
      erroRaiz = r.erro;
    } else {
      listas.delete(pasta); // sumiu ou não dá para ler: a pasta fecha
      fecharPasta(o.abertas, pasta);
    }
  }
  /** Relê a raiz e as pastas abertas (ao abrir o painel e quando muitas coisas mudam). */
  async function recarregarTudo(): Promise<void> {
    await Promise.all(['', ...o.abertas].map(carregar));
    for (const p of [...listas.keys()]) if (p !== '' && !o.abertas.has(p)) listas.delete(p);
    pintar();
  }

  // ---------- desenho ----------
  function linhaDom(l: Linha, indice: number, irmaos: Linha[]): HTMLElement {
    const d = el('div', l.pasta ? 'aq-item aq-item-pasta' : 'aq-item');
    d.setAttribute('role', 'treeitem');
    d.dataset.caminho = l.caminho;
    d.dataset.indice = String(indice);
    d.setAttribute('aria-level', String(l.nivel));
    d.setAttribute('aria-setsize', String(irmaos.length));
    d.setAttribute('aria-posinset', String(irmaos.indexOf(l) + 1));
    d.style.setProperty('--nivel', String(l.nivel - 1));
    if (l.pasta) {
      d.setAttribute('aria-expanded', String(l.aberta));
      if (l.carregando) d.setAttribute('aria-busy', 'true');
      d.append(icone(l.aberta ? ICONE_ABERTA : ICONE_FECHADA));
    }
    if (!l.pasta && l.caminho === atual) d.setAttribute('aria-current', 'true');
    const nome = el('span', 'aq-nome', l.nome);
    nome.dir = 'auto';
    d.append(nome);
    if (l.sub) d.append(el('span', 'aq-sub', l.sub));
    if (l.marca) {
      const m = el('span', `aq-marca aq-marca-${l.marca}`, l.marca);
      m.setAttribute('aria-hidden', 'true');
      d.append(m, el('span', 'so-leitor', `, ${NOME_MARCA[l.marca]}`));
    }
    d.title = l.sub ? l.caminho : l.nome;
    return d;
  }

  function pintar(): void {
    const tinhaFoco = arvore.contains(document.activeElement);
    const raiz = listas.get('');
    if (resultado) {
      linhas = resultado.itens;
    } else {
      linhas = linhasVisiveis(listas, o.abertas);
    }
    const grupos = new Map<string, Linha[]>();
    for (const l of linhas) {
      const g = resultado ? '' : pastaDe(l.caminho);
      grupos.set(g, [...(grupos.get(g) ?? []), l]);
    }
    arvore.replaceChildren(...linhas.map((l, i) => linhaDom(l, i, grupos.get(resultado ? '' : pastaDe(l.caminho))!)));
    const i = indiceDoCaminho(linhas, focado ?? atual);
    focado = i >= 0 ? linhas[i]!.caminho : null;
    const alvo = i >= 0 ? (arvore.children[i] as HTMLElement) : null;
    if (alvo) alvo.tabIndex = 0;
    for (const c of arvore.children) if (c !== alvo) (c as HTMLElement).tabIndex = -1;
    if (tinhaFoco) alvo?.focus(); // relida enquanto se andava pela árvore: o foco continua na mesma linha

    // nota: carregando, erro, vazio, filtro
    let texto = '';
    if (resultado) {
      if (resultado.itens.length === 0) texto = `Nenhum arquivo com “${filtro.trim()}” no nome.`;
      else if (resultado.incompleto) texto = `Mostrando os primeiros ${resultado.itens.length} resultados.`;
    } else if (erroRaiz) texto = erroRaiz;
    else if (!raiz) texto = 'Carregando…';
    else if (raiz.entradas.length === 0) texto = 'Esta pasta está vazia.';
    nota.textContent = texto;
    nota.hidden = texto === '';
    arvore.hidden = linhas.length === 0;
    // pastas que o painel não mostra, das pastas à vista
    const nomes = resultado ? [] : [...new Set(['', ...o.abertas].filter((p) => p === '' || linhas.some((l) => l.caminho === p))
      .flatMap((p) => listas.get(p)?.escondidas ?? []))];
    escondidas.textContent = nomes.length > 0 ? `Escondidas: ${nomes.join(', ')}` : '';
    escondidas.hidden = nomes.length === 0;
    legenda.hidden = !raiz?.git;
  }

  // ---------- ações ----------
  async function abrirPasta(caminho: string): Promise<void> {
    o.abertas.add(caminho);
    focado = caminho;
    pintar();
    await carregar(caminho);
    if (vivo) pintar();
  }
  function executar(acao: NonNullable<ReturnType<typeof acaoDaTecla>>, teclado: boolean): void {
    const l = linhas[acao.indice];
    if (!l) return;
    focado = l.caminho;
    if (acao.tipo === 'abrir' && !resultado) { void abrirPasta(l.caminho); return; }
    if (acao.tipo === 'fechar' && !resultado) { fecharPasta(o.abertas, l.caminho); pintar(); return; }
    if (acao.tipo === 'ativar') { o.aoAbrirArquivo(l.caminho, teclado); return; }
    pintar();
    (arvore.children[acao.indice] as HTMLElement | undefined)?.focus();
  }

  arvore.addEventListener('click', (e) => {
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.aq-item') : null;
    if (!item) return;
    const i = Number(item.dataset.indice);
    const l = linhas[i];
    if (!l) return;
    focado = l.caminho;
    if (l.pasta) executar({ tipo: l.aberta ? 'fechar' : 'abrir', indice: i }, false);
    else { pintar(); (arvore.children[i] as HTMLElement | undefined)?.focus(); o.aoAbrirArquivo(l.caminho, false); }
  });
  arvore.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.aq-item') : null;
    if (!item) return;
    const acao = acaoDaTecla(linhas, Number(item.dataset.indice), e.key);
    if (!acao) return;
    e.preventDefault();
    if (e.repeat && acao.tipo === 'ativar') return;
    executar(acao, true);
  });
  arvore.addEventListener('focusin', (e) => {
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.aq-item') : null;
    if (!item) return;
    focado = item.dataset.caminho ?? null;
    for (const c of arvore.children) (c as HTMLElement).tabIndex = c === item ? 0 : -1;
  });

  async function filtrar(): Promise<void> {
    const meu = ++pedidoFiltro;
    const texto = filtro.trim();
    if (texto === '') { resultado = null; pintar(); return; }
    let r: Awaited<ReturnType<typeof api.arquivos.filtrar>>;
    try { r = await api.arquivos.filtrar(o.projetoId, texto); } catch { r = { ok: false, erro: 'Não foi possível procurar os arquivos.' }; }
    if (!vivo || meu !== pedidoFiltro) return;
    resultado = r.ok
      ? {
          itens: r.dados.itens.map((i) => {
            const nome = i.caminho.split('/').at(-1)!;
            const sub = pastaDe(i.caminho);
            return { caminho: i.caminho, nome, nivel: 1, pasta: false, aberta: false, marca: i.marca, carregando: false, ...(sub ? { sub } : {}) };
          }),
          incompleto: r.dados.incompleto,
        }
      : { itens: [], incompleto: false };
    if (!r.ok) nota.textContent = r.erro;
    pintar();
  }
  entrada.addEventListener('input', () => {
    filtro = entrada.value;
    clearTimeout(timerFiltro);
    timerFiltro = setTimeout(() => { void filtrar(); }, ESPERA_FILTRO_MS);
  });
  entrada.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && entrada.value !== '') {
      e.preventDefault();
      e.stopPropagation();
      entrada.value = filtro = '';
      clearTimeout(timerFiltro);
      void filtrar();
    } else if (e.key === 'ArrowDown' && linhas.length > 0) {
      e.preventDefault();
      clearTimeout(timerFiltro);
      const ir = (): void => { (arvore.querySelector<HTMLElement>('.aq-item[tabindex="0"]') ?? arvore.firstElementChild as HTMLElement | null)?.focus(); };
      if (filtro.trim() !== '' && !resultado) void filtrar().then(ir); else ir();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(timerFiltro);
      void filtrar().then(() => {
        const primeiro = resultado?.itens[0];
        if (primeiro && resultado!.itens.length === 1) o.aoAbrirArquivo(primeiro.caminho, true);
      });
    }
  });
  btnFechar.addEventListener('click', (e) => { o.aoFechar(e.detail === 0); });

  return {
    el: painel,
    abrir() {
      if (aberto) return;
      aberto = true;
      painel.hidden = false;
      pintar();
      void recarregarTudo();
      if (filtro.trim() !== '') void filtrar();
    },
    fechar() {
      aberto = false;
      painel.hidden = true;
    },
    aberto: () => aberto,
    focar() {
      const alvo = arvore.querySelector<HTMLElement>('.aq-item[tabindex="0"]');
      if (alvo && !arvore.hidden) alvo.focus(); else entrada.focus();
    },
    marcarAtual(caminho) {
      if (caminho === atual) return;
      atual = caminho;
      if (caminho !== null && !arvore.contains(document.activeElement)) focado = caminho;
      if (aberto) pintar();
    },
    aoMudar(m) {
      if (!aberto) return;
      if (filtro.trim() !== '') void filtrar();
      if (m.caminhos === null || m.git) { void recarregarTudo(); return; }
      const pastas = new Set<string>();
      for (const c of m.caminhos) {
        if (listas.has(pastaDe(c))) pastas.add(pastaDe(c));
        if (listas.has(c)) pastas.add(c);
      }
      if (pastas.size === 0) return;
      void Promise.all([...pastas].map(carregar)).then(() => { if (vivo) pintar(); });
    },
    destruir() { vivo = false; clearTimeout(timerFiltro); },
  };
}

