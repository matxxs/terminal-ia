export interface Tema {
  id: string; nome: string; escuro: boolean; autor: string;
  fundo: string; painel: string; principal: string; borda: string; bordaCampo: string;
  texto: string; suave: string; acento: string; acentoTexto: string; sobreAcento: string;
  verde: string; amarelo: string; vermelho: string;
}

export const CORES_TEMA = [
  'fundo', 'painel', 'principal', 'borda', 'bordaCampo', 'texto', 'suave',
  'acento', 'acentoTexto', 'sobreAcento', 'verde', 'amarelo', 'vermelho',
] as const;
export type CorTema = (typeof CORES_TEMA)[number];

function luminancia(hex: string): number {
  const canais = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * canais[0]! + 0.7152 * canais[1]! + 0.0722 * canais[2]!;
}

export function razaoContraste(a: string, b: string): number {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** `a` com `peso` (0 a 1) de `b` por cima. */
export function misturar(a: string, b: string, peso: number): string {
  return '#' + [1, 3, 5].map((i) => {
    const v = parseInt(a.slice(i, i + 2), 16) * (1 - peso) + parseInt(b.slice(i, i + 2), 16) * peso;
    return Math.round(v).toString(16).padStart(2, '0');
  }).join('');
}

/** `cor` sobre a superfície `sobre` fica abaixo do mínimo da WCAG AA. */
export interface FalhaContraste { cor: CorTema; sobre: CorTema; razao: number; minimo: number }

/** Pares que precisam de contraste, com o mínimo de cada um. */
export const PARES_CONTRASTE: readonly { cor: CorTema; sobre: CorTema; minimo: number }[] = [
  // As três superfícies recebem texto: fundo (terminal e campos), painel (cartões) e principal; a barra lateral usa o
  // painel nos escuros e o fundo nos claros. As cores calculadas a partir destas estão em renderer/tema-derivado.ts.
  ...(['texto', 'suave', 'acentoTexto', 'verde', 'amarelo', 'vermelho'] as const).flatMap((cor) =>
    (['fundo', 'painel', 'principal'] as const).map((sobre) => ({ cor, sobre, minimo: 4.5 }))),
  { cor: 'sobreAcento', sobre: 'acento', minimo: 4.5 },
  { cor: 'bordaCampo', sobre: 'painel', minimo: 3 },
  { cor: 'bordaCampo', sobre: 'principal', minimo: 3 },
];

export function falhasContraste(t: Pick<Tema, CorTema>): FalhaContraste[] {
  return PARES_CONTRASTE
    .map(({ cor, sobre, minimo }) => ({ cor, sobre, razao: razaoContraste(t[cor], t[sobre]), minimo }))
    .filter((f) => f.razao < f.minimo);
}

export function achados(t: Tema): string[] {
  return falhasContraste(t).map((f) => `${f.cor} sobre ${f.sobre}: ${f.razao.toFixed(2)} (mínimo ${f.minimo})`);
}

export function validarTema(json: unknown): { ok: true; tema: Tema } | { ok: false; erro: string } {
  if (typeof json !== 'object' || json === null) return { ok: false, erro: 'tema deve ser um objeto' };
  const o = json as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[a-z0-9-]{2,32}$/.test(o.id)) return { ok: false, erro: 'id inválido' };
  if (typeof o.nome !== 'string' || o.nome.trim().length < 1 || o.nome.length > 40) return { ok: false, erro: 'nome inválido' };
  if (typeof o.autor !== 'string') return { ok: false, erro: 'autor inválido' };
  if (typeof o.escuro !== 'boolean') return { ok: false, erro: 'escuro inválido' };
  for (const k of CORES_TEMA) {
    const v = o[k];
    if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) return { ok: false, erro: `cor inválida: ${k}` };
  }
  const tema = {
    id: o.id, nome: o.nome, autor: o.autor, escuro: o.escuro,
    ...Object.fromEntries(CORES_TEMA.map((k) => [k, (o[k] as string).toLowerCase()])),
  } as unknown as Tema;
  const falhas = achados(tema);
  if (falhas.length > 0) return { ok: false, erro: `contraste insuficiente: ${falhas.join('; ')}` };
  return { ok: true, tema };
}

type Linha = [string, string, boolean, string, ...string[]];

