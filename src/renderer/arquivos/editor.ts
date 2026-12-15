// O editor da aba de arquivo, sem biblioteca: um textarea de verdade (seleção, IME, leitor de tela) com o texto
// transparente, por cima de uma camada que repete só as linhas à vista com as cores da linguagem. Na margem, o número e a
// marca de cada linha desde o último commit ("+", "~", "−"), refeitos enquanto se digita; num arquivo com marcas de conflito
// (junção parada), no lugar delas, a parte de cada ramo. As teclas são as do VS Code, fixas: Ctrl+S salva, Ctrl+Z desfaz e
// Ctrl+Y ou Ctrl+Shift+Z refazem (o desfazer é do arquivo, historico.ts, e não o do navegador), Ctrl+F procura,
// Ctrl+Backspace e Ctrl+Delete apagam a palavra. Tab põe recuo (F6 sai do texto); Ctrl+↑ e Ctrl+↓ (as teclas de
// Configurações › Atalhos) e F7 vão à mudança (ou ao conflito) anterior e à próxima, sem dar a volta. À direita, a régua
// (regua.ts) é a única barra vertical: o polegar e as marcas, como lendo. "Desfazer este trecho", como o "Revert Change" do
// VS Code, aparece ao lado do trecho sob o mouse (ou o visitado com F7): é uma edição como as outras (um passo do Ctrl+Z, e
// o arquivo fica não salvo); nunca nas partes de um conflito.
import type { Trecho } from '../../shared/arquivos.ts';
import { lerTecla, mesmaCombinacao } from '../../shared/atalhos.ts';
import { trechosDaDiferenca } from '../../shared/diff-linhas.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import { ICONES, botao, rotular } from '../componentes/pecas.ts';
import { faixasDoConflito, marcarConflitos, type Conflitos, type NomesConflito } from '../git/conflito-logica.ts';
import { ICONE_DESFAZER } from './desfazer-ui.ts';
import {
  achar, escaparHtml, faixaDaPalavra, indentar, jeitoDeTrocar, linhaDoPos, marcasDaMargem, moverAchados, posDoLugar, substituir,
  teclasDoEditor, tiposDaRegua, trechoDaLinha, trechoParaIr, trocaQueDesfaz, trocarNasLinhas, unidadeDeRecuo, type MarcaMargem,
  type TrocaNoTexto,
} from './edicao-logica.ts';
import { diferenca, tipoDoInput, type Historico, type Selecao, type TipoMudanca, type Troca } from './historico.ts';
import { trechoVizinho } from './linhas-logica.ts';
import { montarRegua } from './regua.ts';
import { colorir, type Linguagem, type Pedaco } from './sintaxe.ts';

const ALTURA = 21; // px de cada linha: o line-height do textarea e das linhas da camada (.ed-texto, .ed-l)
const MARGEM = 10; // px acima da primeira linha (padding-top do textarea)
const RECUO_TEXTO = 4; // px à esquerda da primeira coluna (padding-left do textarea e das linhas da camada)
const SOBRA = 6; // linhas desenhadas a mais, acima e abaixo do que está à vista
const TAB = 4;
const ICONE_CIMA = 'M6 15l6-6 6 6';
const ICONE_BAIXO = 'M6 9l6 6 6-6';
const CLASSE_SX = { '': '', k: 'sx-k', s: 'sx-s', c: 'sx-c', n: 'sx-n', t: 'sx-t' } as const;
const CLASSE_MARCA: Record<MarcaMargem, string> = { '': '', '+': ' nova', '~': ' alterada', '−': ' apagada' };
/** Os input em que o Ctrl+Z é o desfazer do navegador (os de texto). */
const CAMPOS_DE_TEXTO = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number']);
let contador = 0;

