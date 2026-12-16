// A busca do editor (Ctrl+F): a barra acima do texto, os achados e o atual, que é o selecionado no texto. Só abrir a busca,
// digitar nela, Enter, Shift+Enter e os botões vão ao achado (o selecionam). Editar com ela aberta a refaz na pausa, sem mexer
// no cursor nem na seleção: senão a tecla seguinte trocaria o achado selecionado.
import { el } from '../componentes/dom.ts';
import { ICONES, botao, rotular } from '../componentes/pecas.ts';
import { achar, moverAchados, type Diferenca } from './edicao-logica.ts';

const ICONE_CIMA = 'M6 15l6-6 6 6';
const ICONE_BAIXO = 'M6 9l6 6 6-6';

export interface BuscaDoEditor {
  el: HTMLElement;
  abrir(): void;
  /** Os achados no pedaço [ini, fim) do texto, contados do começo dele: de onde até onde, e se é o atual. */
  realces(ini: number, fim: number): [number, number, boolean][];
  /** Depois de editar: os achados andam junto com o texto até a busca se refazer. */
  mover(d: Diferenca): void;
  /** Aberta, a busca se refaz daqui a `espera` ms (a pausa de quem digita). */
  refazerNaPausa(espera: number): void;
  /** Aberta, a busca se refaz agora (o texto foi trocado por fora). */
  refazer(): void;
  destruir(): void;
}

/** `revelar`: rola o texto `ta` até o caractere; `agendar`: redesenha as linhas à vista. */
export function montarBusca(ta: HTMLTextAreaElement, revelar: (pos: number) => void, agendar: () => void): BuscaDoEditor {
  let achados: [number, number][] = [];
  let achadoAtual = -1;
  let posAtual = -1; // onde começa o achado atual (anda junto com o texto, para a busca refeita ficar nele)
  let inicioDaBusca = 0;
  let timerBusca: ReturnType<typeof setTimeout> | undefined;
  let buscaPorRefazer = false; // editou com a busca aberta: os achados andaram junto, e a busca se refaz na pausa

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

  function abrir(): void {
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
  function fechar(): void {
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
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(); }
  });
  btnAnterior.addEventListener('click', () => { andar(-1); });
  btnProximo.addEventListener('click', () => { andar(1); });
  btnFechar.addEventListener('click', fechar);

  return {
    el: busca,
    abrir,
    realces(ini, fim) {
      if (achados.length === 0) return [];
      let a = 0, b = achados.length;
      while (a < b) { const m = (a + b) >> 1; if (achados[m]![1] <= ini) a = m + 1; else b = m; }
      const r: [number, number, boolean][] = [];
      for (let k = a; k < achados.length && achados[k]![0] < fim; k++) r.push([achados[k]![0] - ini, achados[k]![1] - ini, k === achadoAtual]);
      return r;
    },
    mover(d) {
      if (achados.length === 0) return;
      const fimAntigo = d.inicio + d.antes.length;
      if (posAtual >= fimAntigo) posAtual += d.depois.length - d.antes.length;
      else if (posAtual > d.inicio) posAtual = d.inicio;
      achados = moverAchados(achados, d);
      const k = achados.findIndex(([a]) => a >= posAtual);
      achadoAtual = achados.length === 0 ? -1 : k < 0 ? achados.length - 1 : k;
    },
    refazerNaPausa(espera) {
      if (busca.hidden) return;
      buscaPorRefazer = true;
      clearTimeout(timerBusca);
      timerBusca = setTimeout(recontar, espera);
    },
    refazer() { if (!busca.hidden) recontar(); },
    destruir() { clearTimeout(timerBusca); },
  };
}
