// A régua ao lado do texto, lendo e editando: a barra de rolagem vertical dele e o mapa das mudanças num trilho só (como a
// do VS Code). O polegar mostra a parte à vista; as marcas (+ ~ −) ficam no lugar dos trechos, por cima do polegar.
// Arrastar, clicar no trilho e a roda rolam o texto. Só para o mouse (aria-hidden): o teclado rola o texto com Page Up/Down,
// setas e Ctrl+Home/End, e vai às mudanças com Ctrl+↑/↓ e F7. As contas estão em linhas-logica.ts.
import { el } from '../componentes/dom.ts';
import { faixasDaRegua, polegarDaRegua, topoPeloArraste, topoPeloTrilho, type MedidasRolagem, type TipoLinha } from './linhas-logica.ts';

interface Faixa { tipo: string; inicio: number; tamanho: number }

export interface Regua {
  el: HTMLElement;
  /** As marcas: o tipo de cada linha do texto rolado, com `altura` px por linha e `margem` px de respiro em cima e embaixo. */
  marcar(linhas: readonly { tipo: TipoLinha }[], g: { altura: number; margem: number }): void;
  /** As marcas já em faixas (a classe e a fração do trilho): as partes de cada ramo num arquivo com conflito. */
  marcarFaixas(faixas: readonly Faixa[]): void;
  /** O polegar acompanha a rolagem (já pinta sozinho ao rolar e ao mudar de tamanho; chame ao aparecer). */
  pintar(): void;
  destruir(): void;
}

function criarMarca(f: Faixa): HTMLElement {
  const s = el('span', f.tipo);
  s.style.top = `min(${(f.inicio * 100).toFixed(4)}%, 100% - 3px)`; // a marca mínima (3 px) do fim não passa do trilho
  s.style.height = `${(f.tamanho * 100).toFixed(4)}%`;
  return s;
}

/** A régua de `rolagem` (o elemento que rola na vertical); `linha`: px que a roda anda por linha. */
export function montarRegua(rolagem: HTMLElement, linha: number): Regua {
  let arraste: { id: number; y: number; topo: number; m: MedidasRolagem } | null = null;
  const regua = el('div', 'aq-regua');
  regua.setAttribute('aria-hidden', 'true');
  const polegar = el('div', 'aq-polegar');
  const marcas = el('div', 'aq-regua-marcas'); // por cima do polegar: as marcas nunca somem embaixo dele
  regua.append(polegar, marcas);

  const medidas = (): MedidasRolagem => ({ topo: rolagem.scrollTop, total: rolagem.scrollHeight, visivel: rolagem.clientHeight, trilho: regua.clientHeight });
  /** Só o polegar muda ao rolar (as linhas e as marcas ficam como estão). */
  function pintar(): void {
    const p = polegarDaRegua(medidas());
    polegar.hidden = p === null;
    if (!p) return;
    polegar.style.height = `${p.tamanho}px`;
    polegar.style.transform = `translateY(${p.inicio}px)`;
  }
  function aoPegar(e: PointerEvent): void {
    if (e.button !== 0 || arraste) return;
    const m = medidas();
    const p = polegarDaRegua(m);
    if (!p) return;
    e.preventDefault(); // nem seleção de texto, nem troca de foco, como na barra do sistema
    const y = e.clientY - regua.getBoundingClientRect().top;
    if (y < p.inicio || y > p.inicio + p.tamanho) rolagem.scrollTop = topoPeloTrilho(y, m); // fora do polegar: ele vem para cá
    arraste = { id: e.pointerId, y: e.clientY, topo: rolagem.scrollTop, m: medidas() };
    regua.setPointerCapture(e.pointerId);
    polegar.classList.add('arrastando');
    pintar();
  }
  regua.addEventListener('pointerdown', aoPegar);
  regua.addEventListener('pointermove', (e) => {
    if (arraste?.id === e.pointerId) rolagem.scrollTop = topoPeloArraste(arraste.topo, e.clientY - arraste.y, arraste.m);
  });
  const soltar = (e: PointerEvent): void => {
    if (arraste?.id !== e.pointerId) return;
    arraste = null;
    polegar.classList.remove('arrastando');
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) regua.addEventListener(t, soltar);
  // a roda sobre a régua rola o texto, como sobre a barra do sistema
  regua.addEventListener('wheel', (e) => {
    e.preventDefault();
    rolagem.scrollTop += e.deltaY * (e.deltaMode === 1 ? linha : e.deltaMode === 2 ? rolagem.clientHeight : 1);
  }, { passive: false });
  rolagem.addEventListener('scroll', pintar, { passive: true });
  const tamanhos = new ResizeObserver(pintar);
  tamanhos.observe(regua); // a altura do trilho
  tamanhos.observe(rolagem); // a barra horizontal que aparece depois (linha comprida desenhada aos poucos) muda a parte à vista

  function marcarFaixas(faixas: readonly Faixa[]): void {
    marcas.replaceChildren(...faixas.map(criarMarca));
    pintar();
  }

  return {
    el: regua,
    marcar(linhas, g) { marcarFaixas(faixasDaRegua(linhas, g)); },
    marcarFaixas,
    pintar,
    destruir() { tamanhos.disconnect(); rolagem.removeEventListener('scroll', pintar); },
  };
}
