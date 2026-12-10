// Miniaturas do app com as cores de um tema qualquer (não o aplicado) e a legenda do tema. Só desenho.
import { CORES_TEMA } from '../../shared/temas.ts';
import type { Tema } from '../../shared/temas.ts';
import { el, icone } from '../componentes/dom.ts';
import { coresPrevia, textoContraste } from './aparencia-logica.ts';

const LINHAS: readonly [string, string][] = [
  ['comando', '› npm run dev'], ['saida', 'compilando…'], ['ok', '✓ pronto em 1,2s'], ['erro', '✗ 1 teste falhou'],
];
const PONTOS = ['acento', 'verde', 'vermelho', 'amarelo', 'azul', 'magenta'] as const;

/** Define em `alvo` as variáveis --t-* que as miniaturas e os pontos de cor usam. */
export function pintarTema(alvo: HTMLElement, t: Tema): void {
  for (const c of CORES_TEMA) alvo.style.setProperty(`--t-${c}`, t[c]);
  const p = coresPrevia(t);
  alvo.style.setProperty('--t-previa-lateral', p.lateral);
  alvo.style.setProperty('--t-previa-corpo', p.corpo);
  alvo.style.setProperty('--t-previa-terminal', p.terminal);
  for (const c of PONTOS) alvo.style.setProperty(`--t-ponto-${c}`, p[c]);
}

function terminal(): HTMLElement {
  const t = el('div', 'pv-terminal');
  for (const [tipo, texto] of LINHAS) t.append(el('span', `pv-linha pv-linha-${tipo}`, texto));
  return t;
}

/** A miniatura dos cartões da biblioteca. */
export function previaCartao(): HTMLElement {
  const p = el('div', 'pv');
  p.setAttribute('aria-hidden', 'true');
  const lateral = el('div', 'pv-lateral');
  lateral.append(el('span', 'pv-item pv-item-ativo'), el('span', 'pv-item'), el('span', 'pv-item'), el('span', 'pv-item'));
  const topo = el('div', 'pv-topo');
  topo.append(el('span', 'pv-titulo'), el('span', 'pv-sub'), el('span', 'pv-botao'));
  const corpo = el('div', 'pv-corpo');
  corpo.append(topo, terminal());
  p.append(lateral, corpo);
  return p;
}

const ICONES = {
  marca: 'M7 9l3 3-3 3M12 15h5',
  inicio: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  pasta: 'M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  terminais: 'M4 5h16v14H4zM7 9l3 3-3 3M12 15h5',
};

/**
 * A miniatura grande do editor. Cada cor aparece onde o app a usa, para quem edita ver o que cada campo muda:
 * barra lateral, campo e terminal no fundo do terminal; tela; cartão; e os textos e bordas de cada um.
 */
export function previaGrande(): HTMLElement {
  const p = el('div', 'pg');
  p.setAttribute('aria-hidden', 'true');
  const marca = el('div', 'pg-marca');
  const logo = el('span', 'pg-logo');
  logo.append(icone(ICONES.marca));
  marca.append(logo, el('span', undefined, 'Terminal IA'));
  const item = (d: string, texto: string, ativo = false): HTMLElement => {
    const i = el('div', ativo ? 'pg-item pg-item-ativo' : 'pg-item');
    i.append(icone(d), el('span', undefined, texto));
    return i;
  };
  const lateral = el('div', 'pg-lateral');
  lateral.append(marca, item(ICONES.inicio, 'Início'), el('div', 'pg-secao', 'PROJETOS'), item(ICONES.pasta, 'api-pedidos', true),
    item(ICONES.pasta, 'app-mobile'), item(ICONES.terminais, 'Terminais'));

  const titulos = el('div', 'pg-titulos');
  titulos.append(el('span', 'pg-titulo', 'api-pedidos'), el('span', 'pg-suave', '2 terminais abertos'));
  const topo = el('div', 'pg-topo');
  topo.append(titulos, el('span', 'pg-botao', 'Novo terminal'));
  const campos = el('div', 'pg-campos');
  campos.append(el('span', 'pg-campo', 'Buscar…'), el('span', 'pg-selo', 'Em uso ✓'));
  const estado = el('div', 'pg-estado');
  estado.append(el('span', 'pg-atencao', '● Precisa da sua resposta'));
  const cartao = el('div', 'pg-cartao');
  cartao.append(campos, terminal(), estado);
  const corpo = el('div', 'pg-corpo');
  corpo.append(topo, cartao);
  p.append(lateral, corpo);
  return p;
}

/** Nome, selos e as 6 cores; abaixo, origem (só dos pessoais), autor e contraste. Igual no cartão da biblioteca e no editor. */
export function legendaTema(t: Tema, opcoes: { emUso?: boolean; origem?: string; titulo: 'h2' | 'p' }): HTMLElement[] {
  const topo = el('div', 'ap-topo');
  topo.append(el(opcoes.titulo, 'ap-nome', t.nome), el('span', 'ap-selo', t.escuro ? 'Escuro' : 'Claro'));
  if (opcoes.emUso) {
    const uso = el('span', 'ap-selo ap-selo-uso', 'Em uso ');
    const marca = el('span', undefined, '✓');
    marca.setAttribute('aria-hidden', 'true');
    uso.append(marca);
    topo.append(uso);
  }
  const pontos = el('span', 'ap-pontos');
  pontos.setAttribute('aria-hidden', 'true');
  for (const c of PONTOS) pontos.append(el('span', `ap-ponto ap-ponto-${c}`));
  topo.append(pontos);
  const origem = opcoes.origem ? `${opcoes.origem} · ` : '';
  const meta = el('p', 'ap-meta', `${origem}por ${t.autor} · `);
  meta.append(el('span', 'ap-contraste', textoContraste(t)));
  return [topo, meta];
}
