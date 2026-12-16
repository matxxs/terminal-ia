// Painel somente leitura de um subagente do Claude: título, X e um xterm que recebe o texto já formatado pelo main.
// O texto vem de fora. Só letras e cores chegam ao xterm (quebra-linha.ts), e nada aqui fala com um PTY: ninguém ouve o
// onData, e com disableStdin o xterm nem responderia às perguntas (posição do cursor, cores) que o texto trouxesse.
// O xterm é carregado com import(), na primeira vez que o painel aparece: este módulo continua carregável em Node.
import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { atalhos } from '../atalhos-registro.ts';
import { EVENTO_TEMA } from '../tema.ts';
import { dicaDoSubagente, teclaDoPainel } from '../telas/subagentes-logica.ts';
import { copiarTexto } from './copiar.ts';
import { temaAtual } from './corpo-terminal.ts';
import { el } from './dom.ts';
import { botao, ICONES, rotular } from './pecas.ts';
import { acharLugar, criarQuebrador, LARGURAS, marcarLugar, textoMarcado } from './quebra-linha.ts';
import { avisarDesenho, prepararPausa } from './xterm-pausa.ts';

export interface PainelSubagente {
  id: string;
  el: HTMLElement;
  /** O falado traz o nome do Claude, que muda com a conversa. */
  definirTitulo(t: { visivel: string; falado: string }): void;
  receber(texto: string): void;
  /** Em outra página da coluna: não ocupa espaço e continua recebendo texto. */
  definirAVista(v: boolean): void;
  /** Foco no texto; se o xterm ainda carrega, no X até ele abrir. */
  focar(): void;
  focoNoTexto(): boolean;
  /** Com algum texto, como no terminal. */
  temSelecao(): boolean;
  /** Copia a seleção, com cada parágrafo numa linha só, e a desfaz. */
  copiar(): void;
  limparSelecao(): void;
  destruir(): void;
}

const ATRASO_AJUSTE_MS = 100;

/** O alto do painel: o nome do subagente, "somente leitura" e o X. */
function criarCabeca(aoFechar: () => void): { cabeca: HTMLElement; titulo: HTMLElement; x: HTMLButtonElement } {
  const cabeca = el('div', 'sa-cab');
  const titulo = el('h2', 'sa-titulo');
  titulo.dir = 'auto';
  const estado = el('p', 'sa-estado');
  estado.append(el('span', 'sa-trabalhando', 'Trabalhando · '), 'somente leitura');
  const x = botao('btn-icone', '', ICONES.fechar);
  // O segundo clique de um clique duplo cairia no X do painel que subiu para o lugar deste.
  x.addEventListener('click', (e) => { if (e.detail < 2) aoFechar(); });
  cabeca.append(titulo, estado, x);
  return { cabeca, titulo, x };
}

/** O xterm do painel, ainda fora da página: só mostra, sem teclado nem cursor. */
function criarTerminal(Xterm: typeof Terminal): Terminal {
  return new Xterm({
    fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--fonte-mono').trim() || 'monospace',
    fontSize: 13, scrollback: 5000, cursorBlink: false, cursorInactiveStyle: 'none', disableStdin: true, theme: temaAtual(),
    allowProposedApi: true, // unicode
  });
}

