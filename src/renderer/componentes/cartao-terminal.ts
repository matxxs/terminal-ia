// Cartão de um terminal: cabeçalho fino (logo, título, status em texto, botões) e o xterm logo abaixo;
// a digitação vai direto no xterm.
// O xterm é carregado com import() dentro de montarCartao: este módulo continua carregável em Node.
import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { Api } from '../../shared/api.ts';
import type { EstadoTerminal } from '../../shared/eventos.ts';
import type { TerminalReg } from '../../main/db.ts';
import { TEXTO_SEM_ESTADO, textoDoEstado } from './estado-texto.ts';
import { temaXterm } from './xterm-tema.ts';
import { logoCli } from './logo-cli.ts';
import { abrirModal } from './modal.ts';
import { avisar } from './avisos.ts';
import { EVENTO_TEMA } from '../tema.ts';
import {
  aceitaEntrada, aposReproducao, atalhoAreaTransferencia, deveRedimensionar, dicaDoTerminal, ehRespostaAutomatica,
  estadoAoMontar, notaDoEstado, precisaConfirmarFechar, rotuloRecolher, type Tamanho,
} from '../telas/terminais-logica.ts';

export { textoDoEstado } from './estado-texto.ts';

export interface GanchosCartao {
  estadoInicial?: EstadoTerminal | null;
  /** Criado agora: a reprodução é recente e as respostas automáticas do xterm seguem para o PTY. */
  novo?: boolean;
  aoPedirRecolher?: (recolher: boolean) => void;
  aoPedirMaximizar?: (maximizar: boolean) => void;
  /** O estado lido junto com a reprodução (ao montar) mudou o estado do cartão. */
  aoSincronizarEstado?: (anterior: EstadoTerminal | null, novo: EstadoTerminal) => void;
}

export interface Cartao {
  el: HTMLElement;
  atualizarEstado(e: EstadoTerminal): void;
  ajustar(): void;
  receberDados(dados: string): void;
  estado(): EstadoTerminal | null;
  recolhido(): boolean;
  definirRecolhido(v: boolean): void;
  maximizado(): boolean;
  definirMaximizado(v: boolean): void;
  focarRecolher(): void;
  /** Foco no xterm (se ainda carrega, assim que abrir); recolhido ou com falha, no botão Recolher. */
  focarTerminal(): void;
  destruir(): void;
}

const NS = 'http://www.w3.org/2000/svg';
const ICONES = {
  recolher: 'M5 12h14',
  expandir: 'M12 5v14M5 12h14',
  maximizar: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  restaurar: 'M9 4v5H4M15 4v5h5M15 20v-5h5M9 20v-5H4',
  fechar: 'M6 6l12 12M18 6L6 18',
};
const ATRASO_AJUSTE_MS = 100;
const EH_WINDOWS = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

function trocarIcone(b: HTMLButtonElement, d: string): void {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'icone');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  b.replaceChildren(s);
}

/** Só ícone à vista: o nome vai no aria-label e, igual, na dica do mouse (title). */
function rotular(b: HTMLButtonElement, rotulo: string): void {
  b.setAttribute('aria-label', rotulo);
  b.title = rotulo;
}

function botaoIcone(rotulo: string, d: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ct-btn';
  rotular(b, rotulo);
  trocarIcone(b, d);
  return b;
}

/** Copia pelo evento copy (execCommand): funciona com as permissões web negadas, ao contrário de navigator.clipboard. */
function copiarTexto(texto: string): void {
  if (!texto) return;
  const aoCopiar = (e: ClipboardEvent): void => {
    e.clipboardData?.setData('text/plain', texto);
    e.preventDefault();
  };
  document.addEventListener('copy', aoCopiar, true);
  try { document.execCommand('copy'); } catch { /* sem área de transferência: ignora */ }
  finally { document.removeEventListener('copy', aoCopiar, true); }
}

function temaAtual() {
  const css = getComputedStyle(document.documentElement);
  return temaXterm((token) => css.getPropertyValue(token), document.documentElement.style.colorScheme === 'light');
}

