// Painel Arquivos, à direita da área dos terminais: a árvore da pasta do projeto (pastas primeiro, carregadas ao abrir),
// o filtro por nome e as marcas do git. Árvore no padrão treeview do APG: uma linha com o foco por vez (tabindex
// móvel), setas, Home, End, Enter e espaço. A árvore só é redesenhada quando muda (pasta aberta ou fechada, lista relida,
// filtro): andar com as setas e marcar o arquivo à vista só mexem nas linhas envolvidas, porque a janela (e os terminais
// nela) não pode parar numa pasta com milhares de arquivos.
import type { ListaAlterados, ListaPasta, MarcaGit, MudancaArquivos } from '../../shared/arquivos.ts';
import { semAcento, textoMudadosDentro } from '../../shared/arquivos.ts';
import { avisar } from '../componentes/avisos.ts';
import { el, icone } from '../componentes/dom.ts';
import { montarMenuContexto, pedidoDeMenuPeloTeclado } from '../componentes/menu-contexto.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import {
  acaoDaTecla, arvoreDeAlterados, avisosDeCorte, fecharPasta, indiceDoCaminho, linhasVisiveis, pastaDe, pastasVisiveis, revelarPasta, type LinhaArvore,
} from './arvore-logica.ts';

const ICONE_LUPA = 'M11 5a6 6 0 1 1 0 12a6 6 0 0 1 0-12zM20 20l-4.5-4.5';
const ICONE_ABERTA = 'M6 9l6 6 6-6';
const ICONE_FECHADA = 'M9 6l6 6-6 6';
const ESPERA_FILTRO_MS = 200;
const ICONE_MARCADO = 'M5 12l5 5L20 7';
const NOME_MARCA: Readonly<Record<MarcaGit, string>> = { M: 'alterado', A: 'novo', C: 'em conflito' };
/** A opção do botão "Só alterados" (Configurações, guardada entre aberturas). */
export const CHAVE_SO_ALTERADOS = 'arquivos.soAlterados';
const FALHA_SO_ALTERADOS = 'Não foi possível salvar a opção "Só alterados".';
export const TEXTO_SEM_VIGIA = 'Atualização automática desligada: o app não está conseguindo acompanhar esta pasta.';

export interface OpcoesPainel {
  projetoId: number;
  prefixo: string;
  /** Pastas abertas: o mesmo conjunto volta quando a tela é montada de novo. */
  abertas: Set<string>;
  /**
   * Abrir o arquivo numa aba, como no VS Code: um clique (ou espaço) na pré-visualização; clique duplo ou Enter, na aba fixa,
   * que já edita (`fixa`). `focar`: o foco vai para o texto (pelo teclado e no clique duplo).
   */
  aoAbrirArquivo(caminho: string, fixa: boolean, focar: boolean): void;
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
  /** A vigia da pasta parou (true) ou voltou: uma linha diz que a árvore não se atualiza sozinha. */
  definirSemVigia(sem: boolean): void;
  destruir(): void;
}

/** `achada`: pasta da lista de resultados da busca (plana): clicar nela a mostra aberta na árvore. */
interface Linha extends LinhaArvore { sub?: string; achada?: true }

