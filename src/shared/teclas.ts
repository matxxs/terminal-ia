// As combinações de teclas: a leitura do evento do teclado e os textos, na tela e para o leitor de tela. Quais são os atalhos
// do app fica em atalhos.ts. Lógica pura.
//
// Uma combinação é um texto em forma única: modificadores na ordem Ctrl, Alt, Shift, Win e a tecla ("Ctrl+Shift+N",
// "Ctrl+,", "F6"). Duas combinações são a mesma quando os textos são iguais.
//
// `key` ou `code`, por tipo de tecla (o teclado do usuário é ABNT2):
// - Letras: `key`, em maiúscula. É a letra impressa na tecla em qualquer layout, e Shift e Caps Lock só mudam a caixa.
//   `code` entra só se o alfabeto não é o latino, ou se Ctrl+Alt trocou a letra pelo símbolo do AltGr (Ctrl+Alt+C = ₢).
// - Números da fileira de cima: `code`. Com Shift, `key` vira o símbolo (! @ #) e, no 6 do ABNT2, um acento (¨).
// - Pontuação: `key`, desfazendo o Shift (< volta a ser vírgula). `code` dá o nome da posição no teclado americano: no
//   ABNT2 a tecla ; é "Slash" e a / é "IntlRo", e a tela mostraria uma tecla que não é a que o usuário apertou.
// - Teclado numérico: `code`. Ctrl+1 de cima e Ctrl+1 do numérico são teclas diferentes, e a vírgula do numérico não abre
//   as Configurações. Sem Num Lock (ou com Shift, que o Windows desfaz), a tecla já chega como End, seta etc. e vale como
//   a tecla comum. O Enter do numérico é Enter.
// - Teclas com nome (Enter, Tab, F6, setas): `key`, que é a função delas em qualquer layout.

export type Combinacao = string;

/** Teclas com nome: como aparecem na tela e, se for diferente, como o leitor de tela as fala. */
export const NOMES = new Map<string, { texto: string; fala?: string }>([
  ['Enter', { texto: 'Enter' }], ['Tab', { texto: 'Tab' }], ['Space', { texto: 'Espaço' }], ['Escape', { texto: 'Esc' }],
  ['Backspace', { texto: 'Backspace' }], ['Delete', { texto: 'Delete' }], ['Insert', { texto: 'Insert' }],
  ['Home', { texto: 'Home' }], ['End', { texto: 'End' }], ['PageUp', { texto: 'Page Up' }], ['PageDown', { texto: 'Page Down' }],
  ['ArrowUp', { texto: 'Seta para cima' }], ['ArrowDown', { texto: 'Seta para baixo' }],
  ['ArrowLeft', { texto: 'Seta para a esquerda' }], ['ArrowRight', { texto: 'Seta para a direita' }],
  ['Pause', { texto: 'Pause' }], ['ContextMenu', { texto: 'Menu' }], ['PrintScreen', { texto: 'Print Screen' }],
  ['CapsLock', { texto: 'Caps Lock' }], ['NumLock', { texto: 'Num Lock' }], ['ScrollLock', { texto: 'Scroll Lock' }],
  ...Array.from({ length: 24 }, (_v, i): [string, { texto: string }] => [`F${i + 1}`, { texto: `F${i + 1}` }]),
  ...Array.from({ length: 10 }, (_v, i): [string, { texto: string; fala: string }] =>
    [`Num${i}`, { texto: `Num ${i}`, fala: `${i} do teclado numérico` }]),
  ['NumAdd', { texto: 'Num mais', fala: 'mais do teclado numérico' }],
  ['NumSubtract', { texto: 'Num menos', fala: 'menos do teclado numérico' }],
  ['NumMultiply', { texto: 'Num asterisco', fala: 'asterisco do teclado numérico' }],
  ['NumDivide', { texto: 'Num barra', fala: 'barra do teclado numérico' }],
  ['NumDecimal', { texto: 'Num vírgula', fala: 'vírgula do teclado numérico' }],
  ['NumComma', { texto: 'Num ponto', fala: 'ponto do teclado numérico' }], // tecla a mais do ABNT2
]);

const PONTUACAO: Readonly<Record<string, string>> = {
  ',': 'vírgula', '.': 'ponto', ';': 'ponto e vírgula', '/': 'barra', '\\': 'barra invertida', '[': 'abre colchete',
  ']': 'fecha colchete', "'": 'apóstrofo', '-': 'hífen', '=': 'igual', '+': 'mais', '`': 'crase', '~': 'til',
};

/** Símbolo com Shift → tecla sem Shift. Os pares são os mesmos no ABNT2 e no teclado americano. */
const SEM_SHIFT: Readonly<Record<string, string>> = {
  '<': ',', '>': '.', ':': ';', '?': '/', '{': '[', '}': ']', '|': '\\', '"': "'", '_': '-', '+': '=',
};

export interface Partes { ctrl: boolean; alt: boolean; shift: boolean; win: boolean; tecla: string }

