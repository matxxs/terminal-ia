// O editor da aba de arquivo, sem biblioteca: um textarea de verdade (seleção, IME, leitor de tela) com o texto
// transparente, por cima de uma camada que repete só as linhas à vista com as cores da linguagem. Na margem, o número e a
// marca de cada linha desde o último commit ("+", "~", "−"), refeitos enquanto se digita; num arquivo com marcas de conflito
// (junção parada), no lugar delas, a parte de cada ramo. As teclas são as do VS Code, fixas: Ctrl+S salva, Ctrl+Z desfaz e
// Ctrl+Y ou Ctrl+Shift+Z refazem (o desfazer é do arquivo, historico.ts, e não o do navegador), Ctrl+F procura,
// Ctrl+Backspace e Ctrl+Delete apagam a palavra. Tab põe recuo (F6 sai do texto); Ctrl+↑ e Ctrl+↓ (as teclas de
// Configurações › Atalhos) e F7 vão à mudança (ou ao conflito) anterior e à próxima, sem dar a volta. À direita, a régua
// (regua.ts) é a única barra vertical: o polegar e as marcas, como lendo.
import type { Trecho } from '../../shared/arquivos.ts';
import { lerTecla, mesmaCombinacao } from '../../shared/atalhos.ts';
import { trechosDaDiferenca } from '../../shared/diff-linhas.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import { ICONES, botao, rotular } from '../componentes/pecas.ts';
import { faixasDoConflito, marcarConflitos, type Conflitos, type NomesConflito } from '../git/conflito-logica.ts';
import {
  achar, edicaoDoInput, indentar, marcasDaMargem, teclasDoEditor, tiposDaRegua, trechoParaIr, unidadeDeRecuo, type MarcaMargem, type TrocaNoTexto,
} from './edicao-logica.ts';
import { diferenca, tipoDoInput, type Historico, type Selecao, type TipoMudanca, type Troca } from './historico.ts';
import { trechoVizinho } from './linhas-logica.ts';
import { montarRegua } from './regua.ts';
import { colorir, type Linguagem, type Pedaco } from './sintaxe.ts';

const ALTURA = 21; // px de cada linha: o line-height do textarea e das linhas da camada (.ed-texto, .ed-l)
const MARGEM = 10; // px acima da primeira linha (padding-top do textarea)
const SOBRA = 6; // linhas desenhadas a mais, acima e abaixo do que está à vista
const TAB = 4;
const ICONE_CIMA = 'M6 15l6-6 6 6';
const ICONE_BAIXO = 'M6 9l6 6 6-6';
const CLASSE_SX = { '': '', k: 'sx-k', s: 'sx-s', c: 'sx-c', n: 'sx-n', t: 'sx-t' } as const;
const CLASSE_MARCA: Record<MarcaMargem, string> = { '': '', '+': ' nova', '~': ' alterada', '−': ' apagada' };
let contador = 0;

export interface OpcoesEditor {
  nome: string;
  texto: string;
  linguagem: Linguagem | null;
  /** As linhas do último commit; null: sem marcas. */
  referencia: readonly string[] | null;
  aoMudar(texto: string): void;
  aoSalvar(): void;
  /**
   * Os trechos desde o último commit, refeitos enquanto se digita (null: sem marcas), e quantos conflitos o texto ainda tem
   * (null: nenhuma marca de conflito, ou sem junção parada).
   */
  aoMudarTrechos(trechos: Trecho[] | null, conflitos: number | null): void;
  /** Numa junção parada com este arquivo em conflito, os nomes dos dois ramos (null: fora dela). */
  conflito?: () => NomesConflito | null;
  /** O desfazer do arquivo, que vive fora do editor (desligar "Editar" e ligar de novo não o perde). */
  historico: Historico;
}

export interface Editor {
  el: HTMLElement;
  focar(): void;
  texto(): string;
  /** Troca o texto (descartar, ficar com a do disco, reler): só o trecho que mudou, e é um passo do Ctrl+Z, como no VS Code. */
  definirTexto(t: string): void;
  definirReferencia(r: readonly string[] | null): void;
  /** O arquivo sumiu ou não grava mais: o texto fica à vista para copiar, sem mudar. */
  definirSoLeitura(sim: boolean): void;
  /** `repetida`: pela tecla segurada (o aviso de ponta, "Última mudança.", não se repete). */
  irParaMudanca(passo: 1 | -1, repetida?: boolean): void;
  /** A camada acompanha o textarea; chame ao aparecer (escondido, ele não tem tamanho). */
  desenhar(): void;
  destruir(): void;
}

