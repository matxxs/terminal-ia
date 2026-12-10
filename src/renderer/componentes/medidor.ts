// Medidor de consumo de cada pasta do menu e a linha "Computador". A barra lateral é redesenhada inteira às vezes; entre um
// desenho e outro, cada medida (a cada 3 s) só troca textos e a altura do que está cheio, sem refazer a lista. Uma pasta sem
// terminal vivo (ou com a opção desligada) fica como sempre foi.
import type { TerminalReg } from '../../main/db.ts';
import { cpu } from '../cpu-estado.ts';
import { modeloAbas } from '../telas/abas-logica.ts';
import { el, icone } from './dom.ts';
import { linhaComputador, medidorDaPasta, type ConsumoMedido, type Nivel } from './medidor-logica.ts';

/** Atenção: triângulo; alta: octógono. A forma diz o nível também sem a cor. */
const ICONE_RAM: Record<Exclude<Nivel, 'normal'>, string> = {
  atencao: 'M12 3.8l9.2 16H2.8zM12 10v4.2M12 17.1h.01',
  alto: 'M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3zM12 7.6v5.4M12 16.4h.01',
};

interface Linha {
  b: HTMLButtonElement;
  projeto: number;
  /** A dica e o nome acessível de antes do medidor (na barra recolhida o nome fica no aria-label). */
  dica: string;
  rotulo: string | null;
}

const linhas = new Map<number, Linha>();
let computador: HTMLElement | null = null;
let assinado = false;

// Terminais de cada pasta: os nomes, para o detalhe (a tela de terminais só conhece a pasta aberta), e quem a medida ainda
// traz mas já não tem aba. Fechar uma aba não gera evento; sem isto, ela contaria na soma até a próxima medida (até 3 s).
const registros = new Map<number, TerminalReg[]>();
const listando = new Set<number>();
/** Ids já pedidos (não pede de novo a cada medida se a lista falhar). */
const pedidos = new Set<string>();
/** Abas fechadas. Um id nunca volta. */
const fechados = new Set<string>();

const idsDa = (projeto: number, c: ConsumoMedido): string[] => Object.keys(c.projetoDe).filter((id) => c.projetoDe[id] === projeto);

function consumo(): ConsumoMedido {
  const c = cpu.consumo();
  if (fechados.size === 0) return c;
  return { ...c, projetoDe: Object.fromEntries(Object.entries(c.projetoDe).filter(([id]) => !fechados.has(id))) };
}

/** Relê os terminais da pasta; devolve se pediu (um pedido por pasta de cada vez). */
function listar(projeto: number): boolean {
  if (listando.has(projeto)) return false;
  listando.add(projeto);
  const antes = idsDa(projeto, consumo());
  window.api.terminais.listar(projeto).then((regs) => {
    registros.set(projeto, regs);
    for (const id of antes) if (!regs.some((r) => r.id === id)) fechados.add(id);
  }, () => { /* fica "Terminal" */ }).finally(() => { listando.delete(projeto); pintar(); });
  return true;
}

