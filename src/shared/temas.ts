export interface Tema {
  id: string; nome: string; escuro: boolean; autor: string;
  fundo: string; painel: string; principal: string; borda: string; bordaCampo: string;
  texto: string; suave: string; acento: string; acentoTexto: string; sobreAcento: string;
  verde: string; amarelo: string; vermelho: string;
}

const CORES = [
  'fundo', 'painel', 'principal', 'borda', 'bordaCampo', 'texto', 'suave',
  'acento', 'acentoTexto', 'sobreAcento', 'verde', 'amarelo', 'vermelho',
] as const;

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

export function achados(t: Tema): string[] {
  const r: string[] = [];
  const checar = (nome: keyof Tema, contra: keyof Tema, minimo: number): void => {
    const v = razaoContraste(t[nome] as string, t[contra] as string);
    if (v < minimo) r.push(`${nome} sobre ${contra}: ${v.toFixed(2)} (mínimo ${minimo})`);
  };
  // As três superfícies recebem texto: fundo (barra lateral, campos, terminal), painel (cartões) e principal.
  for (const n of ['texto', 'suave', 'acentoTexto', 'verde', 'amarelo', 'vermelho'] as const) {
    checar(n, 'fundo', 4.5);
    checar(n, 'painel', 4.5);
    checar(n, 'principal', 4.5);
  }
  checar('sobreAcento', 'acento', 4.5);
  checar('bordaCampo', 'painel', 3);
  checar('bordaCampo', 'principal', 3);
  return r;
}

export function validarTema(json: unknown): { ok: true; tema: Tema } | { ok: false; erro: string } {
  if (typeof json !== 'object' || json === null) return { ok: false, erro: 'tema deve ser um objeto' };
  const o = json as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[a-z0-9-]{2,32}$/.test(o.id)) return { ok: false, erro: 'id inválido' };
  if (typeof o.nome !== 'string' || o.nome.trim().length < 1 || o.nome.length > 40) return { ok: false, erro: 'nome inválido' };
  if (typeof o.autor !== 'string') return { ok: false, erro: 'autor inválido' };
  if (typeof o.escuro !== 'boolean') return { ok: false, erro: 'escuro inválido' };
  for (const k of CORES) {
    const v = o[k];
    if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) return { ok: false, erro: `cor inválida: ${k}` };
  }
  const tema = {
    id: o.id, nome: o.nome, autor: o.autor, escuro: o.escuro,
    ...Object.fromEntries(CORES.map((k) => [k, (o[k] as string).toLowerCase()])),
  } as unknown as Tema;
  const falhas = achados(tema);
  if (falhas.length > 0) return { ok: false, erro: `contraste insuficiente: ${falhas.join('; ')}` };
  return { ok: true, tema };
}

type Linha = [string, string, boolean, string, ...string[]];

const LINHAS: Linha[] = [
  ['grafite', 'Grafite', true, 'Padrão do app', '#1e1f23', '#2c2d31', '#323338', '#4a4c53', '#7d818c', '#f2f3f5', '#c4c7ce', '#5865f2', '#a5adff', '#ffffff', '#4ade80', '#fbbf24', '#f87171'],
  ['claro', 'Claro', false, 'Padrão do app', '#f2f3f5', '#ffffff', '#f7f8fa', '#c9ccd3', '#8a8f98', '#1c1d21', '#4a4d55', '#4752c4', '#3a45b8', '#ffffff', '#15803d', '#9a5d06', '#b91c1c'],
  ['dracula', 'Dracula', true, 'Zeno Rocha', '#21222c', '#282a36', '#2f3141', '#44475a', '#7b88b8', '#f8f8f2', '#c9cce0', '#bd93f9', '#d6bcff', '#1b1330', '#4ade80', '#fbbf24', '#f87171'],
  ['nord', 'Nord', true, 'Arctic Ice Studio', '#2b303b', '#2e3440', '#3b4252', '#4c566a', '#8794b0', '#eceff4', '#c8d0de', '#88c0d0', '#8fbcbb', '#10202a', '#4ade80', '#fbbf24', '#fca5a5'],
  ['tokyo-night', 'Tokyo Night', true, 'enkia', '#16161e', '#1a1b26', '#24283b', '#3b4261', '#6f79a8', '#c0caf5', '#a9b1d6', '#7aa2f7', '#9bb8ff', '#0d1330', '#4ade80', '#fbbf24', '#f87171'],
  ['catppuccin-mocha', 'Catppuccin Mocha', true, 'Catppuccin', '#181825', '#1e1e2e', '#313244', '#45475a', '#8088a8', '#cdd6f4', '#bac2de', '#cba6f7', '#d9bfff', '#1a1030', '#4ade80', '#fbbf24', '#f87171'],
  ['one-dark', 'One Dark', true, 'Atom', '#21252b', '#282c34', '#2c313a', '#3e4451', '#7a8294', '#e6e9ef', '#b6bdca', '#61afef', '#8cc4f5', '#0a1a2a', '#4ade80', '#fbbf24', '#f87171'],
  ['gruvbox-dark', 'Gruvbox Dark', true, 'Pavel Pertsev', '#1d2021', '#282828', '#32302f', '#504945', '#9a8c7e', '#ebdbb2', '#bdae93', '#fabd2f', '#fabd2f', '#1d1500', '#4ade80', '#fbbf24', '#f87171'],
  ['solarized-light', 'Solarized Light', false, 'Ethan Schoonover', '#eee8d5', '#fdf6e3', '#f5efdc', '#d3cbb0', '#7a8a8d', '#073642', '#4a5f66', '#1f6fa8', '#17608f', '#ffffff', '#166534', '#854d0e', '#b91c1c'],
  ['github-light', 'GitHub Light', false, 'GitHub Primer', '#f6f8fa', '#ffffff', '#f6f8fa', '#d0d7de', '#6e7781', '#1f2328', '#4a525b', '#0969da', '#0550ae', '#ffffff', '#15803d', '#a16207', '#b91c1c'],
];

export const TEMAS: Tema[] = LINHAS.map(
  ([id, nome, escuro, autor, ...cores]) =>
    ({ id, nome, escuro, autor, ...Object.fromEntries(CORES.map((k, i) => [k, cores[i]])) }) as unknown as Tema,
);
