// A junção parada, no painel Commit: o que aconteceu, as saídas (corrigir com agente, desfazer, concluir) e os arquivos com conflito.
// Conflito que não é de texto mostra o tipo e, quando o app pode resolver, o botão "Escolher…".
import { dicaDoAgente, ESCOLHAS_DO_TIPO, type ArquivoConflito, type Juncao } from '../../shared/git.ts';
import { el } from '../componentes/dom.ts';
import { botao } from '../componentes/pecas.ts';
import { NOME_CONFLITO, textoConcluir, textoParou } from './commit-logica.ts';
import type { AcoesPainelCommit } from './painel-commit.ts';

/** `atual`: é o arquivo que está aberto. `parado`: há uma ação em andamento, e "Escolher…" não faz nada até ela acabar. */
function linhaDoConflito(c: ArquivoConflito, o: { prefixo: string; atual: boolean; parado: boolean }): HTMLElement {
  const li = el('li', 'gc-conflito-linha');
  li.dataset.arquivo = `${c.fora ? 'fora' : 'projeto'}:${c.caminho}`; // o de fora é a partir da raiz do repositório
  // Submódulo e "outro" não abrem na aba de leitura: não há arquivo de texto para ler.
  const naoAbre = c.fora || c.tipo === 'submodulo' || c.tipo === 'outro';
  const b = botao(c.fora ? 'gc-conflito gc-fora' : 'gc-conflito', '');
  b.dataset.caminho = c.caminho;
  const nome = el('span', 'gc-conflito-nome', c.caminho);
  nome.dir = 'auto';
  b.append(nome);
  if (c.tipo) { b.classList.add('gc-com-tipo'); b.append(el('span', 'gc-conflito-tipo', NOME_CONFLITO[c.tipo])); }
  const marca = c.pronto ? el('span', 'gc-pronto', '✓ pronto') : el('span', 'aq-marca gc-marca-C', 'C');
  marca.setAttribute('aria-hidden', 'true');
  b.append(marca, el('span', 'so-leitor', c.pronto ? ', pronto' : ', com conflito'));
  if (c.fora) {
    b.append(el('span', 'so-leitor', ', fora da pasta do projeto'));
    b.title = `${c.caminho} (fora da pasta do projeto: abra pelo editor)`;
  } else b.title = c.tipo ? `${c.caminho}: ${NOME_CONFLITO[c.tipo]}` : c.caminho;
  if (naoAbre) b.setAttribute('aria-disabled', 'true');
  if (!c.fora && o.atual) b.setAttribute('aria-current', 'true');
  li.append(b);
  if (!c.fora && !c.pronto && c.tipo && ESCOLHAS_DO_TIPO[c.tipo].length > 0) {
    const escolher = botao('btn gc-escolher', 'Escolher…');
    escolher.dataset.caminho = c.caminho;
    escolher.dataset.foco = `${o.prefixo}-escolher-${c.caminho}`; // a janela de escolher devolve o foco a ele, mesmo refeito (modal.ts)
    escolher.setAttribute('aria-label', `Escolher o que fica em ${c.caminho}`);
    if (o.parado) escolher.setAttribute('aria-disabled', 'true');
    li.append(escolher);
  }
  return li;
}

export interface BlocoJuncao {
  el: HTMLElement;
  /** A junção de agora; null: não há, e o bloco some. Depois dela, pintar(). */
  definir(j: Juncao | null): void;
  /** `atual`: o arquivo aberto. Só com uma junção definida. */
  pintar(atual: string | null): void;
  /** Uma ação em andamento. Com uma junção à vista, pintar() vem depois. */
  ocupado(sim: boolean): void;
  definirAgente(nomeIa: string | null, comando: string): void;
  focar(): void;
}