function titulos(projeto: number, c: ConsumoMedido): Map<string, string> {
  const regs = registros.get(projeto) ?? [];
  const novos = idsDa(projeto, c).filter((id) => !pedidos.has(id) && !regs.some((r) => r.id === id));
  if (novos.length > 0 && listar(projeto)) for (const id of novos) pedidos.add(id);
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

function parte<K extends keyof HTMLElementTagNameMap>(b: HTMLElement, tag: K, classe: string, colocar: (e: HTMLElementTagNameMap[K]) => void): HTMLElementTagNameMap[K] {
  const achado = b.querySelector<HTMLElementTagNameMap[K]>(`:scope > .${classe}`);
  if (achado) return achado;
  const e = el(tag, classe);
  colocar(e);
  return e;
}

function tirar(l: Linha): void {
  const b = l.b;
  for (const e of b.querySelectorAll(':scope > :is(.medidor, .nav-ram, .nav-consumo-leitor)')) e.remove();
  delete b.dataset.consumo;
  if (l.dica) b.title = l.dica; else b.removeAttribute('title');
  if (l.rotulo !== null) b.setAttribute('aria-label', l.rotulo);
}

function pintarLinha(l: Linha, c: ConsumoMedido): void {
  const m = medidorDaPasta(c, l.projeto, titulos(l.projeto, c));
  if (!m) { tirar(l); return; }
  const b = l.b;
  const medidor = parte(b, 'span', 'medidor', (e) => {
    e.ariaHidden = 'true';
    const cheio = el('span', 'medidor-cheio');
    cheio.append(el('span', 'medidor-num'));
    e.append(el('span', 'medidor-num'), cheio);
    b.prepend(e);
  });
  const ram = parte(b, 'span', 'nav-ram', (e) => {
    e.ariaHidden = 'true';
    e.append(el('span', 'nav-ram-texto'));
    (b.querySelector(':scope > .nav-rotulo') ?? medidor).after(e);
  });
  const leitor = parte(b, 'span', 'nav-consumo-leitor', (e) => { e.classList.add('so-leitor'); b.append(e); });
  b.dataset.consumo = '';
  if (m.nivel) medidor.dataset.nivel = m.nivel; else delete medidor.dataset.nivel;
  medidor.style.setProperty('--cheio', String(m.cheio));
  // O "%" à parte: na barra recolhida não cabe com 100 (o nome acessível e a dica dizem "CPU 100%").
  const [valor, pct] = m.numero.endsWith('%') ? [m.numero.slice(0, -1), '%'] : [m.numero, ''];
  for (const n of medidor.querySelectorAll('.medidor-num')) if (n.textContent !== m.numero) n.replaceChildren(valor, el('span', 'medidor-pct', pct));
  ram.querySelector('.nav-ram-texto')!.textContent = m.ram;
  const nivelRam = m.nivelRam && m.nivelRam !== 'normal' ? m.nivelRam : null;
  if (ram.dataset.nivel !== (nivelRam ?? undefined)) {
    ram.querySelector('.icone')?.remove();
    if (nivelRam) { ram.dataset.nivel = nivelRam; ram.append(icone(ICONE_RAM[nivelRam])); } else delete ram.dataset.nivel;
  }
  // O nome acessível não muda com o foco nele: o leitor de tela repetiria a linha a cada medida. Vale o de quando o foco chegou.
  if (document.activeElement !== b || !leitor.textContent) {
    leitor.textContent = `, ${m.leitor}`;
    if (l.rotulo !== null) b.setAttribute('aria-label', `${l.rotulo}, ${m.leitor}`);
  }
  const nome = b.querySelector(':scope > .nav-rotulo')?.textContent ?? '';
  b.title = [l.dica || nome, ...m.dica].join('\n');
  // Com o foco do teclado, a dica ao lado da barra é a do momento em que o foco chegou: refaz com os números de agora
  // (só se ela está à vista: fechada com Esc, continua fechada).
  if (document.activeElement === b && document.querySelector('.lateral-dica:not([hidden])')) b.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
}

function pintarComputador(e: HTMLElement, c: ConsumoMedido): void {
  const l = linhaComputador(c);
  e.hidden = l === null;
  e.querySelector('.nav-computador-rotulo')!.textContent = l?.rotulo ?? '';
  e.querySelector('.nav-computador-valor')!.textContent = l?.valor ?? '';
  e.querySelector('.so-leitor')!.textContent = l?.leitor ?? '';
  e.title = l?.dica ?? '';
}

function pintar(): void {
  const c = consumo();
  for (const [projeto, l] of linhas) {
    if (!l.b.isConnected) { linhas.delete(projeto); continue; }
    pintarLinha(l, c);
  }
  if (computador?.isConnected) pintarComputador(computador, c);
}

/**
 * Na linha da pasta, depois de a barra lateral montá-la (com o nome, o contador e, se recolhida, o aria-label e a dica).
 * `abas`: quantos terminais a pasta tem; a medida trazendo mais que isso é aba fechada depois dela.
 */
export function medidorNaLinha(b: HTMLButtonElement, projeto: number, abas: number): void {
  assinar();
  const l: Linha = { b, projeto, dica: b.title, rotulo: b.getAttribute('aria-label') };
  linhas.set(projeto, l);
  const c = consumo();
  if (idsDa(projeto, c).length > abas) listar(projeto);
  pintarLinha(l, c);
}

/** A linha "Computador", no fim da lista de pastas: some quando não há o que mostrar. */
export function linhaDoComputador(): HTMLElement {
  assinar();
  const e = el('div', 'nav-computador');
  const texto = el('span', 'nav-computador-texto');
  texto.ariaHidden = 'true';
  texto.append(el('span', 'nav-computador-rotulo'), el('span', 'nav-computador-valor'));
  e.append(texto, el('span', 'so-leitor'));
  computador = e;
  pintarComputador(e, consumo());
  return e;
}
