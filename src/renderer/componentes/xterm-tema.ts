// Tema do xterm montado a partir dos tokens CSS atuais (puro: recebe a função que lê o token).
import type { ITheme } from '@xterm/xterm';

export function temaXterm(ler: (token: string) => string, claro: boolean): ITheme {
  const v = (token: string): string | undefined => {
    const valor = ler(token).trim();
    return valor === '' ? undefined : valor;
  };
  const texto = v('--texto');
  const suave = v('--suave');
  const acento = v('--acento');
  const tema: ITheme = {
    background: v('--fundo'),
    foreground: texto,
    cursor: texto,
    cursorAccent: v('--fundo'),
    // Tokens de tema são sempre #rrggbb (validarTema): o sufixo dá a transparência da seleção.
    selectionBackground: acento && /^#[0-9a-f]{6}$/i.test(acento) ? acento + '66' : undefined,
    red: v('--vermelho'),
    green: v('--verde'),
    yellow: v('--amarelo'),
    blue: v('--acento-texto'),
    brightRed: v('--vermelho'),
    brightGreen: v('--verde'),
    brightYellow: v('--amarelo'),
    brightBlue: v('--acento-texto'),
  };
  if (claro) {
    // Em fundo claro o "branco" do ANSI sumiria e o "preto" é o texto.
    tema.black = texto;
    tema.brightBlack = suave;
    tema.white = suave;
    tema.brightWhite = texto;
  }
  return tema;
}
