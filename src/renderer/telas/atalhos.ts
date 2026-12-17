// Seção Atalhos de Configurações (antes, uma tela): todas as ações em grupos, cada uma com Alterar e, se for o caso, Remover e Restaurar. As linhas são criadas
// uma vez e pintadas no lugar: o foco não se perde quando um atalho muda. Só uma linha por vez fica aberta, escutando a
// nova combinação ou perguntando (tecla de outra ação, tecla que faz falta numa CLI). No fim, as teclas do editor de
// arquivo (Ctrl+S, Ctrl+Z…), fixas como no VS Code: só à vista.
import { ACOES, MAPA_PADRAO, TECLAS_DO_EDITOR, acaoDe, diferencas, filtrarAcoes, filtrarFixas } from '../../shared/atalhos.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { el, icone } from '../componentes/dom.ts';
import { gravacoesNaFila, gravar } from './atalhos-gravar.ts';
import { criarLinha, type Vez } from './atalhos-linha.ts';
import { botao, teclas } from './atalhos-pecas.ts';

type TeclaFixa = (typeof TECLAS_DO_EDITOR)[number];
const ICONE_RESTAURAR = 'M4 4v5h5M4.6 9a8 8 0 11-.4 5';

function criarCabeca(aoRestaurarTodos: () => void): { cabeca: HTMLElement; restaurarTodos: HTMLButtonElement } {
  const h2 = el('h2', undefined, 'Atalhos');
  h2.id = 'at-titulo';
  const textos = el('div', 'tela-textos');
  textos.append(h2, el('p', 'tela-sub', 'Veja e troque as teclas do app. Cada mudança vale na hora.'));
  const restaurarTodos = botao('Restaurar todos', aoRestaurarTodos, 'btn at-todos');
  restaurarTodos.prepend(icone(ICONE_RESTAURAR));
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos, restaurarTodos);
  return { cabeca, restaurarTodos };
}

function criarFiltro(): { filtro: HTMLElement; busca: HTMLInputElement; contagem: HTMLElement } {
  const rotuloBusca = el('label', 'so-leitor', 'Buscar ação ou tecla');
  rotuloBusca.htmlFor = 'at-busca';
  const busca = el('input', 'ap-busca');
  busca.id = 'at-busca';
  busca.type = 'search';
  busca.autocomplete = 'off';
  busca.spellcheck = false;
  busca.placeholder = 'Buscar ação ou tecla…';
  const contagem = el('p', 'at-contagem');
  contagem.setAttribute('role', 'status');
  const filtro = el('div', 'at-filtro');
  filtro.append(rotuloBusca, busca, contagem);
  return { filtro, busca, contagem };
}

function criarGrupo(titulo: string, id: string, linhas: readonly HTMLElement[]): HTMLElement {
  const bloco = el('section', 'ap-cartao at-grupo');
  const h3 = el('h3', 'at-grupo-t', titulo);
  h3.id = id;
  bloco.setAttribute('aria-labelledby', id);
  const lista = el('ul', 'at-lista');
  lista.append(...linhas);
  bloco.append(h3, lista);
  return bloco;
}

/** As teclas do editor de arquivo: fixas, como no VS Code. À vista (e a busca as acha), mas sem Alterar. */
function criarFixas(id: string): { bloco: HTMLElement; fixas: { tecla: TeclaFixa; el: HTMLElement }[] } {
  const fixas = TECLAS_DO_EDITOR.map((t) => {
    const li = el('li', 'at-linha at-fixa');
    const nome = el('div', 'at-nome');
    nome.append(el('span', undefined, t.rotulo));
    const celula = el('div', 'at-teclas');
    t.teclas.forEach((c, i) => { celula.append(...(i > 0 ? [el('span', 'at-ou', 'ou')] : []), ...teclas(c)); });
    li.append(nome, celula);
    return { tecla: t, el: li };
  });
  const bloco = criarGrupo('No editor de arquivo', id, fixas.map((f) => f.el));
  bloco.classList.add('at-grupo-fixo');
  const nota = el('p', 'at-grupo-nota', 'Fixas, como no VS Code: não dá para trocar.');
  nota.id = 'at-grupo-fixo-nota';
  bloco.setAttribute('aria-describedby', nota.id);
  bloco.lastElementChild!.before(nota);
  return { bloco, fixas };
}

