// O editor da aba de arquivo, sem biblioteca: um textarea de verdade (seleção, IME, Ctrl+Z e Ctrl+Y do navegador, leitor de
// tela) com o texto transparente, por cima de uma camada que repete só as linhas à vista com as cores da linguagem. Na
// margem, o número e a marca de cada linha desde o último commit ("+", "~", "−"), refeitos enquanto se digita. Tab põe recuo
// (F6 sai do texto), Ctrl+F procura, Ctrl+↑ e Ctrl+↓ (e F7) vão à mudança anterior e à próxima.
import type { Trecho } from '../../shared/arquivos.ts';
import { trechosDaDiferenca } from '../../shared/diff-linhas.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import { ICONES, botao, rotular } from '../componentes/pecas.ts';
import { achar, indentar, marcasDaMargem, trechoParaIr, unidadeDeRecuo, type MarcaMargem } from './edicao-logica.ts';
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
  /** Os trechos desde o último commit, refeitos enquanto se digita (null: sem marcas). */
  aoMudarTrechos(trechos: Trecho[] | null): void;
}

export interface Editor {
  el: HTMLElement;
  focar(): void;
  texto(): string;
  /** Troca o texto todo (descartar, ficar com a do disco): o desfazer do navegador recomeça. */
  definirTexto(t: string): void;
  definirReferencia(r: readonly string[] | null): void;
  /** O arquivo sumiu ou não grava mais: o texto fica à vista para copiar, sem mudar. */
  definirSoLeitura(sim: boolean): void;
  irParaMudanca(passo: 1 | -1): void;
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
  let marcas: MarcaMargem[] = [];
  let achados: [number, number][] = [];
  let achadoAtual = -1;
  let inicioDaBusca = 0;
  let linhaCursor = 0;
  let larguraChar = 0;
  let quadro = 0;
  let timerCores: ReturnType<typeof setTimeout> | undefined;
  let timerMarcas: ReturnType<typeof setTimeout> | undefined;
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
  const dica = el('p', 'so-leitor', 'Tab põe recuo e Shift+Tab tira; para sair do texto, F6. Ctrl+S salva, Ctrl+F procura, '
    + 'Ctrl+seta para cima e Ctrl+seta para baixo vão à mudança anterior e à próxima.');
  dica.id = `ed-dica-${++contador}`;
  ta.setAttribute('aria-describedby', dica.id);
  ta.setAttribute('aria-keyshortcuts', 'Control+S Control+F Control+ArrowUp Control+ArrowDown');
  area.append(espelho, ta);
  corpo.append(margem, area);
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
    marcas = marcasDaMargem(atuais.length, trechos);
    o.aoMudarTrechos(trechos);
    agendar();
  }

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
    const d = el('div', `ed-l${CLASSE_MARCA[marcas[i] ?? '']}${i === linhaCursor ? ' ed-atual' : ''}`);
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
      const n = el('div', `ed-n${CLASSE_MARCA[marcas[i] ?? '']}${i === linhaCursor ? ' ed-atual' : ''}`, String(i + 1));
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

  // ---------- edição ----------
  /** Troca a seleção por `t` pelo próprio navegador: entra no Ctrl+Z dele. */
  function inserir(t: string): void {
    const [ini, fim, antes] = [ta.selectionStart, ta.selectionEnd, ta.value];
    const ok = t === '' ? document.execCommand('delete') : document.execCommand('insertText', false, t);
    if (ok && (ta.value !== antes || antes.slice(ini, fim) === t)) return;
    // sem o comando (ou ele não mexeu no texto): troca direto, sem entrar no Ctrl+Z do navegador
    ta.setRangeText(t, ini, fim, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function tab(menos: boolean): void {
    const r = indentar(ta.value, ta.selectionStart, ta.selectionEnd, recuo, menos);
    if (ta.value.slice(r.inicio, r.fim) === r.novo) return;
    ta.setSelectionRange(r.inicio, r.fim);
    inserir(r.novo);
    ta.setSelectionRange(r.selIni, r.selFim);
  }
  function irParaMudanca(passo: 1 | -1): void {
    if (!trechos || trechos.length === 0) { avisar(trechos ? 'Nenhuma mudança desde o último commit.' : 'Sem marcas de mudança neste arquivo.', 'fala'); return; }
    const alvo = Math.min(trechoParaIr(trechos, linhaDe(ta.selectionStart), passo)!, linhas.length - 1);
    const pos = inicios[alvo]!;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(pos, pos);
    ta.scrollTop = Math.max(0, MARGEM + alvo * ALTURA - ta.clientHeight / 3);
    ta.scrollLeft = 0;
    aoMoverCursor();
    agendar();
    const i = trechos.findIndex((t) => Math.min(t.linha, linhas.length - 1) === alvo);
    avisar(`Mudança ${i + 1} de ${trechos.length}, linha ${alvo + 1}.`, 'fala');
  }

  ta.addEventListener('input', () => {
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
  });
  ta.addEventListener('scroll', agendar, { passive: true });
  for (const ev of ['keyup', 'mouseup', 'select', 'focus']) ta.addEventListener(ev, aoMoverCursor);
  const aoSelecionar = (): void => { if (document.activeElement === ta) aoMoverCursor(); };
  document.addEventListener('selectionchange', aoSelecionar);
  const tamanho = new ResizeObserver(agendar);
  tamanho.observe(ta);

  ta.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const so = !e.ctrlKey && !e.altKey && !e.metaKey;
    const ctrl = e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
    if (e.key === 'Tab' && so && !ta.readOnly) { e.preventDefault(); tab(e.shiftKey); return; } // só leitura: Tab sai do texto
    if (ctrl && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); irParaMudanca(e.key === 'ArrowDown' ? 1 : -1); return; }
    if (e.key === 'F7' && so) { e.preventDefault(); irParaMudanca(e.shiftKey ? -1 : 1); }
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
  relinhar(o.texto);
  colorirAgora();
  marcarAgora();

  return {
    el: raiz,
    focar() { ta.focus({ preventScroll: true }); agendar(); },
    texto: () => ta.value,
    definirTexto(t) {
      if (t === ta.value) return;
      const [ini, fim, topo] = [ta.selectionStart, ta.selectionEnd, ta.scrollTop];
      ta.value = t;
      ta.setSelectionRange(Math.min(ini, t.length), Math.min(fim, t.length));
      ta.scrollTop = topo;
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
    },
  };
}
