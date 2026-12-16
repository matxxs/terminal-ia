// As peças do painel Arquivos que só dependem do que recebem: a moldura (montada uma vez), a legenda das marcas do git e a
// linha da árvore. O estado, a leitura das pastas e as ações ficam em painel.ts.
import type { EstadoGit, MarcaGit } from '../../shared/arquivos.ts';
import { textoMudadosDentro } from '../../shared/arquivos.ts';
import { el, icone } from '../componentes/dom.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import type { Linha } from './arvore-logica.ts';

const ICONE_LUPA = 'M11 5a6 6 0 1 1 0 12a6 6 0 0 1 0-12zM20 20l-4.5-4.5';
const ICONE_ABERTA = 'M6 9l6 6 6-6';
const ICONE_FECHADA = 'M9 6l6 6-6 6';
const ICONE_MARCADO = 'M5 12l5 5L20 7';
const NOME_MARCA: Readonly<Record<MarcaGit, string>> = { M: 'alterado', A: 'novo', C: 'em conflito' };
export const TEXTO_SEM_VIGIA = 'Atualização automática desligada: o app não está conseguindo acompanhar esta pasta.';

/** A legenda das marcas, no pé do painel; `pintar`: conforme o git respondeu (undefined: a raiz ainda não veio). */
function montarLegenda(): { el: HTMLElement; pintar(git: EstadoGit | undefined): void } {
  const legenda = el('div', 'aq-legenda');
  const chaves = el('p', 'aq-legenda-marcas');
  for (const m of ['M', 'A', 'C'] as const) {
    const s = el('span');
    s.append(el('b', `aq-marca-${m}`, m), ` ${NOME_MARCA[m]}`);
    chaves.append(s);
  }
  const desde = el('p', 'aq-legenda-desde', 'desde o último commit');
  const demorou = el('p', 'aq-legenda-aviso', 'Marcas do git demoraram demais.');
  legenda.append(chaves, desde, demorou);
  return {
    el: legenda,
    pintar(git) {
      legenda.hidden = git !== 'sim' && git !== 'demorou';
      chaves.hidden = desde.hidden = git !== 'sim';
      demorou.hidden = git !== 'demorou';
    },
  };
}

/** O painel vazio e escondido: o título com os botões, o filtro, a árvore com as notas embaixo dela e a legenda. */
export function montarMoldura(prefixo: string) {
  const painel = el('aside', 'aq-painel');
  painel.hidden = true;
  const idTitulo = `${prefixo}-arq-titulo`;
  painel.setAttribute('aria-labelledby', idTitulo);
  const cab = el('div', 'aq-painel-cab');
  const h2 = el('h2', '', 'Arquivos');
  h2.id = idTitulo;
  const btnFechar = botao('btn-icone', '', ICONES.fechar);
  rotular(btnFechar, 'Fechar o painel Arquivos');
  const btnSoAlt = botao('aq-so-alt', '', ICONE_MARCADO);
  btnSoAlt.append('Só alterados');
  btnSoAlt.setAttribute('aria-pressed', 'false');
  btnSoAlt.title = 'Mostrar só os arquivos mudados e o caminho até eles';
  btnSoAlt.hidden = true;
  cab.append(h2, btnSoAlt, btnFechar);

  const campo = el('label', 'aq-filtro');
  const entrada = el('input');
  entrada.type = 'text';
  entrada.placeholder = 'Filtrar arquivos…';
  entrada.setAttribute('aria-label', 'Filtrar arquivos');
  entrada.spellcheck = false;
  entrada.autocomplete = 'off';
  campo.append(icone(ICONE_LUPA), entrada);

  const rolagem = el('div', 'aq-arvore-rolagem');
  const arvore = el('div', 'aq-arvore');
  arvore.setAttribute('role', 'tree');
  arvore.setAttribute('aria-labelledby', idTitulo);
  const nota = el('p', 'aq-painel-nota');
  nota.setAttribute('role', 'status');
  const cortes = el('p', 'aq-painel-nota aq-cortes');
  const semVigia = el('p', 'aq-painel-nota aq-sem-vigia', TEXTO_SEM_VIGIA);
  semVigia.hidden = true;
  const escondidas = el('p', 'aq-escondidas');
  rolagem.append(arvore, nota, cortes, semVigia, escondidas);

  const legenda = montarLegenda();
  painel.append(cab, campo, rolagem, legenda.el);
  return { painel, btnFechar, btnSoAlt, entrada, arvore, nota, cortes, semVigia, escondidas, legenda };
}

/** A linha `l` da árvore; `atual`: é o arquivo à vista numa aba. */
export function linhaDaArvore(l: Linha, indice: number, atual: boolean): HTMLElement {
  const d = el('div', l.pasta ? 'aq-item aq-item-pasta' : 'aq-item');
  d.setAttribute('role', 'treeitem');
  d.dataset.caminho = l.caminho;
  d.dataset.indice = String(indice);
  d.tabIndex = -1;
  d.setAttribute('aria-level', String(l.nivel));
  d.setAttribute('aria-setsize', String(l.irmaos));
  d.setAttribute('aria-posinset', String(l.posicao));
  d.style.setProperty('--nivel', String(l.nivel - 1));
  if (l.pasta) {
    d.setAttribute('aria-expanded', String(l.aberta));
    if (l.carregando) d.setAttribute('aria-busy', 'true');
    d.append(icone(l.aberta ? ICONE_ABERTA : ICONE_FECHADA));
  }
  if (!l.pasta && atual) d.setAttribute('aria-current', 'true');
  const nome = el('span', 'aq-nome', l.nome);
  nome.dir = 'auto';
  d.append(nome);
  if (l.sub) d.append(el('span', 'aq-sub', l.sub));
  if (l.achada) d.append(el('span', 'so-leitor', ', pasta'));
  marcasDaLinha(d, l);
  d.title = l.sub ? l.caminho : l.nome;
  return d;
}
/** O que o git diz da linha: a letra do arquivo mudado, ou a cor e quantos mudados a pasta tem dentro. */
function marcasDaLinha(d: HTMLElement, l: Linha): void {
  if (l.marca) {
    const m = el('span', `aq-marca aq-marca-${l.marca}`, l.marca);
    m.setAttribute('aria-hidden', 'true');
    d.append(m, el('span', 'so-leitor', `, ${NOME_MARCA[l.marca]}`));
  }
  if (l.pasta && l.mudados) {
    d.classList.add(`aq-pasta-${l.mudados.marca}`);
    const c = el('span', 'aq-contagem', `● ${l.mudados.contagem.toLocaleString('pt-BR')}`);
    c.setAttribute('aria-hidden', 'true');
    d.append(c, el('span', 'so-leitor', `, ${textoMudadosDentro(l.mudados.contagem)}`));
  }
}
