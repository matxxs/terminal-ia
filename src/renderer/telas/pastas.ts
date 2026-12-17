// Tela "Organizar pastas": a ordem das pastas no menu e o "Remover do app…" de cada uma. Arrastar pelo ⠿, os botões ↑ ↓ e
// Alt+↑ / Alt+↓ com o foco na linha mudam a ordem na hora; o menu segue. As regras estão em pastas-logica.ts.
import type { Projeto } from '../../main/db.ts';
import { avisar } from '../componentes/avisos.ts';
import { el, icone, trocarConteudo } from '../componentes/dom.ts';
import { destinoDoArraste, moverUm, ordenarPorNome, textoPosicao, vizinhaAoRemover } from './pastas-logica.ts';

export interface ContextoPastas {
  /** Na ordem do menu. */
  pastas(): readonly Projeto[];
  /** A lista já na ordem nova: o app grava e redesenha o menu. */
  aoMudarOrdem(lista: readonly Projeto[]): void;
  /** Pergunta antes; devolve se removeu. */
  aoRemover(id: number): Promise<boolean>;
}

export interface TelaPastas {
  /** A lista mudou fora da tela (pasta aberta ou removida pelo menu). */
  pintar(): void;
  limpar(): void;
}

const ICONES = {
  alca: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  subir: 'M12 19V5M6 11l6-6 6 6',
  descer: 'M12 5v14M6 13l6 6 6-6',
};

function botaoIcone(d: string, rotulo: string, dica: string, foco: string): HTMLButtonElement {
  const b = el('button', 'btn-icone');
  b.type = 'button';
  b.dataset.foco = foco;
  b.setAttribute('aria-label', rotulo);
  b.title = dica;
  b.append(icone(d));
  return b;
}

const mesmaOrdem = (a: readonly Projeto[], b: readonly Projeto[]): boolean => a.length === b.length && a.every((p, i) => p.id === b[i]!.id);

function criarTela(): { secao: HTMLElement; lista: HTMLElement; vazio: HTMLElement; porNome: HTMLButtonElement } {
  const secao = el('section', 'og');
  secao.setAttribute('aria-labelledby', 'og-titulo');
  const h1 = el('h1', undefined, 'Organizar pastas');
  h1.id = 'og-titulo';
  const textos = el('div', 'tela-textos');
  textos.append(h1, el('p', 'tela-sub', 'Arraste ou use as setas para mudar a ordem. Vale na hora.'));
  const porNome = el('button', 'btn og-por-nome', 'Ordenar por nome');
  porNome.type = 'button';
  porNome.dataset.foco = 'og-por-nome';
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos, porNome);
  const lista = el('ol', 'og-lista');
  lista.setAttribute('aria-label', 'Pastas, na ordem do menu');
  // Vale com a barra aberta (o "+" ao lado de PASTAS) e recolhida (o "+" depois das pastas).
  const vazio = el('p', 'og-vazio', 'Nenhuma pasta no app. Para abrir uma, use o "+" do menu (Abrir pasta…).');
  secao.append(cabeca, lista, vazio);
  return { secao, lista, vazio, porNome };
}

/** A linha de uma pasta, com os botões e o teclado; o ⠿ (`alca`) só é desenhado aqui. */
function criarLinha(p: Projeto, aoMover: (passo: -1 | 1) => void, aoRemover: () => void): { li: HTMLElement; alca: HTMLElement } {
  const li = el('li', 'og-linha');
  li.dataset.id = String(p.id);
  const alca = el('span', 'og-alca');
  alca.setAttribute('aria-hidden', 'true'); // pelo teclado, os botões e Alt+setas fazem o mesmo
  alca.title = 'Arraste para mudar a ordem';
  alca.append(icone(ICONES.alca));
  const nome = el('span', 'og-nome', p.nome);
  nome.id = `og-nome-${p.id}`;
  const textos = el('span', 'og-textos');
  textos.append(nome, el('span', 'og-caminho', p.caminho));
  const subir = botaoIcone(ICONES.subir, `Subir ${p.nome}`, 'Subir (Alt+↑)', `og-subir-${p.id}`);
  subir.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp');
  const descer = botaoIcone(ICONES.descer, `Descer ${p.nome}`, 'Descer (Alt+↓)', `og-descer-${p.id}`);
  descer.setAttribute('aria-keyshortcuts', 'Alt+ArrowDown');
  subir.addEventListener('click', () => { aoMover(-1); });
  descer.addEventListener('click', () => { aoMover(1); });
  const tirar = el('button', 'btn og-remover', 'Remover do app…');
  tirar.type = 'button';
  tirar.id = `og-remover-${p.id}`;
  tirar.dataset.foco = tirar.id;
  tirar.setAttribute('aria-labelledby', `${tirar.id} ${nome.id}`); // "Remover do app… aurora-studio"
  tirar.addEventListener('click', aoRemover);
  li.append(alca, textos, subir, descer, tirar);
  li.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    aoMover(e.key === 'ArrowUp' ? -1 : 1);
  });
  return { li, alca };
}