export function montarCartao(t: TerminalReg, api: Api, aoFechar: () => void, ganchos: GanchosCartao = {}): Cartao {
  let estadoAtual: EstadoTerminal | null = ganchos.estadoInicial ?? null;
  let recolhido = false;
  let maximizado = false;
  let destruido = false;
  let fechando = false;
  let term: Terminal | null = null;
  let fit: FitAddon | null = null;
  let vivo = false; // reprodução já escrita: dados novos vão direto ao xterm
  let falhou = false;
  let pendentes: string[] = [];
  let ultimoTamanho: Tamanho | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ignorarRespostas = false;
  let focarAoAbrir = false;
  const base = `ct-${t.id}`;

  const el = document.createElement('div');
  el.className = 'ct';
  el.setAttribute('role', 'listitem');
  el.dataset.terminal = t.id;

  // Cabeçalho de uma linha: logo, "#N · CLI", status (ponto e texto) e os botões à direita.
  const cab = document.createElement('div');
  cab.className = 'ct-cab';
  const logo = logoCli(t.tipo, 'ct-logo');
  const info = document.createElement('div');
  info.className = 'ct-info';
  const titulo = document.createElement('h2');
  titulo.className = 'ct-titulo';
  titulo.id = `${base}-titulo`;
  titulo.title = t.titulo;
  const partes = /^(\d+)( · .*)$/.exec(t.titulo);
  if (partes) {
    // "#1" nunca encolhe; " · Claude Code" encolhe e, em cartão estreito, fica só para o leitor de tela
    // (o logo já mostra a CLI). O leitor lê o mesmo título dos botões: "1 · Claude Code".
    const num = document.createElement('span');
    num.className = 'ct-num';
    const cerquilha = document.createElement('span');
    cerquilha.setAttribute('aria-hidden', 'true');
    cerquilha.textContent = '#';
    num.append(cerquilha, document.createTextNode(partes[1]!));
    const cli = document.createElement('span');
    cli.className = 'ct-cli';
    cli.textContent = partes[2]!;
    titulo.append(num, cli);
  } else {
    titulo.textContent = t.titulo;
  }
  const estadoEl = document.createElement('p');
  const ponto = document.createElement('span');
  ponto.className = 'ct-ponto';
  ponto.setAttribute('aria-hidden', 'true');
  const estadoTexto = document.createElement('span');
  estadoTexto.className = 'ct-estado-texto';
  estadoEl.append(ponto, estadoTexto);
  info.append(titulo, estadoEl);

  const botoes = document.createElement('div');
  botoes.className = 'ct-botoes';
  const btnRecolher = botaoIcone(rotuloRecolher(t.titulo, false), ICONES.recolher);
  btnRecolher.setAttribute('aria-expanded', 'true');
  btnRecolher.setAttribute('aria-controls', `${base}-corpo`);
  const btnMax = botaoIcone(`Maximizar ${t.titulo}`, ICONES.maximizar);
  btnMax.setAttribute('aria-pressed', 'false');
  const btnFechar = botaoIcone(`Fechar ${t.titulo}`, ICONES.fechar);
  botoes.append(btnRecolher, btnMax, btnFechar);
  cab.append(logo, info, botoes);

  // Os botões do cabeçalho vêm antes do xterm na ordem do DOM: o xterm captura Tab.
  const corpo = document.createElement('div');
  corpo.className = 'ct-corpo';
  corpo.id = `${base}-corpo`;
  const caixaXterm = document.createElement('div');
  caixaXterm.className = 'ct-xterm-caixa';
  const area = document.createElement('div');
  area.className = 'ct-xterm';
  area.setAttribute('role', 'group');
  area.setAttribute('aria-label', `Terminal ${t.titulo}`);
  // O xterm fica com Tab (as CLIs precisam dele); a saída por teclado é F6, anunciada ao entrar.
  const dica = document.createElement('span');
  dica.className = 'so-leitor';
  dica.id = `${base}-dica`;
  caixaXterm.append(dica, area);
  // Terminal que não roda mais: faixa compacta acima do xterm explicando como continuar.
  const nota = document.createElement('p');
  nota.className = 'ct-nota';
  nota.id = `${base}-nota`;
  nota.hidden = true;
  corpo.append(nota, caixaXterm);
  el.append(cab, corpo);

  const pintarEstado = (): void => {
    const texto = estadoAtual ? textoDoEstado(estadoAtual) : TEXTO_SEM_ESTADO;
    estadoTexto.textContent = texto;
    estadoEl.title = texto; // inteiro, se o cabeçalho estreito cortar com reticências
    estadoEl.className = `ct-estado ct-estado-${estadoAtual ?? 'nenhum'}`;
    const explicacao = notaDoEstado(estadoAtual);
    nota.textContent = explicacao ?? '';
    nota.hidden = explicacao === null;
    // Encerrado ou indisponível: o xterm não manda digitação (o main já ignora id sem PTY), e quem entra
    // nele ouve a nota e que é só leitura.
    const vivo = aceitaEntrada(estadoAtual);
    dica.textContent = dicaDoTerminal(vivo);
    const descricao = explicacao === null ? dica.id : `${nota.id} ${dica.id}`;
    area.setAttribute('aria-describedby', descricao);
    term?.textarea?.setAttribute('aria-describedby', descricao);
    if (term) term.options.disableStdin = !vivo;
  };
  pintarEstado();

  const ajustar = (): void => {
    if (!term || !fit || destruido || recolhido) return;
    if (area.clientWidth === 0 || area.clientHeight === 0) return; // escondido: nunca manda tamanho 0
    try { fit.fit(); } catch { return; }
    const novo = { cols: term.cols, rows: term.rows };
    if (!deveRedimensionar(ultimoTamanho, novo)) return;
    ultimoTamanho = novo;
    api.terminais.redimensionar(t.id, novo.cols, novo.rows);
  };
  const agendarAjuste = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; ajustar(); }, ATRASO_AJUSTE_MS);
  };
  const observador = new ResizeObserver(() => agendarAjuste());
  observador.observe(area);
  const aoTema = (): void => { if (term) term.options.theme = temaAtual(); };
  document.addEventListener(EVENTO_TEMA, aoTema);

  const definirRecolhido = (v: boolean): void => {
    recolhido = v;
    corpo.hidden = v;
    el.classList.toggle('ct-recolhido', v);
    btnRecolher.setAttribute('aria-expanded', String(!v));
    rotular(btnRecolher, rotuloRecolher(t.titulo, v));
    trocarIcone(btnRecolher, v ? ICONES.expandir : ICONES.recolher);
    if (!v) agendarAjuste();
  };
  const definirMaximizado = (v: boolean): void => {
    maximizado = v;
    el.classList.toggle('ct-max', v);
    btnMax.setAttribute('aria-pressed', String(v));
    trocarIcone(btnMax, v ? ICONES.restaurar : ICONES.maximizar);
    agendarAjuste();
  };

  btnRecolher.addEventListener('click', () => {
    if (ganchos.aoPedirRecolher) ganchos.aoPedirRecolher(!recolhido); else definirRecolhido(!recolhido);
  });
  btnMax.addEventListener('click', () => {
    if (ganchos.aoPedirMaximizar) ganchos.aoPedirMaximizar(!maximizado); else definirMaximizado(!maximizado);
  });
  btnFechar.addEventListener('click', () => { void pedirFechar(); });
  // Clique no cabeçalho, na nota ou na margem do cartão também leva ao terminal (o clique no próprio
  // xterm já foca; nos botões, cada um faz a sua ação).
  el.addEventListener('mousedown', (e) => {
    if (recolhido || !term || e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest('button, .xterm')) return;
    e.preventDefault();
    term.focus();
  });

  async function pedirFechar(): Promise<void> {
    if (fechando || destruido) return;
    if (precisaConfirmarFechar(estadoAtual)) {
      let confirmou = false;
      const corpoModal = document.createElement('p');
      corpoModal.className = 'ct-confirmar';
      corpoModal.textContent = 'O processo deste terminal será encerrado e o que estiver rodando nele para. Para só tirar da frente, use Recolher.';
      await abrirModal({
        titulo: `Fechar ${t.titulo}?`, corpo: corpoModal,
        acoes: [
          { rotulo: 'Cancelar', aoClicar: () => {} },
          { rotulo: 'Fechar terminal', primaria: true, aoClicar: () => { confirmou = true; } },
        ],
      });
      if (!confirmou || destruido) return;
    }
    fechando = true;
    let r: Awaited<ReturnType<Api['terminais']['fechar']>>;
    try { r = await api.terminais.fechar(t.id); } catch { r = { ok: false, erro: 'Não foi possível fechar o terminal.' }; }
    fechando = false;
    if (!r.ok) { avisar(r.erro, 'erro'); return; }
    aoFechar();
  }

  const falhar = (): void => {
    falhou = true;
    pendentes = [];
    const p = document.createElement('p');
    p.className = 'ct-falha';
    p.textContent = 'Não foi possível carregar o terminal. Feche esta tela e abra de novo.';
    area.replaceChildren(p);
  };

  void (async () => {
    let xterm: typeof import('@xterm/xterm');
    let addonFit: typeof import('@xterm/addon-fit');
    try {
      [xterm, addonFit] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
    } catch {
      if (!destruido) falhar();
      return;
    }
    if (destruido) return;
    let novoTerm: Terminal;
    try {
      const css = getComputedStyle(document.documentElement);
      novoTerm = new xterm.Terminal({
        fontFamily: css.getPropertyValue('--fonte-mono').trim() || 'monospace',
        fontSize: 13,
        scrollback: 5000,
        cursorBlink: false,
        disableStdin: !aceitaEntrada(estadoAtual),
        theme: temaAtual(),
        ...(EH_WINDOWS ? { windowsPty: { backend: 'conpty' as const } } : {}),
      });
      const f = new addonFit.FitAddon();
      novoTerm.loadAddon(f);
      novoTerm.open(area);
      novoTerm.textarea?.setAttribute('aria-label', `Entrada do terminal ${t.titulo}`);
      novoTerm.textarea?.setAttribute('aria-describedby', area.getAttribute('aria-describedby') ?? dica.id);
      // F6/Shift+F6 não vão para o PTY: a tela move o foco (ouvinte de teclado no documento).
      // Ctrl+Shift+C copia a seleção; Ctrl+Shift+V deixa o navegador colar (o evento paste do xterm
      // faz o mesmo que term.paste). A API navigator.clipboard fica negada pelas permissões do main.
      novoTerm.attachCustomKeyEventHandler((ev) => {
        if (ev.key === 'F6') return false;
        const atalho = atalhoAreaTransferencia(ev);
        if (!atalho) return true;
        if (atalho === 'copiar' && ev.type === 'keydown') {
          ev.preventDefault();
          copiarTexto(novoTerm.getSelection());
        }
        return false;
      });
      novoTerm.onData((d) => {
        if (!aceitaEntrada(estadoAtual)) return;
        // Durante a reprodução de um terminal antigo, só as respostas automáticas do xterm são descartadas.
        if (ignorarRespostas && ehRespostaAutomatica(d)) return;
        api.terminais.escrever(t.id, d);
      });
      term = novoTerm;
      fit = f;
    } catch {
      falhar();
      return;
    }
    ajustar();
    // Pedido de foco feito enquanto carregava: só se o foco não saiu do cartão nesse meio-tempo.
    if (focarAoAbrir && !recolhido && document.activeElement === btnRecolher) novoTerm.focus();
    focarAoAbrir = false;
    let reproducao = '';
    let instantaneo: EstadoTerminal | null = null;
    try {
      const r = await api.terminais.reproduzir(t.id);
      reproducao = typeof r?.dados === 'string' ? r.dados : '';
      instantaneo = r?.estado ?? null;
    } catch { reproducao = ''; }
    if (destruido) return; // destruir() já descartou o xterm
    // Estado lido no main junto com os dados: corrige "sem status" após recarregar a janela e marca
    // como encerrado o terminal sem PTY (app reaberto).
    const anterior = estadoAtual;
    const sincronizado = estadoAoMontar(anterior, instantaneo);
    if (sincronizado && sincronizado !== anterior) {
      estadoAtual = sincronizado;
      pintarEstado();
      ganchos.aoSincronizarEstado?.(anterior, sincronizado);
    }
    if (reproducao) {
      // Reprodução de um terminal antigo pode conter perguntas ao terminal (ex.: posição do cursor) já
      // respondidas: o xterm responderia de novo e o texto apareceria como digitado na CLI.
      if (ganchos.novo) novoTerm.write(reproducao);
      else { ignorarRespostas = true; novoTerm.write(reproducao, () => { ignorarRespostas = false; }); }
    }
    for (const p of aposReproducao(reproducao, pendentes)) novoTerm.write(p);
    pendentes = [];
    vivo = true;
  })();

  return {
    el,
    atualizarEstado(e) { estadoAtual = e; pintarEstado(); },
    ajustar,
    receberDados(dados) {
      if (destruido || falhou) return;
      if (vivo && term) term.write(dados); else pendentes.push(dados);
    },
    estado: () => estadoAtual,
    recolhido: () => recolhido,
    definirRecolhido,
    maximizado: () => maximizado,
    definirMaximizado,
    focarRecolher: () => btnRecolher.focus(),
    focarTerminal() {
      if (recolhido || falhou) { btnRecolher.focus(); return; }
      if (term) { term.focus(); return; }
      // xterm ainda carregando: foca ao abrir; até lá o foco fica no cartão (botão Recolher).
      focarAoAbrir = true;
      btnRecolher.focus();
    },
    destruir() {
      if (destruido) return;
      destruido = true;
      vivo = false;
      pendentes = [];
      if (timer) clearTimeout(timer);
      timer = null;
      observador.disconnect();
      document.removeEventListener(EVENTO_TEMA, aoTema);
      try { term?.dispose(); } catch { /* ignora */ }
      term = null;
      fit = null;
    },
  };
}
