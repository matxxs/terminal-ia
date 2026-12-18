// Uma aba da barra (barra-abas.ts): a de um terminal e a de um arquivo, montadas uma vez e pintadas a cada mudança. Os eventos são
// todos da barra; aqui ninguém ouve nada.
import { rotuloDaAbaArquivo, type EstadoAba } from '../arquivos/previa-logica.ts';
import { rotuloDaAba, temStatus, type Aba } from '../telas/abas-logica.ts';
import { el, icone } from './dom.ts';
import { logoCli } from './logo-cli.ts';
import { botao, ICONES, rotular } from './pecas.ts';

/**
 * Aba de um arquivo do projeto (painel Arquivos): fica depois das dos terminais. `estado`: pré-visualização (o nome em
 * itálico, como no VS Code), só leitura (o padrão), editando, ou editado e não salvo (o X vira um ponto, como no Visual Studio).
 */
export interface AbaArquivo { id: string; nome: string; caminho: string; estado?: EstadoAba }
const ICONE_ARQUIVO = 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6';

/** Id da aba e do corpo do terminal: um aponta para o outro (aria-controls e aria-labelledby). */
export const idDaAba = (id: string): string => `ct-${id}-aba`;
export const idDoCorpo = (id: string): string => `ct-${id}-corpo`;

/** Os pedaços de uma aba que mudam depois de montada; `pintado`: o que ela mostra agora, para não tocar no que não mudou. */
export interface AbaMontada {
  el: HTMLElement; aba: HTMLButtonElement; x: HTMLButtonElement; status: HTMLElement | null;
  inicio: HTMLElement; nome: HTMLElement; numero: HTMLElement; conta: HTMLElement; pausa: HTMLElement | null;
  recolhido: HTMLElement | null; pintado: string;
}

export function criarAbaTerminal(a: Aba): AbaMontada {
  const item = el('div', 'ab-item');
  item.dataset.id = a.id;
  const aba = botao('ab-aba');
  aba.id = idDaAba(a.id);
  aba.setAttribute('role', 'tab');
  aba.setAttribute('aria-controls', idDoCorpo(a.id));
  const status = temStatus(a.tipo) ? el('span', 'ab-status') : null;
  const inicio = el('span', 'ab-inicio');
  const nome = el('span', 'ab-nome');
  nome.dir = 'auto'; // um nome em árabe ou hebraico não embaralha o resto e é cortado no fim dele
  const numero = el('span', 'ab-numero');
  const conta = el('span', 'ab-conta'); // com duas ou mais contas daquela IA; o rótulo da aba também diz
  conta.dir = 'auto';
  conta.hidden = true;
  // Aba pausada: a palavra à vista, além do sinal (o leitor de tela ouve o rótulo da aba).
  const pausa = temStatus(a.tipo) ? el('span', 'ab-pausa', 'pausada') : null;
  if (pausa) pausa.hidden = true;
  // Recolhido na grade (botão Recolher da faixa): o traço do botão, no fim da aba, em qualquer terminal; o rótulo da aba diz "recolhido".
  const recolhido = el('span', 'ab-recolhido');
  recolhido.title = 'Recolhido: clique para mostrar';
  recolhido.append(icone(ICONES.recolher));
  recolhido.hidden = true;
  aba.append(logoCli(a.tipo, 'ab-logo'), ...(status ? [status] : []), inicio, nome, numero, conta, ...(pausa ? [pausa] : []), recolhido);
  const x = botao('ab-x', '', ICONES.fechar);
  item.append(aba, x);
  return { el: item, aba, x, status, inicio, nome, numero, conta, pausa, recolhido, pintado: '' };
}

export function criarAbaArquivo(a: AbaArquivo): AbaMontada {
  const item = el('div', 'ab-item ab-item-arquivo');
  item.dataset.id = a.id;
  const aba = botao('ab-aba');
  aba.id = idDaAba(a.id);
  aba.setAttribute('role', 'tab');
  aba.setAttribute('aria-controls', idDoCorpo(a.id));
  const logo = icone(ICONE_ARQUIVO);
  logo.classList.add('ab-logo');
  const nome = el('span', 'ab-nome');
  nome.dir = 'auto';
  aba.append(logo, nome);
  const x = botao('ab-x', '', ICONES.fechar);
  const ponto = el('span', 'ab-ponto');
  ponto.setAttribute('aria-hidden', 'true');
  x.append(ponto);
  item.append(aba, x);
  return { el: item, aba, x, status: null, inicio: el('span'), nome, numero: el('span'), conta: el('span'), pausa: null, recolhido: null, pintado: '' };
}

export function pintarAbaArquivo(i: AbaMontada, a: AbaArquivo): void {
  const estado = a.estado ?? 'lendo';
  const chave = `${estado}\0${a.caminho}`;
  if (i.pintado === chave) return;
  i.pintado = chave;
  const { rotulo, dica } = rotuloDaAbaArquivo(a.nome, a.caminho, estado);
  i.aba.setAttribute('aria-label', rotulo);
  i.aba.title = dica;
  i.el.classList.toggle('ab-previa', estado === 'previa');
  i.el.classList.toggle('ab-nao-salvo', estado === 'nao-salvo');
  if (estado === 'nao-salvo') {
    i.x.setAttribute('aria-label', `Fechar ${a.nome}, não salvo`);
    i.x.title = 'Não salvo';
  } else rotular(i.x, `Fechar ${a.nome}`);
  i.nome.textContent = a.nome;
}

export function pintarAbaTerminal(i: AbaMontada, a: Aba): void {
  const rotulo = rotuloDaAba(a);
  // Retomando, o rótulo não diz o estado, mas o sinal mostra: o estado entra na chave.
  const chave = JSON.stringify([rotulo, a.texto, a.estado]);
  if (i.pintado === chave) return;
  i.pintado = chave;
  rotular(i.aba, rotulo);
  rotular(i.x, `Fechar ${a.titulo}`);
  if (i.status) i.status.dataset.estado = a.retomada === 'pausada' ? 'pausada' : a.estado ?? 'nenhum';
  if (i.pausa) i.pausa.hidden = a.retomada !== 'pausada';
  if (i.recolhido) i.recolhido.hidden = !a.recolhido;
  i.inicio.textContent = a.texto.inicio;
  i.nome.textContent = a.texto.nome;
  i.numero.textContent = a.texto.numero;
  i.conta.textContent = a.conta ?? '';
  i.conta.hidden = a.conta === null;
}
