import { el } from './dom.ts';
import { abrirModal } from './modal.ts';

/**
 * Pergunta num modal. O foco começa na opção que não muda nada; Esc é o mesmo que ela. Vários textos: um parágrafo cada.
 * `esperaDoMouse`: por quantos ms, desde que a pergunta aparece, o clique do mouse no "sim" não conta (modal.ts).
 */
export async function confirmar(p: {
  titulo: string; texto: string | readonly string[]; sim: string; nao?: string; esperaDoMouse?: number;
}): Promise<boolean> {
  let sim = false;
  let corpo: HTMLElement;
  if (typeof p.texto === 'string') corpo = el('p', 'confirmar-texto', p.texto);
  else { corpo = el('div'); corpo.append(...p.texto.map((t) => el('p', 'confirmar-texto', t))); }
  await abrirModal({
    titulo: p.titulo,
    corpo,
    acoes: [
      { rotulo: p.nao ?? 'Cancelar', aoClicar: () => {} },
      { rotulo: p.sim, primaria: true, esperaDoMouse: p.esperaDoMouse, aoClicar: () => { sim = true; } },
    ],
  });
  return sim;
}
