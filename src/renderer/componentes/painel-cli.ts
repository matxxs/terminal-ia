// Painel de uma CLI: um cabeçalho fino e todos os terminais dela empilhados na mesma área, com um à vista. Os
// outros ficam invisíveis e inertes, mas com o mesmo tamanho: trocar de terminal não redimensiona nenhum PTY.
import type { TipoCli } from '../../shared/eventos.ts';
import { ROTULO_CLI, nomeAutomatico } from '../../shared/nome-terminal.ts';
import { rotuloDoTitulo, type ModeloPainel } from '../telas/paineis-logica.ts';
import { rotuloRecolher } from '../telas/terminais-logica.ts';
import type { CorpoTerminal } from './corpo-terminal.ts';
import { idDaAba, montarFila } from './fila-terminais.ts';
import { logoCli } from './logo-cli.ts';
import { icone, montarEstado, montarNome, pintarEstado, pintarNumero, span } from './pecas-painel.ts';

export interface GanchosPainel {
  /** Terminal escolhido na fila: a tela o mostra e leva o foco a ele. */
  aoEscolher: (id: string) => void;
  /** Título clicado, ou Esc na fila: abrir ou fechar a fila de terminais. */
  aoPedirFila: (abrir: boolean) => void;
  aoPedirRecolher: (recolher: boolean) => void;
  aoPedirMaximizar: (maximizar: boolean) => void;
}

export interface PainelCli {
  el: HTMLElement;
  adicionar(corpo: CorpoTerminal): void;
  /** Reflete o modelo: solta os terminais que fecharam, mostra o da vista e atualiza cabeçalho e fila. */
  pintar(m: ModeloPainel, filaAberta: boolean): void;
  recolhido(): boolean;
  definirRecolhido(v: boolean): void;
  definirMaximizado(v: boolean): void;
  /** Título, que abre a fila; com um terminal só, o Recolher. */
  focarCabecalho(): void;
  /** Xterm à vista; com o painel recolhido, o cabeçalho. */
  focarTerminal(): void;
  destruir(): void;
}

const ICONES = {
  renomear: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  recolher: 'M6 15l6-6 6 6',
  expandir: 'M6 9l6 6 6-6',
  seta: 'M9 6l6 6-6 6',
  maximizar: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  restaurar: 'M9 4v5H4M15 4v5h5M15 20v-5h5M9 20v-5H4',
  fechar: 'M6 6l12 12M18 6L6 18',
};

/** Só ícone à vista: o nome vai no aria-label e, igual, na dica do mouse (title). */
function rotular(b: HTMLButtonElement, rotulo: string): void {
  b.setAttribute('aria-label', rotulo);
  b.title = rotulo;
}

function botaoIcone(rotulo: string, d: string, aoClicar: (e: MouseEvent) => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ct-btn';
  rotular(b, rotulo);
  b.append(icone(d));
  b.addEventListener('click', aoClicar);
  return b;
}

