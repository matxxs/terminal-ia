import { el } from './dom.ts';
import { abrirModal } from './modal.ts';

/** Pergunta num modal. O foco começa na opção que não muda nada; Esc é o mesmo que ela. */
export async function confirmar(p: { titulo: string; texto: string; sim: string; nao?: string }): Promise<boolean> {
  let sim = false;
  await abrirModal({
    titulo: p.titulo,
    corpo: el('p', 'confirmar-texto', p.texto),
    acoes: [
      { rotulo: p.nao ?? 'Cancelar', aoClicar: () => {} },
      { rotulo: p.sim, primaria: true, aoClicar: () => { sim = true; } },
    ],
  });
  return sim;
}
