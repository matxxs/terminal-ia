// Junta, sem repetir, o texto de subagentes.estado() com os trechos de aoDadosSubagente. O Electron mantém a ordem entre
// mensagens, mas não entre uma mensagem e a resposta de um pedido: um trecho já contido na resposta pode chegar depois dela.
import type { DadosSubagente } from './eventos.ts';

export interface ParteNova {
  /** O que falta mostrar do trecho; vazio se ele é todo repetido. */
  texto: string;
  /** Quantos caracteres o painel passa a ter: use no próximo trecho. */
  jaTem: number;
  /** Caracteres que se perderam antes deste trecho; 0 quando ele continua de onde o painel estava. */
  falta: number;
}

/** `jaTem`: caracteres que o painel já cobre. Comece em 0, ou em SubagenteAtivo.entregues ao repor a tela. */
export function parteNova(jaTem: number, d: Pick<DadosSubagente, 'inicio' | 'texto'>): ParteNova {
  const fim = d.inicio + d.texto.length;
  if (fim <= jaTem) return { texto: '', jaTem, falta: 0 };
  return { texto: d.texto.slice(Math.max(0, jaTem - d.inicio)), jaTem: fim, falta: Math.max(0, d.inicio - jaTem) };
}
