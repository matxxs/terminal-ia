// Cores que o app calcula a partir das 13 do tema (puro). Vale para qualquer tema aceito, também os importados e
// criados: cada cor que recebe texto só se afasta da superfície até onde o texto continua com 4,5:1.
import { AZUL_MAGENTA, misturar, razaoContraste } from '../shared/temas.ts';
import type { Tema } from '../shared/temas.ts';

export const TOKENS_DERIVADOS = [
  '--lateral', '--lateral-hover', '--lateral-ativo', '--contador', '--btn-fundo', '--btn-hover', '--btn-borda', '--tenue',
  '--acento-suave', '--acento-forte', '--verde-suave', '--amarelo-suave', '--azul', '--magenta',
] as const;
export type TokenDerivado = (typeof TOKENS_DERIVADOS)[number];

const MINIMO = 4.5;
/** Peso máximo (%) do acento na mancha de filtro marcado, "Em uso" e área de soltar. */
export const PESO_ACENTO_SUAVE = 23;
/** Peso máximo da cor do selo no fundo dele ("Conectado", "Falta entrar"), o do desenho. */
const PESO_SELO = 0.2;
/** Item ativo do Grafite no desenho: um pouco mais azulado que o texto misturado à barra. */
const ATIVO_GRAFITE = '#3f4249';

const legivel = (textos: readonly string[], sobre: string): boolean => textos.every((c) => razaoContraste(c, sobre) >= MINIMO);

/** `base` com até `peso` de `cor`, o maior que mantém `textos` legíveis. Com peso 0 é a própria base. */
function tingir(base: string, cor: string, peso: number, textos: readonly string[]): string {
  for (let passo = 10; passo > 0; passo--) {
    const c = misturar(base, cor, (peso * passo) / 10);
    if (legivel(textos, c)) return c;
  }
  return base;
}

/** Maior peso inteiro (%) do acento, até `maximo`, com o texto legível por cima em cartões e na tela. */
export function pesoDoAcento(t: Tema, maximo: number): number {
  let p = maximo;
  while (p > 0 && ![t.painel, t.principal].every((s) => legivel([t.texto], misturar(s, t.acento, p / 100)))) p--;
  return p;
}

/** Linha do autor e dica dos campos: um tom abaixo do texto secundário, enquanto der para ler nas três superfícies. */
function tenue(t: Tema): string {
  for (let passo = 8; passo > 0; passo--) {
    const c = misturar(t.suave, t.painel, passo * 0.02);
    if ([t.fundo, t.painel, t.principal].every((s) => legivel([c], s))) return c;
  }
  return t.suave;
}

export function derivar(t: Tema): Record<TokenDerivado, string> {
  const lateral = t.escuro ? t.painel : t.fundo;
  // Na barra: escuros ganham um pouco do texto; se algum texto dela ficasse ilegível, a superfície principal serve.
  const naBarra = [t.texto, t.suave, t.acentoTexto];
  const item = (peso: number): string => {
    if (!t.escuro) return t.painel;
    const c = misturar(lateral, t.texto, peso);
    return legivel(naBarra, c) ? c : t.principal;
  };
  // hasOwn: o id vem do nome que a pessoa deu, e "constructor" existe em todo objeto.
  const [azul, magenta] = (Object.hasOwn(AZUL_MAGENTA, t.id) ? AZUL_MAGENTA[t.id] : undefined)
    ?? [t.acentoTexto, misturar(t.vermelho, t.acentoTexto, 0.5)];
  return {
    '--lateral': lateral,
    '--lateral-hover': item(0.073),
    '--lateral-ativo': t.id === 'grafite' ? ATIVO_GRAFITE : item(0.11),
    '--contador': tingir(lateral, t.texto, t.escuro ? 0.198 : 0.1, [t.texto]),
    '--btn-fundo': tingir(t.painel, t.texto, t.escuro ? 0.073 : 0.04, [t.texto, t.suave]),
    '--btn-hover': tingir(t.painel, t.texto, t.escuro ? 0.12 : 0.09, [t.texto]),
    '--btn-borda': misturar(t.painel, t.texto, 0.29),
    '--tenue': tenue(t),
    '--acento-suave': `color-mix(in srgb, ${t.acento} ${pesoDoAcento(t, PESO_ACENTO_SUAVE)}%, transparent)`,
    '--acento-forte': `color-mix(in srgb, ${t.acento} ${pesoDoAcento(t, PESO_ACENTO_SUAVE + 13)}%, transparent)`,
    '--verde-suave': tingir(t.principal, t.verde, PESO_SELO, [t.verde]),
    '--amarelo-suave': tingir(t.principal, t.amarelo, PESO_SELO, [t.amarelo]),
    '--azul': azul,
    '--magenta': magenta,
  };
}
