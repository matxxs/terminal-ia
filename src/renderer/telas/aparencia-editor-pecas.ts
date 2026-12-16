// As peças do editor de tema: o grupo Base, a linha de cada cor, o contraste e a barra de Salvar. O rascunho, o que muda nele e a
// gravação são de aparencia-editor.ts.
import type { CorTema } from '../../shared/temas.ts';
import { botao, el, icone } from '../componentes/dom.ts';
import { formatarRazao } from './aparencia-logica.ts';
import type { Avaliacao, CampoCor, Rascunho } from './editor-tema-logica.ts';

const SETA = 'M9 6l6 6-6 6';
const SETA_BAIXO = 'M6 9l6 6 6-6';

export function criarGrupo(texto: string, id: string): HTMLElement {
  const g = el('section', 'ap-cartao ed-grupo');
  const h = el('h4', 'ed-grupo-t', texto);
  h.id = id;
  g.setAttribute('role', 'group');
  g.setAttribute('aria-labelledby', id);
  g.append(h);
  return g;
}

function campo(rotulo: string, controle: HTMLElement, id: string): HTMLElement {
  const c = el('div', 'ed-campo');
  const l = el('label', 'ed-rotulo', rotulo);
  l.htmlFor = id;
  c.append(l, controle);
  return c;
}

export function criarNome(valor: string): HTMLInputElement {
  const nome = el('input');
  nome.id = 'ed-nome';
  nome.type = 'text';
  nome.maxLength = 40;
  nome.autocomplete = 'off';
  nome.value = valor;
  nome.setAttribute('aria-required', 'true');
  nome.setAttribute('aria-describedby', 'ed-motivo'); // a barra de Salvar diz que falta o nome
  return nome;
}

/** De onde começa (`bases`; null num tema já criado), o nome e o modo. `avisoTipo`: quando as cores não combinam com o modo. */
export function criarGrupoBase(bases: HTMLSelectElement | null, nome: HTMLInputElement, modo: HTMLElement): { el: HTMLElement; avisoTipo: HTMLElement } {
  const g = criarGrupo('Base', 'ed-g-base');
  const linha = el('div', 'ed-base');
  if (bases) {
    const caixa = el('div', 'ed-select');
    caixa.append(bases, icone(SETA_BAIXO));
    linha.append(campo('Começar de', caixa, 'ed-base'));
  }
  const campoModo = el('div', 'ed-campo');
  const rotuloModo = el('span', 'ed-rotulo', 'Tipo');
  rotuloModo.setAttribute('aria-hidden', 'true'); // a legenda do grupo já diz
  campoModo.append(rotuloModo, modo);
  linha.append(campo('Nome do tema', nome, 'ed-nome'), campoModo);
  const avisoTipo = el('p', 'ed-aviso');
  avisoTipo.setAttribute('role', 'status');
  g.append(linha, avisoTipo);
  return { el: g, avisoTipo };
}

/** O que a linha de uma cor usa do editor. */
export interface EmEdicao {
  rascunho(): Rascunho;
  mudarCor(cor: CorTema, texto: string): void;
  atualizar(): void;
}

export interface LinhaCor { el: HTMLElement; campo: HTMLInputElement; atualizar(a: Avaliacao): void; preencher(): void }

function montarLinhaCor({ cor, rotulo, ajuda }: CampoCor): Record<'li' | 'dica' | 'nota', HTMLElement> & Record<'amostra' | 'hex', HTMLInputElement> {
  const id = `ed-cor-${cor}`;
  const li = el('div', 'ed-cor');
  const amostra = el('input', 'ed-amostra');
  amostra.type = 'color';
  amostra.setAttribute('aria-label', `Escolher a cor: ${rotulo}`);
  const textos = el('div', 'ed-cor-textos');
  const l = el('label', 'ed-cor-nome', rotulo);
  l.htmlFor = id;
  const dica = el('span', 'ed-cor-ajuda', ajuda);
  dica.id = `${id}-ajuda`;
  textos.append(l, dica);
  const nota = el('span', 'ed-cor-nota');
  nota.id = `${id}-nota`;
  const hex = el('input', 'ed-hex');
  hex.id = id;
  hex.type = 'text';
  hex.maxLength = 9; // "#rrggbb" e um espaço colado em cada ponta
  hex.autocomplete = 'off';
  hex.spellcheck = false;
  hex.setAttribute('aria-describedby', `${dica.id} ${nota.id}`);
  li.append(amostra, textos, nota, hex);
  return { li, dica, nota, amostra, hex };
}