export function montarJuncao(o: {
  prefixo: string;
  acoes: Pick<AcoesPainelCommit, 'abrirArquivo' | 'resolver' | 'desfazer' | 'concluir' | 'escolher'>;
  situacao(texto: string): void;
}): BlocoJuncao {
  let juncao: Juncao | null = null;
  let emAndamento = false;
  const agente = { nomeIa: 'Claude', comando: '' };
  const blocoJuncao = el('section', 'gc-juncao');
  const parou = el('div', 'gc-parou');
  const parouTitulo = el('h3', 'gc-parou-titulo');
  parouTitulo.id = `${o.prefixo}-parou`;
  parou.setAttribute('role', 'group');
  parou.setAttribute('aria-labelledby', parouTitulo.id);
  const parouTexto = el('p', 'gc-parou-texto', 'Nada foi perdido. Corrija com o agente, corrija você mesmo nos arquivos, ou desfaça a junção.');
  const btnResolver = botao('btn btn-primario gc-resolver', 'Corrigir com agente');
  const dicaAgente = el('p', 'gc-agente-dica', dicaDoAgente(agente.nomeIa, agente.comando));
  dicaAgente.id = `${o.prefixo}-agente-dica`;
  btnResolver.setAttribute('aria-describedby', dicaAgente.id);
  const btnDesfazer = botao('btn gc-desfazer', 'Desfazer a junção');
  parou.append(parouTitulo, parouTexto, btnResolver, dicaAgente, btnDesfazer);
  const h3Conflito = el('h3', 'gc-titulo', 'Com conflito');
  h3Conflito.id = `${o.prefixo}-com-conflito`;
  const listaConflito = el('ul', 'gc-conflitos');
  listaConflito.setAttribute('aria-labelledby', h3Conflito.id);
  const btnConcluir = botao('btn gc-concluir', 'Concluir a junção');
  blocoJuncao.append(parou, h3Conflito, listaConflito, btnConcluir);

  /**
   * A lista é refeita a cada releitura do git: o foco do teclado volta ao mesmo botão do mesmo arquivo; se o "Escolher…" dele
   * sumiu, ao arquivo; se o arquivo saiu da lista, ao que ficou no lugar dele (ou ao último); sem nenhum, a "Concluir".
   */
  function devolverFoco(antes: { arquivo: string; indice: number; escolher: boolean }): void {
    const novas = [...listaConflito.querySelectorAll<HTMLElement>('.gc-conflito-linha')];
    const mesma = novas.find((li) => li.dataset.arquivo === antes.arquivo);
    const alvo = (antes.escolher ? mesma?.querySelector<HTMLElement>('.gc-escolher') : null)
      ?? (mesma ?? novas[Math.min(antes.indice, novas.length - 1)])?.querySelector<HTMLElement>('.gc-conflito') ?? btnConcluir;
    alvo.focus({ preventScroll: true });
  }
  function pintar(atual: string | null): void {
    const j = juncao!;
    const comFoco = listaConflito.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>('.gc-conflito-linha') : null;
    const foco = comFoco && {
      arquivo: comFoco.dataset.arquivo!, indice: [...listaConflito.children].indexOf(comFoco), escolher: document.activeElement!.matches('.gc-escolher'),
    };
    const faltam = j.conflitos.filter((c) => !c.pronto).length;
    parouTitulo.textContent = textoParou(j.conflitos.length);
    listaConflito.replaceChildren(...j.conflitos.map((c) => linhaDoConflito(c, { prefixo: o.prefixo, atual: c.caminho === atual, parado: emAndamento })));
    if (foco) devolverFoco(foco);
    btnConcluir.textContent = textoConcluir(faltam);
    btnConcluir.setAttribute('aria-disabled', String(faltam > 0 || emAndamento));
    btnConcluir.classList.toggle('btn-primario', faltam === 0);
  }

  listaConflito.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.gc-escolher') : null;
    if (!b || b.getAttribute('aria-disabled') === 'true') return;
    e.stopPropagation();
    const c = juncao?.conflitos.find((x) => !x.fora && x.caminho === b.dataset.caminho);
    if (c) o.acoes.escolher(c);
  });
  btnResolver.addEventListener('click', (e) => { if (e.detail < 2) o.acoes.resolver(); }); // o agente abre antes do segundo clique de um clique duplo
  btnDesfazer.addEventListener('click', () => { o.acoes.desfazer(); });
  btnConcluir.addEventListener('click', () => {
    if (btnConcluir.getAttribute('aria-disabled') !== 'true') { o.acoes.concluir(); return; }
    const pendentes = juncao?.conflitos.filter((c) => !c.pronto) ?? [];
    const faltam = pendentes.length;
    const como = pendentes.every((c) => !c.tipo) ? `Tire as marcas de conflito dele${faltam === 1 ? '' : 's'}` : 'Resolva cada um (tire as marcas, ou use Escolher…)';
    if (faltam > 0) o.situacao(`Ainda ${faltam === 1 ? 'há 1 arquivo' : `há ${faltam} arquivos`} com conflito (C). ${como} antes de concluir.`);
  });
  listaConflito.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.gc-conflito') : null;
    if (!b || b.getAttribute('aria-disabled') === 'true' || !b.dataset.caminho) return;
    // pelo teclado (detail 0), a aba fixa com o foco no texto; um clique, a pré-visualização; o segundo, o dblclick
    const detalhe = (e as MouseEvent).detail;
    if (detalhe < 2) o.acoes.abrirArquivo(b.dataset.caminho, detalhe === 0, detalhe === 0);
  });
  listaConflito.addEventListener('dblclick', (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('.gc-conflito') : null;
    if (!b || b.getAttribute('aria-disabled') === 'true' || !b.dataset.caminho) return;
    o.acoes.abrirArquivo(b.dataset.caminho, true, true);
  });

  return {
    el: blocoJuncao,
    definir(j) {
      juncao = j;
      blocoJuncao.hidden = j === null;
    },
    pintar,
    ocupado(sim) {
      emAndamento = sim;
      for (const b of [btnResolver, btnDesfazer]) b.setAttribute('aria-disabled', String(sim));
    },
    definirAgente(nomeIa, comando) {
      if (nomeIa !== null) agente.nomeIa = nomeIa;
      agente.comando = comando;
      dicaAgente.textContent = dicaDoAgente(agente.nomeIa, comando);
    },
    focar() { (listaConflito.querySelector<HTMLElement>('.gc-conflito') ?? btnResolver).focus(); },
  };
}