export function montarPastas(raiz: HTMLElement, ctx: ContextoPastas): TelaPastas {
  const { secao, lista, vazio, porNome } = criarTela();
  trocarConteudo(raiz, secao);

  let montada = true;
  /** A linha que o ponteiro leva. Ela fica no lugar no DOM (sair dele soltaria o ponteiro): as outras é que andam. */
  let arrasto: { linha: HTMLElement; alca: HTMLElement; ponteiro: number } | null = null;

  /** A ordem nova vale na hora: grava, o menu segue, e o leitor de tela ouve onde a pasta ficou. */
  function aplicar(nova: readonly Projeto[], id: number): void {
    ctx.aoMudarOrdem(nova);
    pintar();
    const i = nova.findIndex((p) => p.id === id);
    if (i >= 0) avisar(textoPosicao(nova[i]!.nome, i, nova.length), 'fala');
  }
  function mover(id: number, passo: -1 | 1): void {
    const atual = ctx.pastas();
    const nova = moverUm(atual, id, passo);
    if (nova !== atual) aplicar(nova, id);
  }

  async function remover(id: number): Promise<void> {
    const vizinha = vizinhaAoRemover(ctx.pastas().map((p) => p.id), id);
    if (!(await ctx.aoRemover(id)) || !montada) return;
    pintar();
    const alvo = vizinha === null ? null : lista.querySelector<HTMLElement>(`[data-foco="og-remover-${vizinha}"]`);
    (alvo ?? porNome).focus();
  }

  /**
   * ↑ na primeira linha e ↓ na última não fazem nada: pela posição de agora, também no meio de um arraste. Na ponta, o botão
   * continua recebendo o foco (que não se perde quando a pasta chega lá).
   */
  function marcarPontas(): void {
    const marcar = (b: Element | null, ponta: boolean): void => { if (ponta) b?.setAttribute('aria-disabled', 'true'); else b?.removeAttribute('aria-disabled'); };
    const linhas = [...lista.children];
    linhas.forEach((l, i) => {
      marcar(l.querySelector('[data-foco^="og-subir-"]'), i === 0);
      marcar(l.querySelector('[data-foco^="og-descer-"]'), i === linhas.length - 1);
    });
  }

  /** A ordem, na tela, segue o ponteiro que está na altura `y`. */
  function arrastarAte(li: HTMLElement, y: number): void {
    const linhas = [...lista.children] as HTMLElement[];
    const de = linhas.indexOf(li);
    const meios = linhas.map((l) => { const r = l.getBoundingClientRect(); return r.top + r.height / 2; });
    const para = destinoDoArraste(meios, de, y);
    if (para === de) return;
    if (para > de) li.before(...linhas.slice(de + 1, para + 1));
    else li.after(...linhas.slice(para, de));
    marcarPontas();
  }

  function linha(p: Projeto): HTMLElement {
    const { li, alca } = criarLinha(p, (passo) => { mover(p.id, passo); }, () => { void remover(p.id); });
    alca.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || arrasto) return;
      e.preventDefault();
      alca.setPointerCapture(e.pointerId);
      arrasto = { linha: li, alca, ponteiro: e.pointerId };
      li.classList.add('og-arrastando');
    });
    alca.addEventListener('pointermove', (e) => { if (arrasto?.linha === li) arrastarAte(li, e.clientY); });
    alca.addEventListener('pointerup', () => { soltar(true); });
    alca.addEventListener('pointercancel', () => { soltar(false); });
    alca.addEventListener('lostpointercapture', () => { soltar(false); }); // depois do pointerup, já não há arrasto
    return li;
  }

  /** Fim do arraste: vale onde a linha está ou, cancelado (Esc, a janela perdeu o ponteiro), volta para onde estava. */
  function soltar(valer: boolean): void {
    if (!arrasto) return;
    const { linha: li, alca, ponteiro } = arrasto;
    arrasto = null;
    li.classList.remove('og-arrastando');
    if (alca.hasPointerCapture(ponteiro)) alca.releasePointerCapture(ponteiro);
    if (!montada) return;
    const atual = ctx.pastas();
    const nova = [...lista.children].flatMap((l) => atual.find((p) => p.id === Number((l as HTMLElement).dataset.id)) ?? []);
    if (!valer || nova.length !== atual.length || mesmaOrdem(nova, atual)) { pintar(); return; }
    aplicar(nova, Number(li.dataset.id));
  }
  const aoTeclar = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !arrasto) return;
    e.preventDefault();
    e.stopPropagation();
    soltar(false);
  };
  document.addEventListener('keydown', aoTeclar, true);

  porNome.addEventListener('click', () => {
    if (porNome.getAttribute('aria-disabled') === 'true') return;
    const atual = ctx.pastas();
    const nova = ordenarPorNome(atual);
    if (mesmaOrdem(nova, atual)) { avisar('As pastas já estão em ordem de nome.', 'fala'); return; }
    ctx.aoMudarOrdem(nova);
    pintar();
    avisar('Pastas em ordem de nome.', 'fala');
  });

  function pintar(): void {
    if (!montada) return;
    if (arrasto) soltar(false); // uma pasta entrou ou saiu no meio do arraste
    const pastas = ctx.pastas();
    // Redesenhar troca as linhas: o foco volta ao mesmo botão na linha nova.
    const comFoco = document.activeElement;
    const focoAntes = comFoco instanceof HTMLElement && lista.contains(comFoco) ? comFoco.dataset.foco : undefined;
    lista.replaceChildren(...pastas.map(linha));
    marcarPontas();
    lista.hidden = pastas.length === 0;
    vazio.hidden = pastas.length > 0;
    if (pastas.length < 2) porNome.setAttribute('aria-disabled', 'true'); else porNome.removeAttribute('aria-disabled');
    if (focoAntes) lista.querySelector<HTMLElement>(`[data-foco="${CSS.escape(focoAntes)}"]`)?.focus();
  }
  pintar();

  return {
    pintar,
    limpar() {
      montada = false;
      soltar(false);
      document.removeEventListener('keydown', aoTeclar, true);
    },
  };
}
