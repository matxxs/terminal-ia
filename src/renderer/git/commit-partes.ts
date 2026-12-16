// Peças do painel Commit que só montam com o que recebem (painel-commit.ts): a linha de uma mudança, com a caixa de marcar; o erro, com
// o texto do git logo abaixo; e a legenda do rodapé.
import type { MarcaMudanca } from '../../shared/git.ts';
import { el, icone } from '../componentes/dom.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { NOME_FIXO, NOME_MUDANCA, type LinhaMudanca, type Marcacao } from './commit-logica.ts';

const ICONE_ABERTA = 'M6 9l6 6 6-6';
const ICONE_FECHADA = 'M9 6l6 6-6 6';
const CAIXA: Readonly<Record<LinhaMudanca['marcacao'], string>> = { sim: '✓', nao: '', misto: '−', fixo: '' };

const marcaDom = (m: MarcaMudanca): HTMLElement[] => {
  const s = el('span', `aq-marca gc-marca-${m}`, m);
  s.setAttribute('aria-hidden', 'true');
  return [s, el('span', 'so-leitor', `, ${NOME_MUDANCA[m]}`)];
};
/** A caixa de marcar: quem lê a tela ouve a marcação na linha (aria-checked). */
function caixaDom(marcacao: Marcacao): HTMLElement {
  const caixa = el('span', `gc-caixa gc-caixa-${marcacao}`);
  caixa.append(el('span', '', CAIXA[marcacao]));
  caixa.setAttribute('aria-hidden', 'true');
  caixa.title = marcacao === 'fixo' ? 'Não vai pelo painel Commit: faça pelo terminal'
    : marcacao === 'sim' ? 'No commit: clique para tirar' : 'Fora do commit: clique para pôr';
  return caixa;
}
/** Uma linha da árvore das mudanças; `i` é o lugar dela na lista. `atual`: é o arquivo que está aberto. */
export function linhaDaMudanca(l: LinhaMudanca, i: number, atual: boolean): HTMLElement {
  const d = el('div', l.pasta ? 'aq-item aq-item-pasta gc-item' : 'aq-item gc-item');
  d.setAttribute('role', 'treeitem');
  d.dataset.caminho = l.caminho;
  d.dataset.indice = String(i);
  d.tabIndex = -1;
  d.setAttribute('aria-level', String(l.nivel));
  d.setAttribute('aria-setsize', String(l.irmaos));
  d.setAttribute('aria-posinset', String(l.posicao));
  // O fixo não se marca: fica fora do commit, com o porquê escrito na linha.
  d.setAttribute('aria-checked', l.marcacao === 'sim' ? 'true' : l.marcacao === 'misto' ? 'mixed' : 'false');
  if (l.marcacao === 'fixo') { d.setAttribute('aria-disabled', 'true'); d.classList.add('gc-item-fixo'); }
  d.style.setProperty('--nivel', String(l.nivel - 1));
  const caixa = caixaDom(l.marcacao);
  if (l.pasta) {
    d.setAttribute('aria-expanded', String(l.aberta));
    d.append(icone(l.aberta ? ICONE_ABERTA : ICONE_FECHADA), caixa);
  } else d.append(caixa);
  if (!l.pasta && atual) d.setAttribute('aria-current', 'true');
  const nome = el('span', 'aq-nome', l.nome);
  nome.dir = 'auto';
  d.append(nome);
  if (l.fixo) {
    d.append(el('span', 'so-leitor', ', '), el('span', 'gc-fixo', NOME_FIXO[l.fixo]));
  } else if (l.mudanca) d.append(...marcaDom(l.mudanca));
  d.title = l.fixo ? `${l.caminho}: ${NOME_FIXO[l.fixo]}` : l.caminho;
  return d;
}

export interface ErroDoGit {
  el: HTMLElement;
  /** Resumo do erro e o texto original do git; null: some. */
  mostrar(texto: string | null, detalhe?: string): void;
  aVista(): boolean;
}
export function montarErroDoGit(aoFechar: () => void): ErroDoGit {
  const erro = el('div', 'gc-erro');
  erro.setAttribute('role', 'alert');
  const erroResumo = el('p', 'gc-erro-resumo');
  const erroGit = el('div', 'gc-erro-git');
  const erroGitTitulo = el('p', 'gc-erro-git-titulo', 'O git disse:');
  const erroTexto = el('pre', 'gc-erro-texto');
  erroTexto.tabIndex = 0; // rola pelo teclado quando é comprido
  erroTexto.setAttribute('aria-label', 'Mensagem do git');
  erroGit.append(erroGitTitulo, erroTexto);
  const btnErro = botao('btn-icone gc-erro-fechar', '', ICONES.fechar);
  rotular(btnErro, 'Fechar o aviso');
  erro.append(btnErro, erroResumo, erroGit);
  erro.hidden = true;
  btnErro.addEventListener('click', aoFechar);
  return {
    el: erro,
    mostrar(texto, detalhe) {
      erro.hidden = texto === null;
      erroResumo.textContent = texto ?? '';
      erroTexto.textContent = detalhe ?? '';
      erroGit.hidden = !detalhe;
    },
    aVista: () => !erro.hidden,
  };
}

/** A legenda: as marcas das mudanças ou, numa junção parada, a do conflito. */
export function montarLegenda(): { el: HTMLElement; pintar(emJuncao: boolean): void } {
  const legenda = el('div', 'aq-legenda gc-legenda');
  const chaves = el('p', 'aq-legenda-marcas');
  for (const m of ['M', 'A', 'D'] as const) {
    const s = el('span');
    s.append(el('b', `gc-marca-${m}`, m), ` ${NOME_MUDANCA[m]}`);
    chaves.append(s);
  }
  const legendaConflito = el('p', 'gc-legenda-conflito');
  legendaConflito.append(el('b', 'gc-marca-C', 'C'), ' conflito. Um clique no arquivo mostra a parte de cada ramo marcada; clique duplo ou Enter abre para editar.');
  legenda.append(chaves, legendaConflito);
  return {
    el: legenda,
    pintar(emJuncao) {
      chaves.hidden = emJuncao;
      legendaConflito.hidden = !emJuncao;
    },
  };
}