export function montarPainelSubagente(id: string, aoFechar: () => void): PainelSubagente {
  let destruido = false;
  let falhou = false;
  let pedido = false; // o xterm já foi pedido
  let focarAoAbrir = false;
  let falado = '';
  let term: Terminal | null = null;
  let fit: FitAddon | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const quebrador = criarQuebrador();
  let refazendo = false;
  let esperando = ''; // o que chegou enquanto a tela era refeita

  const raiz = el('div', 'sa-painel');
  raiz.id = id;
  raiz.hidden = true; // até a coluna dizer quem está à vista
  raiz.setAttribute('role', 'group');
  const { cabeca, titulo, x } = criarCabeca(aoFechar);
  const caixa = el('div', 'ct-xterm-caixa');
  const dica = el('span', 'so-leitor');
  dica.id = `${id}:dica`;
  const pintarDica = (): void => { dica.textContent = dicaDoSubagente(atalhos.mapa()); };
  pintarDica();
  const pararDicas = atalhos.aoMudar(pintarDica);
  const area = el('div', 'ct-xterm');
  caixa.append(dica, area);
  raiz.append(cabeca, caixa);

  const marcado = (): string => (term ? textoMarcado(term) : '');
  const copiar = (): void => { if (copiarTexto(marcado())) term?.clearSelection(); };
  // O copiar do navegador (Ctrl+Insert) não passa pelos atalhos, e o xterm copiaria as quebras da tela ou uma seleção em branco.
  const aoCopiar = (e: ClipboardEvent): void => {
    e.stopPropagation();
    const texto = marcado();
    if (texto.trim() === '') return;
    e.clipboardData?.setData('text/plain', texto);
    e.preventDefault();
  };
  caixa.addEventListener('copy', aoCopiar, true);

  const encaixar = (): void => { try { fit?.fit(); } catch { /* ainda sem medida: o próximo ajuste resolve */ } };
  const ajustar = (): void => {
    if (!term || refazendo || area.clientWidth === 0 || area.clientHeight === 0) return;
    const cols = fit?.proposeDimensions()?.cols;
    if (cols && cols !== term.cols) refazer(term); else encaixar();
  };
  /** Dispõe todo o texto na largura atual. Quem rolou para cima continua vendo o mesmo trecho. */
  function refazer(t: Terminal): void {
    refazendo = true;
    t.write('', () => { // depois do que já foi mandado
      if (destruido) return;
      const tela = t.buffer.active;
      const lugar = tela.viewportY < tela.baseY ? marcarLugar(tela, tela.viewportY) : null;
      encaixar();
      t.write(quebrador.refazer(t.cols), () => {
        if (destruido) return;
        if (lugar) t.scrollToLine(acharLugar(tela, lugar));
        refazendo = false;
        const texto = esperando;
        esperando = '';
        if (texto) receber(texto);
        ajustar(); // a área pode ter mudado de novo
      });
    });
  }
  function receber(texto: string): void {
    if (falhou) return;
    if (refazendo) { esperando += texto; return; }
    const saida = quebrador.escrever(texto, term?.rows ?? 0);
    if (!term) return;
    if (saida === null) refazer(term); else term.write(saida);
  }
  const observador = new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(ajustar, ATRASO_AJUSTE_MS);
  });
  observador.observe(area);
  const aoTema = (): void => { if (term) term.options.theme = temaAtual(); };
  document.addEventListener(EVENTO_TEMA, aoTema);

  const pintarSaida = (): void => {
    // Com o foco nela, o leitor de tela falaria cada nome novo da conversa: o rótulo espera o foco sair.
    const saida = term?.textarea;
    if (saida && saida !== document.activeElement) saida.setAttribute('aria-label', `Saída: ${falado}`);
  };

  /** Para o xterm: true deixa a tecla com ele, que só serve para rolar. */
  const aoTeclarNoTexto = (ev: KeyboardEvent): boolean => {
    if (!atalhos.filtroXterm(ev)) return false;
    const tecla = teclaDoPainel(ev);
    if (tecla === 'copiar') { ev.preventDefault(); if (ev.type === 'keydown') copiar(); }
    return tecla === 'rolar';
  };

  async function abrir(): Promise<void> {
    try {
      const [xterm, addonFit] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
      if (destruido) return;
      const novo = criarTerminal(xterm.Terminal);
      term = novo;
      fit = new addonFit.FitAddon();
      novo.loadAddon(fit);
      novo.unicode.register(LARGURAS);
      novo.unicode.activeVersion = LARGURAS.version;
      novo.open(area);
      prepararPausa(novo);
      novo.attachCustomKeyEventHandler(aoTeclarNoTexto);
      novo.textarea?.setAttribute('aria-describedby', dica.id);
      novo.textarea?.addEventListener('blur', pintarSaida);
      pintarSaida();
      refazer(novo);
      if (focarAoAbrir && document.activeElement === x) novo.focus();
    } catch {
      if (destruido) return;
      falhou = true;
      area.replaceChildren(el('p', 'ct-falha', 'Não foi possível carregar a saída do subagente.'));
    }
  }

  return {
    id,
    el: raiz,
    definirTitulo(t) {
      if (t.falado === falado) return;
      falado = t.falado;
      titulo.textContent = titulo.title = t.visivel; // a dica do mouse o mostra inteiro quando o CSS corta
      raiz.setAttribute('aria-label', falado);
      rotular(x, `Fechar painel: ${falado}`);
      pintarSaida();
    },
    receber,
    definirAVista(v) {
      raiz.hidden = !v;
      avisarDesenho(raiz);
      if (!v || pedido) return;
      pedido = true;
      void abrir();
    },
    focar() {
      if (term && !falhou) { term.focus(); return; }
      focarAoAbrir = true;
      x.focus();
    },
    focoNoTexto: () => caixa.contains(document.activeElement),
    temSelecao: () => marcado().trim() !== '',
    copiar,
    limparSelecao() { term?.clearSelection(); },
    destruir() {
      destruido = true;
      pararDicas();
      clearTimeout(timer);
      observador.disconnect();
      document.removeEventListener(EVENTO_TEMA, aoTema);
      try { term?.dispose(); } catch { /* ignora */ }
      term = null;
      fit = null;
      raiz.remove();
    },
  };
}