export function decompor(c: Combinacao): Partes {
  const m = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Win\+)?(.*)$/su.exec(c)!;
  return { ctrl: !!m[1], alt: !!m[2], shift: !!m[3], win: !!m[4], tecla: m[5]! };
}

function modificadores(p: Omit<Partes, 'tecla'>): string {
  return `${p.ctrl ? 'Ctrl+' : ''}${p.alt ? 'Alt+' : ''}${p.shift ? 'Shift+' : ''}${p.win ? 'Win+' : ''}`;
}

/** Caractere como está na tecla: letra maiúscula e pontuação sem o efeito do Shift. */
export function caractere(c: string, shift: boolean): string {
  const base = shift ? SEM_SHIFT[c] ?? c : c;
  const maiuscula = base.toUpperCase();
  return [...maiuscula].length === 1 ? maiuscula : base; // ß viraria SS
}

/** O que a leitura usa de um KeyboardEvent. */
export interface TeclaEvento {
  key: string; code: string;
  ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean;
  isComposing?: boolean; keyCode?: number;
  getModifierState?(tecla: string): boolean;
}

export type Leitura =
  | { tipo: 'combinacao'; combinacao: Combinacao }
  /** Só modificadores até agora; `texto` mostra o que está apertado ("Ctrl+Shift+"), ou vazio. */
  | { tipo: 'modificadores'; texto: string }
  | { tipo: 'ignorada'; motivo: 'altgr' | 'acento' | 'composicao' | 'desconhecida' };

export function lerTecla(e: TeclaEvento): Leitura {
  const { key, code } = e;
  const mods = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, win: e.metaKey };
  const pronta = (tecla: string): Leitura => ({ tipo: 'combinacao', combinacao: modificadores(mods) + tecla });
  if (e.isComposing || e.keyCode === 229 || key === 'Process') return { tipo: 'ignorada', motivo: 'composicao' };
  // O AltGr chega como Ctrl+Alt com a marca AltGraph: é o usuário digitando / ? ° etc.
  if (key === 'AltGraph' || e.getModifierState?.('AltGraph')) return { tipo: 'ignorada', motivo: 'altgr' };
  if (key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta') return { tipo: 'modificadores', texto: modificadores(mods) };

  const num = /^Numpad(\d|Add|Subtract|Multiply|Divide|Decimal|Comma)$/.exec(code)?.[1];
  // Alt+número do teclado numérico digita um caractere por código, com ou sem Num Lock.
  const codigoAlt = num !== undefined && /^\d$/.test(num) && mods.alt && !mods.ctrl;
  if (num !== undefined && (key.length === 1 || codigoAlt)) return pronta(`Num${num}`);

  const digito = /^Digit(\d)$/.exec(code)?.[1];
  if (digito !== undefined && (key !== 'Dead' || mods.ctrl || mods.alt)) return pronta(digito);
  if (key === 'Dead') return { tipo: 'ignorada', motivo: 'acento' };

  if (key === ' ') return pronta('Space');
  if (NOMES.has(key)) return pronta(key);
  if ([...key].length !== 1) return { tipo: 'ignorada', motivo: 'desconhecida' };

  const letraDaPosicao = /^Key([A-Z])$/.exec(code)?.[1];
  if (mods.ctrl && mods.alt) {
    // O Windows trata Ctrl+Alt como AltGr: `key` pode ser o símbolo, e não a tecla.
    if (letraDaPosicao && !/^[a-z]$/i.test(key)) return pronta(letraDaPosicao);
    if (!/^[!-~çÇ]$/.test(key)) return { tipo: 'ignorada', motivo: 'altgr' };
  }
  if (letraDaPosicao && /^\p{L}$/u.test(key) && !/^\p{Script=Latin}$/u.test(key)) return pronta(letraDaPosicao);
  return pronta(caractere(key, mods.shift));
}

export function mesmaCombinacao(a: Combinacao | null, b: Combinacao | null): boolean {
  return a !== null && a === b;
}

// ---------- textos ----------

/** Uma parte por tecla, para a tela: ["Ctrl", "Shift", "vírgula"]. */
export function partesCombinacao(c: Combinacao): string[] {
  const p = decompor(c);
  return [...modificadores(p).split('+').slice(0, -1), NOMES.get(p.tecla)?.texto ?? PONTUACAO[p.tecla] ?? p.tecla];
}

export function textoCombinacao(c: Combinacao): string { return partesCombinacao(c).join('+'); }

/** Por extenso, para o leitor de tela: "Control mais Shift mais N". */
export function falaCombinacao(c: Combinacao): string {
  const partes = partesCombinacao(c).map((p) => (p === 'Ctrl' ? 'Control' : p === 'Win' ? 'Windows' : p));
  const fala = NOMES.get(decompor(c).tecla)?.fala;
  if (fala) partes[partes.length - 1] = fala;
  return partes.join(' mais ');
}

/** Dica do mouse com a tecla da ação ("Novo terminal (Ctrl+Shift+N)"); sem tecla, só o texto. */
export function comTecla(texto: string, c: Combinacao | null): string {
  return c === null ? texto : `${texto} (${textoCombinacao(c)})`;
}
