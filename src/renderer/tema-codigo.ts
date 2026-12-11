// Cores da aba de leitura de arquivo, calculadas de cada tema (puro): as da sintaxe e as das mudanças desde o último
// commit. Toda cor de texto fica com 4,5:1 sobre o fundo do arquivo e sobre os três fundos de mudança; o Grafite parte
// das cores do desenho. Testado em test/tema-codigo.test.ts.
import { misturar, razaoContraste } from '../shared/temas.ts';
import type { Tema } from '../shared/temas.ts';

export const TOKENS_CODIGO = [
  '--sx-chave', '--sx-texto', '--sx-comentario', '--sx-numero', '--sx-tipo', '--linha-num',
  '--dif-novo', '--dif-alterado', '--dif-apagado', '--dif-marca-novo', '--dif-marca-alterado', '--dif-marca-apagado',
] as const;
export type TokenCodigo = (typeof TOKENS_CODIGO)[number];

const MINIMO = 4.5;
const legivel = (cor: string, sobre: readonly string[]): boolean => sobre.every((s) => razaoContraste(cor, s) >= MINIMO);

/** Cores do desenho (Main.dc.html) para o Grafite; passam pela mesma conferência das outras. */
const GRAFITE: Readonly<Record<TokenCodigo, string>> = {
  '--sx-chave': '#a5adff', '--sx-texto': '#9fd49a', '--sx-comentario': '#a0a2ab', '--sx-numero': '#f0b37e', '--sx-tipo': '#7fd4e0',
  '--linha-num': '#8b8d96', '--dif-novo': '#1d3527', '--dif-alterado': '#3a3420', '--dif-apagado': '#3d2226',
  '--dif-marca-novo': '#7fd48a', '--dif-marca-alterado': '#efb233', '--dif-marca-apagado': '#f39397',
};

/** `cor` puxada para `rumo` só o necessário para ficar legível sobre todas as superfícies. */
function ajustar(cor: string, rumo: string, sobre: readonly string[]): string {
  for (let k = 0; k <= 20; k++) {
    const c = misturar(cor, rumo, k / 20);
    if (legivel(c, sobre)) return c;
  }
  return rumo;
}

/** O fundo com até `peso` de `cor`, o maior que mantém `textos` legíveis por cima. */
function tingir(fundo: string, cor: string, peso: number, textos: readonly string[]): string {
  for (let passo = 10; passo > 0; passo--) {
    const c = misturar(fundo, cor, (peso * passo) / 10);
    if (textos.every((x) => legivel(x, [c]))) return c;
  }
  return fundo;
}

/**
 * `derivados`: as cores que o app já calcula do tema (tema-derivado.ts), de onde vêm o azul dos tipos e o tom dos comentários.
 */
export function derivarCodigo(t: Tema, derivados: { '--azul': string; '--tenue': string }): Record<TokenCodigo, string> {
  const base = t.id === 'grafite' ? GRAFITE : null;
  const textos = [t.texto, t.suave];
  const peso = t.escuro ? 0.18 : 0.13;
  const fundos = {
    novo: base?.['--dif-novo'] ?? tingir(t.fundo, t.verde, peso, textos),
    alterado: base?.['--dif-alterado'] ?? tingir(t.fundo, t.amarelo, peso, textos),
    apagado: base?.['--dif-apagado'] ?? tingir(t.fundo, t.vermelho, peso, textos),
  };
  // se o fundo de mudança do desenho deixasse o texto ilegível neste tema, vale o calculado
  for (const [k, cor] of [['novo', t.verde], ['alterado', t.amarelo], ['apagado', t.vermelho]] as const) {
    if (!textos.every((x) => legivel(x, [fundos[k]]))) fundos[k] = tingir(t.fundo, cor, peso, textos);
  }
  const todas = [t.fundo, fundos.novo, fundos.alterado, fundos.apagado];
  const sx = (token: TokenCodigo, cor: string): string => ajustar(base?.[token] ?? cor, t.texto, todas);
  const marca = (token: TokenCodigo, cor: string, sobre: string): string => ajustar(base?.[token] ?? cor, t.texto, [sobre, t.fundo]);
  return {
    '--sx-chave': sx('--sx-chave', t.acentoTexto),
    '--sx-texto': sx('--sx-texto', t.verde),
    '--sx-comentario': sx('--sx-comentario', derivados['--tenue']),
    '--sx-numero': sx('--sx-numero', misturar(t.amarelo, t.vermelho, 0.3)),
    '--sx-tipo': sx('--sx-tipo', misturar(derivados['--azul'], t.verde, 0.35)),
    // número da linha: um tom abaixo do tênue, enquanto der para ler sobre o fundo
    '--linha-num': ajustar(base?.['--linha-num'] ?? misturar(derivados['--tenue'], t.fundo, 0.2), t.texto, [t.fundo]),
    '--dif-novo': fundos.novo,
    '--dif-alterado': fundos.alterado,
    '--dif-apagado': fundos.apagado,
    '--dif-marca-novo': marca('--dif-marca-novo', t.verde, fundos.novo),
    '--dif-marca-alterado': marca('--dif-marca-alterado', t.amarelo, fundos.alterado),
    '--dif-marca-apagado': marca('--dif-marca-apagado', t.vermelho, fundos.apagado),
  };
}
