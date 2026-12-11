// Faixa de consumo de cada pasta do menu, no lugar do ícone: cheia de baixo para cima com a CPU da pasta, o número no meio. A
// RAM e cada terminal ficam no detalhe (dica do mouse e do foco) e no nome acessível. A barra lateral é redesenhada inteira às
// vezes; entre um desenho e outro, cada medida (a cada 3 s) só troca textos e a altura do que está cheio, sem refazer a lista.
// Uma pasta sem terminal vivo (ou com a caixa das pastas desmarcada) fica como sempre foi.
import type { TerminalReg } from '../../main/db.ts';
import { cpu } from '../cpu-estado.ts';
import { modeloAbas } from '../telas/abas-logica.ts';
import { el } from './dom.ts';
import { medidorDaPasta, type ConsumoMedido } from './medidor-logica.ts';

interface Linha {
  b: HTMLButtonElement;
  projeto: number;
  /** A dica e o nome acessível de antes da faixa (na barra recolhida o nome fica no aria-label). */
  dica: string;
  rotulo: string | null;
  /** O nome acessível tem números (e não "medindo"). */
  leitorComValor: boolean;
}

const linhas = new Map<number, Linha>();
let assinado = false;

// Terminais de cada pasta: os nomes, para o detalhe (a tela de terminais só conhece a pasta aberta), e quem a medida ainda
// traz mas já não tem aba. Fechar ou renomear uma aba não gera evento: a lista é relida quando o número de abas da pasta muda
// (a barra lateral é redesenhada) e quando o detalhe vai aparecer (mouse ou foco na linha).
const registros = new Map<number, TerminalReg[]>();
const listando = new Set<number>();
/** Ids já pedidos (não pede de novo a cada medida se a lista falhar). */
const pedidos = new Set<string>();
/** Abas fechadas. Um id nunca volta. */
const fechados = new Set<string>();
/** Quantas abas cada pasta tinha no último desenho da barra lateral. */
const abasDe = new Map<number, number>();

const idsDa = (projeto: number, c: ConsumoMedido): string[] => Object.keys(c.projetoDe).filter((id) => c.projetoDe[id] === projeto);

function consumo(): ConsumoMedido {
  const c = cpu.consumo();
  if (fechados.size === 0) return c;
  return { ...c, projetoDe: Object.fromEntries(Object.entries(c.projetoDe).filter(([id]) => !fechados.has(id))) };
}

/** Relê os terminais da pasta (um pedido por pasta de cada vez) e pinta de novo. */
function listar(projeto: number): void {
  if (listando.has(projeto)) return;
  listando.add(projeto);
  const antes = idsDa(projeto, consumo());
  window.api.terminais.listar(projeto).then((regs) => {
    registros.set(projeto, regs);
    for (const id of antes) if (!regs.some((r) => r.id === id)) fechados.add(id);
  }, () => { /* fica "Terminal" */ }).finally(() => { listando.delete(projeto); pintar(); });
}

function titulos(projeto: number, c: ConsumoMedido): Map<string, string> {
  const regs = registros.get(projeto) ?? [];
  const novos = idsDa(projeto, c).filter((id) => !pedidos.has(id) && !regs.some((r) => r.id === id));
  if (novos.length > 0) { listar(projeto); for (const id of novos) pedidos.add(id); }
  return new Map(modeloAbas(regs, () => null).map((a) => [a.id, a.titulo]));
}

function assinar(): void {
  if (assinado) return;
  assinado = true;
  cpu.aoMudar(pintar);
  window.api.aoEvento((e) => {
    if (e.tipo !== 'terminal.nome') return;
    for (const regs of registros.values()) {
      const r = regs.find((x) => x.id === e.terminalId);
      if (r) { r.nome = e.nome; pintar(); return; }
    }
  });
}

function tirar(l: Linha): void {
  const b = l.b;
  for (const e of b.querySelectorAll(':scope > :is(.faixa, .nav-consumo-leitor)')) e.remove();
  delete b.dataset.consumo;
  if (l.dica) b.title = l.dica; else b.removeAttribute('title');
  if (l.rotulo !== null) b.setAttribute('aria-label', l.rotulo);
}

