// Tema do xterm montado a partir dos tokens CSS atuais (puro: recebe a função que lê o token).
// Toda cor ANSI definida aqui sai dos tokens e é ajustada para contraste >= 4,5:1 sobre o fundo do terminal.
import type { ITheme } from '@xterm/xterm';
import { razaoContraste } from '../../shared/temas.ts';
import type { Tema } from '../../shared/temas.ts';
import { lerTokenDe } from '../tema.ts';

export const CORES_ANSI = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
] as const;
type CorAnsi = (typeof CORES_ANSI)[number];

const MINIMO = 4.5;
const HEX = /^#[0-9a-f]{6}$/i;

function canais(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}
function paraHex(c: number[]): string {
  return '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
}
/** Média de duas cores (para tons sem token próprio: ciano, magenta). */
function misturar(a: string, b: string): string {
  const x = canais(a);
  const y = canais(b);
  return paraHex(x.map((v, i) => (v + y[i]!) / 2));
}
/** Escurece (fundo claro) ou clareia (fundo escuro) até atingir o contraste mínimo; a cor que já passa fica igual. */
function comContraste(cor: string, fundo: string, claro: boolean): string {
  if (!HEX.test(cor) || !HEX.test(fundo) || razaoContraste(cor, fundo) >= MINIMO) return cor;
  const alvo = claro ? 0 : 255;
  const c = canais(cor);
  for (let passo = 1; passo <= 20; passo++) {
    const t = passo / 20;
    const nova = paraHex(c.map((v) => v + (alvo - v) * t));
    if (razaoContraste(nova, fundo) >= MINIMO) return nova;
  }
  return paraHex([alvo, alvo, alvo]);
}

export function temaXterm(ler: (token: string) => string, claro: boolean): ITheme {
  const v = (token: string): string | undefined => {
    const valor = ler(token).trim();
    return valor === '' ? undefined : valor;
  };
  const fundo = v('--fundo');
  const texto = v('--texto');
  const suave = v('--suave');
  const acento = v('--acento');
  const vermelho = v('--vermelho');
  const verde = v('--verde');
  const amarelo = v('--amarelo');
  const azul = v('--acento-texto');
  const mix = (a?: string, b?: string): string | undefined => (a && b && HEX.test(a) && HEX.test(b) ? misturar(a, b) : undefined);
  const magenta = mix(vermelho, azul);
  const ciano = mix(verde, azul);

  const ansi: Partial<Record<CorAnsi, string | undefined>> = {
    red: vermelho, green: verde, yellow: amarelo, blue: azul, magenta, cyan: ciano,
    brightRed: vermelho, brightGreen: verde, brightYellow: amarelo, brightBlue: azul, brightMagenta: magenta, brightCyan: ciano,
    brightBlack: suave,
  };
  if (claro) {
    // Em fundo claro o "branco" do ANSI sumiria e o "preto" é o texto.
    ansi.black = texto;
    ansi.white = suave;
    ansi.brightWhite = texto;
  }
  const tema: ITheme = {
    background: fundo,
    foreground: texto && fundo ? comContraste(texto, fundo, claro) : texto,
    cursor: texto,
    cursorAccent: fundo,
    // Tokens de tema são sempre #rrggbb (validarTema): o sufixo dá a transparência da seleção.
    selectionBackground: acento && HEX.test(acento) ? acento + '66' : undefined,
  };
  for (const k of CORES_ANSI) {
    const cor = ansi[k];
    if (cor !== undefined) tema[k] = fundo ? comContraste(cor, fundo, claro) : cor;
  }
  return tema;
}

export interface CoresDoTema { acento: string; verde: string; vermelho: string; amarelo: string; azul: string; magenta: string }

/** As 6 cores mostradas na biblioteca: o acento e as cores que o terminal usa de fato nesse tema. */
export function coresDoTema(t: Tema): CoresDoTema {
  const x = temaXterm(lerTokenDe(t), !t.escuro);
  return { acento: t.acento, verde: x.green!, vermelho: x.red!, amarelo: x.yellow!, azul: x.blue!, magenta: x.magenta! };
}