export function criarLinhaCor(c: CampoCor, ed: EmEdicao): LinhaCor {
  const { cor, ajuda, ajudaClaro = ajuda } = c;
  const { li, dica, nota, amostra, hex } = montarLinhaCor(c);
  const invalida = (): boolean => ed.rascunho().invalidas.includes(cor);
  let reclamar = false; // o erro de formato só aparece ao sair do campo, não a cada tecla
  amostra.addEventListener('input', () => { reclamar = false; hex.value = amostra.value; ed.mudarCor(cor, amostra.value); });
  hex.addEventListener('input', () => {
    ed.mudarCor(cor, hex.value);
    if (!invalida()) amostra.value = ed.rascunho().cores[cor];
  });
  hex.addEventListener('change', () => {
    reclamar = invalida();
    if (!reclamar) hex.value = ed.rascunho().cores[cor]; // "1E1F23" vira "#1e1f23"
    ed.atualizar();
  });
  return {
    el: li, campo: hex,
    preencher() { reclamar = false; hex.value = ed.rascunho().cores[cor]; amostra.value = ed.rascunho().cores[cor]; },
    atualizar(a) {
      dica.textContent = ed.rascunho().escuro ? ajuda : ajudaClaro;
      if (!invalida()) reclamar = false;
      const razao = a.razoes[cor];
      const baixo = a.falhas.some((f) => f.cor === cor);
      if (reclamar) nota.textContent = 'Use #rrggbb';
      else if (razao === undefined) nota.textContent = '';
      else nota.replaceChildren(el('span', 'so-leitor', 'Contraste '), `${formatarRazao(razao)}${baixo ? ' baixo' : ''}`);
      nota.classList.toggle('ed-cor-nota-erro', reclamar || baixo);
      if (reclamar || baixo) hex.setAttribute('aria-invalid', 'true'); else hex.removeAttribute('aria-invalid');
    },
  };
}

export interface Contraste {
  el: HTMLElement;
  /** Quantas cores não passam; `completas`: todas têm uma cor válida. */
  pintarResumo(n: number, completas: boolean): void;
  pintarLista(falhas: Avaliacao['falhas']): void;
}

/** `aoEscolher`: o clique numa das cores abaixo do mínimo. */
export function criarContraste(aoEscolher: (cor: CorTema) => void): Contraste {
  const secao = el('section', 'ap-cartao ed-contraste');
  secao.setAttribute('aria-labelledby', 'ed-contraste-t');
  const titulo = el('h4', 'ed-grupo-t', 'Contraste mínimo');
  titulo.id = 'ed-contraste-t';
  const resumo = el('p', 'ed-resumo');
  resumo.setAttribute('role', 'status');
  const lista = el('ul', 'ed-falhas');
  secao.append(titulo, resumo, lista);

  function itemDaFalha(f: Avaliacao['falhas'][number]): HTMLElement {
    const b = botao('ed-falha', '', () => aoEscolher(f.cor));
    const textos = el('span', 'ed-falha-textos');
    textos.append(el('span', 'ed-falha-nome', f.rotulo), el('span', 'so-leitor', ': '), el('span', 'ed-falha-detalhe', f.detalhe));
    b.append(textos, icone(SETA));
    const li = el('li');
    li.append(b);
    return li;
  }
  // Só refaz a lista quando ela muda: clicar num item tira o foco do campo, que atualiza a tela; se o item
  // fosse trocado nesse momento, o clique se perderia.
  let naTela = '';
  return {
    el: secao,
    pintarLista(falhas) {
      const agora = JSON.stringify(falhas);
      if (agora === naTela) return;
      naTela = agora;
      lista.replaceChildren(...falhas.map(itemDaFalha));
    },
    pintarResumo(n, completas) {
      const texto = n > 0 ? `${n} ${n === 1 ? 'cor abaixo' : 'cores abaixo'} do mínimo. Escolha uma para corrigir:`
        : completas ? '✓ Todas as cores passam no mínimo (AA).' : 'O resultado aparece quando todas as cores estiverem completas.';
      if (resumo.textContent !== texto) resumo.textContent = texto;
      resumo.classList.toggle('ed-resumo-ok', n === 0 && completas);
    },
  };
}

/** `pintar`: o que impede salvar agora, ou null. */
export function criarBarra(aoCancelar: () => void): { el: HTMLElement; pintar(impedimento: string | null): void } {
  const salvar = el('button', 'btn btn-primario', 'Salvar tema');
  salvar.type = 'submit';
  salvar.setAttribute('aria-describedby', 'ed-motivo');
  const motivo = el('p', 'ed-motivo');
  motivo.id = 'ed-motivo';
  const botoes = el('div', 'ed-botoes');
  botoes.append(botao('btn', 'Cancelar', aoCancelar), salvar);
  const barra = el('div', 'ap-cartao ed-barra');
  barra.append(motivo, botoes);
  return {
    el: barra,
    pintar(impedimento) {
      motivo.textContent = impedimento ?? 'Pronto para salvar. O tema entra em Instalados.';
      if (impedimento) salvar.setAttribute('aria-disabled', 'true'); else salvar.removeAttribute('aria-disabled');
    },
  };
}