/** O número com o "%" à parte: na barra recolhida, se "100%" não couber, o "%" sai (a dica e o nome acessível dizem tudo). */
function numero(texto: string): Node[] {
  const [valor, pct] = texto.endsWith('%') ? [texto.slice(0, -1), '%'] : [texto, ''];
  return [document.createTextNode(valor), el('span', 'faixa-pct', pct)];
}

function pintarLinha(l: Linha, c: ConsumoMedido): void {
  const m = medidorDaPasta(c, l.projeto, titulos(l.projeto, c));
  if (!m) { tirar(l); return; }
  const b = l.b;
  let faixa = b.querySelector<HTMLElement>(':scope > .faixa');
  if (!faixa) {
    // Duas cópias do número: a de cima fica dentro da parte cheia (cortada nela), com a cor que contrasta com o enchimento.
    faixa = el('span', 'faixa');
    faixa.ariaHidden = 'true';
    const cheia = el('span', 'faixa-cheia');
    cheia.append(el('span', 'faixa-num'));
    faixa.append(el('span', 'faixa-num'), cheia);
    b.prepend(faixa);
  }
  let leitor = b.querySelector<HTMLElement>(':scope > .nav-consumo-leitor');
  if (!leitor) { leitor = el('span', 'nav-consumo-leitor so-leitor'); b.append(leitor); }
  b.dataset.consumo = '';
  if (m.nivel) faixa.dataset.nivel = m.nivel; else delete faixa.dataset.nivel;
  faixa.style.setProperty('--cheio', String(m.cheio));
  if (faixa.dataset.numero !== m.numero) {
    faixa.dataset.numero = m.numero;
    for (const n of faixa.querySelectorAll('.faixa-num')) n.replaceChildren(...numero(m.numero));
  }
  // O nome acessível não muda a cada medida com o foco na linha (o leitor de tela a repetiria): vale o de quando o foco chegou,
  // até os números deixarem de valer (aí diz "medindo", nunca um número velho como se fosse atual).
  const comValor = m.numero !== '…';
  if (document.activeElement !== b || !leitor.textContent || comValor !== l.leitorComValor) {
    leitor.textContent = `, ${m.leitor}`;
    l.leitorComValor = comValor;
    if (l.rotulo !== null) b.setAttribute('aria-label', `${l.rotulo}, ${m.leitor}`);
  }
  b.title = [l.dica || (b.querySelector(':scope > .nav-rotulo')?.textContent ?? ''), ...m.dica].join('\n');
  // Com o foco do teclado, a dica ao lado da barra é a do momento em que o foco chegou: refaz com os números de agora
  // (só se ela está à vista: fechada com Esc, continua fechada).
  if (document.activeElement === b && document.querySelector('.lateral-dica:not([hidden])')) b.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
}

function pintar(): void {
  const c = consumo();
  for (const [projeto, l] of linhas) {
    if (!l.b.isConnected) { linhas.delete(projeto); continue; }
    pintarLinha(l, c);
  }
}

/**
 * Na linha da pasta, depois de a barra lateral montá-la (com o nome, a dica, o contador e, se recolhida, o aria-label).
 * `abas`: quantas abas a pasta tem (vivas ou encerradas). Mudou desde o último desenho, ou a medida traz mais terminais que
 * isso: uma aba abriu ou fechou, e a lista é relida.
 */
export function medidorNaLinha(b: HTMLButtonElement, projeto: number, abas: number): void {
  assinar();
  const l: Linha = { b, projeto, dica: b.title, rotulo: b.getAttribute('aria-label'), leitorComValor: false };
  linhas.set(projeto, l);
  const c = consumo();
  const antes = abasDe.get(projeto);
  abasDe.set(projeto, abas);
  if (idsDa(projeto, c).length > 0 && (idsDa(projeto, c).length > abas || (antes !== undefined && antes !== abas))) listar(projeto);
  // O detalhe vai aparecer: relê os nomes (renomear uma aba não avisa ninguém). O focusin refeito acima não conta.
  const reler = (e: Event): void => { if (e.isTrusted && b.dataset.consumo !== undefined) listar(projeto); };
  b.addEventListener('pointerenter', reler);
  b.addEventListener('focusin', reler);
  pintarLinha(l, c);
}