function segurarRepeticoes(secao: HTMLElement): void {
  // Segundo aperto do clique duplo: não leva o foco, que o primeiro clique já pôs no lugar certo. Na tela toda, e não só nos
  // botões, porque o botão do primeiro clique pode ter saído dali. Num campo, o clique duplo seleciona a palavra.
  secao.addEventListener('mousedown', (e) => {
    if (e.detail >= 2 && !(e.target instanceof HTMLInputElement)) e.preventDefault();
  });
  // Enter que ficou apertado não aciona o botão que acabou de receber o foco.
  secao.addEventListener('keydown', (e) => {
    if (e.repeat && e.key === 'Enter' && e.target instanceof HTMLButtonElement) e.preventDefault();
  });
}

export function montarAtalhos(raiz: HTMLElement): () => void {
  const vez: Vez = { fechar: null, salvando: null };
  const secao = el('section', 'at');
  secao.setAttribute('aria-labelledby', 'at-titulo');
  const { cabeca, restaurarTodos } = criarCabeca(() => { void pedirRestaurarTodos(); });
  const { filtro, busca, contagem } = criarFiltro();
  const vazio = el('p', 'ap-vazio', 'Nenhum atalho encontrado. Busque pelo nome da ação ou por uma tecla, como “F6” ou “ctrl shift n”.');

  const linhas = ACOES.map((a) => criarLinha(a, vez));
  const grupos = [...new Set(ACOES.map((a) => a.grupo))].map((titulo, i) => {
    const doGrupo = linhas.filter((l) => acaoDe(l.id).grupo === titulo);
    return { bloco: criarGrupo(titulo, `at-grupo-${i}`, doGrupo.map((l) => l.el)), linhas: doGrupo };
  });
  const { bloco: blocoFixo, fixas } = criarFixas(`at-grupo-${grupos.length}`);
  const total = ACOES.length + TECLAS_DO_EDITOR.length;

  // A busca só é refeita quando o texto muda: quem busca "F2" e troca essa tecla não perde a linha (nem o foco).
  function filtrar(): void {
    const achadas = new Set(filtrarAcoes(atalhos.mapa(), busca.value).map((a) => a.id));
    for (const l of linhas) l.el.hidden = !achadas.has(l.id);
    for (const g of grupos) g.bloco.hidden = g.linhas.every((l) => l.el.hidden);
    const fixasAchadas = new Set(filtrarFixas(busca.value));
    for (const f of fixas) f.el.hidden = !fixasAchadas.has(f.tecla);
    blocoFixo.hidden = fixasAchadas.size === 0;
    const n = achadas.size + fixasAchadas.size;
    vazio.hidden = n > 0;
    contagem.textContent = n === total ? `${total} atalhos` : `${n} de ${total} atalhos`;
  }
  busca.addEventListener('input', () => { vez.fechar?.(false); filtrar(); });

  async function pedirRestaurarTodos(): Promise<void> {
    await gravacoesNaFila(); // a conta inclui o que ainda está sendo salvo
    if (!secao.isConnected) return;
    vez.fechar?.(false);
    const n = Object.keys(diferencas(atalhos.mapa())).length;
    if (n === 0) { avisar('Todos os atalhos já estão no padrão.'); return; }
    const sim = await confirmar({
      titulo: 'Restaurar todos os atalhos?',
      texto: `${n === 1 ? 'O atalho que você mudou volta' : `Os ${n} atalhos que você mudou voltam`} ao padrão.`,
      sim: 'Restaurar todos',
    });
    if (sim) await gravar(() => ({ mapa: MAPA_PADRAO, aviso: 'Todos os atalhos voltaram ao padrão.' }));
  }

  segurarRepeticoes(secao);

  const pintarTudo = (): void => {
    for (const l of linhas) l.pintar();
    restaurarTodos.setAttribute('aria-disabled', String(Object.keys(diferencas(atalhos.mapa())).length === 0));
  };
  const pararDeOuvir = atalhos.aoMudar(pintarTudo);
  pintarTudo();
  filtrar();
  secao.append(cabeca, filtro, ...grupos.map((g) => g.bloco), blocoFixo, vazio);
  raiz.replaceChildren(secao);

  return () => { pararDeOuvir(); vez.fechar?.(false); };
}
