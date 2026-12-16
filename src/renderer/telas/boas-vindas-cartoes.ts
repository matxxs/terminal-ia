// O que a tela de Início mostra: a saudação e os três cartões numerados (nome, CLIs, pasta). O que cada clique faz é de boas-vindas.ts.
import type { Projeto } from '../../main/db.ts';
import { botao, el } from '../componentes/dom.ts';
import { EM_DUVIDA, modeloClis, rotuloBotaoNome, type CliVisao } from './boas-vindas-modelo.ts';

const NS = 'http://www.w3.org/2000/svg';
function svg(d: string, classe: string): SVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', classe);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}
const ICONE_TERMINAL = 'M4 5h16v14H4zM7 9l3 3-3 3M12 15h5';
const ICONE_PASTA = 'M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z';

export function criarCabeca(titulo: string): { cabeca: HTMLElement; h1: HTMLElement } {
  const cabeca = el('header', 'bv-cabeca');
  const logo = el('span', 'bv-marca');
  logo.append(svg(ICONE_TERMINAL, 'bv-marca-icone'));
  const h1 = el('h1', undefined, titulo);
  h1.id = 'bv-titulo';
  cabeca.append(logo, h1, el('p', 'bv-sub', 'Suas CLIs de IA, terminais reais e o contexto do projeto num só lugar.'));
  return { cabeca, h1 };
}

function cartao(numero: string, tituloId: string, titulo: string, descricao: string): { raiz: HTMLElement; corpo: HTMLElement; selo: HTMLElement } {
  const raiz = el('section', 'cartao bv-cartao');
  raiz.setAttribute('aria-labelledby', tituloId);
  const selo = el('span', 'bv-selo', numero);
  selo.setAttribute('aria-hidden', 'true');
  const cab = el('div', 'bv-cab');
  const h = el('h2', undefined, titulo);
  h.id = tituloId;
  cab.append(h, el('p', 'bv-desc', descricao));
  const corpo = el('div', 'bv-corpo');
  const topo = el('div', 'bv-topo');
  topo.append(selo, cab);
  raiz.append(topo, corpo);
  return { raiz, corpo, selo };
}

export interface CartaoNome {
  raiz: HTMLElement;
  /** O número do cartão, que vira ✓ com o nome salvo. */
  selo: HTMLElement;
  form: HTMLFormElement;
  entrada: HTMLInputElement;
  botaoNome: HTMLButtonElement;
  /** '' tira o erro. */
  mostrarErro(msg: string): void;
}

export function cartaoNome(nomeSalvo: string): CartaoNome {
  const { raiz, corpo, selo } = cartao('1', 'bv-t1', 'Como devemos chamar você?', 'Usamos o seu nome para cumprimentar você aqui no app.');
  const form = el('form', 'bv-form');
  form.noValidate = true;
  const label = el('label', undefined, 'Seu nome');
  label.htmlFor = 'bv-nome';
  const entrada = el('input');
  entrada.id = 'bv-nome';
  entrada.type = 'text';
  entrada.maxLength = 40;
  entrada.autocomplete = 'name';
  entrada.value = nomeSalvo;
  const botaoNome = el('button', 'btn btn-primario', rotuloBotaoNome(nomeSalvo));
  botaoNome.type = 'submit';
  const linha = el('div', 'bv-linha');
  linha.append(entrada, botaoNome);
  const erro = el('p', 'bv-erro');
  erro.id = 'bv-nome-erro';
  erro.setAttribute('role', 'alert');
  form.append(label, linha, erro);
  corpo.append(form);

  const mostrarErro = (msg: string): void => {
    erro.textContent = msg;
    if (msg) { entrada.setAttribute('aria-invalid', 'true'); entrada.setAttribute('aria-describedby', 'bv-nome-erro'); }
    else { entrada.removeAttribute('aria-invalid'); entrada.removeAttribute('aria-describedby'); }
  };
  entrada.addEventListener('input', () => { if (erro.textContent) mostrarErro(''); });
  return { raiz, selo, form, entrada, botaoNome, mostrarErro };
}