export function montarPainel(o: OpcoesPainel): PainelArquivos {
  const api = window.api;
  const listas = new Map<string, ListaPasta>();
  let aberto = false;
  let atual: string | null = null; // arquivo à vista numa aba
  let focado: string | null = null; // linha com tabindex 0
  let linhas: Linha[] = [];
  let porCaminho = new Map<string, HTMLElement>();
  let comTab: HTMLElement | null = null;
  let erroRaiz: string | null = null;
  let filtro = '';
  let resultado: { itens: Linha[]; incompleto: boolean; soLimite?: true } | null = null;
  let timerFiltro: ReturnType<typeof setTimeout> | undefined;
  let pedidoFiltro = 0;
  let esperandoGit = false;
  let soAlt = false; // o botão "Só alterados" ligado (a árvore é só o que mudou)
  let alterados: ListaAlterados | null = null;
  let erroAlt: string | null = null;
  let pedidoAlt = 0;
  let tocouSoAlt = false;
  /** As pastas que a pessoa fechou em "Só alterados" (lá elas começam abertas); à parte de `o.abertas`, da árvore normal. */
  const fechadasAlt = new Set<string>();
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
  const btnSoAlt = botao('aq-so-alt', '', ICONE_MARCADO);
  btnSoAlt.append('Só alterados');
  btnSoAlt.setAttribute('aria-pressed', 'false');
  btnSoAlt.title = 'Mostrar só os arquivos mudados e o caminho até eles';
  btnSoAlt.hidden = true;
  cab.append(h2, btnSoAlt, btnFechar);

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
  const cortes = el('p', 'aq-painel-nota aq-cortes');
  const semVigia = el('p', 'aq-painel-nota aq-sem-vigia', TEXTO_SEM_VIGIA);
  semVigia.hidden = true;
  const escondidas = el('p', 'aq-escondidas');
  const menuArquivo = montarMenuContexto(`${o.prefixo}-menu-arquivo`);
  rolagem.append(arvore, nota, cortes, semVigia, escondidas);

  const legenda = el('div', 'aq-legenda');
  const chaves = el('p', 'aq-legenda-marcas');
  for (const m of ['M', 'A', 'C'] as const) {
    const s = el('span');
    s.append(el('b', `aq-marca-${m}`, m), ` ${NOME_MARCA[m]}`);
    chaves.append(s);
  }
  const desde = el('p', 'aq-legenda-desde', 'desde o último commit');
  const demorou = el('p', 'aq-legenda-aviso', 'Marcas do git demoraram demais.');
  legenda.append(chaves, desde, demorou);
  painel.append(cab, campo, rolagem, legenda);

  // ---------- leitura ----------
  async function carregar(pasta: string, esperar = false): Promise<void> {
    let r: Awaited<ReturnType<typeof api.arquivos.listar>>;
    try { r = await api.arquivos.listar(o.projetoId, pasta, esperar); } catch { r = { ok: false, erro: 'Não foi possível ler a pasta.' }; }
    if (!vivo) return;
    if (r.ok) {
      listas.set(pasta, r.dados);
      if (pasta === '') erroRaiz = null;
      if (r.dados.git === 'lendo') esperarGit();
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
    await Promise.all(['', ...o.abertas].map((p) => carregar(p)));
    for (const p of [...listas.keys()]) if (p !== '' && !o.abertas.has(p)) listas.delete(p);
    pintar();
  }
  /** O git ainda não respondeu (repositório grande): a árvore já está à vista; as marcas entram quando ele responder. */
  function esperarGit(): void {
    if (esperandoGit) return;
    esperandoGit = true;
    void api.arquivos.listar(o.projetoId, '', true).catch(() => null).then(() => {
      esperandoGit = false;
      if (!vivo || !aberto) return;
      void recarregarTudo();
      if (filtro.trim() !== '') void filtrar();
    });
  }

  // ---------- desenho ----------
  function linhaDom(l: Linha, indice: number): HTMLElement {
    const d = el('div', l.pasta ? 'aq-item aq-item-pasta' : 'aq-item');
    d.setAttribute('role', 'treeitem');
    d.dataset.caminho = l.caminho;
    d.dataset.indice = String(indice);
    d.tabIndex = -1;
    d.setAttribute('aria-level', String(l.nivel));
    d.setAttribute('aria-setsize', String(l.irmaos));
    d.setAttribute('aria-posinset', String(l.posicao));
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
    if (l.achada) d.append(el('span', 'so-leitor', ', pasta'));
    if (l.marca) {
      const m = el('span', `aq-marca aq-marca-${l.marca}`, l.marca);
      m.setAttribute('aria-hidden', 'true');
      d.append(m, el('span', 'so-leitor', `, ${NOME_MARCA[l.marca]}`));
    }
    if (l.pasta && l.mudados) {
      d.classList.add(`aq-pasta-${l.mudados.marca}`);
      const c = el('span', 'aq-contagem', `● ${l.mudados.contagem.toLocaleString('pt-BR')}`);
      c.setAttribute('aria-hidden', 'true');
      d.append(c, el('span', 'so-leitor', `, ${textoMudadosDentro(l.mudados.contagem)}`));
    }
    d.title = l.sub ? l.caminho : l.nome;
    return d;
  }

  /** A linha com o Tab da árvore (tabindex 0): só ela e a anterior mudam. */
  function darTab(alvo: HTMLElement | null): void {
    if (alvo === comTab) return;
    if (comTab) comTab.tabIndex = -1;
    comTab = alvo;
    if (alvo) alvo.tabIndex = 0;
  }

  function pintar(): void {
    menuArquivo.fechar(); // as linhas vão ser trocadas: a de onde o menu abriu pode sumir
    const tinhaFoco = arvore.contains(document.activeElement);
    const raiz = listas.get('');
    linhas = resultado ? resultado.itens : linhasVisiveis(listas, o.abertas);
    const doms = linhas.map((l, i) => linhaDom(l, i));
    porCaminho = new Map(linhas.map((l, i) => [l.caminho, doms[i]!]));
    comTab = null;
    arvore.replaceChildren(...doms);
    const i = indiceDoCaminho(linhas, focado ?? atual);
    focado = i >= 0 ? linhas[i]!.caminho : null;
    const alvo = i >= 0 ? doms[i]! : null;
    darTab(alvo);
    if (tinhaFoco) alvo?.focus(); // relida enquanto se andava pela árvore: o foco continua na mesma linha

    // nota: carregando, erro, vazio, filtro
    let texto = '';
    if (modoAlt()) texto = textoDosAlterados();
    else if (resultado) {
      const t = filtro.trim();
      if (resultado.itens.length === 0) {
        texto = resultado.incompleto ? `A procura parou antes de olhar todas as pastas e não achou “${t}” até ali.` : `Nada com “${t}” no nome.`;
      } else if (resultado.soLimite) texto = `Mostrando os primeiros ${resultado.itens.length} resultados.`;
      else if (resultado.incompleto) {
        const n = resultado.itens.length;
        texto = `Mostrando ${n} ${n === 1 ? 'resultado' : 'resultados'}. A procura parou antes de olhar todas as pastas.`;
      }
    } else if (erroRaiz) texto = erroRaiz;
    else if (!raiz) texto = 'Carregando…';
    else if (raiz.entradas.length === 0) texto = 'Esta pasta está vazia.';
    nota.textContent = texto;
    nota.hidden = texto === '';
    arvore.hidden = linhas.length === 0;
    // pastas enormes cortadas, e as pastas que o painel não mostra, das pastas à vista
    const visiveis = resultado ? [] : pastasVisiveis(linhas);
    const avisos = avisosDeCorte(listas, visiveis);
    cortes.textContent = avisos.join(' ');
    cortes.hidden = avisos.length === 0;
    const nomes = [...new Set(visiveis.flatMap((p) => listas.get(p)?.escondidas ?? []))];
    escondidas.textContent = nomes.length > 0 ? `Escondidas: ${nomes.join(', ')}` : '';
    escondidas.hidden = nomes.length === 0;
    const git = raiz?.git;
    btnSoAlt.hidden = !raiz || git === 'nao';
    legenda.hidden = git !== 'sim' && git !== 'demorou';
    chaves.hidden = desde.hidden = git !== 'sim';
    demorou.hidden = git !== 'demorou';
  }

  // ---------- só alterados ----------
  const modoAlt = (): boolean => soAlt && listas.get('')?.git !== 'nao';
  /** A árvore dos arquivos mudados, no lugar da árvore da pasta; as pastas abrem e fecham como na árvore normal. */
  function arvoreAlterados(): NonNullable<typeof resultado> {
    if (!alterados) return { itens: [], incompleto: false };
    return { itens: arvoreDeAlterados(alterados.itens, alterados.pastas, filtro, fechadasAlt), incompleto: alterados.cortado };
  }
  function textoDosAlterados(): string {
    if (erroAlt) return erroAlt;
    if (!alterados) return 'Carregando…';
    if (alterados.git === 'demorou') return 'O git demorou para responder. Tente de novo daqui a pouco.'; // não se sabe o que mudou
    const t = filtro.trim();
    if (!resultado || resultado.itens.length === 0) return t ? `Nenhum arquivo mudado com “${t}” no nome.` : 'Nenhum arquivo mudado.';
    return resultado.incompleto ? `Mostrando os primeiros ${alterados.itens.length.toLocaleString('pt-BR')} arquivos mudados.` : '';
  }
  async function carregarAlterados(): Promise<void> {
    const meu = ++pedidoAlt;
    let r: Awaited<ReturnType<typeof api.arquivos.alterados>>;
    try { r = await api.arquivos.alterados(o.projetoId, true); } catch { r = { ok: false, erro: 'Não foi possível ler os arquivos mudados.' }; }
    if (!vivo || meu !== pedidoAlt) return;
    if (r.ok) { alterados = r.dados; erroAlt = null; } else { alterados = null; erroAlt = r.erro; }
  }
  async function definirSoAlt(ligar: boolean, guardar: boolean): Promise<void> {
    soAlt = ligar;
    btnSoAlt.setAttribute('aria-pressed', String(ligar));
    if (guardar) {
      const falhou = (): void => { avisar(FALHA_SO_ALTERADOS, 'erro'); };
      api.config.salvar(CHAVE_SO_ALTERADOS, ligar).then((r) => { if (!r.ok) falhou(); }, falhou);
    }
    if (ligar) {
      alterados = null;
      erroAlt = null;
      resultado = arvoreAlterados();
      pintar();
      await carregarAlterados();
      if (!vivo || soAlt !== ligar) return;
    }
    await filtrar();
  }
  btnSoAlt.addEventListener('click', () => { tocouSoAlt = true; void definirSoAlt(!soAlt, true); });
  void api.config.obter<unknown>(CHAVE_SO_ALTERADOS, false).then((v) => { if (v === true && !tocouSoAlt && vivo) void definirSoAlt(true, false); }, () => {});

  // ---------- ações ----------
  /** Foco (ou só o Tab) numa linha, sem redesenhar. */
  function moverPara(i: number, focar: boolean): void {
    const alvo = arvore.children[i] as HTMLElement | undefined;
    const l = linhas[i];
    if (!alvo || !l) return;
    focado = l.caminho;
    darTab(alvo);
    if (focar) alvo.focus();
  }
  async function abrirPasta(caminho: string): Promise<void> {
    o.abertas.add(caminho);
    focado = caminho;
    pintar();
    await carregar(caminho);
    if (vivo) pintar();
  }
  let revelouEm = 0;
  /** O segundo clique (ou o dblclick) de um duplo na pasta achada: a árvore já foi redesenhada e a linha sob o mouse é outra, de qualquer tipo. */
  const segundoCliqueDoRevelar = (e: MouseEvent): boolean => e.detail >= 2 && Date.now() - revelouEm < 600;
  /** A linha é uma pasta achada pela busca (lista plana, ou "Só alterados" com o filtro e o nome da pasta combinando)? */
  const pastaAchada = (l: Linha): boolean => l.pasta && (l.achada === true || (modoAlt() && filtro.trim() !== '' && semAcento(l.nome).includes(semAcento(filtro.trim()))));
  /** Limpa a busca e mostra a pasta aberta na árvore (ela e as de cima), com o foco e à vista. */
  async function revelar(caminho: string): Promise<void> {
    revelouEm = Date.now();
    clearTimeout(timerFiltro);
    pedidoFiltro++;
    entrada.value = filtro = '';
    focado = caminho;
    if (modoAlt()) {
      revelarPasta(fechadasAlt, caminho, 'fechar');
      resultado = arvoreAlterados();
    } else {
      revelarPasta(o.abertas, caminho);
      resultado = null;
    }
    pintar();
    if (!modoAlt()) {
      await Promise.all([...o.abertas].filter((c) => !listas.has(c)).map((c) => carregar(c)));
      if (!vivo) return;
      pintar();
    }
    const linha = porCaminho.get(caminho);
    linha?.focus();
    linha?.scrollIntoView({ block: 'nearest' });
  }
  /** `fixa`: o Enter abre o arquivo na aba fixa; o espaço, na pré-visualização. */
  function executar(acao: NonNullable<ReturnType<typeof acaoDaTecla>>, fixa = false): void {
    const l = linhas[acao.indice];
    if (!l) return;
    focado = l.caminho;
    if ((acao.tipo === 'abrir' || acao.tipo === 'fechar') && modoAlt()) {
      // "Só alterados": a lista já tem tudo; abrir e fechar só mexem nas pastas fechadas dela
      if (acao.tipo === 'abrir') fechadasAlt.delete(l.caminho); else fechadasAlt.add(l.caminho);
      resultado = arvoreAlterados();
      pintar();
      return;
    }
    if (acao.tipo === 'abrir' && !resultado) { void abrirPasta(l.caminho); return; }
    if (acao.tipo === 'fechar' && !resultado) { fecharPasta(o.abertas, l.caminho); pintar(); return; }
    if (acao.tipo === 'ativar') { o.aoAbrirArquivo(l.caminho, fixa, true); return; }
    moverPara(acao.indice, true);
  }

  arvore.addEventListener('click', (e) => {
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.aq-item') : null;
    if (!item) return;
    const i = Number(item.dataset.indice);
    const l = linhas[i];
    if (!l) return;
    focado = l.caminho;
    if (segundoCliqueDoRevelar(e)) return;
    if (pastaAchada(l)) { void revelar(l.caminho); return; }
    if (l.pasta) executar({ tipo: l.aberta ? 'fechar' : 'abrir', indice: i });
    else if (e.detail < 2) { moverPara(i, true); o.aoAbrirArquivo(l.caminho, false, false); } // o segundo clique: o dblclick
  });
  // clique duplo no arquivo: a aba fixa, que já edita, com o foco no texto (como no VS Code)
  arvore.addEventListener('dblclick', (e) => {
    if (segundoCliqueDoRevelar(e)) return;
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.aq-item') : null;
    const l = item ? linhas[Number(item.dataset.indice)] : undefined;
    if (l && !l.pasta) o.aoAbrirArquivo(l.caminho, true, true);
  });
  arvore.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.aq-item') : null;
    if (!item) return;
    const achada = linhas[Number(item.dataset.indice)];
    if ((e.key === 'Enter' || e.key === ' ') && achada && pastaAchada(achada)) {
      e.preventDefault();
      if (!e.repeat) void revelar(achada.caminho);
      return;
    }
    const acao = acaoDaTecla(linhas, Number(item.dataset.indice), e.key);
    if (!acao) return;
    e.preventDefault();
    if (e.repeat && acao.tipo === 'ativar') return;
    executar(acao, e.key === 'Enter');
  });
  arvore.addEventListener('focusin', (e) => {
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('.aq-item') : null;
    if (!item) return;
    focado = item.dataset.caminho ?? null;
    darTab(item);
  });

  /** O menu de botão direito de uma linha (pasta ou arquivo), aberto abaixo dela. */
  function abrirMenu(item: HTMLElement): void {
    const l = linhas[Number(item.dataset.indice)];
    if (!l) return;
    focado = l.caminho;
    darTab(item);
    menuArquivo.abrir(item, `${l.pasta ? 'Pasta' : 'Arquivo'} ${l.nome}`, l.caminho, [{
      texto: 'Abrir no Explorador de Arquivos',
      aoEscolher: () => { void api.arquivos.abrirNoExplorador(o.projetoId, l.caminho).then((r) => { if (!r.ok) avisar(r.erro, 'erro'); }); },
    }]);
  }
  const linhaDoEvento = (e: Event): HTMLElement | null => (e.target instanceof Element ? e.target.closest<HTMLElement>('.aq-item') : null);
  arvore.addEventListener('contextmenu', (e) => {
    const item = linhaDoEvento(e);
    if (!item) return;
    e.preventDefault();
    abrirMenu(item);
  });
  arvore.addEventListener('keydown', (e) => {
    if (!pedidoDeMenuPeloTeclado(e)) return;
    const item = linhaDoEvento(e);
    if (!item) return;
    e.preventDefault();
    abrirMenu(item);
  });

  async function filtrar(): Promise<void> {
    const meu = ++pedidoFiltro;
    if (modoAlt()) { resultado = arvoreAlterados(); pintar(); return; }
    const texto = filtro.trim();
    if (texto === '') { resultado = null; pintar(); return; }
    let r: Awaited<ReturnType<typeof api.arquivos.filtrar>>;
    try { r = await api.arquivos.filtrar(o.projetoId, texto); } catch { r = { ok: false, erro: 'Não foi possível procurar os arquivos.' }; }
    if (!vivo || meu !== pedidoFiltro) return;
    resultado = r.ok
      ? {
          itens: r.dados.itens.map((i, k, todos) => {
            const nome = i.caminho.split('/').at(-1)!;
            const sub = pastaDe(i.caminho);
            return {
              caminho: i.caminho, nome, nivel: 1, pasta: i.pasta === true, aberta: false, marca: i.marca, carregando: false, posicao: k + 1, irmaos: todos.length,
              ...(sub ? { sub } : {}), ...(i.pasta ? { achada: true as const } : {}),
            };
          }),
          incompleto: r.dados.incompleto,
          ...(r.dados.soLimite ? { soLimite: true as const } : {}),
        }
      : { itens: [], incompleto: false };
    pintar();
    if (!r.ok) { nota.textContent = r.erro; nota.hidden = false; }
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
      const ir = (): void => { (comTab ?? arvore.firstElementChild as HTMLElement | null)?.focus(); };
      if (filtro.trim() !== '' && !resultado) void filtrar().then(ir); else ir();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(timerFiltro);
      void filtrar().then(() => {
        const primeiro = resultado?.itens[0];
        if (!primeiro || resultado!.itens.length !== 1) return;
        if (primeiro.pasta) { if (pastaAchada(primeiro)) void revelar(primeiro.caminho); } else o.aoAbrirArquivo(primeiro.caminho, true, true);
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
      if (soAlt) void definirSoAlt(true, false);
      else if (filtro.trim() !== '') void filtrar();
    },
    fechar() {
      aberto = false;
      painel.hidden = true;
    },
    aberto: () => aberto,
    focar() {
      if (comTab && !arvore.hidden) comTab.focus(); else entrada.focus();
    },
    marcarAtual(caminho) {
      if (caminho === atual) return;
      porCaminho.get(atual ?? '')?.removeAttribute('aria-current');
      atual = caminho;
      const linha = caminho === null ? undefined : porCaminho.get(caminho);
      linha?.setAttribute('aria-current', 'true');
      // o Tab da árvore vai para o arquivo à vista, a não ser que a pessoa esteja andando por ela
      if (caminho !== null && !arvore.contains(document.activeElement)) {
        focado = caminho;
        if (linha) darTab(linha);
      }
    },
    aoMudar(m) {
      if (!aberto) return;
      if (modoAlt()) void carregarAlterados().then(() => { if (vivo && modoAlt()) void filtrar(); });
      else if (filtro.trim() !== '') void filtrar();
      if (m.caminhos === null || m.git) { void recarregarTudo(); return; }
      const pastas = new Set<string>();
      for (const c of m.caminhos) {
        if (listas.has(pastaDe(c))) pastas.add(pastaDe(c));
        if (listas.has(c)) pastas.add(c);
      }
      if (pastas.size === 0) return;
      void Promise.all([...pastas].map((p) => carregar(p))).then(() => { if (vivo) pintar(); });
    },
    definirSemVigia(sem) { semVigia.hidden = !sem; },
    destruir() { vivo = false; clearTimeout(timerFiltro); menuArquivo.remover(); },
  };
}
