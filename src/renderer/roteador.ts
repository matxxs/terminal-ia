export type Tela = 'inicio' | 'terminais' | 'aparencia' | 'orquestrar' | 'memoria' | 'permissoes' | 'clis' | 'uso' | 'atalhos';

const ouvintes: ((t: Tela) => void)[] = [];

export function irPara(tela: Tela): void {
  for (const cb of ouvintes) cb(tela);
  document.getElementById('principal')?.focus();
}

export function aoMudarTela(cb: (t: Tela) => void): void { ouvintes.push(cb); }