function itemCli(c: CliVisao): HTMLElement {
  const li = el('li', c.encontrada ? 'bv-cli' : 'bv-cli bv-cli-ausente');
  let logo: HTMLElement;
  if (c.mono) {
    logo = el('span', 'bv-logo bv-logo-mono');
    logo.style.setProperty('mask-image', `url(${c.logo})`);
    logo.style.setProperty('-webkit-mask-image', `url(${c.logo})`);
    logo.setAttribute('aria-hidden', 'true');
  } else {
    const img = el('img', 'bv-logo');
    img.src = c.logo;
    img.alt = '';
    logo = img;
  }
  const texto = el('span', 'bv-cli-texto');
  texto.append(el('span', 'bv-cli-nome', c.nome));
  const sit = el('span', c.encontrada ? 'bv-situacao bv-ok' : 'bv-situacao bv-ausente');
  const marca = el('span', undefined, c.encontrada ? '✓' : c.situacao === EM_DUVIDA ? '?' : '✕');
  marca.setAttribute('aria-hidden', 'true');
  sit.append(marca, document.createTextNode(' ' + c.situacao));
  texto.append(sit);
  if (c.instrucao) texto.append(el('span', 'bv-instrucao', c.instrucao));
  li.append(logo, texto);
  return li;
}

/** `procurar` nunca falha: sem resposta, o cartão diz que não deu para verificar. */
export function cartaoClis(): { raiz: HTMLElement; procurar(): Promise<void> } {
  const { raiz, corpo } = cartao('2', 'bv-t2', 'CLIs encontradas no seu computador', 'Usamos as suas contas. Nenhum modelo vem embutido no app.');
  const lista = el('ul', 'bv-clis');
  lista.setAttribute('aria-label', 'CLIs de IA');
  const nota = el('p', 'bv-desc', 'Procurando as CLIs…');
  corpo.append(nota, lista);
  return {
    raiz,
    async procurar() {
      try {
        const visoes = modeloClis(await window.api.clis.detectar());
        nota.remove();
        lista.replaceChildren(...visoes.map(itemCli));
      } catch {
        nota.textContent = 'Não foi possível verificar as CLIs agora. Abra a tela de novo para tentar outra vez.';
        nota.classList.add('bv-erro-nota');
      }
    },
  };
}

export interface CartaoPasta {
  raiz: HTMLElement;
  /** Onde a pasta pode ser solta; o botão fica dentro dela. */
  zona: HTMLElement;
  botaoPasta: HTMLButtonElement;
  /** null: não deu para ler os projetos. */
  pintarRecentes(projetos: readonly Projeto[] | null, liberado: boolean): void;
}

export function cartaoPasta(aoEscolher: () => void, aoAbrirRecente: (p: Projeto) => void): CartaoPasta {
  const { raiz, corpo } = cartao('3', 'bv-t3', 'Abra a pasta de um projeto', 'Os agentes trabalham nos arquivos dessa pasta.');
  const zona = el('div', 'bv-zona');
  const botaoPasta = botao('btn btn-primario', 'Escolher pasta…', aoEscolher);
  zona.append(svg(ICONE_PASTA, 'bv-zona-icone'), el('p', undefined, 'Arraste uma pasta aqui ou'), botaoPasta);
  const titulo = el('h3', 'bv-recentes-t', 'Recentes');
  const lista = el('ul', 'bv-recentes');
  lista.setAttribute('aria-label', 'Projetos recentes');
  const vazio = el('p', 'bv-desc');
  corpo.append(zona, titulo, lista, vazio);
  return {
    raiz, zona, botaoPasta,
    pintarRecentes(projetos, liberado) {
      const salvos = projetos ?? [];
      vazio.textContent = projetos === null ? 'Não foi possível ler os projetos.' : 'Nenhum projeto recente ainda.';
      vazio.classList.toggle('bv-erro-nota', projetos === null);
      vazio.hidden = salvos.length > 0;
      titulo.hidden = salvos.length === 0;
      lista.replaceChildren(...salvos.slice(0, 5).map((p) => {
        const li = el('li');
        const b = botao('bv-recente', '', () => aoAbrirRecente(p));
        b.disabled = !liberado;
        b.append(el('span', 'bv-recente-nome', p.nome), el('span', 'bv-recente-caminho', p.caminho));
        li.append(b);
        return li;
      }));
    },
  };
}
