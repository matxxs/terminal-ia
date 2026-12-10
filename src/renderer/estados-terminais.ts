// Último estado conhecido de cada terminal durante toda a vida da janela: a tela de terminais e a barra
// lateral leem daqui. Os eventos que chegam com a tela fechada (ou antes de o cartão existir) não se perdem.
import { criarRegistroEstados, type RegistroEstados, type Transicao } from './telas/terminais-logica.ts';

let registro: RegistroEstados | null = null;
const ouvintes = new Set<(t: Transicao) => void>();

export function registroGlobal(): RegistroEstados {
  if (!registro) {
    const r = criarRegistroEstados((t) => { for (const cb of ouvintes) cb(t); });
    window.api.aoEvento((e) => { r.aplicar(e); });
    registro = r;
  }
  return registro;
}

/** Avisa a cada mudança de estado de qualquer terminal (só nas transições). */
export function aoMudarEstado(cb: (t: Transicao) => void): () => void {
  ouvintes.add(cb);
  return () => { ouvintes.delete(cb); };
}
