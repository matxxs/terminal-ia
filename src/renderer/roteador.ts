export type Tela = 'inicio' | 'terminais' | 'aparencia' | 'orquestrar' | 'memoria' | 'permissoes' | 'clis' | 'uso';

let atual: Tela | null = null;
const ouvintes: ((t: Tela) => void)[] = [];

export function telaAtual(): Tela | null { return atual; }

export function irPara(tela: Tela): void {
  atual = tela;
  for (const cb of ouvintes) cb(tela);
  document.getElementById('principal')?.focus();
}

export function aoMudarTela(cb: (t: Tela) => void): void { ouvintes.push(cb); }
