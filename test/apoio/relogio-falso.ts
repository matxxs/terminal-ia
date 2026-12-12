// Relógio dos testes: o tempo só anda com andar(ms), e cada tarefa roda na hora marcada, na ordem (empate: a mais antiga).
import type { Relogio } from '../../src/main/sinal-pronto.ts';

export function relogioFalso(): { relogio: Relogio; andar(ms: number): void; agora(): number } {
  let agora = 0;
  let seq = 0;
  const tarefas = new Map<number, { quando: number; fn: () => void }>();
  const relogio: Relogio = {
    agora: () => agora,
    agendar: (fn, ms) => { const id = ++seq; tarefas.set(id, { quando: agora + ms, fn }); return id; },
    cancelar: (t) => { tarefas.delete(t as number); },
  };
  const andar = (ms: number): void => {
    const fim = agora + ms;
    for (;;) {
      let proxima: [number, { quando: number; fn: () => void }] | undefined;
      for (const par of tarefas) if (par[1].quando <= fim && (!proxima || par[1].quando < proxima[1].quando)) proxima = par;
      if (!proxima) break;
      tarefas.delete(proxima[0]);
      agora = proxima[1].quando;
      proxima[1].fn();
    }
    agora = fim;
  };
  return { relogio, andar, agora: () => agora };
}