// Cores medidas no desenho (Terminal IA, página 9): terminal, barra lateral e corpo de cada prévia são fundo, painel e
// principal nos escuros. No Solarized Dark e no Catppuccin Latte o desenho pinta verde, amarelo e vermelho com a cor
// do texto (ou quase); aqui eles têm a cor original do tema, ajustada só o necessário para 4,5:1.
// O Clássico, primeiro e padrão, tem as cores do Terminal IA 0.1. Só a borda dos campos mudou: a dele (#343b4d) tem
// 1,46:1 sobre o principal; esta é a mesma matiz e saturação, só mais clara, até 3:1.
const LINHAS: Linha[] = [
  ['classico', 'Clássico', true, 'Cores do Terminal IA 0.1', '#0e1015', '#151821', '#1c202b', '#262b38', '#5d6a8a', '#dfe3ec', '#8b93a7', '#6ea8fe', '#6ea8fe', '#08121f', '#4ade80', '#fbbf24', '#f87171'],
  ['grafite', 'Grafite', true, 'Feito para o Terminal IA', '#1e1f23', '#2c2d31', '#323338', '#414247', '#7d818c', '#e4e5ea', '#c6c7cc', '#5865f2', '#a5adff', '#ffffff', '#4ed08a', '#efb233', '#f39397'],
  ['claro', 'Claro', false, 'Feito para o Terminal IA', '#f2f3f5', '#ffffff', '#f7f8fa', '#d5d8dc', '#8a8f98', '#1f2328', '#3f4348', '#4752c4', '#4752c4', '#ffffff', '#1b7035', '#825909', '#be222d'],
  ['dracula', 'Dracula', true, 'Zeno Rocha', '#191a21', '#21222c', '#282a36', '#3c3f4e', '#7b88b8', '#f8f8f2', '#d7d7d3', '#bd93f9', '#bd93f9', '#1b1330', '#50fa7b', '#ffb86c', '#fc9e9c'],
  ['nord', 'Nord', true, 'Arctic Ice Studio', '#252933', '#2a2e39', '#2e3440', '#434c5e', '#8794b0', '#d8dee9', '#bdc3ce', '#88c0d0', '#88c0d0', '#10202a', '#aac39b', '#ebcb8b', '#d0b9c3'],
  ['tokyo-night', 'Tokyo Night', true, 'enkia', '#12121a', '#16161e', '#1a1b26', '#2f334d', '#6f79a8', '#c0caf5', '#a6aed4', '#7aa2f7', '#7aa2f7', '#0d1330', '#9ece6a', '#e0af68', '#ef839d'],
  ['catppuccin-mocha', 'Catppuccin Mocha', true, 'Catppuccin', '#11111b', '#181825', '#1e1e2e', '#3a3b4f', '#8088a8', '#cdd6f4', '#b1b8d3', '#cba6f7', '#cba6f7', '#1a1030', '#a6e3a1', '#f9e2af', '#e6a5c3'],
  ['one-dark', 'One Dark', true, 'Atom', '#1b1e23', '#21252b', '#282c34', '#3e4451', '#7a8294', '#abb2bf', '#959ca8', '#61afef', '#61afef', '#0a1a2a', '#98c379', '#e5c07b', '#b4a8b4'],
  ['gruvbox-dark', 'Gruvbox Dark', true, 'Pavel Pertsev', '#171918', '#1d2021', '#282828', '#45403c', '#9a8c7e', '#ebdbb2', '#cbbe9b', '#fabd2f', '#fabd2f', '#1d1500', '#c0c03a', '#f5a95e', '#efaf8c'],
  ['solarized-dark', 'Solarized Dark', true, 'Ethan Schoonover', '#001f27', '#00252e', '#002b36', '#11444f', '#6c8a91', '#93a1a1', '#839496', '#268bd2', '#3c97d7', '#00141b', '#859900', '#b58900', '#e56462'],
  ['solarized-light', 'Solarized Light', false, 'Ethan Schoonover', '#eee8d5', '#fdf6e3', '#f5efdc', '#dad3bf', '#7a8a8d', '#073642', '#2b5259', '#268bd2', '#17608f', '#00141b', '#476821', '#5e6021', '#a73334'],
  ['github-light', 'GitHub Light', false, 'GitHub Primer', '#f6f8fa', '#ffffff', '#f6f8fa', '#d1d7dd', '#6e7781', '#1f2328', '#3f4348', '#0969da', '#0969da', '#ffffff', '#1b7035', '#895d06', '#be222d'],
  ['catppuccin-latte', 'Catppuccin Latte', false, 'Catppuccin', '#e6e9ef', '#eff1f5', '#dce0e8', '#ccd0da', '#797c90', '#4c4f69', '#5f6278', '#8839ef', '#7a2be2', '#ffffff', '#2d711e', '#8a5812', '#c50e36'],
];

/** Azul e magenta do terminal nos temas do app (um arquivo de tema tem só as 13 cores). */
export const AZUL_MAGENTA: Readonly<Record<string, readonly [azul: string, magenta: string]>> = {
  classico: ['#6ea8fe', '#c084fc'], // as do terminal do Terminal IA 0.1
  grafite: ['#5eb7f3', '#e39bdd'], claro: ['#0c5fbf', '#a8367b'], dracula: ['#8be9fd', '#fc99d0'], nord: ['#aec0d6', '#c5b6cb'],
  'tokyo-night': ['#7dcfff', '#bb9af7'], 'catppuccin-mocha': ['#93b9f8', '#f5c2e7'], 'one-dark': ['#6bb5c0', '#b2a4c7'],
  'gruvbox-dark': ['#b7c0a5', '#e0b1a7'], 'solarized-dark': ['#3694d5', '#dd639e'], 'solarized-light': ['#17666a', '#a03772'],
  'github-light': ['#0550ae', '#a8367b'], 'catppuccin-latte': ['#1b5ad9', '#924a7f'],
};

export const TEMAS: Tema[] = LINHAS.map(
  ([id, nome, escuro, autor, ...cores]) =>
    ({ id, nome, escuro, autor, ...Object.fromEntries(CORES_TEMA.map((k, i) => [k, cores[i]])) }) as unknown as Tema,
);

/** Tema de quem abre o app pela primeira vez (e de quando o salvo some); tokens.css e o fundo da janela repetem as cores dele. */
export const ID_PADRAO = 'classico';
export const TEMA_PADRAO: Tema = TEMAS.find((t) => t.id === ID_PADRAO)!;
