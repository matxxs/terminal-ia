export const TELAS = ['inicio', 'chat', 'terminais', 'orquestrar', 'memoria', 'permissoes', 'clis', 'configuracoes', 'pastas'] as const;
export type Tela = typeof TELAS[number];

/** As seções de Configurações, na ordem do menu dela. */
export const SECOES = ['conta', 'tema', 'atalhos', 'parametros', 'sobre'] as const;
export type Secao = typeof SECOES[number];

/** Aparência e Atalhos eram telas: quem ainda pede por elas chega à seção delas em Configurações. */
const ANTIGAS = { aparencia: 'tema', atalhos: 'atalhos' } as const satisfies Record<string, Secao>;
export type TelaAntiga = keyof typeof ANTIGAS;

const ouvintes: ((t: Tela) => void)[] = [];
let guarda: (() => Promise<boolean>) | null = null;
let perguntando = false;
/** A última seção aberta em Configurações (Conta na primeira vez): é onde ela abre quando ninguém diz qual. */
let secao: Secao = 'conta';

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

export function secaoConfiguracoes(): Secao { return secao; }
/** Configurações diz qual seção está à vista: o atalho dela volta para essa. */
export function lembrarSecao(s: Secao): void { secao = s; }

function trocar(tela: Tela): void {
  for (const cb of ouvintes) cb(tela);
  // A tela que tem um campo para começar a escrever diz qual é.
  const principal = document.getElementById('principal');
  (principal?.querySelector<HTMLElement>('[data-foco-inicial]:enabled') ?? principal)?.focus();
}

/** Em Configurações, `s` é a seção; sem ela, abre na última usada. */
export function irPara(destino: Tela | TelaAntiga, s?: Secao): void {
  const antiga = Object.hasOwn(ANTIGAS, destino) ? ANTIGAS[destino as TelaAntiga] : undefined;
  const tela: Tela = antiga ? 'configuracoes' : destino as Tela;
  const pedida = antiga ?? s;
  const ir = (): void => {
    if (pedida) secao = pedida; // só depois do sim: quem fica não muda a seção lembrada
    trocar(tela);
  };
  if (!guarda) { ir(); return; }
  void podeSair().then((sair) => { if (sair) ir(); });
}

export function aoMudarTela(cb: (t: Tela) => void): void { ouvintes.push(cb); }