/** Coluna à vista (tab até o próximo múltiplo de 4) do caractere `ate` da linha. */
function coluna(linha: string, ate: number): number {
  let c = 0;
  for (let k = 0; k < ate && k < linha.length; k++) c = linha[k] === '\t' ? (Math.floor(c / TAB) + 1) * TAB : c + 1;
  return c;
}

export function montarEditor(o: OpcoesEditor): Editor {
  let linhas: string[] = [];
  let inicios: number[] = [];
  let cores: Pedaco[][] = [];
  let coloridas: string[] = []; // o texto de cada linha quando as cores foram feitas: linha que mudou vai sem cor até refazer
  let referencia = o.referencia;
  let trechos: Trecho[] | null = null;
  let cf: Conflitos | null = null; // as partes de cada ramo, enquanto o texto tem marcas de conflito
  let marcas: MarcaMargem[] = [];
  let achados: [number, number][] = [];
  let achadoAtual = -1;
  let inicioDaBusca = 0;
  let linhaCursor = 0;
  let larguraChar = 0;
  let quadro = 0;
  let timerCores: ReturnType<typeof setTimeout> | undefined;
  let timerMarcas: ReturnType<typeof setTimeout> | undefined;
  let limite = ''; // o último "Primeira/Última mudança" avisado: a tecla segurada não o repete
  let vivo = true;
  const recuo = unidadeDeRecuo(o.texto.split('\n'));

  const raiz = el('div', 'ed');
  // busca (Ctrl+F)
  const busca = el('div', 'ed-busca');
  busca.setAttribute('role', 'search');
  busca.hidden = true;
  const campo = el('input', 'ed-busca-campo');
  campo.type = 'text';
  campo.spellcheck = false;
  campo.placeholder = 'Procurar no arquivo';
  campo.setAttribute('aria-label', 'Procurar no arquivo');
  const conta = el('p', 'ed-busca-conta');
  conta.setAttribute('aria-live', 'polite');
  const btnAnterior = botao('btn-icone', '', ICONE_CIMA);
  rotular(btnAnterior, 'Anterior (Shift+Enter)');
  const btnProximo = botao('btn-icone', '', ICONE_BAIXO);
  rotular(btnProximo, 'Próximo (Enter)');
  const btnFechar = botao('btn-icone', '', ICONES.fechar);
  rotular(btnFechar, 'Fechar a busca (Esc)');
  busca.append(campo, conta, btnAnterior, btnProximo, btnFechar);

  const corpo = el('div', 'ed-corpo');
  const margem = el('div', 'ed-margem');
  margem.setAttribute('aria-hidden', 'true');
  const numeros = el('div', 'ed-camada');
  margem.append(numeros);
  const area = el('div', 'ed-area');
  const espelho = el('div', 'ed-espelho');
  espelho.setAttribute('aria-hidden', 'true');
  const camada = el('div', 'ed-camada');
  const medida = el('span', 'ed-medida', 'M'.repeat(40));
  espelho.append(camada, medida);
  const ta = el('textarea', 'ed-texto');
  ta.wrap = 'off';
  ta.spellcheck = false;
  for (const [k, v] of [['autocapitalize', 'off'], ['autocomplete', 'off'], ['autocorrect', 'off']]) ta.setAttribute(k!, v!);
  ta.setAttribute('aria-label', `Texto de ${o.nome}, editando`);
  const dica = el('p', 'so-leitor');
  dica.id = `ed-dica-${++contador}`;
  ta.setAttribute('aria-describedby', dica.id);
  /** A dica e o aria-keyshortcuts com as teclas de mudança em vigor (Configurações › Atalhos). */
  function pintarTeclas(): void {
    const mapa = atalhos.mapa();
    const t = teclasDoEditor(mapa['arquivo.mudancaAnterior'], mapa['arquivo.proximaMudanca']);
    dica.textContent = t.dica;
    ta.setAttribute('aria-keyshortcuts', t.aria);
  }
  pintarTeclas();
  const pararTeclas = atalhos.aoMudar(pintarTeclas);
  area.append(espelho, ta);
  const regua = montarRegua(ta, ALTURA); // a barra vertical do texto: o textarea só mostra a horizontal
  corpo.append(margem, area, regua.el);
  raiz.append(busca, corpo, dica);

  // ---------- o texto em linhas ----------
  function relinhar(texto: string): void {
    linhas = texto.split('\n');
    inicios = new Array<number>(linhas.length);
    let p = 0;
    for (let i = 0; i < linhas.length; i++) { inicios[i] = p; p += linhas[i]!.length + 1; }
  }
  /** A linha do caractere `pos` (busca binária nos começos de linha). */
  function linhaDe(pos: number): number {
    let a = 0, b = inicios.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (inicios[m]! <= pos) a = m; else b = m - 1; }
    return a;
  }
  /** As linhas como o arquivo tem (a quebra do fim não é uma linha a mais), para comparar com o commit. */
  const doArquivo = (): string[] => (linhas.length > 1 && linhas.at(-1) === '' ? linhas.slice(0, -1) : linhas.length === 1 && linhas[0] === '' ? [] : linhas);

  function colorirAgora(): void {
    cores = colorir(linhas, o.linguagem);
    coloridas = [...linhas];
    agendar();
  }
  function marcarAgora(): void {
    const atuais = doArquivo();
    trechos = referencia === null ? null : trechosDaDiferenca(referencia, atuais);
    const nomes = o.conflito?.() ?? null;
    cf = nomes ? marcarConflitos(atuais, nomes) : null;
    const g = { altura: ALTURA, margem: MARGEM };
    if (cf) { // com conflito: a parte de cada ramo, como lendo, no lugar das marcas desde o commit (até tirar a última marca)
      marcas = [];
      const partes = [...cf.partes, ...Array<null>(Math.max(0, linhas.length - cf.partes.length)).fill(null)]; // a régua é do textarea
      regua.marcarFaixas(faixasDoConflito(partes, g).map((f) => ({ ...f, tipo: `cj-${f.tipo}` })));
    } else {
      marcas = marcasDaMargem(atuais.length, trechos);
      regua.marcar(tiposDaRegua(marcas, linhas.length), g);
    }
    o.aoMudarTrechos(trechos, cf ? cf.inicios.length : null);
    agendar();
  }
  /** A classe da linha `i` na camada e na margem: a parte do conflito, ou a marca desde o commit. */
  const classeDa = (i: number): string => {
    const parte = cf?.partes[i]?.parte;
    return parte ? ` cj cj-${parte}` : CLASSE_MARCA[marcas[i] ?? ''];
  };

  // ---------- desenho: só as linhas à vista ----------
  function agendar(): void { if (!quadro && vivo) quadro = requestAnimationFrame(desenhar); }
  function realcesDa(i: number): [number, number, boolean][] {
    if (achados.length === 0) return [];
    const ini = inicios[i]!, fim = ini + linhas[i]!.length;
    let a = 0, b = achados.length;
    while (a < b) { const m = (a + b) >> 1; if (achados[m]![1] <= ini) a = m + 1; else b = m; }
    const r: [number, number, boolean][] = [];
    for (let k = a; k < achados.length && achados[k]![0] < fim; k++) r.push([achados[k]![0] - ini, achados[k]![1] - ini, k === achadoAtual]);
    return r;
  }
  function linhaDaCamada(i: number): HTMLElement {
    const d = el('div', `ed-l${classeDa(i)}${i === linhaCursor ? ' ed-atual' : ''}`);
    d.style.top = `${MARGEM + i * ALTURA}px`;
    const texto = linhas[i]!;
    const pedacos: readonly Pedaco[] = coloridas[i] === texto ? cores[i] ?? [['', texto]] : [['', texto]];
    const realces = realcesDa(i);
    let pos = 0;
    for (const [classe, parte] of pedacos) {
      for (let k = 0; k < parte.length;) {
        const abs = pos + k;
        const r = realces.find(([a, b]) => a <= abs && abs < b);
        const proximo = r ? r[1] : (realces.find(([a]) => a > abs)?.[0] ?? Infinity);
        const fim = Math.min(parte.length, proximo - pos);
        const t = parte.slice(k, fim);
        let no: Node = classe ? el('span', CLASSE_SX[classe], t) : document.createTextNode(t);
        if (r) { const m = el('mark', r[2] ? 'ed-achado ed-achado-atual' : 'ed-achado'); m.append(no); no = m; }
        d.append(no);
        k = fim;
      }
      pos += parte.length;
    }
    return d;
  }
  function desenhar(): void {
    quadro = 0;
    if (!vivo) return;
    const topo = ta.scrollTop;
    const primeira = Math.max(0, Math.floor((topo - MARGEM) / ALTURA) - SOBRA);
    const ultima = Math.min(linhas.length - 1, Math.ceil((topo - MARGEM + Math.max(ta.clientHeight, 600)) / ALTURA) + SOBRA);
    camada.style.transform = `translate(${-ta.scrollLeft}px, ${-topo}px)`;
    numeros.style.transform = `translateY(${-topo}px)`;
    const fileiras: HTMLElement[] = [];
    const nums: HTMLElement[] = [];
    for (let i = primeira; i <= ultima; i++) {
      fileiras.push(linhaDaCamada(i));
      const n = el('div', `ed-n${classeDa(i)}${i === linhaCursor ? ' ed-atual' : ''}`, String(i + 1));
      n.style.top = `${MARGEM + i * ALTURA}px`;
      nums.push(n);
    }
    camada.replaceChildren(...fileiras);
    numeros.replaceChildren(...nums);
  }
  function aoMoverCursor(): void {
    if (!vivo) return;
    const pos = ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd;
    const l = linhaDe(pos);
    if (l !== linhaCursor) { linhaCursor = l; agendar(); }
  }

  /** Rola até o caractere `pos` (a linha a um terço da altura, se estava fora da vista). */
  function revelar(pos: number): void {
    const l = linhaDe(pos);
    const y = MARGEM + l * ALTURA;
    if (y < ta.scrollTop || y + ALTURA > ta.scrollTop + ta.clientHeight) ta.scrollTop = Math.max(0, y - ta.clientHeight / 3);
    if (!larguraChar) larguraChar = medida.getBoundingClientRect().width / 40;
    const x = coluna(linhas[l]!, pos - inicios[l]!) * larguraChar;
    if (x < ta.scrollLeft || x > ta.scrollLeft + ta.clientWidth - 48) ta.scrollLeft = Math.max(0, x - ta.clientWidth / 2);
    agendar();
  }

  // ---------- edição e desfazer ----------
  // O desfazer é do arquivo (historico.ts): cada mudança do texto vira um passo, e Ctrl+Z, Ctrl+Y e Ctrl+Shift+Z o percorrem.
  // O do navegador fica de fora, e o editor não deixa passo nele: o que se digita, apaga, cola e recorta, o editor faz ele
  // mesmo (beforeinput cancelado e setRangeText). A pilha do navegador é uma só para a página, e o Chromium manda o desfazer
  // ao dono do passo de cima: um passo do editor ali prenderia o Ctrl+Z da mensagem do commit, do Chat e de todo campo, mesmo
  // com o editor escondido. Ficam com o navegador (e o input registra o passo) só a composição (IME), o texto arrastado e
  // soltado e o que o evento não traz.
  const h = o.historico;
  let selAntes: Selecao | null = null; // a seleção antes da mudança que o navegador está fazendo (beforeinput)
  const selecao = (): Selecao => [ta.selectionStart, ta.selectionEnd];
  function registrar(tipo: TipoMudanca): void {
    h.registrar(ta.value, selAntes, selecao(), tipo);
    selAntes = null;
  }
  /**
   * Faz a troca como se digitasse: um passo do Ctrl+Z, e o texto, as marcas e o "não salvo" acompanham, com o cursor à vista.
   * `depois`: a seleção no fim (senão, o cursor no fim do texto posto).
   */
  function editar(t: TrocaNoTexto, tipo: TipoMudanca, depois?: Selecao): void {
    selAntes ??= selecao();
    const [topo, esquerda] = [ta.scrollTop, ta.scrollLeft];
    ta.setRangeText(t.texto, t.inicio, t.fim, 'end');
    if (depois) ta.setSelectionRange(depois[0], depois[1]);
    [ta.scrollTop, ta.scrollLeft] = [topo, esquerda];
    registrar(tipo);
    mudou();
    mostrarCursor();
  }
  /** Como o navegador ao digitar: rola só o que for preciso para o cursor ficar à vista. */
  function mostrarCursor(): void {
    const pos = ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd;
    const l = linhaDe(pos);
    const y = MARGEM + l * ALTURA;
    if (y - MARGEM < ta.scrollTop) ta.scrollTop = Math.max(0, y - MARGEM);
    else if (y + ALTURA + MARGEM > ta.scrollTop + ta.clientHeight) ta.scrollTop = y + ALTURA + MARGEM - ta.clientHeight;
    if (!larguraChar) larguraChar = medida.getBoundingClientRect().width / 40;
    const x = coluna(linhas[l]!, pos - inicios[l]!) * larguraChar;
    const largura = ta.clientWidth - 28; // sem os respiros (padding) dos lados
    if (x < ta.scrollLeft) ta.scrollLeft = Math.max(0, x - largura / 2);
    else if (x > ta.scrollLeft + largura) ta.scrollLeft = x - largura / 2;
    agendar();
  }
  function tab(menos: boolean): void {
    const r = indentar(ta.value, ta.selectionStart, ta.selectionEnd, recuo, menos);
    if (ta.value.slice(r.inicio, r.fim) === r.novo) return;
    editar({ inicio: r.inicio, fim: r.fim, texto: r.novo }, 'outro', [r.selIni, r.selFim]); // Ctrl+Z volta a seleção de antes
  }
  /** Desfaz ou refaz só o trecho do passo, com a seleção dele; a rolagem só anda se o cursor ficar fora da vista. */
  function aplicar(t: Troca | null): void {
    if (!t) return;
    const [topo, esquerda] = [ta.scrollTop, ta.scrollLeft];
    ta.setRangeText(t.texto, t.inicio, t.fim);
    ta.setSelectionRange(t.selecao[0], t.selecao[1]);
    [ta.scrollTop, ta.scrollLeft] = [topo, esquerda];
    mudou();
    revelar(t.selecao[1]);
  }
  /** Não dá a volta: diz que chegou ao fim (uma vez, mesmo com a tecla segurada), como lendo. */
  function naPonta(texto: string, repetida: boolean): void {
    if (!repetida || texto !== limite) avisar(texto);
    limite = texto;
  }
  /** O cursor no começo da linha `alvo`, a um terço da altura. */
  function irParaLinha(alvo: number): void {
    limite = '';
    const pos = inicios[alvo]!;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(pos, pos);
    ta.scrollTop = Math.max(0, MARGEM + alvo * ALTURA - ta.clientHeight / 3);
    ta.scrollLeft = 0;
    aoMoverCursor();
    agendar();
  }
  function irParaMudanca(passo: 1 | -1, repetida = false): void {
    if (cf) { // com conflito: de conflito em conflito, como lendo
      const i = trechoVizinho(cf.inicios, linhaDe(ta.selectionStart), passo);
      if (i === null) { naPonta(passo > 0 ? 'Último conflito.' : 'Primeiro conflito.', repetida); return; }
      const alvo = Math.min(cf.inicios[i]!, linhas.length - 1);
      irParaLinha(alvo);
      avisar(`Conflito ${i + 1} de ${cf.inicios.length}, linha ${alvo + 1}.`, 'fala');
      return;
    }
    if (!trechos || trechos.length === 0) { avisar(trechos ? 'Nenhuma mudança desde o último commit.' : 'Sem marcas de mudança neste arquivo.', 'fala'); return; }
    const linha = trechoParaIr(trechos, linhaDe(ta.selectionStart), passo);
    if (linha === null) { naPonta(passo > 0 ? 'Última mudança.' : 'Primeira mudança.', repetida); return; }
    const alvo = Math.min(linha, linhas.length - 1);
    irParaLinha(alvo);
    const i = trechos.findIndex((t) => Math.min(t.linha, linhas.length - 1) === alvo);
    avisar(`Mudança ${i + 1} de ${trechos.length}, linha ${alvo + 1}.`, 'fala');
  }

  /** O texto mudou (digitado, desfeito ou refeito): a edição, as linhas, as cores e as marcas acompanham. */
  function mudou(): void {
    const texto = ta.value;
    relinhar(texto);
    o.aoMudar(texto);
    aoMoverCursor();
    agendar();
    clearTimeout(timerCores);
    timerCores = setTimeout(colorirAgora, linhas.length > 5000 ? 400 : 120);
    clearTimeout(timerMarcas);
    timerMarcas = setTimeout(marcarAgora, linhas.length > 5000 ? 400 : 150);
    if (!busca.hidden) buscar(false);
  }
  ta.addEventListener('beforeinput', (e) => {
    // desfazer do navegador (um passo que sobrou deste editor, de uma composição): nunca mexe neste texto
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); return; }
    if (e.cancelable && !e.isComposing && !ta.readOnly) {
      const transferido = e.dataTransfer?.types.includes('text/plain') ? e.dataTransfer.getData('text/plain') : null;
      const t = edicaoDoInput(e.inputType, e.data ?? transferido, ta.value, ta.selectionStart, ta.selectionEnd);
      if (t !== undefined) {
        e.preventDefault();
        if (t) editar(t, tipoDoInput(e.inputType));
        return;
      }
    }
    selAntes ??= selecao(); // o navegador faz: o input registra o passo
  });
  ta.addEventListener('input', (e) => {
    // compondo um caractere (acento, IME): o passo entra quando a composição acaba
    const ev = e as Partial<InputEvent>;
    if (!ev.isComposing) registrar(tipoDoInput(ev.inputType ?? ''));
    mudou();
  });
  ta.addEventListener('compositionend', () => { registrar('digitar'); });
  // colar e recortar também são do editor (pelo evento: o texto vem e vai pela área de transferência dele)
  ta.addEventListener('paste', (e) => {
    const t = e.clipboardData?.getData('text/plain');
    if (ta.readOnly || !t) return; // sem texto (uma imagem): o navegador segue, e não cola nada
    e.preventDefault();
    editar({ inicio: ta.selectionStart, fim: ta.selectionEnd, texto: t.replace(/\r\n?/g, '\n') }, 'outro');
  });
  ta.addEventListener('cut', (e) => {
    const [ini, fim] = selecao();
    if (ta.readOnly || ini === fim || !e.clipboardData) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', ta.value.slice(ini, fim));
    editar({ inicio: ini, fim, texto: '' }, 'outro');
  });
  ta.addEventListener('scroll', agendar, { passive: true });
  // a margem dos números não rola sozinha: a roda sobre ela rola o texto, como sobre a régua (Ctrl+roda segue o caminho dela)
  margem.addEventListener('wheel', (e) => {
    if (e.ctrlKey) return;
    e.preventDefault();
    const passo = e.deltaMode === 1 ? ALTURA : e.deltaMode === 2 ? ta.clientHeight : 1;
    ta.scrollTop += e.deltaY * passo;
    ta.scrollLeft += e.deltaX * passo;
  }, { passive: false });
  for (const ev of ['keyup', 'mouseup', 'select', 'focus']) ta.addEventListener(ev, aoMoverCursor);
  const aoSelecionar = (): void => { if (document.activeElement === ta) aoMoverCursor(); };
  document.addEventListener('selectionchange', aoSelecionar);
  const tamanho = new ResizeObserver(agendar);
  tamanho.observe(ta);

  ta.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const so = !e.ctrlKey && !e.altKey && !e.metaKey;
    if (e.key === 'Tab' && so && !ta.readOnly) { e.preventDefault(); tab(e.shiftKey); return; } // só leitura: Tab sai do texto
    if (e.key === 'F7' && so) { e.preventDefault(); irParaMudanca(e.shiftKey ? -1 : 1, e.repeat); return; }
    // as teclas de mudança (Ctrl+↑/↓ por padrão): nos campos, o despachante de atalhos deixa Ctrl+setas para eles, então é
    // aqui que elas viram "mudança"; outra tecla escolhida em Configurações › Atalhos chega pelo despachante (irParaMudanca).
    // Tecla que este editor usa (Ctrl+←, Ctrl+Z, Tab, letras…) não pode ser escolhida (shared/atalhos.ts: usoNoEditor)
    const l = lerTecla(e);
    if (l.tipo !== 'combinacao') return;
    // Ctrl+Z desfaz, Ctrl+Y e Ctrl+Shift+Z refazem: o histórico deste arquivo, nunca o do navegador (só leitura: nada)
    const desfazer = mesmaCombinacao(l.combinacao, 'Ctrl+Z');
    if (desfazer || mesmaCombinacao(l.combinacao, 'Ctrl+Y') || mesmaCombinacao(l.combinacao, 'Ctrl+Shift+Z')) {
      e.preventDefault();
      if (!ta.readOnly) aplicar(desfazer ? h.desfazer(ta.value) : h.refazer(ta.value));
      return;
    }
    const mapa = atalhos.mapa();
    const passo = mesmaCombinacao(mapa['arquivo.proximaMudanca'], l.combinacao) ? 1 : mesmaCombinacao(mapa['arquivo.mudancaAnterior'], l.combinacao) ? -1 : 0;
    if (passo) { e.preventDefault(); irParaMudanca(passo, e.repeat); }
  });
  // Ctrl+S e Ctrl+F valem no texto e na busca
  raiz.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.isComposing) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); o.aoSalvar(); } else if (k === 'f') { e.preventDefault(); abrirBusca(); }
  });

  // ---------- busca ----------
  function abrirBusca(): void {
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    if (sel && !sel.includes('\n')) campo.value = sel;
    inicioDaBusca = ta.selectionStart;
    busca.hidden = false;
    campo.focus();
    campo.select();
    buscar(true);
  }
  function buscar(doComeco: boolean): void {
    achados = achar(ta.value, campo.value);
    if (achados.length === 0) {
      achadoAtual = -1;
      conta.textContent = campo.value ? 'Nada encontrado' : '';
      agendar();
      return;
    }
    if (doComeco || achadoAtual < 0) {
      const k = achados.findIndex(([a]) => a >= inicioDaBusca);
      achadoAtual = k < 0 ? 0 : k;
    }
    achadoAtual = Math.min(achadoAtual, achados.length - 1);
    mostrarAchado();
  }
  function mostrarAchado(): void {
    const [a, b] = achados[achadoAtual]!;
    ta.setSelectionRange(a, b);
    revelar(a);
    conta.textContent = `${achadoAtual + 1} de ${achados.length}`;
  }
  function andar(passo: 1 | -1): void {
    if (achados.length === 0) return;
    achadoAtual = (achadoAtual + passo + achados.length) % achados.length;
    mostrarAchado();
  }
  function fecharBusca(): void {
    busca.hidden = true;
    achados = [];
    achadoAtual = -1;
    agendar();
    ta.focus();
  }
  campo.addEventListener('input', () => { buscar(true); });
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); andar(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fecharBusca(); }
  });
  btnAnterior.addEventListener('click', () => { andar(-1); });
  btnProximo.addEventListener('click', () => { andar(1); });
  btnFechar.addEventListener('click', fecharBusca);

  // ---------- começo ----------
  ta.value = o.texto;
  ta.setSelectionRange(0, 0); // o navegador põe o cursor no fim ao trocar o value
  h.comecar(o.texto); // abriu com outro texto (descartou, o disco mudou): Ctrl+Z traz de volta o de antes
  relinhar(o.texto);
  colorirAgora();
  marcarAgora();

  return {
    el: raiz,
    focar() { ta.focus({ preventScroll: true }); agendar(); },
    texto: () => ta.value,
    definirTexto(t) {
      const d = diferenca(ta.value, t);
      if (!d) return;
      // só o trecho que mudou: o cursor e a rolagem ficam onde estavam (o cursor anda junto se o trecho vem antes dele)
      const [antes, topo, esquerda] = [selecao(), ta.scrollTop, ta.scrollLeft];
      ta.setRangeText(d.depois, d.inicio, d.inicio + d.antes.length, 'preserve');
      [ta.scrollTop, ta.scrollLeft] = [topo, esquerda];
      h.registrar(t, antes, selecao(), 'outro'); // como no VS Code, a troca é um passo: Ctrl+Z traz de volta o texto de antes
      relinhar(t);
      colorirAgora();
      marcarAgora();
      if (!busca.hidden) buscar(false);
    },
    definirReferencia(r) { referencia = r; marcarAgora(); },
    definirSoLeitura(sim) {
      if (ta.readOnly === sim) return;
      ta.readOnly = sim;
      raiz.classList.toggle('ed-so-leitura', sim);
      ta.setAttribute('aria-label', sim ? `Texto de ${o.nome}, não dá para salvar` : `Texto de ${o.nome}, editando`);
    },
    irParaMudanca,
    desenhar: agendar,
    destruir() {
      vivo = false;
      clearTimeout(timerCores);
      clearTimeout(timerMarcas);
      if (quadro) cancelAnimationFrame(quadro);
      document.removeEventListener('selectionchange', aoSelecionar);
      tamanho.disconnect();
      regua.destruir();
      pararTeclas();
    },
  };
}
