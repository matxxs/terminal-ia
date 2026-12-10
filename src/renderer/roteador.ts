export type Tela =
  | 'inicio' | 'chat' | 'terminais' | 'aparencia' | 'orquestrar' | 'memoria' | 'permissoes' | 'clis' | 'uso' | 'atalhos' | 'configuracoes'
  | 'pastas';

const ouvintes: ((t: Tela) => void)[] = [];
let guarda: (() => Promise<boolean>) | null = null;
let perguntando = false;

/** A tela aberta pergunta antes de sair (mudanças não salvas). null: sai direto. */
export function guardarSaida(g: (() => Promise<boolean>) | null): void { guarda = g; }

/**
 * Pergunta, se for o caso, e devolve se pode sair da tela. Quem muda estado antes de irPara chama aqui
 * primeiro; depois do sim, a guarda acaba e irPara não pergunta de novo.
 */
export async function podeSair(): Promise<boolean> {
  if (!guarda) return true;
  if (perguntando) return false;
  perguntando = true;
  try {
    if (!(await guarda())) return false;
    guarda = null;
    return true;
  } finally { perguntando = false; }
}

function trocar(tela: Tela): void {
  for (const cb of ouvintes) cb(tela);
  // A tela que tem um campo para começar a escrever diz qual é.
  const principal = document.getElementById('principal');
  (principal?.querySelector<HTMLElement>('[data-foco-inicial]:enabled') ?? principal)?.focus();
}

export function irPara(tela: Tela): void {
  if (!guarda) { trocar(tela); return; }
  void podeSair().then((sair) => { if (sair) trocar(tela); });
}

export function aoMudarTela(cb: (t: Tela) => void): void { ouvintes.push(cb); }