export interface OpcoesEditor {
  nome: string;
  texto: string;
  linguagem: Linguagem | null;
  /** As linhas do último commit; null: sem marcas. */
  referencia: readonly string[] | null;
  /** "Desfazer este trecho" vale (desfazTrechosEditando: não no arquivo novo, que esvaziaria, nem no em conflito). */
  desfazTrechos: boolean;
  aoMudar(texto: string): void;
  aoSalvar(): void;
  /**
   * Os trechos desde o último commit, refeitos enquanto se digita (null: sem marcas), e quantos conflitos o texto ainda tem
   * (null: nenhuma marca de conflito, ou sem junção parada).
   */
  aoMudarTrechos(trechos: Trecho[] | null, conflitos: number | null): void;
  /** Numa junção parada com este arquivo em conflito, os nomes dos dois ramos (null: fora dela). */
  conflito?: () => NomesConflito | null;
  /** O botão "Desfazer este trecho" sumiu com o foco nele: para onde o foco vai (não o texto: outro Enter escreveria nele). */
  receberFoco(): void;
  /** O desfazer do arquivo, que vive fora do editor (a tela ir e voltar não o perde). */
  historico: Historico;
}

export interface Editor {
  el: HTMLElement;
  focar(): void;
  /**
   * O cursor na `coluna` da `linha` (0…), com a linha a `y` px do alto do texto e a rolagem de lado `x` da pré-visualização
   * (o clique duplo nela: o texto fica onde estava). Escondido, a rolagem vale ao aparecer.
   */
  posicionar(linha: number, coluna: number, y: number, x: number): void;
  texto(): string;
  /** Troca o texto (descartar, ficar com a do disco, reler): só o trecho que mudou, e é um passo do Ctrl+Z, como no VS Code. */
  definirTexto(t: string): void;
  /** A versão do último commit nova (depois de salvar ou reler), e se "Desfazer este trecho" vale com ela. */
  definirReferencia(r: readonly string[] | null, desfazTrechos: boolean): void;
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

/** Onde a mudança pode estar no texto novo, pela seleção antes e depois dela: poupa comparar o arquivo inteiro (diferenca). */
const dicaDe = (antes: Selecao | null, depois: Selecao): Selecao | null =>
  (antes ? [Math.min(antes[0], depois[0]), Math.max(depois[0], depois[1])] : null);

export function montarEditor(o: OpcoesEditor): Editor {
  let linhas: string[] = [];
  let inicios: number[] = [];
  let ultimo = ''; // o texto que as linhas descrevem: a próxima mudança é medida a partir dele
  let cores: Pedaco[][] = [];
  let coloridas: (string | null)[] = []; // o texto de cada linha quando as cores foram feitas: linha que mudou vai sem cor até refazer
  let referencia = o.referencia;
  let desfaz = o.desfazTrechos;
  let trechos: Trecho[] | null = null;
  let marcado = ''; // o texto que `trechos` descreve (o da última pausa): o desfazer do trecho confere com ele
  let linhaDoMouse: number | null = null; // a linha sob o mouse, para o botão de desfazer o trecho
  let trechoMarcado: number | null = null; // o trecho visitado pelo teclado (F7, Ctrl+↓/↑)
  let timerMouse: ReturnType<typeof setTimeout> | undefined;
  let cf: Conflitos | null = null; // as partes de cada ramo, enquanto o texto tem marcas de conflito
  let marcas: MarcaMargem[] = [];
  let achados: [number, number][] = [];
  let achadoAtual = -1;
  let posAtual = -1; // onde começa o achado atual (anda junto com o texto, para a busca refeita ficar nele)
  let inicioDaBusca = 0;
  let linhaCursor = 0;
  let larguraChar = 0;
  let quadro = 0;
  let timerCores: ReturnType<typeof setTimeout> | undefined;
  let timerMarcas: ReturnType<typeof setTimeout> | undefined;
  let timerBusca: ReturnType<typeof setTimeout> | undefined;
  let buscaPorRefazer = false; // editou com a busca aberta: os achados andaram junto, e a busca se refaz na pausa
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
  // "Desfazer este trecho": antes do texto, para o Tab chegar nele vindo de cima (F6 e Tab), já que no texto o Tab é recuo
  const btnTrecho = botao('aq-desfazer ed-desfazer', 'Desfazer este trecho', ICONE_DESFAZER);
  btnTrecho.title = 'Volta estas linhas ao último commit (Ctrl+Z traz de volta)';
  btnTrecho.hidden = true;
  area.append(espelho, btnTrecho, ta);
  const regua = montarRegua(ta, ALTURA); // a barra vertical do texto: o textarea só mostra a horizontal
  corpo.append(margem, area, regua.el);
  raiz.append(busca, corpo, dica);

  // ---------- o texto em linhas ----------
  function relinhar(texto: string): void {
    ultimo = texto;
    linhas = texto.split('\n');
    inicios = new Array<number>(linhas.length);
    let p = 0;
    for (let i = 0; i < linhas.length; i++) { inicios[i] = p; p += linhas[i]!.length + 1; }
  }
  /** A linha do caractere `pos`. */
  const linhaDe = (pos: number): number => linhaDoPos(inicios, pos);
  /** As linhas como o arquivo tem (a quebra do fim não é uma linha a mais), para comparar com o commit. */
  const doArquivo = (): string[] => (linhas.length > 1 && linhas.at(-1) === '' ? linhas.slice(0, -1) : linhas.length === 1 && linhas[0] === '' ? [] : linhas);
  /** Quantas são as linhas do arquivo (doArquivo().length, sem copiar). */
  const totalDoArquivo = (): number => (linhas.length > 1 && linhas.at(-1) === '' ? linhas.length - 1 : linhas.length === 1 && linhas[0] === '' ? 0 : linhas.length);

  function colorirAgora(): void {
    cores = colorir(linhas, o.linguagem);
    coloridas = [...linhas];
    agendar();
  }
  function marcarAgora(): void {
    const atuais = doArquivo();
    marcado = ultimo;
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
    reporRolagem();
    guardarRolagem();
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
    pintarTrecho();
  }

  // ---------- "Desfazer este trecho" ----------
  /**
   * O trecho do botão: o sob o mouse, ou o visitado pelo teclado; nenhum onde desfazer erraria (desfazTrechos: o arquivo
   * novo, o em conflito), com marcas de conflito ou só leitura. Os trechos são os da última pausa: editou depois, o
   * desfazer confere (trocaQueDesfaz) e recusa se mexeu nele.
   */
  function trechoDoBotao(): number | null {
    if (!desfaz || !trechos || cf || ta.readOnly) return null;
    const k = linhaDoMouse === null ? null : trechoDaLinha(trechos, totalDoArquivo(), linhaDoMouse);
    return k ?? (trechoMarcado !== null && trechoMarcado < trechos.length ? trechoMarcado : null);
  }
  /** O botão à direita do texto, na altura da primeira linha do trecho (escondido se ela saiu da vista). */
  function pintarTrecho(): void {
    const k = trechoDoBotao();
    const t = k === null ? undefined : trechos?.[k];
    if (k === null || !t) {
      if (document.activeElement !== btnTrecho) btnTrecho.hidden = true;
      return;
    }
    const linha = t.novas > 0 ? t.linha : Math.max(0, Math.min(t.linha, totalDoArquivo() - 1));
    const y = MARGEM + linha * ALTURA - ta.scrollTop;
    btnTrecho.hidden = false;
    btnTrecho.dataset.trecho = String(k);
    btnTrecho.setAttribute('aria-label', `Desfazer este trecho: volta as linhas ao último commit (trecho ${k + 1} de ${trechos!.length})`);
    btnTrecho.style.top = `${Math.max(0, y - 6)}px`;
    btnTrecho.style.right = '16px';
    btnTrecho.classList.toggle('aq-fora', (y < -ALTURA || y > ta.clientHeight - 8) && document.activeElement !== btnTrecho);
  }
  /** O texto ou a referência vieram de fora: o trecho do botão era dos de antes, e agora pode ser outro. Some, mesmo com o foco. */
  function soltarTrecho(): void {
    trechoMarcado = null;
    linhaDoMouse = null;
    const tinhaFoco = document.activeElement === btnTrecho;
    btnTrecho.hidden = true;
    delete btnTrecho.dataset.trecho;
    if (tinhaFoco) o.receberFoco();
  }
  /** Desfaz o trecho do botão no texto: uma troca do editor, um passo do Ctrl+Z; não grava (o arquivo fica não salvo). */
  function desfazerTrecho(): void {
    const t = trechos?.[Number(btnTrecho.dataset.trecho)];
    if (!t || ta.readOnly) return;
    const troca = trocaQueDesfaz(marcado, ta.value, t);
    if (!troca) { avisar('Este trecho mudou depois de marcado: confira as marcas e tente de novo.', 'erro'); return; }
    ta.focus({ preventScroll: true });
    trocar(troca, [troca.inicio, troca.inicio], 'outro');
    linhaDoMouse = null;
    avisar('Trecho desfeito. Ctrl+Z traz de volta.', 'fala');
  }
  const linhaNoPonto = (y: number): number => Math.floor((y - ta.getBoundingClientRect().top + ta.scrollTop - MARGEM) / ALTURA);
  corpo.addEventListener('mousemove', (e) => {
    clearTimeout(timerMouse);
    if (e.target instanceof Node && btnTrecho.contains(e.target)) return; // sobre o botão: o trecho dele fica
    const l = linhaNoPonto(e.clientY);
    if (l !== linhaDoMouse) { linhaDoMouse = l; pintarTrecho(); }
  });
  corpo.addEventListener('mouseleave', () => {
    clearTimeout(timerMouse);
    timerMouse = setTimeout(() => { linhaDoMouse = null; pintarTrecho(); }, 400);
  });
  btnTrecho.addEventListener('mousedown', (e) => { e.preventDefault(); }); // o foco fica no texto
  btnTrecho.addEventListener('click', desfazerTrecho);
  btnTrecho.addEventListener('blur', () => { setTimeout(pintarTrecho, 0); });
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
  // O que se digita, apaga, cola e recorta é do navegador: ele só refaz a linha mexida (trocar o texto pelo código, com
  // setRangeText ou value, refaz o arquivo todo: centenas de ms a cada tecla num arquivo de 20.000 linhas). O input registra
  // o passo no desfazer do arquivo (historico.ts): Ctrl+Z, Ctrl+Y e Ctrl+Shift+Z o percorrem. O que o editor faz (Tab,
  // Ctrl+Backspace e Ctrl+Delete como no VS Code, o próprio Ctrl+Z) também passa pelo navegador (trocar). Arrastar e soltar
  // texto não edita: a janela recusa todo soltar (app.ts, dragover e drop), para um arquivo solto não a navegar.
  // O navegador guarda esses passos na pilha de desfazer dele, uma só para a página: o editor recusa o desfazer dela
  // (beforeinput historyUndo), e o Chromium manda o desfazer ao dono do passo de cima, então o Ctrl+Z da mensagem do commit,
  // da busca e de todo outro campo pararia nos passos do editor. Por isso, quando um Ctrl+Z ou Ctrl+Y vai para outro campo e
  // o editor deixou passos ali, ele os solta (soltarPassosNativos).
  const h = o.historico;
  let selAntes: Selecao | null = null; // a seleção antes da mudança que o navegador está fazendo (beforeinput)
  let tipoDaVez: TipoMudanca | null = null; // o passo da mudança que o editor pediu ao navegador (Ctrl+Backspace, Ctrl+Delete)
  let calado = false; // a mudança é uma troca do editor (trocar): quem a pediu registra o passo e atualiza
  let passosNativos = false; // o navegador guardou passos deste textarea na pilha de desfazer da página
  const selecao = (): Selecao => [ta.selectionStart, ta.selectionEnd];
  function registrar(tipo: TipoMudanca): void {
    h.registrar(ta.value, selAntes, selecao(), tipo);
    selAntes = null;
  }

  /**
   * O texto mudou (digitado, apagado, desfeito ou refeito): só as linhas tocadas se refazem, e as cores delas andam junto; a
   * edição (o "não salvo"), as cores, as marcas e a busca acompanham. `onde`: onde a mudança está no texto novo (diferenca).
   */
  function mudou(onde: Selecao | null): void {
    const texto = ta.value;
    const d = diferenca(ultimo, texto, onde?.[0] ?? 0, onde?.[1] ?? texto.length);
    if (!d) { aoMoverCursor(); return; }
    ultimo = texto;
    trechoMarcado = null; // os trechos se refazem na pausa: o visitado pode não ser mais o mesmo
    const r = trocarNasLinhas(linhas, inicios, d);
    substituir(cores, r.linha, r.saiu, Array.from({ length: r.entrou }, (): Pedaco[] => []));
    substituir(coloridas, r.linha, r.saiu, new Array<null>(r.entrou).fill(null));
    if (marcas.length) substituir(marcas, r.linha, r.saiu, new Array<MarcaMargem>(r.entrou).fill(''));
    if (achados.length) moverBusca(d);
    o.aoMudar(texto);
    linhaCursor = -1; // as linhas andaram: a do cursor se refaz
    aoMoverCursor();
    clearTimeout(timerCores);
    timerCores = setTimeout(colorirAgora, linhas.length > 5000 ? 400 : 120);
    clearTimeout(timerMarcas);
    timerMarcas = setTimeout(marcarAgora, linhas.length > 5000 ? 400 : 150);
    if (!busca.hidden) {
      buscaPorRefazer = true;
      clearTimeout(timerBusca);
      timerBusca = setTimeout(recontar, linhas.length > 5000 ? 400 : 150);
    }
  }

  /**
   * Troca [inicio, fim) por `texto` pelo navegador, do jeito mais barato (jeitoDeTrocar), e põe a seleção `depois`; a rolagem
   * só anda se o cursor ficar fora da vista. `tipo`: o passo do Ctrl+Z (Tab); null: é o próprio Ctrl+Z ou Ctrl+Y, que o
   * histórico já conhece. Sem o foco no texto (o navegador escreve onde está o foco), ou se o navegador não fez, setRangeText.
   */
  function trocar(t: TrocaNoTexto, depois: Selecao, tipo: TipoMudanca | null): void {
    const antes = selecao();
    const atual = ta.value;
    const esperado = atual.slice(0, t.inicio) + t.texto + atual.slice(t.fim);
    const [topo, esquerda] = [ta.scrollTop, ta.scrollLeft];
    calado = true;
    try {
      const jeito = document.activeElement === ta && !ta.readOnly ? jeitoDeTrocar(t.texto) : 'direto';
      ta.setSelectionRange(t.inicio, t.fim);
      if (jeito === 'apagar') { if (t.inicio !== t.fim) document.execCommand('delete'); }
      else if (jeito === 'digitar') document.execCommand('insertText', false, t.texto);
      else if (jeito === 'colar') document.execCommand('insertHTML', false, escaparHtml(t.texto)); // como o colar: de uma vez
      if (ta.value !== esperado) ta.setRangeText(esperado, 0, ta.value.length);
      ta.setSelectionRange(depois[0], depois[1]);
    } finally { calado = false; }
    [ta.scrollTop, ta.scrollLeft] = [topo, esquerda];
    if (tipo) h.registrar(ta.value, antes, selecao(), tipo);
    mudou([t.inicio, t.inicio + t.texto.length]);
    revelar(depois[1]);
  }
  function tab(menos: boolean): void {
    const r = indentar(ta.value, ta.selectionStart, ta.selectionEnd, recuo, menos);
    if (ta.value.slice(r.inicio, r.fim) === r.novo) return;
    trocar({ inicio: r.inicio, fim: r.fim, texto: r.novo }, [r.selIni, r.selFim], 'outro'); // Ctrl+Z volta a seleção de antes
  }
  /**
   * Ctrl+Backspace e Ctrl+Delete: a faixa é a do VS Code (faixaDaPalavra), e quem apaga é o navegador; cada uma é um passo.
   * É no keydown: o navegador nem começa o apagar dele, e não há um comando de edição dentro do outro.
   */
  function apagarPalavra([a, b]: readonly [number, number], frente: boolean): void {
    selAntes = selecao();
    tipoDaVez = 'outro';
    ta.setSelectionRange(a, b);
    if (!document.execCommand(frente ? 'forwardDelete' : 'delete')) { ta.setSelectionRange(selAntes[0], selAntes[1]); selAntes = null; }
    tipoDaVez = null;
  }
  /** Desfaz ou refaz só o trecho do passo, com a seleção dele. */
  function aplicar(t: Troca | null): void {
    if (t) trocar({ inicio: t.inicio, fim: t.fim, texto: t.texto }, t.selecao, null);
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
    trechoMarcado = i >= 0 ? i : null; // o botão de desfazer fica nele (até o mouse ir a outro trecho)
    linhaDoMouse = null;
    pintarTrecho();
    const ateOBotao = trechoDoBotao() === null ? '' : ' F6 e Tab: Desfazer este trecho.'; // o botão fica fora do texto
    avisar(`Mudança ${i + 1} de ${trechos.length}, linha ${alvo + 1}.${ateOBotao}`, 'fala');
  }

  ta.addEventListener('beforeinput', (e) => {
    // desfazer do navegador (um passo deste editor que ainda está na pilha da página): nunca mexe neste texto
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); return; }
    // o navegador faz: o input registra o passo. A seleção é a de agora a cada tecla: um beforeinput sem input (Backspace no
    // começo do texto) não deixa a dele para a mudança seguinte
    if (!e.isComposing) selAntes = selecao(); // compondo: a do começo da composição (compositionstart)
  });
  ta.addEventListener('input', (e) => {
    passosNativos = true;
    if (calado) return;
    // compondo (IME): o passo entra quando a composição acaba. No Windows, a tecla de acento (´ ~ ^) não compõe: só a tecla
    // seguinte escreve, num insertText comum (chat-logica.ts: acentoDepoisDaTecla).
    const ev = e as Partial<InputEvent>;
    const onde = dicaDe(selAntes, selecao());
    if (!ev.isComposing) registrar(tipoDaVez ?? tipoDoInput(ev.inputType ?? ''));
    mudou(onde);
  });
  ta.addEventListener('compositionstart', () => { selAntes = selecao(); });
  ta.addEventListener('compositionend', () => { registrar('digitar'); });

  // ---------- o Ctrl+Z dos outros campos ----------
  // Tirar o textarea da página faz o Chromium esquecer os passos dele na pilha de desfazer (sondado no Electron 43; escondê-lo
  // não basta). Pô-lo de volta no mesmo lugar mantém o texto e a seleção; a rolagem volta por aqui. Custa redesenhar o
  // textarea uma vez (uns 70 ms com 5.000 linhas à vista, 0,3 s com 20.000; escondido, nada), e só quando um Ctrl+Z ou Ctrl+Y
  // vai para outro campo de texto depois de o editor deixar passos: nunca a cada tecla.
  let rolagem: [number, number] = [0, 0]; // a última rolagem com o texto à vista
  let rolagemPendente: [number, number] | null = null;
  function reporRolagem(): void {
    if (!rolagemPendente || ta.clientHeight === 0) return; // escondido: ao aparecer (desenhar)
    [ta.scrollTop, ta.scrollLeft] = rolagemPendente;
    rolagemPendente = null;
  }
  function soltarPassosNativos(): void {
    passosNativos = false;
    const pai = ta.parentNode;
    if (!pai || !ta.isConnected) return; // fora da página, o Chromium já os esqueceu
    const proximo = ta.nextSibling;
    rolagemPendente ??= ta.clientHeight > 0 ? [ta.scrollTop, ta.scrollLeft] : rolagem;
    ta.remove();
    pai.insertBefore(ta, proximo);
    reporRolagem();
  }
  const aoTeclarNaPagina = (e: KeyboardEvent): void => {
    if (!passosNativos || !e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y' && e.keyCode !== 90 && e.keyCode !== 89) return;
    const alvo = e.target;
    // o texto de um editor (este ou o de outra aba) tem o Ctrl+Z dele; o do terminal vai para o programa
    if (!(alvo instanceof HTMLElement) || alvo.matches('.ed-texto') || alvo.closest('.xterm')) return;
    if (alvo.isContentEditable || alvo instanceof HTMLTextAreaElement || (alvo instanceof HTMLInputElement && CAMPOS_DE_TEXTO.has(alvo.type))) soltarPassosNativos();
  };
  window.addEventListener('keydown', aoTeclarNaPagina, true); // antes de o navegador desfazer

  /** Guarda a rolagem enquanto o texto está à vista (escondido, ele não a diz). */
  function guardarRolagem(): void { if (ta.clientHeight > 0 && !rolagemPendente) rolagem = [ta.scrollTop, ta.scrollLeft]; }
  ta.addEventListener('scroll', () => { guardarRolagem(); agendar(); }, { passive: true });
  ta.addEventListener('blur', guardarRolagem); // a aba vai esconder o texto: o evento de rolagem pode não ter vindo ainda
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
    // Ctrl+Backspace e Ctrl+Delete (no Windows, as teclas do apagar palavra do navegador); com seleção, o navegador a tira
    if ((e.key === 'Backspace' || e.key === 'Delete') && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && !ta.readOnly) {
      const tipo = e.key === 'Backspace' ? 'deleteWordBackward' : 'deleteWordForward';
      const f = faixaDaPalavra(tipo, ta.value, ta.selectionStart, ta.selectionEnd);
      if (f !== undefined) {
        e.preventDefault();
        if (f) apagarPalavra(f, e.key === 'Delete');
        return;
      }
    }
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
  // Só abrir a busca, digitar nela, Enter, Shift+Enter e os botões vão ao achado (o selecionam). Editar com ela aberta a
  // refaz na pausa, sem mexer no cursor nem na seleção: senão a tecla seguinte trocaria o achado selecionado.
  function abrirBusca(): void {
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    if (sel && !sel.includes('\n')) campo.value = sel;
    inicioDaBusca = ta.selectionStart;
    busca.hidden = false;
    campo.focus();
    campo.select();
    buscar(true);
  }
  /** Refaz os achados, fica no atual (ou no primeiro depois dele) e diz a conta; não seleciona nada. */
  function recontar(): void {
    clearTimeout(timerBusca);
    buscaPorRefazer = false;
    achados = achar(ta.value, campo.value);
    if (achados.length === 0) {
      achadoAtual = -1;
      conta.textContent = campo.value ? 'Nada encontrado' : '';
    } else {
      const k = posAtual < 0 ? -1 : achados.findIndex(([a]) => a >= posAtual);
      achadoAtual = k < 0 ? achados.length - 1 : k;
      conta.textContent = `${achadoAtual + 1} de ${achados.length}`;
    }
    agendar();
  }
  /** Depois de editar: os achados andam junto com o texto até a busca se refazer. */
  function moverBusca(d: { inicio: number; antes: string; depois: string }): void {
    const fimAntigo = d.inicio + d.antes.length;
    if (posAtual >= fimAntigo) posAtual += d.depois.length - d.antes.length;
    else if (posAtual > d.inicio) posAtual = d.inicio;
    achados = moverAchados(achados, d);
    const k = achados.findIndex(([a]) => a >= posAtual);
    achadoAtual = achados.length === 0 ? -1 : k < 0 ? achados.length - 1 : k;
  }
  function buscar(doComeco: boolean): void {
    if (doComeco) posAtual = -1;
    recontar();
    if (achados.length === 0) return;
    if (doComeco) {
      const k = achados.findIndex(([a]) => a >= inicioDaBusca);
      achadoAtual = k < 0 ? 0 : k;
    }
    mostrarAchado();
  }
  function mostrarAchado(): void {
    const [a, b] = achados[achadoAtual]!;
    posAtual = a;
    ta.setSelectionRange(a, b);
    revelar(a);
    conta.textContent = `${achadoAtual + 1} de ${achados.length}`;
  }
  function andar(passo: 1 | -1): void {
    if (buscaPorRefazer) recontar(); // uma edição ainda por contar
    if (achados.length === 0) return;
    achadoAtual = (achadoAtual + passo + achados.length) % achados.length;
    mostrarAchado();
  }
  function fecharBusca(): void {
    clearTimeout(timerBusca);
    buscaPorRefazer = false;
    busca.hidden = true;
    achados = [];
    achadoAtual = -1;
    posAtual = -1;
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
    posicionar(linha, col, y, x) {
      const l = Math.max(0, Math.min(linha, linhas.length - 1));
      const pos = posDoLugar(linhas, inicios, l, col);
      ta.setSelectionRange(pos, pos);
      const topo = Math.max(0, MARGEM + l * ALTURA - y);
      if (!larguraChar) larguraChar = medida.getBoundingClientRect().width / 40;
      // a pré-visualização rola a margem dos números junto com o texto, e aqui ela fica: com a mesma rolagem (mais o recuo
      // do textarea), cada letra fica onde estava; a do cursor, se cairia sob a margem, fica na beira do texto
      const cx = coluna(linhas[l]!, pos - inicios[l]!) * larguraChar;
      const mesma = x > 0 ? x + RECUO_TEXTO : 0;
      const esquerda = larguraChar > 0 ? Math.max(0, Math.min(mesma, cx)) : mesma; // escondido, sem medida: só a mesma rolagem
      if (ta.clientHeight > 0) {
        [ta.scrollTop, ta.scrollLeft] = [topo, esquerda];
        const yl = MARGEM + l * ALTURA;
        const fora = yl < ta.scrollTop || yl + ALTURA > ta.scrollTop + ta.clientHeight || cx < ta.scrollLeft || cx + larguraChar > ta.scrollLeft + ta.clientWidth;
        if (fora) revelar(pos); // só se o cursor não ficou à vista: senão o texto não sai do lugar
      } else rolagemPendente = [topo, esquerda];
      aoMoverCursor();
      agendar();
    },
    texto: () => ta.value,
    definirTexto(t) {
      const d = diferenca(ta.value, t);
      if (!d) return;
      // só o trecho que mudou: o cursor e a rolagem ficam onde estavam (o cursor anda junto se o trecho vem antes dele). Vem de
      // fora (o disco, descartar), talvez sem o foco no texto: setRangeText, e não o navegador (que escreve onde está o foco)
      const [antes, topo, esquerda] = [selecao(), ta.scrollTop, ta.scrollLeft];
      ta.setRangeText(d.depois, d.inicio, d.inicio + d.antes.length, 'preserve');
      [ta.scrollTop, ta.scrollLeft] = [topo, esquerda];
      h.registrar(t, antes, selecao(), 'outro'); // como no VS Code, a troca é um passo: Ctrl+Z traz de volta o texto de antes
      soltarTrecho();
      relinhar(t);
      colorirAgora();
      marcarAgora();
      if (!busca.hidden) recontar();
    },
    definirReferencia(r, d) {
      // a cada releitura ela vem de novo, quase sempre igual: aí o botão fica
      if (r?.length !== referencia?.length || r?.some((l, i) => l !== referencia![i])) soltarTrecho();
      referencia = r;
      desfaz = d;
      marcarAgora();
    },
    definirSoLeitura(sim) {
      if (ta.readOnly === sim) return;
      ta.readOnly = sim;
      raiz.classList.toggle('ed-so-leitura', sim);
      pintarTrecho(); // só leitura: sem "Desfazer este trecho"
      ta.setAttribute('aria-label', sim ? `Texto de ${o.nome}, não dá para salvar` : `Texto de ${o.nome}, editando`);
    },
    irParaMudanca,
    desenhar: agendar,
    destruir() {
      vivo = false;
      clearTimeout(timerCores);
      clearTimeout(timerMarcas);
      clearTimeout(timerMouse);
      clearTimeout(timerBusca);
      if (quadro) cancelAnimationFrame(quadro);
      window.removeEventListener('keydown', aoTeclarNaPagina, true);
      document.removeEventListener('selectionchange', aoSelecionar);
      tamanho.disconnect();
      regua.destruir();
      pararTeclas();
    },
  };
}