export function montarPainel(tipo: TipoCli, ganchos: GanchosPainel): PainelCli {
  const rotulo = ROTULO_CLI[tipo];
  const corpos = new Map<string, CorpoTerminal>();
  let vista = '';
  let tituloPintado = '';
  let filaAberta = false;
  let recolhido = false;
  let maximizado = false;
  const naVista = (): CorpoTerminal | undefined => corpos.get(vista);
  const renomeia = !nomeAutomatico(tipo); // o nome do Claude vem da conversa
  const renomear = (): void => { if (renomeia) void naVista()?.renomear(); };

  const el = document.createElement('div');
  el.className = 'ct';
  el.setAttribute('role', 'listitem');
  el.dataset.painel = tipo;

  // Cabeçalho: logo, título, status do terminal à vista e ações. Com um terminal, o título é "Claude Code - nome";
  // com 2 ou mais, "Claude Code x2", botão que abre a fila deles à direita, no lugar de "#2 - nome", o da vista.
  const cab = document.createElement('div');
  cab.className = 'ct-cab';
  const cli = document.createElement('h2');
  cli.className = 'ct-cli';
  const unico = montarNome('ct-unico', span('ct-cli-nome', rotulo));
  const btnTitulo = document.createElement('button');
  btnTitulo.type = 'button';
  btnTitulo.className = 'ct-btn-titulo';
  btnTitulo.id = `ct-${tipo}-titulo`;
  btnTitulo.hidden = true;
  btnTitulo.setAttribute('aria-expanded', 'false');
  btnTitulo.setAttribute('aria-controls', `ct-${tipo}-fila`);
  const quantidade = span('ct-qtd');
  const marca = span('ct-marca', '!');
  btnTitulo.append(span('ct-cli-nome', rotulo), quantidade, marca, icone(ICONES.seta));
  btnTitulo.addEventListener('click', () => ganchos.aoPedirFila(!filaAberta));
  // Esc fecha primeiro a fila, como dentro dela; com a fila fechada, segue para a tela (restaurar o maximizado).
  btnTitulo.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !filaAberta) return;
    e.preventDefault();
    e.stopPropagation();
    ganchos.aoPedirFila(false);
  });
  cli.append(unico.el, btnTitulo);

  const info = document.createElement('div');
  info.className = 'ct-info';
  const titulo = document.createElement('p');
  titulo.className = 'ct-titulo';
  const tituloNumero = span('ct-num');
  const tituloNome = montarNome('ct-titulo-nome', tituloNumero);
  titulo.append(span('so-leitor', 'Terminal '), tituloNome.el);
  const estado = document.createElement('p');
  montarEstado(estado);
  const fila = montarFila(`ct-${tipo}-fila`, btnTitulo.id, {
    aoEscolher: ganchos.aoEscolher,
    aoRenomear: renomear,
    aoPedirFechar: () => ganchos.aoPedirFila(false),
  });
  info.append(titulo, fila.el, estado);

  const botoes = document.createElement('div');
  botoes.className = 'ct-botoes';
  const btnRenomear = botaoIcone('', ICONES.renomear, renomear);
  const btnRecolher = botaoIcone(rotuloRecolher(rotulo, false), ICONES.recolher, () => ganchos.aoPedirRecolher(!recolhido));
  btnRecolher.setAttribute('aria-expanded', 'true');
  btnRecolher.setAttribute('aria-controls', `ct-${tipo}-pilha`);
  const btnMax = botaoIcone(`Maximizar ${rotulo}`, ICONES.maximizar, () => ganchos.aoPedirMaximizar(!maximizado));
  btnMax.setAttribute('aria-pressed', 'false');
  // Ao fechar, o X continua debaixo do mouse, já valendo para outro terminal (deste painel ou do vizinho): o
  // segundo clique de um clique duplo não conta. Pelo teclado, detail é 0.
  const btnFechar = botaoIcone('', ICONES.fechar, (e) => { if (e.detail < 2) void naVista()?.pedirFechar(); });
  if (renomeia) botoes.append(btnRenomear);
  botoes.append(btnRecolher, btnMax, btnFechar);
  cab.append(logoCli(tipo, 'ct-logo'), cli, info, botoes);

  // Os botões do cabeçalho vêm antes do xterm na ordem do DOM: o xterm captura Tab.
  const pilha = document.createElement('div');
  pilha.className = 'ct-pilha';
  pilha.id = `ct-${tipo}-pilha`;
  el.append(cab, pilha);

  for (const e of [unico.el, titulo]) e.addEventListener('dblclick', renomear);
  // Clique no cabeçalho, na nota ou na margem do painel também leva ao terminal (o clique no próprio xterm
  // já foca; nos botões, cada um faz a sua ação).
  el.addEventListener('mousedown', (e) => {
    const corpo = naVista();
    if (recolhido || !corpo?.pronto() || e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest('button, .xterm')) return;
    e.preventDefault();
    corpo.focar();
  });

  const focarCabecalho = (): void => { (btnTitulo.hidden ? btnRecolher : btnTitulo).focus(); };

  const trocarIcone = (b: HTMLButtonElement, d: string): void => { b.replaceChildren(icone(d)); };

  return {
    el,
    adicionar(corpo) {
      corpos.set(corpo.reg().id, corpo);
      pilha.append(corpo.el);
    },
    pintar(m, abrirFila) {
      for (const [k, corpo] of corpos) {
        if (m.itens.some((i) => i.id === k)) continue;
        corpo.destruir();
        corpo.el.remove();
        corpos.delete(k);
      }
      vista = m.vista.id;
      const total = m.itens.length;
      const varios = total >= 2;
      filaAberta = varios && abrirFila;
      for (const [k, corpo] of corpos) corpo.definirAVista(k === vista, filaAberta ? idDaAba(k) : null);
      for (const i of m.itens) corpos.get(i.id)?.definirTitulo(i.titulo);

      // O título deixa de ser botão, ou a fila fecha, com o foco lá: ele fica no cabeçalho.
      const ativo = document.activeElement;
      const semLugar = (!varios && ativo === btnTitulo) || (!filaAberta && fila.el.contains(ativo));
      btnTitulo.hidden = !varios;
      unico.el.hidden = varios;
      if (semLugar) focarCabecalho();
      quantidade.textContent = `x${total}`;
      marca.hidden = m.pedindo === 0;
      rotular(btnTitulo, rotuloDoTitulo(rotulo, total, m.pedindo));
      btnTitulo.setAttribute('aria-expanded', String(filaAberta));
      el.classList.toggle('ct-varios', varios);
      el.classList.toggle('ct-fila-aberta', filaAberta);
      titulo.hidden = filaAberta || !varios;

      const chave = JSON.stringify([m.vista.numero, m.vista.nome, m.vista.titulo]);
      if (chave !== tituloPintado) {
        tituloPintado = chave;
        unico.pintar(m.vista.nome);
        pintarNumero(tituloNumero, m.vista.numero);
        tituloNome.pintar(m.vista.nome);
        for (const e of [unico.el, titulo]) e.title = m.vista.titulo; // inteiro, quando o CSS corta com reticências
        rotular(btnRenomear, `Renomear ${m.vista.titulo}`);
        rotular(btnFechar, `Fechar ${m.vista.titulo}`);
      }
      pintarEstado(estado, m.vista.estado);
      fila.pintar(m, filaAberta); // por último: mede a largura que sobrou
    },
    recolhido: () => recolhido,
    definirRecolhido(v) {
      fila.refazerRolagem(); // a tela muda o painel de lugar em seguida
      recolhido = v;
      pilha.hidden = v;
      el.classList.toggle('ct-recolhido', v);
      btnRecolher.setAttribute('aria-expanded', String(!v));
      rotular(btnRecolher, rotuloRecolher(rotulo, v));
      trocarIcone(btnRecolher, v ? ICONES.expandir : ICONES.recolher);
    },
    definirMaximizado(v) {
      maximizado = v;
      el.classList.toggle('ct-max', v);
      btnMax.setAttribute('aria-pressed', String(v));
      trocarIcone(btnMax, v ? ICONES.restaurar : ICONES.maximizar);
    },
    focarCabecalho,
    focarTerminal() {
      if (recolhido) focarCabecalho(); else naVista()?.focar();
    },
    destruir() {
      fila.destruir();
      for (const corpo of corpos.values()) corpo.destruir();
      corpos.clear();
    },
  };
}
